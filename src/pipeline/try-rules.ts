import { CLIENTS, MATTERS } from "../data/dataset";
import { runRulesAgent } from "../agent/rules";
import { memoryTimeline, type MemoryPolicy } from "../core/memory";
import { applicableMemory } from "../core/audit";
import { compareMatter, summarizeMetrics } from "../core/compare";

for (const policy of ["frozen", "naive", "scoped"] as MemoryPolicy[]) {
  const metrics = [];
  for (const client of CLIENTS) {
    const timeline = memoryTimeline(client, MATTERS, policy);
    for (const m of MATTERS.filter((x) => x.client === client.id)) {
      const mem = applicableMemory(timeline.get(m.id)!, m.client, m.documentType, m.id);
      const draft = runRulesAgent(m.id, m.original, mem);
      const cmp = compareMatter(m, draft, timeline.get(m.id)!);
      metrics.push(cmp.metrics);
      if (policy === "scoped") {
        const bad = cmp.decisions.filter((d) => d.outcome !== "matched").map((d) => `${d.decision.id}:${d.outcome}(${d.agentValue})`);
        console.log(policy, m.id, `F1=${cmp.metrics.f1.toFixed(2)}`, bad.join(" "), draft.rejectedEdits.length ? `REJ ${JSON.stringify(draft.rejectedEdits)}` : "", cmp.unrequested.length ? `UNREQ ${cmp.unrequested.map((u) => u.feature)}` : "");
      }
    }
  }
  const s = summarizeMetrics(metrics);
  console.log(`== ${policy}: P=${s.precision.toFixed(3)} R=${s.recall.toFixed(3)} F1=${s.f1.toFixed(3)} lawyerEditWords=${s.lawyerEditWords.toFixed(1)}`);
}
