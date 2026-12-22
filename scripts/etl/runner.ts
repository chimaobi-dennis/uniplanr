import type { EtlStep, Report, Sink, LegacySource, StepContext } from "./types";
import { applicationsStep } from "./steps/applications";
import { paymentsStep } from "./steps/payments";
import { programsStep } from "./steps/programs";
import { usersStep } from "./steps/users";

/** Implemented steps, in dependency order. Others (universities, cities, documents, knowledge, ...) are listed in prisma/README.md. */
export const STEPS: EtlStep[] = [usersStep, programsStep, applicationsStep, paymentsStep];

export async function runEtl(opts: {
  mode: "dry-run" | "apply";
  source: LegacySource;
  sink: Sink;
  steps?: EtlStep[];
  now?: Date;
  encrypt?: StepContext["encrypt"];
}): Promise<Report> {
  const startedAt = new Date().toISOString();
  const ctx: StepContext = { source: opts.source, sink: opts.sink, now: opts.now ?? new Date(), encrypt: opts.encrypt };
  const available = new Set(await opts.source.tables());
  const steps: Report["steps"] = [];
  for (const step of opts.steps ?? STEPS) {
    if (!available.has(step.legacyTable)) continue; // table not in the export: reported by omission, see cli
    steps.push(await step.run(ctx));
  }
  const totals = steps.reduce(
    (t, s) => ({ read: t.read + s.read, migrated: t.migrated + s.migrated, unchanged: t.unchanged + s.unchanged, quarantined: t.quarantined + s.quarantined, skipped: t.skipped + s.skipped }),
    { read: 0, migrated: 0, unchanged: 0, quarantined: 0, skipped: 0 },
  );
  const accounted = steps.every((s) => s.read === s.migrated + s.unchanged + s.quarantined + s.skipped);
  return { mode: opts.mode, startedAt, finishedAt: new Date().toISOString(), steps, accounted, totals };
}
