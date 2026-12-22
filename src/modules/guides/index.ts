import { selectModule } from "../_shared/select";
import { createGuidesFake } from "./fake";
import { getConfiguredGuides } from "./configure";
export type { GuidesApi } from "./api";
export { createGuidesFake } from "./fake";
export { fixtureTemplates, fixtureTracks } from "./fixtures";
export const getGuides = selectModule("guides", { fake: () => createGuidesFake(), real: () => getConfiguredGuides() });
// Public API of the guides module (WS-F). Other modules import only from here.
export { resolveTemplates } from "./resolve";
export type { ResolveContext, ResolveResult, ResolvedStep, EditionContext, ScholarshipContext } from "./resolve";
export {
  createGuide, completeStep, reresolve, acceptOffer, recordOutcome, setRanking, addProgramme, portalBasketOrder, isSelectionLocked, selectionLockAt,
  progress, markDocumentReady, previewTrack, impact, listDeadlines, listEventDates, diffDeadlines, buildContext, InMemoryGuideRepository, GuideError,
} from "./guide";
export type { Guide, GuideStep, GuideProgramme, GuideEvent, GuideEnv, GuideRepository, GuideDeadline, GuideEventDate, DeadlineChange, ReplanReport, Impact, SampleCase, PreviewStep, CompleteResult, CreateGuideInput } from "./guide";
export { publishVersion, templateImpact, InMemoryTemplateRepository } from "./templates";
export type { TemplateRepository } from "./templates";
export { scholarshipSubplan } from "./scholarship";
export type { ScholarshipRequirements } from "./scholarship";
export { loadSeed } from "./seed";
export { addCalendarDays, localDate, isPast, daysUntil, zonedToInstant, isValidTimeZone } from "./dates";
export { evaluate as evaluateCondition } from "./conditions";
export type { StepTemplate, Track, Deadline } from "./types";
export { StepsGenerateInput, StepsGenerateOutput, StepsImproveInput, StepsImproveOutput, buildStepsGenerate, buildStepsImprove, STEPS_PROMPT_VERSION } from "./ai";
export { configureGuides, getConfiguredGuides } from "./configure";
export { createGuidesReal } from "./real";
export type { GuidesRealDeps } from "./real";
export { SqlTemplateRepository } from "./pg-templates";
export { SqlGuideRepository } from "./pg-guides";
export { sqlFromPrisma } from "./sql";
export type { SqlDb } from "./sql";
export { seedGuideContent } from "./seed-db";
export { bundledSeed } from "./seed-data";
export { toContractGuide } from "./mapping";
export { factsFromProfile } from "./facts";
