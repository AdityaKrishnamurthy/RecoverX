import { z } from "zod";
import { DEMO_CURRENCY } from "@/lib/money";

export const IngestionEventSchema = z.object({
  eventType: z.enum([
    "PAYMENT_FAILED",
    "CHECKOUT_ABANDONED",
    "SUBSCRIPTION_CHARGE_FAILED",
    "INVOICE_OVERDUE",
  ]),
  amount: z.number().positive("Amount must be greater than 0").max(100_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default(DEMO_CURRENCY),
  customer: z.object({
    name: z.string().trim().min(1, "Customer name is required").max(120),
    email: z.string().email("Valid customer email is required").max(254),
    phone: z.string().max(32).optional(),
    segment: z.enum(["ENTERPRISE", "SMB", "VIP", "STANDARD"]).default("STANDARD"),
  }),
  payload: z
    .record(z.string(), z.any())
    .refine((p) => JSON.stringify(p).length <= 4000, "Payload is too large (max 4 KB)"),
});

export type IngestionEventInput = z.infer<typeof IngestionEventSchema>;
