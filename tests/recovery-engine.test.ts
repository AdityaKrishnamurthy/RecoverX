import { afterAll, expect, test, vi } from "vitest";
import { classifyPaymentFailure } from "@/lib/detection/payment-retry";
import { classifyCheckoutAbandonment } from "@/lib/detection/checkout-abandonment";
import { classifySubscriptionFailure } from "@/lib/detection/subscription-failure";
import { classifyReceivableAging } from "@/lib/detection/receivable-overdue";
import { preclassifyCase } from "@/lib/detection";
import { generateDeterministicDiagnosis } from "@/lib/ai/diagnose";
import { executeWithFallback } from "@/lib/ai/provider";
import { IngestionEventSchema } from "@/lib/validation/event-schema";
import { formatAuditLogsAsJSON, formatAuditLogsAsCSV, type AuditExportRecord } from "@/lib/export/audit-export";
import { recoveryPolicy } from "@/lib/recovery-policy";
import { formatMoney } from "@/lib/money";
import prisma from "@/lib/prisma";

afterAll(() => prisma.$disconnect());

test("classifies payment timeouts as retryable", () => {
  expect(classifyPaymentFailure({ errorCode: "network_timeout" }))
    .toMatchObject({ category: "NETWORK_TIMEOUT", retryable: true });
});

test("does not retry an expired card", () => {
  expect(classifyPaymentFailure({ errorCode: "expired_card" }))
    .toMatchObject({ category: "EXPIRED_CARD", retryable: false });
});

test("makes a shipping-stage dropoff eligible for an incentive", () => {
  expect(classifyCheckoutAbandonment({ dropoffStep: "shipping", sessionDurationSeconds: 120 }, 150))
    .toMatchObject({ dropoffStage: "SHIPPING", incentiveEligible: true });
});

test("asks for a card update when a subscription card expires", () => {
  expect(classifySubscriptionFailure({ failureReason: "card_expired", consecutiveFailedCycles: 2 }))
    .toMatchObject({ reasonCategory: "CARD_EXPIRED", actionRequired: "REQUEST_CARD_UPDATE" });
});

test("escalates a 75-day overdue receivable", () => {
  expect(classifyReceivableAging({ daysOverdue: 75 }, 8000))
    .toMatchObject({ agingBucket: "DELINQUENT_61_90", collectionStrategy: "EXECUTIVE_ESCALATION" });
});

test("preclassifies insufficient funds", () => {
  expect(preclassifyCase("PAYMENT_RETRY", { errorCode: "insufficient_funds" }, 500))
    .toMatchObject({ category: "INSUFFICIENT_FUNDS" });
});

const context = {
  caseId: "test-case-1",
  type: "PAYMENT_RETRY",
  amount: 500,
  currency: "INR",
  customerName: "Acme Corp",
  customerEmail: "acme@example.test",
  customerSegment: "ENTERPRISE",
  rawEventPayload: { errorCode: "network_timeout" },
};

test("recommends retrying a network timeout using deterministic rules", () => {
  const diagnosis = generateDeterministicDiagnosis(context);
  expect(diagnosis.recommendedAction).toBe("RETRY_PAYMENT");
  expect(diagnosis.confidence).toBeGreaterThan(0.8);
});

test("validates an ingestion event", () => {
  const parsed = IngestionEventSchema.safeParse({
    eventType: "PAYMENT_FAILED",
    amount: 250,
    currency: "INR",
    customer: { name: "Test Customer", email: "customer@example.test", segment: "VIP" },
    payload: { errorCode: "issuer_declined" },
  });
  expect(parsed.success).toBe(true);
});

test("rejects an invalid ingestion event", () => {
  expect(IngestionEventSchema.safeParse({ eventType: "INVALID", amount: -10, currency: "US" }).success)
    .toBe(false);
});

const records: AuditExportRecord[] = [{
  auditId: "aud_1",
  caseId: "case_1",
  caseType: "PAYMENT_RETRY",
  customerName: "Acme Corp",
  customerEmail: "acme@example.test",
  actor: "AGENT",
  action: "REVENUE_RECOVERED",
  timestamp: "2026-06-01T12:00:00Z",
  detail: { summary: "Recovered ₹500" },
}];

test("exports the audit record as JSON", () => {
  const exported = formatAuditLogsAsJSON(records);
  expect(exported).toContain("aud_1");
  expect(exported).toContain("Acme Corp");
});

test("exports the audit record as CSV", () => {
  const exported = formatAuditLogsAsCSV(records);
  expect(exported).toContain("Audit ID");
  expect(exported).toContain("aud_1");
});

test("seeds cases, customers and audits in a disposable database", async () => {
  await expect(prisma.case.count()).resolves.toBe(52);
  await expect(prisma.customer.count()).resolves.toBe(12);
  await expect(prisma.auditLogEntry.count()).resolves.toBe(52);
  await expect(prisma.case.count({ where: { currency: "INR" } })).resolves.toBe(52);
});

test("formats rupees with Indian grouping and preserves explicit legacy currencies", () => {
  expect(formatMoney(1234567.5)).toBe("₹12,34,567.50");
  expect(formatMoney(100, "USD")).toContain("$100.00");
  expect(classifyReceivableAging({ daysOverdue: 35 }, 60_000, "INR").collectionStrategy)
    .toBe("PROMISE_TO_PAY_CAPTURE");
});

test("stops an inactive case even before its first attempt", () => {
  expect(recoveryPolicy("PAYMENT_RETRY", "STOPPED", []))
    .toEqual({ action: "halt", reason: "TERMINAL_CASE", status: "STOPPED" });
});

test.each([["PAYMENT_RETRY", 3], ["RECEIVABLE_OVERDUE", 4]])("limits %s to %i attempts", (type, cap) => {
  const yesterday = { createdAt: new Date(0), executedAt: null };
  expect(recoveryPolicy(type, "INTERVENING", Array(cap - 1).fill(yesterday))).toEqual({ action: "proceed" });
  expect(recoveryPolicy(type, "INTERVENING", Array(cap).fill(yesterday)))
    .toEqual({ action: "halt", reason: "MAX_ATTEMPTS_REACHED", status: "STOPPED" });
});

test("waits 15 minutes from the most recent completed intervention", () => {
  const intervention = { createdAt: new Date(0), executedAt: new Date(2000) };
  expect(recoveryPolicy("PAYMENT_RETRY", "INTERVENING", [intervention], 30_000))
    .toEqual({ action: "wait", until: 902_000 });
  expect(recoveryPolicy("PAYMENT_RETRY", "INTERVENING", [intervention], 902_000))
    .toEqual({ action: "proceed" });
});

test("escalates at the 60-day boundary", () => {
  expect(classifyReceivableAging({ daysOverdue: 59 }, 1000).collectionStrategy).toBe("PROMISE_TO_PAY_CAPTURE");
  expect(classifyReceivableAging({ daysOverdue: 60 }, 1000).collectionStrategy).toBe("EXECUTIVE_ESCALATION");
});

test("uses a deterministic diagnosis when every provider fails", async () => {
  for (const key of ["GROQ_API_KEY", "MISTRAL_API_KEY", "NVIDIA_API_KEY", "GEMINI_API_KEY"]) {
    vi.stubEnv(key, "test-provider-key-never-sent");
  }
  try {
    const result = await executeWithFallback(async () => { throw new Error("Provider unavailable"); },
      () => generateDeterministicDiagnosis(context));
    expect(result.provider).toBe("deterministic");
    expect(result.result.recommendedAction).toBe("RETRY_PAYMENT");
    expect(result.attempts.map(({ provider, success }) => [provider, success])).toEqual([
      ["groq", false], ["mistral", false], ["nvidia", false], ["gemini", false], ["deterministic", true],
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("rejects oversized event payloads", () => {
  const base = {
    eventType: "PAYMENT_FAILED", amount: 100,
    customer: { name: "A", email: "a@example.com" },
  };
  expect(IngestionEventSchema.safeParse({ ...base, payload: { note: "x".repeat(5000) } }).success).toBe(false);
  expect(IngestionEventSchema.safeParse({ ...base, payload: { note: "ok" } }).success).toBe(true);
});

test("limits events per IP and caps cases per hour", async () => {
  const { ipLimited, hourlyCapReached, EVENTS_PER_IP_PER_MINUTE, EVENTS_HOURLY_CAP } = await import("@/lib/ingest-guard");
  const now = 1_000_000;
  for (let i = 0; i < EVENTS_PER_IP_PER_MINUTE; i += 1) expect(ipLimited("203.0.113.9", now)).toBe(false);
  expect(ipLimited("203.0.113.9", now)).toBe(true);
  expect(ipLimited("198.51.100.1", now)).toBe(false);
  expect(ipLimited("203.0.113.9", now + 61_000)).toBe(false);
  expect(await hourlyCapReached(async () => EVENTS_HOURLY_CAP - 1)).toBe(false);
  expect(await hourlyCapReached(async () => EVENTS_HOURLY_CAP)).toBe(true);
});
