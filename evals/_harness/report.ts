import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Report } from "./types";

export function toMarkdown(r: Report): string {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const L: string[] = [];
  L.push(`# Eval: ${r.suite} ${r.ok ? "✅ PASS" : "❌ FAIL"}`, "");
  L.push(`mode \`${r.mode}\` · version \`${r.version}\` · ${r.startedAt} · ${r.durationMs} ms`, "");
  L.push(`| cases | passed | failed | errored | skipped | cached | pass rate | cost |`, `|---|---|---|---|---|---|---|---|`);
  const t = r.totals;
  L.push(`| ${t.cases} | ${t.passed} | ${t.failed} | ${t.errored} | ${t.skipped} | ${t.cached} | ${pct(r.passRate)} (need ${pct(r.thresholds.passRate ?? 1)}) | $${r.costUsd.toFixed(4)} / $${r.costCapUsd} |`, "");
  if (r.violations.length) L.push("## Violations", ...r.violations.map((v) => `- ${v}`), "");
  L.push("## Scorers", "| scorer | mean |", "|---|---|", ...Object.entries(r.scorerMeans).map(([k, v]) => `| ${k} | ${v.toFixed(3)} |`), "");
  if (Object.keys(r.tagPassRates).length) L.push("## Tags", "| tag | pass rate |", "|---|---|", ...Object.entries(r.tagPassRates).map(([k, v]) => `| ${k} | ${pct(v)} |`), "");
  const bad = r.results.filter((x) => !x.pass);
  if (bad.length) {
    L.push("## Failing cases");
    for (const c of bad) {
      L.push(`- **${c.id}** (${c.status})${c.error ? `: ${c.error}` : ""}`);
      for (const s of c.scores.filter((s) => !s.pass && !s.informational)) L.push(`  - ${s.scorer} ${s.score.toFixed(2)}${s.reason ? `: ${s.reason}` : ""}`);
    }
    L.push("");
  }
  return L.join("\n");
}

export function writeReports(r: Report, dir: string): { json: string; md: string } {
  mkdirSync(dir, { recursive: true });
  const json = join(dir, `${r.suite}.json`);
  const md = join(dir, `${r.suite}.md`);
  writeFileSync(json, JSON.stringify(r, null, 2));
  writeFileSync(md, toMarkdown(r));
  return { json, md };
}
