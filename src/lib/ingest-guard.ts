// Protects the public event endpoint from bots. Every accepted event creates
// database rows, runs an AI diagnosis and starts an Inngest workflow, all on
// free-tier quotas. The hourly cap counts cases in the database, so it holds
// across serverless instances. The per-IP limit is in memory and best-effort.

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const EVENTS_HOURLY_CAP = num(process.env.EVENTS_HOURLY_CAP, 60);
export const EVENTS_PER_IP_PER_MINUTE = num(process.env.EVENTS_PER_IP_PER_MINUTE, 10);

type CountCases = (since: Date) => Promise<number>;

export async function hourlyCapReached(countCasesSince: CountCases, now = Date.now()): Promise<boolean> {
  const recent = await countCasesSince(new Date(now - 60 * 60 * 1000));
  return recent >= EVENTS_HOURLY_CAP;
}

const hits = new Map<string, number[]>();

export function ipLimited(ip: string, now = Date.now()): boolean {
  const windowStart = now - 60 * 1000;
  const recent = (hits.get(ip) ?? []).filter((t) => t > windowStart);
  if (recent.length >= EVENTS_PER_IP_PER_MINUTE) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}
