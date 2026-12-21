import type { StepTemplate, Track } from "@/contracts";
export const fixtureTracks: Track[] = [
  { id: "trk_admission", key: "admission", name: "Admission", order: 1, gating: { requiresAcceptedOffer: false }, scope: { level: "global", mode: "add" }, status: "published" },
  { id: "trk_scholarships", key: "scholarships", name: "Scholarships", order: 2, gating: { entitlement: "scholarshipMatching", requiresAcceptedOffer: false }, scope: { level: "global", mode: "add" }, status: "published" },
  { id: "trk_visa", key: "visa", name: "Visa / Residence permit", order: 3, gating: { requiresAcceptedOffer: true }, scope: { level: "global", mode: "add" }, status: "published" },
  { id: "trk_prearrival", key: "pre_arrival", name: "Pre-arrival", order: 4, gating: { requiresAcceptedOffer: true }, scope: { level: "global", mode: "add" }, status: "published" },
];
export const fixtureTemplates: StepTemplate[] = [
  {
    id: "tpl_pick", key: "admission.pick_programmes", trackKey: "admission", stepType: "program", title: "Choose and add your programmes", scope: { level: "global", mode: "add" },
    blocks: [
      { id: "b1", type: "richText", heading: "Add programmes to your basket", paragraphs: ["Uniplanr does not submit your application. You apply on the official portal."], bullets: [] },
      { id: "b2", type: "programmePicker", maxProgrammes: 4, ranking: true, lockAfterDeadline: true },
      { id: "b3", type: "buttons", buttons: [{ label: "Add to my application", style: "primary", action: { kind: "portal_handoff" } }] },
    ],
    dueDate: { kind: "relative_to_deadline", anchor: "program_application", offsetDays: -14 }, completion: { kind: "manual" },
    dependencies: [], owner: "student", gating: { requiresAcceptedOffer: false }, optional: false, repeat: "once_per_plan", reminders: "inherit", order: 1, version: 1, status: "published", sources: [],
  },
  {
    id: "tpl_docs", key: "admission.documents", trackKey: "admission", stepType: "document", title: "Prepare your documents", scope: { level: "global", mode: "add" },
    blocks: [{ id: "b1", type: "documentChecklist", items: [], fromTarget: true }],
    dueDate: { kind: "relative_to_deadline", anchor: "program_documents", offsetDays: -7 }, completion: { kind: "manual" },
    dependencies: ["admission.pick_programmes"], owner: "student", gating: { requiresAcceptedOffer: false }, optional: false, repeat: "per_program", reminders: "inherit", order: 2, version: 1, status: "published", sources: [],
  },
];
