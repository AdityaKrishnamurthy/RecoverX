import prisma from "@/lib/prisma";
import { Header } from "@/components/header";
import { KpiStrip } from "@/components/kpi-strip";
import { RecoveryByType, WorkflowMetric } from "@/components/charts/recovery-by-type";
import { StoppingRuleFunnel } from "@/components/charts/stopping-rule-funnel";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Award } from "lucide-react";
import { DEMO_CURRENCY, formatMoney } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const cases = await prisma.case.findMany({
    include: { _count: { select: { auditLogs: true } } },
  });

  const inrCases = cases.filter((c) => c.currency === DEMO_CURRENCY);
  const totalAtRisk = inrCases.reduce((acc, c) => acc + c.amount, 0);
  const totalRecovered = inrCases.reduce((acc, c) => acc + (c.recoveredAmount || 0), 0);
  const recoveredCasesCount = cases.filter((c) => c.status === "RECOVERED").length;
  const escalatedCasesCount = cases.filter((c) => c.status === "ESCALATED").length;
  const stoppedCasesCount = cases.filter((c) => c.status === "STOPPED").length;
  const auditedCasesCount = cases.filter((c) => c._count.auditLogs > 0).length;
  const activeCasesCount = cases.filter((c) => c.status === "INTERVENING" || c.status === "DETECTED" || c.status === "DIAGNOSING").length;

  const recoveryRate = cases.length > 0 ? (recoveredCasesCount / cases.length) * 100 : 0;

  // Breakdown by workflow type
  const workflowTypes = [
    "PAYMENT_RETRY",
    "CHECKOUT_ABANDONMENT",
    "SUBSCRIPTION_FAILURE",
    "RECEIVABLE_OVERDUE",
  ];

  const workflowMetrics: WorkflowMetric[] = workflowTypes.map((type) => {
    const typeCases = inrCases.filter((c) => c.type === type);
    const typeRisk = typeCases.reduce((acc, c) => acc + c.amount, 0);
    const typeRec = typeCases.reduce((acc, c) => acc + (c.recoveredAmount || 0), 0);
    const typeRecCount = typeCases.filter((c) => c.status === "RECOVERED").length;

    return {
      type,
      totalAtRisk: typeRisk,
      totalRecovered: typeRec,
      caseCount: typeCases.length,
      recoveredCount: typeRecCount,
    };
  });

  const kpis = {
    totalAtRisk,
    totalRecovered,
    recoveryRate,
    activeCasesCount,
    currency: DEMO_CURRENCY,
  };

  return (
    <div className="flex-1 flex flex-col">
      <Header
        title="Analytics & Measured ROI"
        description="Verifiable money recovered across all workflow types with complete stopping-rule metrics."
      />

      <main className="p-8 space-y-6 flex-1 max-w-7xl w-full mx-auto">
        <KpiStrip data={kpis} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <RecoveryByType metrics={workflowMetrics} />

          <StoppingRuleFunnel
            totalCases={cases.length}
            recoveredCount={recoveredCasesCount}
            escalatedCount={escalatedCasesCount}
            stoppedCount={stoppedCasesCount}
            activeCount={activeCasesCount}
          />
        </div>

        {/* ROI Verification Card */}
        <Card className="border-emerald-500/20 bg-gradient-to-r from-emerald-500/5 via-transparent to-transparent shadow-xs">
          <CardHeader className="p-6 pb-3">
            <CardTitle className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
              <Award className="size-4" />
              Simulated Recovery Outcomes
            </CardTitle>
            <CardDescription className="text-xs">
              Monetary totals include INR cases. Every payment and outreach action is simulated.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 pt-0 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-2">
              <div className="p-3 rounded-lg border border-border/60 bg-card">
                <div className="text-muted-foreground text-[11px]">Measured Money Recovered</div>
                <div className="text-lg font-bold font-mono text-emerald-600 mt-1 tabular-nums">
                  {formatMoney(totalRecovered)}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  Across {inrCases.filter((c) => c.status === "RECOVERED").length} INR cases
                </div>
              </div>

              <div className="p-3 rounded-lg border border-border/60 bg-card">
                <div className="text-muted-foreground text-[11px]">Stopped Cases</div>
                <div className="text-lg font-bold font-mono text-foreground mt-1 tabular-nums">
                  {stoppedCasesCount}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">Max attempts / cool-down rules</div>
              </div>

              <div className="p-3 rounded-lg border border-border/60 bg-card">
                <div className="text-muted-foreground text-[11px]">Escalated Cases</div>
                <div className="text-lg font-bold font-mono text-rose-600 mt-1 tabular-nums">
                  {escalatedCasesCount} Cases
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">Staged account manager handoff</div>
              </div>

              <div className="p-3 rounded-lg border border-border/60 bg-card">
                <div className="text-muted-foreground text-[11px]">Cases With Audit Entries</div>
                <div className="text-lg font-bold font-mono text-purple-600 mt-1 tabular-nums">
                  {auditedCasesCount} / {cases.length}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">Every step forensically logged</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
