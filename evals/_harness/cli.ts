#!/usr/bin/env tsx
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadDataset } from "./dataset";
import { fileCache, noCache } from "./cache";
import { runSuite } from "./runner";
import { toMarkdown, writeReports } from "./report";
import { EXIT, type Mode, type SuiteDefinition } from "./types";

const EVALS = resolve(process.cwd(), "evals");

function usage(): never {
  console.error(`usage: npm run eval -- <suite|all> [--live] [--no-cache] [--concurrency N] [--max-cost USD] [--filter idOrTag] [--limit N] [--out dir] [--list]
  suites are folders under evals/ containing suite.ts (default export = defineSuite(...))
  default mode is fake (no network, no spend); --live requires the suite's provider wiring and secrets
  exit: 0 ok · 1 threshold failed · 2 usage/load error · 3 cost cap exceeded`);
  process.exit(EXIT.USAGE);
}

export function listSuites(): string[] {
  if (!existsSync(EVALS)) return [];
  return readdirSync(EVALS)
    .filter((d) => !d.startsWith("_") && !d.startsWith(".") && statSync(join(EVALS, d)).isDirectory() && existsSync(join(EVALS, d, "suite.ts")))
    .sort();
}

async function loadSuite(name: string): Promise<{ suite: SuiteDefinition; cases: ReturnType<typeof loadDataset> }> {
  const dir = join(EVALS, name);
  const mod = await import(pathToFileURL(join(dir, "suite.ts")).href);
  const suite = (mod.default ?? mod.suite) as SuiteDefinition | undefined;
  if (!suite || typeof suite.run !== "function") throw new Error(`evals/${name}/suite.ts must default-export defineSuite({...})`);
  const files = Array.isArray(suite.dataset) ? suite.dataset : [suite.dataset];
  const cases = files.flatMap((f) => loadDataset(join(dir, f)));
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`evals/${name}: duplicate case id "${c.id}" across dataset files`);
    ids.add(c.id);
  }
  return { suite, cases };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list")) {
    console.log(listSuites().join("\n"));
    return;
  }
  const flag = (n: string) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const valueFlags = new Set(["--concurrency", "--max-cost", "--filter", "--limit", "--out"]);
  const positional = args.filter((a, i) => !a.startsWith("--") && !valueFlags.has(args[i - 1] ?? ""));
  const target = positional[0];
  if (!target) usage();
  const names = target === "all" ? listSuites() : [target];
  const mode: Mode = args.includes("--live") ? "live" : "fake";
  const out = resolve(flag("--out") ?? "evals/.reports");
  const cache = args.includes("--no-cache") ? noCache : fileCache(resolve("evals/.cache"));
  const filter = flag("--filter");
  let exit: number = EXIT.OK;

  for (const name of names) {
    let loaded;
    try {
      loaded = await loadSuite(name);
    } catch (e) {
      console.error(`cannot load suite "${name}": ${(e as Error).message}`);
      exit = Math.max(exit, EXIT.USAGE);
      continue;
    }
    const report = await runSuite(loaded.suite, loaded.cases, {
      mode,
      cache,
      concurrency: flag("--concurrency") ? Number(flag("--concurrency")) : 4,
      costCapUsd: flag("--max-cost") ? Number(flag("--max-cost")) : undefined,
      limit: flag("--limit") ? Number(flag("--limit")) : undefined,
      filter: filter ? (c) => c.id === filter || c.tags.includes(filter) : undefined,
    });
    const files = writeReports(report, out);
    console.log(toMarkdown(report));
    console.log(`reports: ${files.json} , ${files.md}\n`);
    if (report.costCapExceeded) exit = EXIT.COST_CAP;
    else if (!report.ok && exit === EXIT.OK) exit = EXIT.THRESHOLD;
  }
  process.exit(exit);
}

main().catch((e) => {
  console.error(e);
  process.exit(EXIT.USAGE);
});
