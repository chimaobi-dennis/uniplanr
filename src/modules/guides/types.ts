// Types come from the shared contract (WS-0, src/contracts/guide.ts). No second definition here.
export type {
  StepTemplate, Track, Condition, ContentBlock, FormField, DueDateRule, DeadlineAnchor, CompletionRule, ButtonAction, StepScope,
<<<<<<< HEAD
} from "@/contracts";
export {
  StepTemplateSchema, TrackSchema, ConditionSchema, ContentBlockSchema, ButtonActionSchema, DeadlineAnchorSchema,
} from "@/contracts";
export type { Deadline } from "@/contracts";
=======
} from "@/contracts/guide";
export {
  StepTemplateSchema, TrackSchema, ConditionSchema, ContentBlockSchema, ButtonActionSchema, DeadlineAnchorSchema,
} from "@/contracts/guide";
export type { Deadline } from "@/contracts/common";
>>>>>>> claude/guides-knowledge-839b5f
