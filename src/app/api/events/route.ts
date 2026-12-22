import { formatMoney } from "@/lib/money";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { IngestionEventSchema } from "@/lib/validation/event-schema";
import { diagnoseCaseById } from "@/lib/ai/engine";
import { inngest } from "@/inngest/client";
import { clientIp, hourlyCapReached, ipLimited } from "@/lib/ingest-guard";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (ipLimited(clientIp(req.headers))) {
      return NextResponse.json({ error: "Too many events. Try again in a minute." }, { status: 429 });
    }
    if (await hourlyCapReached((since) => prisma.case.count({ where: { createdAt: { gte: since } } }))) {
      return NextResponse.json(
        { error: "Hourly demo limit reached. Try again later." },
        { status: 429, headers: { "Retry-After": "600" } }
      );
    }

    const rawBody = await req.json();
    const parseResult = IngestionEventSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          issues: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const data = parseResult.data;

    let caseType = "PAYMENT_RETRY";
    if (data.eventType === "CHECKOUT_ABANDONED") caseType = "CHECKOUT_ABANDONMENT";
    else if (data.eventType === "SUBSCRIPTION_CHARGE_FAILED") caseType = "SUBSCRIPTION_FAILURE";
    else if (data.eventType === "INVOICE_OVERDUE") caseType = "RECEIVABLE_OVERDUE";

    // 1. Find or create customer
    let customer = await prisma.customer.findFirst({
      where: { email: data.customer.email },
    });

    if (!customer) {
      customer = await prisma.customer.create({
        data: {
          name: data.customer.name,
          email: data.customer.email,
          phone: data.customer.phone || null,
          segment: data.customer.segment || "STANDARD",
        },
      });
    }

    // 2. Create Case
    const newCase = await prisma.case.create({
      data: {
        type: caseType,
        status: "DETECTED",
        amount: data.amount,
        currency: data.currency,
        riskScore: 0.5,
        customerId: customer.id,
      },
    });

    // 3. Create Event signal
    await prisma.event.create({
      data: {
        caseId: newCase.id,
        type: data.eventType,
        payload: JSON.stringify(data.payload),
      },
    });

    // 4. Initial Audit Log
    await prisma.auditLogEntry.create({
      data: {
        caseId: newCase.id,
        actor: "SYSTEM",
        action: "SIGNAL_INGESTED",
        detail: JSON.stringify({
          signal: data.eventType,
          summary: `Signal ${data.eventType} ingested for ${customer.name} (${formatMoney(data.amount, data.currency)})`,
          metadata: data.payload,
        }),
      },
    });

    // 5. Run automatic diagnosis
    const diagResult = await diagnoseCaseById(newCase.id);
    let workflowQueued = false;
    if (process.env.INNGEST_EVENT_KEY || process.env.INNGEST_DEV === "1") {
      try {
        await inngest.send({
          id: newCase.id,
          name: "recovery/case.triggered",
          data: { caseId: newCase.id },
        });
        workflowQueued = true;
      } catch (err) {
        console.error("[Recovery workflow queue]", err instanceof Error ? err.message : "Could not queue event");
      }
    }

    return NextResponse.json(
      {
        success: true,
        caseId: newCase.id,
        status: "DIAGNOSED",
        case: diagResult.case,
        diagnosis: diagResult.diagnosis,
        workflowQueued,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[Ingestion API Error]:", errorMsg);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
