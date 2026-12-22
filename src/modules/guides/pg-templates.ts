import type { StepTemplate, Track } from "./types";
import type { SqlDb } from "./sql";
import { iso, json } from "./sql";
import { asUuid, uuidFor } from "./ids";
import type { TemplateRepository } from "./templates";
import { StepTemplateSchema } from "./types";

type Row = Record<string, unknown>;

/** What goes in `rules` jsonb: everything about a template except blocks and the indexed columns. */
function rulesOf(t: StepTemplate) {
  return {
    title: t.title, summary: t.summary, phaseKey: t.phaseKey, conditions: t.conditions, dueDate: t.dueDate, completion: t.completion,
    dependencies: t.dependencies, owner: t.owner, gating: t.gating, optional: t.optional, repeat: t.repeat, reminders: t.reminders,
    effectiveFrom: t.effectiveFrom, sources: t.sources,
    scopeExtra: { country: t.scope.country, applicationType: t.scope.applicationType, overridesTemplateKey: t.scope.overridesTemplateKey },
  };
}
const dbStatus = (s: StepTemplate["status"]) => (s === "archived" ? "draft" : s);

export function templateFromRows(r: { id: string; key: string; track_key: string; scope_type: string; scope_ref: string | null; override_mode: string; step_type: string; sort_order: number }, blocks: unknown, rules: Record<string, unknown>, version: number, status: StepTemplate["status"]): StepTemplate {
  const extra = (rules.scopeExtra ?? {}) as Record<string, unknown>;
  const level = r.scope_type as StepTemplate["scope"]["level"];
  return StepTemplateSchema.parse({
    id: r.id, key: r.key, trackKey: r.track_key, phaseKey: rules.phaseKey, stepType: r.step_type, title: rules.title, summary: rules.summary,
    blocks, scope: { level, mode: r.override_mode, targetId: level === "global" || level === "destination" ? undefined : r.scope_ref ?? undefined, ...(level === "destination" ? { country: extra.country ?? r.scope_ref ?? undefined } : {}), applicationType: extra.applicationType, overridesTemplateKey: extra.overridesTemplateKey },
    conditions: rules.conditions, dueDate: rules.dueDate, completion: rules.completion, dependencies: rules.dependencies, owner: rules.owner, gating: rules.gating,
    optional: rules.optional, repeat: rules.repeat, reminders: rules.reminders, order: r.sort_order, version, status, effectiveFrom: rules.effectiveFrom, sources: rules.sources,
  });
}

const SELECT = `SELECT t.id::text AS id, t.key, tr.key AS track_key, t.scope_type::text AS scope_type, t.scope_ref, t.override_mode::text AS override_mode,
  t.step_type, t.sort_order, t.status::text AS status, t.current_version, t.blocks AS head_blocks, t.rules AS head_rules`;

export class SqlTemplateRepository implements TemplateRepository {
  constructor(private db: SqlDb) {}

  /* ---------- tracks ---------- */
  async upsertTracks(tracks: Track[]): Promise<void> {
    for (const t of tracks) {
      await this.db.exec(
        `INSERT INTO track (id,key,name,icon,sort_order,entitlement_key,scope,enabled,updated_at)
         VALUES ($1::uuid,$2,$3,$4,$5,$6,$7::jsonb,$8,now())
         ON CONFLICT (key) DO UPDATE SET name=EXCLUDED.name, icon=EXCLUDED.icon, sort_order=EXCLUDED.sort_order, entitlement_key=EXCLUDED.entitlement_key, scope=EXCLUDED.scope, enabled=EXCLUDED.enabled, updated_at=now()`,
        [asUuid("track", t.id), t.key, t.name, t.icon ?? null, t.order, t.gating.entitlement ?? null, json({ scope: t.scope, requiresAcceptedOffer: t.gating.requiresAcceptedOffer }), t.status === "published"],
      );
    }
  }
  async listTracks(): Promise<Track[]> {
    const rows = await this.db.query<Row>(`SELECT id::text AS id, key, name, icon, sort_order, entitlement_key, scope, enabled FROM track ORDER BY sort_order, key`);
    return rows.map((r) => {
      const sc = (r.scope ?? {}) as { scope?: Track["scope"]; requiresAcceptedOffer?: boolean };
      return { id: String(r.id), key: String(r.key), name: String(r.name), icon: (r.icon as string | null) ?? undefined, order: Number(r.sort_order),
        gating: { ...(r.entitlement_key ? { entitlement: String(r.entitlement_key) } : {}), requiresAcceptedOffer: !!sc.requiresAcceptedOffer },
        scope: sc.scope ?? { level: "global", mode: "add" }, status: r.enabled ? "published" : "draft" } as Track;
    });
  }

  /* ---------- templates ---------- */
  private async upsertHead(t: StepTemplate, currentVersion: number, status: StepTemplate["status"]): Promise<string> {
    const id = asUuid("tpl", t.id);
    const ref = t.scope.targetId ?? t.scope.country ?? null;
    await this.db.exec(
      `INSERT INTO step_template (id,key,track_id,scope_type,scope_ref,override_mode,status,step_type,sort_order,blocks,rules,current_version,effective_from,updated_at)
       VALUES ($1::uuid,$2,(SELECT id FROM track WHERE key=$3),$4::step_scope,$5,$6::override_mode,$7::review_status,$8,$9,$10::jsonb,$11::jsonb,$12,$13::timestamptz,now())
       ON CONFLICT (id) DO UPDATE SET key=EXCLUDED.key, track_id=EXCLUDED.track_id, scope_type=EXCLUDED.scope_type, scope_ref=EXCLUDED.scope_ref, override_mode=EXCLUDED.override_mode,
         status=EXCLUDED.status, step_type=EXCLUDED.step_type, sort_order=EXCLUDED.sort_order, blocks=EXCLUDED.blocks, rules=EXCLUDED.rules,
         current_version=GREATEST(step_template.current_version, EXCLUDED.current_version), effective_from=EXCLUDED.effective_from, updated_at=now()`,
      [id, t.key, t.trackKey, t.scope.level, ref, t.scope.mode, dbStatus(status), t.stepType, t.order, json(t.blocks), json(rulesOf(t)), currentVersion, t.effectiveFrom ?? null],
    );
    return id;
  }
  private async insertVersion(id: string, t: StepTemplate, version: number): Promise<void> {
    await this.db.exec(
      `INSERT INTO step_template_version (id,template_id,version,blocks,rules,apply_mode,published_at) VALUES ($1::uuid,$2::uuid,$3,$4::jsonb,$5::jsonb,'new_plans_only',now())
       ON CONFLICT (id) DO NOTHING`,
      [uuidFor("tplv", id, String(version)), id, version, json(t.blocks), json(rulesOf(t))],
    );
  }

  async saveDraft(t: StepTemplate): Promise<void> {
    StepTemplateSchema.parse(t);
    const id = asUuid("tpl", t.id);
    const live = await this.getLive(id);
    await this.upsertHead(t, live?.version ?? 0, t.status === "published" ? "draft" : t.status);
  }
  async publish(t: StepTemplate): Promise<void> {
    const id = await this.upsertHead(t, t.version, "published");
    await this.insertVersion(id, t, t.version);
  }
  /** Used by guides: make sure the template and the exact version a step was resolved from exist (generated sub-plan templates). */
  async ensureVersion(t: StepTemplate, version: number): Promise<{ templateId: string; versionId: string }> {
    const id = asUuid("tpl", t.id);
    const exists = await this.db.query(`SELECT 1 FROM step_template WHERE id=$1::uuid`, [id]);
    if (!exists.length) await this.upsertHead(t, version, "published");
    await this.insertVersion(id, t, version);
    return { templateId: id, versionId: uuidFor("tplv", id, String(version)) };
  }

  private build(r: Row, blocks: unknown, rules: unknown, version: number, status: StepTemplate["status"]): StepTemplate {
    return templateFromRows(r as never, blocks, (rules ?? {}) as Record<string, unknown>, version, status);
  }
  async getLive(id: string): Promise<StepTemplate | null> {
    const rows = await this.db.query<Row>(`${SELECT}, v.blocks AS vb, v.rules AS vr, v.version AS vv FROM step_template t JOIN track tr ON tr.id=t.track_id
      JOIN step_template_version v ON v.template_id=t.id AND v.version=t.current_version WHERE t.id=$1::uuid AND t.current_version>0`, [asUuid("tpl", id)]);
    return rows[0] ? this.build(rows[0], rows[0].vb, rows[0].vr, Number(rows[0].vv), "published") : null;
  }
  async getDraft(id: string): Promise<StepTemplate | null> {
    const rows = await this.db.query<Row>(`${SELECT} FROM step_template t JOIN track tr ON tr.id=t.track_id WHERE t.id=$1::uuid`, [asUuid("tpl", id)]);
    const r = rows[0];
    return r ? this.build(r, r.head_blocks, r.head_rules, Math.max(1, Number(r.current_version)), r.status as StepTemplate["status"]) : null;
  }
  async listLive(): Promise<StepTemplate[]> {
    const rows = await this.db.query<Row>(`${SELECT}, v.blocks AS vb, v.rules AS vr, v.version AS vv FROM step_template t JOIN track tr ON tr.id=t.track_id
      JOIN step_template_version v ON v.template_id=t.id AND v.version=t.current_version WHERE t.current_version>0 ORDER BY tr.sort_order, t.sort_order, t.key`);
    return rows.map((r) => this.build(r, r.vb, r.vr, Number(r.vv), "published"));
  }
  /** Admin list: heads of every template (drafts included). */
  async listHeads(): Promise<StepTemplate[]> {
    const rows = await this.db.query<Row>(`${SELECT} FROM step_template t JOIN track tr ON tr.id=t.track_id ORDER BY tr.sort_order, t.sort_order, t.key`);
    return rows.map((r) => this.build(r, r.head_blocks, r.head_rules, Math.max(1, Number(r.current_version)), r.status as StepTemplate["status"]));
  }
  async versions(id: string): Promise<StepTemplate[]> {
    const rows = await this.db.query<Row>(`${SELECT}, v.blocks AS vb, v.rules AS vr, v.version AS vv FROM step_template t JOIN track tr ON tr.id=t.track_id
      JOIN step_template_version v ON v.template_id=t.id WHERE t.id=$1::uuid ORDER BY v.version`, [asUuid("tpl", id)]);
    return rows.map((r) => this.build(r, r.vb, r.vr, Number(r.vv), "published"));
  }
  async snapshot(templateUuid: string, version: number): Promise<StepTemplate | null> {
    const rows = await this.db.query<Row>(`${SELECT}, v.blocks AS vb, v.rules AS vr, v.version AS vv FROM step_template t JOIN track tr ON tr.id=t.track_id
      JOIN step_template_version v ON v.template_id=t.id AND v.version=$2 WHERE t.id=$1::uuid`, [templateUuid, version]);
    return rows[0] ? this.build(rows[0], rows[0].vb, rows[0].vr, Number(rows[0].vv), "published") : null;
  }
}
export { iso };
