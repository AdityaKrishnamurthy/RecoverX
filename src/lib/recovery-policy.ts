const terminalStatuses = new Set(["STOPPED", "RECOVERED", "ESCALATED", "EXPIRED"]);
const cooldownMs = 15 * 60_000;

export type RecoveryPolicy =
  | { action: "halt"; reason: "TERMINAL_CASE" | "MAX_ATTEMPTS_REACHED"; status: string }
  | { action: "wait"; until: number }
  | { action: "proceed" };

export function recoveryPolicy(
  type: string,
  status: string,
  interventions: Array<{ createdAt: Date; executedAt: Date | null }>,
  now = Date.now(),
): RecoveryPolicy {
  if (terminalStatuses.has(status)) return { action: "halt", reason: "TERMINAL_CASE", status };
  if (interventions.length >= (type === "RECEIVABLE_OVERDUE" ? 4 : 3)) {
    return { action: "halt", reason: "MAX_ATTEMPTS_REACHED", status: "STOPPED" };
  }
  const lastAttempt = interventions.reduce((latest, item) =>
    Math.max(latest, (item.executedAt ?? item.createdAt).getTime()), Number.NEGATIVE_INFINITY,
  );
  const until = lastAttempt + cooldownMs;
  return until > now ? { action: "wait", until } : { action: "proceed" };
}
