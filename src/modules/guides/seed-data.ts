import tracksJson from "../../../content/step-templates/tracks.json";
import admission from "../../../content/step-templates/admission.json";
import scholarships from "../../../content/step-templates/scholarships.json";
import visa from "../../../content/step-templates/visa.json";
import preArrival from "../../../content/step-templates/pre-arrival.json";
import { StepTemplateSchema, TrackSchema, type StepTemplate, type Track } from "./types";
import { asUuid } from "./ids";

/** Seed content bundled as data (JSON imports, no fs at runtime). Same files as content/step-templates. */
export function bundledSeed(defaults: { maxProgrammes?: number } = {}): { tracks: Track[]; templates: StepTemplate[] } {
  const fill = (raw: unknown): unknown => {
    if (Array.isArray(raw)) return raw.map(fill);
    if (raw && typeof raw === "object") {
      const o = { ...(raw as Record<string, unknown>) };
      if (o.type === "programmePicker" && o.maxProgrammes === undefined && defaults.maxProgrammes) o.maxProgrammes = defaults.maxProgrammes;
      for (const k of Object.keys(o)) o[k] = fill(o[k]);
      return o;
    }
    return raw;
  };
  const tracks = (tracksJson as unknown[]).map((t) => { const p = TrackSchema.parse(t); return { ...p, id: asUuid("track", p.id) }; });
  const templates = [...admission, ...scholarships, ...visa, ...preArrival].map((t) => { const p = StepTemplateSchema.parse(fill(t)); return { ...p, id: asUuid("tpl", p.id) }; });
  return { tracks, templates };
}
