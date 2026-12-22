import { z } from "zod";
import { DeadlineSchema, IdSchema, InstantSchema, IanaTimeZoneSchema, ReviewStatusSchema, SourceRefSchema, CountryCodeSchema } from "./common";
import { DocumentTypeKeySchema } from "./document-context";

// ───────────────────────── Conditions ─────────────────────────
/** Facts are dotted keys resolved from profile/plan/context, e.g. "profile.nationality", "plan.tier", "program.requires.portfolio", "step.<key>.answer.<field>". */
export const FactKeySchema = z.string().min(1);
/** Fact keys the resolver supports in Conditions (extend via RFC). */
export const KnownFactKeys = [
  "profile.nationality", "profile.requiresResidencePermit", "profile.tuitionCategory", "profile.languageTest", "profile.degreeLevel",
  "plan.tier", "hasAcceptedOffer", "edition.separateUniversityApplication", "program.requires.<documentType>", "step.<key>.answer.<field>",
] as const;
export type ConditionOp = "eq" | "neq" | "in" | "nin" | "gt" | "gte" | "lt" | "lte" | "exists" | "missing";
export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { fact: string; op: ConditionOp; value?: unknown };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(ConditionSchema) }),
    z.object({ any: z.array(ConditionSchema) }),
    z.object({ not: ConditionSchema }),
    z.object({
      fact: FactKeySchema,
      op: z.enum(["eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "exists", "missing"]),
      value: z.unknown().optional(),
    }),
  ]),
);

// ───────────────────────── Button actions (registry) ─────────────────────────
/** New action kinds are code (RFC); everything else is admin data. */
export const ButtonActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open_url"), url: z.string().url() }),
  /** /go/portal/<editionId> redirect; edition comes from the step context or the chosen programme. */
  z.object({ kind: z.literal("portal_handoff") }),
  z.object({ kind: z.literal("write_document"), documentType: DocumentTypeKeySchema }),
  z.object({ kind: z.literal("upload_document"), documentType: DocumentTypeKeySchema }),
  z.object({ kind: z.literal("ask_uniplanr"), prompt: z.string().optional() }),
  z.object({ kind: z.literal("mark_done") }),
  /** Record an admission outcome / accept an offer (LEGACY_PARITY S1). */
  z.object({ kind: z.literal("record_decision") }),
]);
export type ButtonAction = z.infer<typeof ButtonActionSchema>;
export const ButtonActionKinds = ["open_url", "portal_handoff", "write_document", "upload_document", "ask_uniplanr", "mark_done", "record_decision"] as const;

// ───────────────────────── Content blocks ─────────────────────────
const blockBase = { id: z.string(), condition: ConditionSchema.optional() };

export const RichTextBlockSchema = z.object({
  ...blockBase, type: z.literal("richText"),
  heading: z.string().optional(),
  paragraphs: z.array(z.string()).default([]),
  bullets: z.array(z.string()).default([]),
  footer: z.string().optional(),
});
export const VideoBlockSchema = z.object({
  ...blockBase, type: z.literal("video"), url: z.string().url(), caption: z.string().optional(),
});
export const AlertBlockSchema = z.object({
  ...blockBase, type: z.literal("alert"),
  severity: z.enum(["info", "warning", "error", "success"]),
  title: z.string().optional(), body: z.string(),
});
export const ButtonsBlockSchema = z.object({
  ...blockBase, type: z.literal("buttons"),
  buttons: z.array(z.object({
    label: z.string(), icon: z.string().optional(),
    style: z.enum(["primary", "secondary", "link"]).default("secondary"),
    action: ButtonActionSchema,
  })).min(1),
});

export const FormFieldTypeSchema = z.enum(["text", "long_text", "email", "number", "date", "time", "select", "multi_select", "checkbox", "file"]);
export const FormFieldSchema = z.object({
  key: z.string(),
  type: FormFieldTypeSchema,
  label: z.string(),
  helpText: z.string().optional(),
  required: z.boolean().default(false),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  validation: z.object({ min: z.number().optional(), max: z.number().optional(), pattern: z.string().optional() }).optional(),
  /** Answers can write to the profile or become a dated event that drives reminders (e.g. visa appointment). */
  writesTo: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("profile"), path: z.string() }),
    z.object({ kind: z.literal("event"), eventKey: z.string(), part: z.enum(["date", "time", "place", "title"]) }),
  ]).optional(),
});
export type FormField = z.infer<typeof FormFieldSchema>;
export const FormBlockSchema = z.object({
  ...blockBase, type: z.literal("form"), title: z.string().optional(), fields: z.array(FormFieldSchema).min(1),
});
export const DocumentChecklistBlockSchema = z.object({
  ...blockBase, type: z.literal("documentChecklist"),
  items: z.array(z.object({
    documentType: DocumentTypeKeySchema, required: z.boolean(),
    wordLimit: z.number().int().optional(), pageLimit: z.number().int().optional(),
    writeWithUniplanr: z.boolean().default(false),
    note: z.string().optional(),
  })),
  /** When true, items are taken from the target edition's typed requirements instead of `items`. */
  fromTarget: z.boolean().default(false),
});
export const ProgrammePickerBlockSchema = z.object({
  ...blockBase, type: z.literal("programmePicker"),
  /** Falls back to the destination/portal limit when absent. */
  maxProgrammes: z.number().int().positive().optional(), ranking: z.boolean().default(true), lockAfterDeadline: z.boolean().default(true),
});
export const NotesBlockSchema = z.object({
  ...blockBase, type: z.literal("notes"), authorRole: z.enum(["advisor", "admin"]), body: z.string().default(""),
});
export const LinkListBlockSchema = z.object({
  ...blockBase, type: z.literal("linkList"),
  links: z.array(z.object({ label: z.string(), url: z.string().url(), verifiedAt: InstantSchema.optional() })),
});

export const ContentBlockSchema = z.discriminatedUnion("type", [
  RichTextBlockSchema, VideoBlockSchema, AlertBlockSchema, ButtonsBlockSchema, FormBlockSchema,
  DocumentChecklistBlockSchema, ProgrammePickerBlockSchema, NotesBlockSchema, LinkListBlockSchema,
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;
export type ContentBlockType = ContentBlock["type"];
export const ContentBlockTypes = ["richText", "video", "alert", "buttons", "form", "documentChecklist", "programmePicker", "notes", "linkList"] as const;

// ───────────────────────── Rules ─────────────────────────
export const StepScopeSchema = z.object({
  level: z.enum(["global", "destination", "university", "program_edition", "scholarship"]),
  /** destination: country code; university/program_edition/scholarship: that entity's id. */
  country: CountryCodeSchema.optional(),
  applicationType: z.enum(["single_portal", "multiple_portal"]).optional(),
  targetId: IdSchema.optional(),
  /** How this template combines with broader scopes; most specific wins. */
  mode: z.enum(["add", "override", "hide"]).default("add"),
  overridesTemplateKey: z.string().optional(),
});
export type StepScope = z.infer<typeof StepScopeSchema>;

export const DeadlineAnchorSchema = z.enum([
  "program_application", "program_documents", "program_late", "program_tuition", "program_reply",
  "scholarship_submission", "portal_round", "admission_decision", "plan_created",
]);
export type DeadlineAnchor = z.infer<typeof DeadlineAnchorSchema>;

export const DueDateRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("fixed"), at: DeadlineSchema }),
  /** offsetDays negative = before the anchor. Uses the anchor's own time zone. */
  z.object({ kind: z.literal("relative_to_deadline"), anchor: DeadlineAnchorSchema, offsetDays: z.number().int() }),
  z.object({ kind: z.literal("relative_to_step"), stepKey: z.string(), offsetDays: z.number().int() }),
]);
export type DueDateRule = z.infer<typeof DueDateRuleSchema>;

export const CompletionRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("manual") }),
  z.object({ kind: z.literal("form_submitted") }),
  z.object({ kind: z.literal("document_uploaded"), documentType: DocumentTypeKeySchema }),
  z.object({ kind: z.literal("link_opened_confirmed") }),
  z.object({ kind: z.literal("advisor_signoff") }),
  z.object({ kind: z.literal("event"), eventKey: z.string() }), // e.g. admission_result_recorded
]);
export type CompletionRule = z.infer<typeof CompletionRuleSchema>;

export const GatingSchema = z.object({
  /** Feature key from Entitlements.features, e.g. "scholarshipMatching". */
  entitlement: z.string().optional(),
  /** Visa and Pre-arrival steps unlock once an offer is accepted (S1). */
  requiresAcceptedOffer: z.boolean().default(false),
});

export const TemplateStatusSchema = ReviewStatusSchema;
export const StepTypeSchema = z.enum([
  "registration", "program", "document", "payment", "admission", "information", "form", "verification", "appointment", "research", "decision",
]);
export type StepType = z.infer<typeof StepTypeSchema>;

export const TrackKeySchema = z.string().regex(/^[a-z][a-z0-9_-]*$/);

export const TrackSchema = z.object({
  id: IdSchema, key: TrackKeySchema, name: z.string(), icon: z.string().optional(), order: z.number().int(),
  gating: GatingSchema.default({ requiresAcceptedOffer: false }), scope: StepScopeSchema.default({ level: "global", mode: "add" }),
  status: TemplateStatusSchema,
});
export type Track = z.infer<typeof TrackSchema>;

export const PhaseSchema = z.object({
  id: IdSchema, trackKey: TrackKeySchema, key: z.string(), name: z.string(), order: z.number().int(),
});
export type Phase = z.infer<typeof PhaseSchema>;

/** Step template = ordered content blocks + rules. Admin data, never code (T20). */
export const StepTemplateSchema = z.object({
  id: IdSchema,
  key: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
  trackKey: TrackKeySchema,
  phaseKey: z.string().optional(),
  stepType: StepTypeSchema,
  title: z.string(),
  summary: z.string().optional(),
  blocks: z.array(ContentBlockSchema),
  scope: StepScopeSchema,
  conditions: ConditionSchema.optional(),
  dueDate: DueDateRuleSchema.default({ kind: "none" }),
  completion: CompletionRuleSchema.default({ kind: "manual" }),
  /** Template keys that must be completed first. */
  dependencies: z.array(z.string()).default([]),
  owner: z.enum(["student", "advisor"]).default("student"),
  gating: GatingSchema.default({ requiresAcceptedOffer: false }),
  optional: z.boolean().default(false),
  repeat: z.enum(["once_per_plan", "per_program", "per_scholarship"]).default("once_per_plan"),
  /** inherit = default reminder rules; otherwise an override reference. */
  reminders: z.union([z.literal("inherit"), z.object({ ruleKeys: z.array(z.string()) })]).default("inherit"),
  order: z.number().int().default(0),
  version: z.number().int().positive(),
  status: TemplateStatusSchema,
  effectiveFrom: InstantSchema.optional(),
  sources: z.array(SourceRefSchema).default([]),
});
export type StepTemplate = z.infer<typeof StepTemplateSchema>;

// ───────────────────────── Guide instances ─────────────────────────
export const StepStatusSchema = z.enum(["pending", "current", "completed", "overdue", "skipped", "locked"]);
export type StepStatus = z.infer<typeof StepStatusSchema>;

export const StepContextSchema = z.object({
  programEditionId: IdSchema.optional(),
  scholarshipEditionId: IdSchema.optional(),
});

/** A concrete step in a student's guide. Snapshots the template version it was resolved from. */
export const StepSchema = z.object({
  id: IdSchema,
  guideId: IdSchema,
  templateId: IdSchema,
  templateKey: z.string(),
  templateVersion: z.number().int(),
  trackKey: TrackKeySchema,
  phaseKey: z.string().optional(),
  stepType: StepTypeSchema,
  title: z.string(),
  blocks: z.array(ContentBlockSchema),
  context: StepContextSchema.default({}),
  status: StepStatusSchema,
  due: DeadlineSchema.optional(),
  owner: z.enum(["student", "advisor"]),
  optional: z.boolean(),
  dependsOn: z.array(IdSchema).default([]),
  completion: CompletionRuleSchema,
  /** Student answers (form fields). Never altered by re-resolve. */
  answers: z.record(z.string(), z.unknown()).default({}),
  advisorNotes: z.array(z.object({ authorId: IdSchema, body: z.string(), at: InstantSchema })).default([]),
  completedAt: InstantSchema.optional(),
  completedBy: z.enum(["student", "advisor", "system"]).optional(),
  order: z.number().int(),
});
export type Step = z.infer<typeof StepSchema>;

export const GuideProgramSchema = z.object({
  programEditionId: IdSchema,
  rank: z.number().int().positive(),
  /** Admission outcome (LEGACY_PARITY S1); accepting one unlocks Visa and Pre-arrival. */
  outcome: z.enum(["pending", "admitted", "rejected", "waitlisted", "withdrawn"]).default("pending"),
  accepted: z.boolean().default(false),
  addedToPortalAt: InstantSchema.optional(),
});
export type GuideProgram = z.infer<typeof GuideProgramSchema>;

export const GuideSchema = z.object({
  id: IdSchema,
  userId: IdSchema.nullable(),
  anonymousId: IdSchema.nullable(),
  profileVersion: z.number().int(),
  programs: z.array(GuideProgramSchema),
  scholarshipEditionIds: z.array(IdSchema).default([]),
  /** Selection lock after the round deadline (S2). */
  selectionLockedAt: InstantSchema.optional(),
  tracks: z.array(TrackSchema),
  steps: z.array(StepSchema),
  timeZone: IanaTimeZoneSchema,
  createdAt: InstantSchema,
  updatedAt: InstantSchema,
});
export type Guide = z.infer<typeof GuideSchema>;

/** Impact preview before publishing a template version (ADMIN_PLAN §3.6). */
export const TemplateImpactSchema = z.object({
  templateId: IdSchema,
  fromVersion: z.number().int(),
  toVersion: z.number().int(),
  affectedGuides: z.number().int(),
  stepsToAdd: z.number().int(),
  stepsToUpdate: z.number().int(),
  stepsUntouched: z.number().int(), // completed steps, never changed
});
export type TemplateImpact = z.infer<typeof TemplateImpactSchema>;

export const ResolveContextSchema = z.object({
  profile: z.record(z.string(), z.unknown()),
  plan: z.object({ tier: z.enum(["free", "pro", "premium"]) }),
  programEditionIds: z.array(IdSchema),
  scholarshipEditionIds: z.array(IdSchema).default([]),
  now: InstantSchema,
});
export type ResolveContext = z.infer<typeof ResolveContextSchema>;
