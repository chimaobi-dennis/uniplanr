import { bundledSeed } from "./seed-data";
import type { SqlTemplateRepository } from "./pg-templates";

/** Idempotent: imports the bundled tracks and templates when no live template exists yet (or with force). */
export async function seedGuideContent(repo: SqlTemplateRepository, opts: { force?: boolean; maxProgrammes?: number } = {}): Promise<{ tracks: number; templates: number; skipped: boolean }> {
  const live = await repo.listLive();
  if (live.length && !opts.force) return { tracks: 0, templates: 0, skipped: true };
  const { tracks, templates } = bundledSeed({ maxProgrammes: opts.maxProgrammes });
  await repo.upsertTracks(tracks);
  for (const t of templates) {
    if (!(await repo.getLive(t.id))) await repo.publish({ ...t, version: 1, status: "published" });
  }
  return { tracks: tracks.length, templates: templates.length, skipped: false };
}
