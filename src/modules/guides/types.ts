// TODO(contracts): WS-0 will hold the final StepTemplate contract in src/contracts; this is WS-F's proposal.
import { z } from "zod";

/* ---------- primitives ---------- */
export const IanaTz = z.string().min(1); // validated at use with Intl
export const IsoInstant = z.string().datetime({ offset: true });

/** A deadline is an instant plus the institution's IANA time zone (LEGACY_PARITY M9). */
export const Deadline = z.object({ at: IsoInstant, timeZone: IanaTz });
export type Deadline = z.infer<typeof Deadline>;

/* ---------- conditions (data, evaluated against a fact bag) ---------- */
export type Condition =
  | { op: "all"; of: Condition[] }
  | { op: "any"; of: Condition[] }
  | { op: "not"; of: Condition }
  | { op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte"; fact: string; value: string | number | boolean }
  | { op: "in"; fact: string; values: (string | number | boolean)[] }
  | { op: "exists"; fact: string }
  | { op: "includes"; fact: string; value: string | number | boolean };
const Scalar = z.union([z.string(), z.number(), z.boolean()]);
export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ op: z.literal("all"), of: z.array(ConditionSchema) }),
    z.object({ op: z.literal("any"), of: z.array(ConditionSchema) }),
    z.object({ op: z.literal("not"), of: ConditionSchema }),
    z.object({ op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte"]), fact: z.string(), value: Scalar }),
    z.object({ op: z.literal("in"), fact: z.string(), values: z.array(Scalar) }),
    z.object({ op: z.literal("exists"), fact: z.string() }),
    z.object({ op: z.literal("includes"), fact: z.string(), value: Scalar }),
  ]),
);

/* ---------- actions (registry; new action kinds are code, via RFC) ---------- */
export const ActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open_url"), url: z.string().url() }),
  z.object({ kind: z.literal("portal_handoff"), editionRef: z.string().default("step.edition") }),
  z.object({ kind: z.literal("write_document"), documentTypeId: z.string() }),
  z.object({ kind: z.literal("upload_document"), documentTypeId: z.string() }),
  z.object({ kind: z.literal("ask_uniplanr"), prompt: z.string().optional() }),
  z.object({ kind: z.literal("mark_done") }),
  z.object({ kind: z.literal("record_decision") }),
]);
export type Action = z.infer<typeof ActionSchema>;

/* ---------- blocks ---------- */
const blockBase = { id: z.string(), showIf: ConditionSchema.optional() };

export const FormFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(["text", "textarea", "email", "number", "date", "time", "select", "multiselect", "checkbox", "file"]),
  required: z.boolean().default(false),
  help: z.string().optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  /** Where the answer goes. */
  writes: z
    .discriminatedUnion("target", [
      z.object({ target: z.literal("profile"), path: z.string() }),
      z.object({
        target: z.literal("event"),
        eventKind: z.string(), // e.g. visa_appointment
        role: z.enum(["date", "time", "place"]),
        timeZone: IanaTz.optional(),
      }),
    ])
    .optional(),
});
export type FormField = z.infer<typeof FormFieldSchema>;

export const BlockSchema = z.discriminatedUnion("type", [
  z.object({ ...blockBase, type: z.literal("richText"), markdown: z.string() }),
  z.object({ ...blockBase, type: z.literal("video"), url: z.string().url(), title: z.string().optional(), caption: z.string().optional() }),
  z.object({ ...blockBase, type: z.literal("alert"), tone: z.enum(["info", "warning", "error", "success"]), title: z.string().optional(), body: z.string() }),
  z.object({
    ...blockBase,
    type: z.literal("buttons"),
    items: z.array(z.object({ label: z.string(), icon: z.string().optional(), style: z.enum(["primary", "secondary", "link"]).default("secondary"), action: ActionSchema })),
  }),
  z.object({ ...blockBase, type: z.literal("form"), fields: z.array(FormFieldSchema), submitLabel: z.string().optional() }),
  z.object({
    ...blockBase,
    type: z.literal("documentChecklist"),
    items: z.array(z.object({ documentTypeId: z.string(), label: z.string().optional(), required: z.boolean().default(true), note: z.string().optional(), writeWithUniplanr: z.boolean().default(false) })),
  }),
  z.object({ ...blockBase, type: z.literal("programmePicker"), maxProgrammes: z.number().int().positive().optional(), ranking: z.boolean().default(false), lockAfterDeadline: z.boolean().default(false) }),
  z.object({ ...blockBase, type: z.literal("notes"), audience: z.enum(["student", "advisor"]).default("advisor") }),
  z.object({
    ...blockBase,
    type: z.literal("linkList"),
    links: z.array(z.object({ label: z.string(), url: z.string().url(), verifiedAt: z.string().optional() })),
  }),
]);
export type Block = z.infer<typeof BlockSchema>;

/* ---------- rules ---------- */
export const ScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("global") }),
  z.object({ kind: z.literal("destination"), destinationId: z.string() }),
  z.object({ kind: z.literal("university"), universityId: z.string() }),
  z.object({ kind: z.literal("programme_edition"), editionId: z.string() }),
  z.object({ kind: z.literal("scholarship"), scholarshipId: z.string() }),
]);
export type Scope = z.infer<typeof ScopeSchema>;

export const DueDateRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("fixed"), at: IsoInstant, timeZone: IanaTz }),
  /** relative to a named deadline in the context (e.g. "programme.applicationDeadline") */
  z.object({ kind: z.literal("relative_to_deadline"), deadline: z.string(), offsetDays: z.number().int(), timeOfDay: z.string().regex(/^\d{2}:\d{2}$/).optional() }),
  z.object({ kind: z.literal("relative_to_step"), stepKey: z.string(), offsetDays: z.number().int() }),
]);
export type DueDateRule = z.infer<typeof DueDateRuleSchema>;

export const CompletionRuleSchema = z.enum(["manual", "form_submitted", "document_ready", "link_confirmed", "advisor_signoff", "event"]);

export const StepTemplateSchema = z.object({
  id: z.string(),
  key: z.string(), // stable step key; overrides in narrower scope reuse the key
  trackKey: z.string(),
  phase: z.string().optional(),
  order: z.number(),
  title: z.string(),
  summary: z.string().optional(),
  stepType: z.enum(["registration", "programme", "document", "payment", "admission", "decision", "information", "form", "verification", "appointment", "research"]).default("information"),
  blocks: z.array(BlockSchema),
  scope: ScopeSchema,
  /** how a narrower-scope template treats the same key */
  mode: z.enum(["add", "override", "hide"]).default("add"),
  conditions: ConditionSchema.optional(),
  dueDate: DueDateRuleSchema.default({ kind: "none" }),
  completion: CompletionRuleSchema.default("manual"),
  dependsOn: z.array(z.string()).default([]), // step keys
  optional: z.boolean().default(false),
  repeat: z.enum(["once", "per_programme", "per_scholarship"]).default("once"),
  owner: z.enum(["student", "advisor"]).default("student"),
  requiresEntitlement: z.string().optional(), // e.g. "scholarshipMatching"
  /** only once an offer is accepted for the edition (Visa/Pre-arrival) */
  requiresAcceptedOffer: z.boolean().default(false),
  reminders: z.object({ inherit: z.boolean().default(true), offsetsDays: z.array(z.number()).optional() }).default({ inherit: true }),
  status: z.enum(["draft", "in_review", "published", "archived"]).default("draft"),
  version: z.number().int().default(1),
  effectiveFrom: IsoInstant.optional(),
  sources: z.array(z.object({ url: z.string().url(), verifiedAt: z.string().optional() })).default([]),
  unverified: z.boolean().default(false),
});
export type StepTemplate = z.infer<typeof StepTemplateSchema>;
export type StepTemplateInput = z.input<typeof StepTemplateSchema>;

export const TrackSchema = z.object({
  key: z.string(),
  name: z.string(),
  icon: z.string().optional(),
  order: z.number(),
  requiresEntitlement: z.string().optional(),
  requiresAcceptedOffer: z.boolean().default(false),
  scope: ScopeSchema.default({ kind: "global" }),
});
export type Track = z.infer<typeof TrackSchema>;
