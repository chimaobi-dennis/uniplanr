import type { ButtonAction, Step } from "@/contracts";

/**
 * Action-handler registry for step buttons. Resolves a contract `ButtonAction` to what the UI does:
 * a navigation (internal or external) or a client-side mutation. New kinds are code (RFC); everything else is admin data.
 * Pure so it is unit-tested; components just render the result.
 */
export type ResolvedAction =
  | { type: "link"; href: string; external: boolean; newTab: boolean }
  | { type: "mark_done" }
  | { type: "record_decision"; href: string }
  | { type: "disabled"; reason: string };

export interface ActionContext {
  step: Pick<Step, "id" | "context" | "status">;
  guideId: string;
  /** Hand-off requires a chosen edition; the picker step lets the student choose first. */
  fallbackEditionId?: string;
}

export function resolveAction(action: ButtonAction, ctx: ActionContext): ResolvedAction {
  const { step, guideId } = ctx;
  switch (action.kind) {
    case "open_url":
      return { type: "link", href: action.url, external: true, newTab: true };
    case "portal_handoff": {
      const id = step.context.programEditionId ?? ctx.fallbackEditionId;
      return id ? { type: "link", href: `/go/portal/${encodeURIComponent(id)}?from=plan`, external: false, newTab: false } : { type: "disabled", reason: "Choose a programme first." };
    }
    case "write_document": {
      const q = new URLSearchParams({ type: action.documentType });
      if (step.context.scholarshipEditionId) { q.set("targetType", "scholarship_edition"); q.set("targetId", step.context.scholarshipEditionId); }
      else if (step.context.programEditionId ?? ctx.fallbackEditionId) { q.set("targetType", "program_edition"); q.set("targetId", (step.context.programEditionId ?? ctx.fallbackEditionId)!); }
      return { type: "link", href: `/documents/new?${q}`, external: false, newTab: false };
    }
    case "upload_document": {
      const q = new URLSearchParams({ type: action.documentType });
      return { type: "link", href: `/documents/upload?${q}`, external: false, newTab: false };
    }
    case "ask_uniplanr": {
      const q = new URLSearchParams({ step: step.id });
      if (action.prompt) q.set("prompt", action.prompt);
      return { type: "link", href: `/start?${q}`, external: false, newTab: false };
    }
    case "mark_done":
      return step.status === "completed" ? { type: "disabled", reason: "Already done." } : step.status === "locked" ? { type: "disabled", reason: "Finish the earlier steps first." } : { type: "mark_done" };
    case "record_decision":
      return { type: "record_decision", href: `/plan/${guideId}/decisions` };
  }
}

/** Only these hosts' links may be rendered as http(s) anchors; anything else is dropped. */
export function safeExternalHref(url: string): string | null {
  try { const u = new URL(url); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; }
}
