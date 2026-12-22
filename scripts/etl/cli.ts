/**
 * Legacy -> v2 ETL CLI (skeleton).
 *   tsx scripts/etl/cli.ts list
 *   tsx scripts/etl/cli.ts dry-run --source ./legacy-export   # NDJSON dir: <table>.ndjson
 *   tsx scripts/etl/cli.ts apply   --source ./legacy-export --yes
 * `apply` needs the Prisma sink, which is not written until the schema-only mysqldump and data export exist.
 */
import { parseArgs } from "node:util";
import { writeFile } from "node:fs/promises";
import { MemorySink, NdjsonDirSource } from "./io";
import { runEtl, STEPS } from "./runner";

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { source: { type: "string" }, report: { type: "string" }, yes: { type: "boolean", default: false } },
  });
  const cmd = positionals[0] ?? "list";
  if (cmd === "list") {
    for (const s of STEPS) console.log(`${s.name}\t<- ${s.legacyTable}`);
    return;
  }
  if (cmd !== "dry-run" && cmd !== "apply") throw new Error(`unknown command: ${cmd}`);
  if (!values.source) throw new Error("--source <dir with <table>.ndjson files> is required");
  if (cmd === "apply") {
    if (!values.yes) throw new Error("apply needs --yes");
    console.error("apply is not implemented: the Prisma sink needs the schema-only mysqldump and a data export (see prisma/README.md).");
    process.exit(2);
  }
  const report = await runEtl({ mode: "dry-run", source: new NdjsonDirSource(values.source), sink: new MemorySink() });
  const text = JSON.stringify(report, null, 2);
  if (values.report) await writeFile(values.report, text);
  console.log(text);
  if (!report.accounted) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
