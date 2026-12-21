import type { StepCardStep } from "@/components/step/types";

/** Synthetic data only. */
export const demoStep: StepCardStep = {
  id: "s1",
  title: "Add your programmes to the application portal",
  summary: "You apply on the official portal. Uniplanr never submits for you.",
  status: "current",
  due: { at: "2027-01-15T23:59:00+01:00", timeZone: "Europe/Stockholm", label: "Portal deadline" },
  blocks: [
    { id: "b1", type: "alert", severity: "info", title: "Heads up", body: "The portal fee is paid to the portal, not to Uniplanr." },
    { id: "b2", type: "richText", heading: "What to do", paragraphs: ["Create an account on the portal and add your chosen programmes in your ranked order."], bullets: ["Have your passport ready", "Pay the fee unless exempt"], footer: "Source: official portal guide" },
    { id: "b3", type: "programmePicker", maxProgrammes: 4, ranking: true, lockAfterDeadline: true },
    { id: "b4", type: "documentChecklist", fromTarget: false, items: [
      { documentType: "sop", required: true, wordLimit: 1000, writeWithUniplanr: true },
      { documentType: "cv", required: true, writeWithUniplanr: false, note: "Europass or plain" },
    ] },
    { id: "b5", type: "form", title: "Visa appointment", fields: [
      { key: "date", type: "date", label: "Appointment date", required: true },
      { key: "place", type: "text", label: "Place", required: false, helpText: "Embassy or visa centre" },
    ] },
    { id: "b6", type: "buttons", buttons: [
      { label: "Open the portal", style: "primary", action: { kind: "portal_handoff" } },
      { label: "Ask Uniplanr", style: "secondary", action: { kind: "ask_uniplanr", prompt: "Help me with the portal" } },
      { label: "Mark done", style: "link", action: { kind: "mark_done" } },
    ] },
    { id: "b7", type: "linkList", links: [{ label: "Portal: how to apply", url: "https://example.com/apply", verifiedAt: "2026-11-01T00:00:00Z" }] },
  ],
};

export const demoRows = [
  { id: "1", name: "Aquatic Ecology", uni: "Example University", fee: 87500, status: "open" },
  { id: "2", name: "Data Science", uni: "Sample Institute", fee: 140000, status: "closed" },
  { id: "3", name: "Urban Planning", uni: "Example University", fee: 95000, status: "open" },
  { id: "4", name: "Public Health", uni: "Demo College", fee: 120000, status: "unverified" },
];
