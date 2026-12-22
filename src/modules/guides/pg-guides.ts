import type { Guide, GuideEvent, GuideProgramme, GuideRepository, GuideStep } from "./guide";
import { overlayAnswers, factsFromProfile } from "./facts";
import { asUuid, isUuid, uuidFor } from "./ids";
import { iso, json, type SqlDb } from "./sql";
import type { SqlTemplateRepository } from "./pg-templates";
import type { StepTemplate } from "./types";

type Row = Record<string, unknown>;
const META = "__meta";

/** `guide_step.answers` carries student answers plus a reserved `__meta` (instance key, dependencies, withdrawn flag) until WS-A adds columns. */
export function stripMeta(answers: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const { [META]: _m, ...rest } = answers ?? {};
  void _m;
  return rest;
}

const OUTCOME_OUT: Record<string, GuideProgramme["outcome"]> = { pending: "pending", admitted: "admitted", rejected: "rejected", waitlisted: "pending", withdrawn: "rejected" };

export class SqlGuideRepository implements GuideRepository {
  constructor(private db: SqlDb, private templates: SqlTemplateRepository) {}

  async save(g: Guide): Promise<void> {
    const gid = asUuid("guide", g.id);
    const accepted = g.programmes.find((p) => p.accepted);
    await this.db.exec(
      `INSERT INTO guide (id,user_id,profile_id,status,accepted_program_id,selection_locked_at,track_key,updated_at)
       VALUES ($1::uuid,$2::uuid,$3::uuid,'active',NULL,$4::timestamptz,NULL,now())
       ON CONFLICT (id) DO UPDATE SET profile_id=EXCLUDED.profile_id, selection_locked_at=EXCLUDED.selection_locked_at, updated_at=now()`,
      [gid, g.userId, g.profileId ?? null, g.selectionLockedAt ?? null],
    );
    // programmes: clear the accepted flag first (one accepted per guide), then upsert
    await this.db.exec(`UPDATE guide_programme SET accepted=false WHERE guide_id=$1::uuid AND accepted`, [gid]);
    for (const p of g.programmes) {
      await this.db.exec(
        `INSERT INTO guide_programme (id,guide_id,edition_id,rank,outcome,accepted,accepted_at,updated_at)
         VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5::programme_outcome,$6,CASE WHEN $6 THEN now() END,now())
         ON CONFLICT (guide_id,edition_id) DO UPDATE SET rank=EXCLUDED.rank, outcome=EXCLUDED.outcome, accepted=EXCLUDED.accepted,
           accepted_at=CASE WHEN EXCLUDED.accepted THEN COALESCE(guide_programme.accepted_at, now()) END, updated_at=now()`,
        [uuidFor("gp", gid, p.editionId), gid, p.editionId, p.rank, p.outcome, p.accepted],
      );
    }
    await this.db.exec(`UPDATE guide SET accepted_program_id=$2::uuid WHERE id=$1::uuid`, [gid, accepted ? uuidFor("gp", gid, accepted.editionId) : null]);
    for (const sid of g.scholarshipIds) {
      await this.db.exec(`INSERT INTO guide_scholarship (id,guide_id,scholarship_edition_id) VALUES ($1::uuid,$2::uuid,$3::uuid) ON CONFLICT (guide_id,scholarship_edition_id) DO NOTHING`, [uuidFor("gs", gid, sid), gid, sid]);
    }
    // steps
    for (const [i, s] of g.steps.entries()) {
      const { templateId, versionId } = await this.templates.ensureVersion(s.template, s.templateVersion);
      const meta = { instanceKey: s.instanceKey, dependsOn: s.dependsOn, withdrawn: s.status === "withdrawn", status: s.status };
      await this.db.exec(
        `INSERT INTO guide_step (id,guide_id,template_id,template_version_id,track_id,guide_programme_id,guide_scholarship_id,owner,state,sort_order,answers,due_at,due_tz,completed_at,updated_at)
         VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,(SELECT id FROM track WHERE key=$5),$6::uuid,$7::uuid,$8::step_owner,$9::step_state,$10,$11::jsonb,$12::timestamptz,$13,$14::timestamptz,now())
         ON CONFLICT (id) DO UPDATE SET template_id=EXCLUDED.template_id, template_version_id=EXCLUDED.template_version_id, owner=EXCLUDED.owner, state=EXCLUDED.state,
           sort_order=EXCLUDED.sort_order, answers=EXCLUDED.answers, due_at=EXCLUDED.due_at, due_tz=EXCLUDED.due_tz, completed_at=EXCLUDED.completed_at, updated_at=now()`,
        [uuidFor("gstep", gid, s.instanceKey), gid, templateId, versionId, s.trackKey, s.editionId ? uuidFor("gp", gid, s.editionId) : null,
          s.scholarshipId ? uuidFor("gs", gid, s.scholarshipId) : null, s.owner, s.status === "done" ? "completed" : s.status === "open" ? "pending" : "skipped", i,
          json({ ...s.answers, [META]: meta }), s.due?.at ?? null, s.due?.timeZone ?? null, s.completedAt ?? null],
      );
    }
    for (const e of g.events) {
      await this.db.exec(
        `INSERT INTO guide_event (id,guide_id,guide_step_id,kind,starts_at,time_zone,place,notes) VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5::timestamptz,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET starts_at=EXCLUDED.starts_at, time_zone=EXCLUDED.time_zone, place=EXCLUDED.place, notes=EXCLUDED.notes, kind=EXCLUDED.kind`,
        [uuidFor("ge", gid, e.id), gid, uuidFor("gstep", gid, e.stepInstanceKey), e.kind, e.startsAt, e.timeZone, e.place ?? null, e.title],
      );
    }
  }

  async get(id: string): Promise<Guide | null> {
    const gid = asUuid("guide", id);
    const rows = await this.db.query<Row>(`SELECT id::text AS id, user_id::text AS user_id, profile_id::text AS profile_id, selection_locked_at, created_at, updated_at FROM guide WHERE id=$1::uuid`, [gid]);
    return rows[0] ? this.hydrate(rows[0]) : null;
  }
  async list(): Promise<Guide[]> {
    const ids = await this.db.query<Row>(`SELECT id::text AS id FROM guide WHERE status='active' ORDER BY created_at`);
    const out: Guide[] = [];
    for (const r of ids) { const g = await this.get(String(r.id)); if (g) out.push(g); }
    return out;
  }
  async latestForUser(userId: string): Promise<Guide | null> {
    const r = await this.db.query<Row>(`SELECT id::text AS id FROM guide WHERE user_id=$1::uuid AND status='active' ORDER BY created_at DESC LIMIT 1`, [userId]);
    return r[0] ? this.get(String(r[0].id)) : null;
  }

  private async hydrate(gr: Row): Promise<Guide> {
    const gid = String(gr.id);
    const progs = await this.db.query<Row>(`SELECT id::text AS id, edition_id::text AS edition_id, rank, outcome::text AS outcome, accepted FROM guide_programme WHERE guide_id=$1::uuid ORDER BY rank`, [gid]);
    const schs = await this.db.query<Row>(`SELECT scholarship_edition_id::text AS sid FROM guide_scholarship WHERE guide_id=$1::uuid ORDER BY created_at`, [gid]);
    const stepRows = await this.db.query<Row>(
      `SELECT s.id::text AS id, s.template_id::text AS template_id, v.version AS version, tr.key AS track_key, s.guide_programme_id::text AS gp, s.guide_scholarship_id::text AS gs, s.owner::text AS owner,
              s.state::text AS state, s.answers, s.due_at, s.due_tz, s.completed_at, s.sort_order
       FROM guide_step s JOIN step_template_version v ON v.id=s.template_version_id JOIN track tr ON tr.id=s.track_id WHERE s.guide_id=$1::uuid ORDER BY s.sort_order`, [gid]);
    const progById = new Map(progs.map((p) => [String(p.id), String(p.edition_id)]));
    const schBy = new Map(schs.map((s) => [uuidFor("gs", gid, String(s.sid)), String(s.sid)]));
    const cache = new Map<string, StepTemplate>();
    const steps: GuideStep[] = [];
    for (const r of stepRows) {
      const key = `${r.template_id}:${r.version}`;
      let tpl = cache.get(key);
      if (!tpl) { const t = await this.templates.snapshot(String(r.template_id), Number(r.version)); if (!t) continue; tpl = t; cache.set(key, t); }
      const answers = (r.answers ?? {}) as Record<string, unknown>;
      const meta = (answers[META] ?? {}) as { instanceKey?: string; dependsOn?: string[]; status?: GuideStep["status"] };
      const editionId = r.gp ? progById.get(String(r.gp)) : undefined;
      const scholarshipId = r.gs ? schBy.get(String(r.gs)) : undefined;
      const state = String(r.state);
      steps.push({
        instanceKey: meta.instanceKey ?? `${tpl.key}${editionId ? `@${editionId}` : scholarshipId ? `@${scholarshipId}` : ""}`,
        stepKey: tpl.key, trackKey: String(r.track_key), templateId: String(r.template_id), templateVersion: Number(r.version), template: tpl, editionId, scholarshipId,
        due: r.due_at ? { at: iso(r.due_at)!, timeZone: String(r.due_tz ?? "UTC") } : null, dependsOn: meta.dependsOn ?? [], owner: r.owner as "student" | "advisor",
        status: meta.status ?? (state === "completed" ? "done" : state === "skipped" ? "skipped" : "open"), answers: stripMeta(answers),
        completedAt: iso(r.completed_at),
      });
    }
    const evRows = await this.db.query<Row>(`SELECT id::text AS id, guide_step_id::text AS sid, kind, starts_at, time_zone, place, notes FROM guide_event WHERE guide_id=$1::uuid ORDER BY starts_at`, [gid]);
    const byStepUuid = new Map(steps.map((s) => [uuidFor("gstep", gid, s.instanceKey), s.instanceKey]));
    const events: GuideEvent[] = evRows.map((e) => ({ id: `${e.id}`, stepInstanceKey: byStepUuid.get(String(e.sid)) ?? "", kind: String(e.kind), startsAt: iso(e.starts_at)!, timeZone: String(e.time_zone), place: (e.place as string | null) ?? undefined, title: String(e.notes ?? e.kind) }));
    let facts = {};
    if (gr.profile_id) {
      const pr = await this.db.query<Row>(`SELECT data FROM student_profile WHERE id=$1::uuid`, [gr.profile_id]);
      facts = factsFromProfile(pr[0]?.data as never);
    }
    facts = overlayAnswers(facts, steps);
    return {
      id: gid, userId: String(gr.user_id), profileId: gr.profile_id ? String(gr.profile_id) : undefined, selectionLockedAt: iso(gr.selection_locked_at), facts,
      programmes: progs.map((p) => ({ editionId: String(p.edition_id), rank: Number(p.rank), outcome: OUTCOME_OUT[String(p.outcome)] ?? "pending", accepted: !!p.accepted })),
      scholarshipIds: schs.map((s) => String(s.sid)), steps, events, gatedTracks: [], suggestAlternatives: progs.length > 0 && progs.every((p) => ["rejected", "withdrawn"].includes(String(p.outcome))),
      createdAt: iso(gr.created_at)!, updatedAt: iso(gr.updated_at)!,
    };
  }
}
export { isUuid };
