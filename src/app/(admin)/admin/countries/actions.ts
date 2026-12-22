"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { adminAction } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { runForm } from "../catalog/_lib/run";
import * as repo from "../catalog/_lib/repo";
import { nextRevalidate } from "@/server/revalidate";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const SaveCountry = z.object({
  iso: z.string().trim().length(2, "Use the 2-letter ISO code, for example SE").regex(/^[A-Za-z]{2}$/, "Use letters only, for example SE").transform((c) => c.toUpperCase()),
  name: z.string().trim().min(1, "Enter the country name"),
  continent: z.string().optional(),
  timezone: z.string().optional(),
  phoneCode: z.string().regex(/^(\+\d{1,4})?$/, "Start with +, for example +46").optional().or(z.literal("")),
  isStudyDestination: z.string().optional(), // checkbox: "on" when ticked
  reason: z.string().min(5, "A reason of at least 5 characters is required"),
});
const saveAct = adminAction(P.countriesEdit, { schema: SaveCountry, resource: (i) => ({ type: "country", id: i.iso }) }, async (ctx, i) => {
  const before = (await repo.listCountries()).find((c) => c.code === i.iso) ?? null;
  const after = await repo.saveCountry({
    code: i.iso, name: i.name, continent: blank(i.continent), timezone: blank(i.timezone), phoneCode: blank(i.phoneCode),
    isStudyDestination: i.isStudyDestination === "on" || i.isStudyDestination === "true",
  }, ctx.actor.userId);
  await ctx.write(before ? "country.update" : "country.create", { type: "country", id: i.iso }, { before, after }, i.reason);
  try { await nextRevalidate("catalog"); } catch { /* outside a Next request (tests): nothing cached to refresh */ }
  return after;
});
export async function saveCountry(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveAct, fd, "/admin/countries"); }
