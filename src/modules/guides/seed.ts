import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { StepTemplateSchema, TrackSchema, type StepTemplate, type Track } from "./types";

export interface SeedDefaults {
  /** Portal limit for the programme picker block; comes from destination config / knowledge, never hard-coded in data. */
  maxProgrammes: number;
}

function fillDefaults(raw: unknown, d: SeedDefaults): unknown {
  if (Array.isArray(raw)) return raw.map((x) => fillDefaults(x, d));
  if (raw && typeof raw === "object") {
    const o = { ...(raw as Record<string, unknown>) };
    if (o.type === "programmePicker" && o.maxProgrammes === undefined) o.maxProgrammes = d.maxProgrammes;
    for (const k of Object.keys(o)) o[k] = fillDefaults(o[k], d);
    return o;
  }
  return raw;
}

/** Loads content/step-templates/*.json (tracks.json holds tracks, every other file an array of templates). */
export function loadSeed(dir: string, defaults: SeedDefaults): { tracks: Track[]; templates: StepTemplate[] } {
  let tracks: Track[] = [];
  const templates: StepTemplate[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    const raw = JSON.parse(readFileSync(join(dir, f), "utf8")) as unknown[];
    if (f === "tracks.json") tracks = raw.map((r) => TrackSchema.parse(r));
    else for (const r of raw) templates.push(StepTemplateSchema.parse(fillDefaults(r, defaults)));
  }
  return { tracks, templates };
}
