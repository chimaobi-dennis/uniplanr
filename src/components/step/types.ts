// Block shapes come from the contract (WS-0, src/contracts/guide.ts). Do not redefine them here.
import type { ButtonAction, ContentBlock, StepStatus } from "@/contracts/guide";

export type { ButtonAction, ContentBlock, StepStatus };

export type ActionKind = ButtonAction["kind"];

/** Injected by the page/feature: what each button action does. Missing kinds render the button disabled. */
export type ActionRegistry = {
  [K in ActionKind]?: (action: Extract<ButtonAction, { kind: K }>, ctx: { stepId: string }) => void | Promise<void>;
};

export type ProgrammeOption = { editionId: string; label: string; subtitle?: string; rank?: number };
export type ChecklistItemState = "todo" | "ready" | "done";

/** Plain, already-resolved step data the card renders. A contract `Step` fits this (blocks + title + due). */
export type StepCardStep = {
  id: string;
  title: string;
  summary?: string;
  status: StepStatus;
  due?: { at: string; timeZone: string; label?: string };
  blocks: ContentBlock[];
  /** Saved form answers, keyed by field key. */
  answers?: Record<string, unknown>;
};

export type StepCardProps = {
  step: StepCardStep;
  actions?: ActionRegistry;
  /** Resolved human labels for document types in documentChecklist items. */
  documentLabels?: Record<string, string>;
  documentStates?: Record<string, ChecklistItemState>;
  /** The guide's chosen editions, shown by programmePicker. */
  programmes?: ProgrammeOption[];
  programmeSelection?: string[];
  onProgrammeSelectionChange?: (ids: string[]) => void;
  onSubmitForm?: (blockId: string, values: Record<string, unknown>) => void;
  onNotesChange?: (blockId: string, value: string) => void;
  /** Locks programme selection after the round deadline. */
  selectionLocked?: boolean;
  className?: string;
};
