export const DEMO_CURRENCY = "INR";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: DEMO_CURRENCY });

// Separate thresholds for synthetic INR cases and the original USD fixtures.
export function demoThreshold(usd: number, currency: string): number {
  return currency === DEMO_CURRENCY ? usd * 100 : usd;
}

export function formatMoney(amount: number, currency = DEMO_CURRENCY): string {
  if (currency === DEMO_CURRENCY) return rupees.format(amount);
  if (!/^[A-Z]{3}$/.test(currency)) return `${currency} ${amount.toLocaleString("en-IN")}`;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount);
}
