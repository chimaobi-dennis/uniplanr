export interface Rendered {
  subject: string;
  text: string;
  html: string;
  sms: string;
  inapp: { title: string; body: string };
}

export interface TemplateDef {
  subject: string;
  body: string; // plain text, {{var}} placeholders
  sms: string;
  inappTitle: string;
  inappBody: string;
}

/** Shown in every email. Uniplanr guides; the student submits and pays universities directly. */
export const EMAIL_FOOTER = "Uniplanr guides you through each step. You submit your own applications and pay any university fees directly to the university.";

export const TEMPLATES: Record<string, TemplateDef> = {
  welcome: { subject: "Welcome to Uniplanr, {{name}}", body: "Hi {{name}},\n\nWelcome. Tell us where you want to study and we will build a dated step-by-step plan for you.", sms: "", inappTitle: "Welcome to Uniplanr", inappBody: "Tell us your goals and we will build your plan." },
  verify: { subject: "Please verify your email", body: "Hi {{name}},\n\nConfirm your email address so we can send you deadline reminders.", sms: "", inappTitle: "Verify your email", inappBody: "Confirm your email to receive reminders." },
  plan_created: { subject: "Your plan is ready", body: "Hi {{name}},\n\nYour plan for {{programme}} is ready, with every step and deadline in your time zone.", sms: "", inappTitle: "Your plan is ready", inappBody: "Open your plan for {{programme}}." },
  deadline_approaching: { subject: "{{daysLeft}} day(s) left: {{title}}", body: "Hi {{name}},\n\n{{title}} is due on {{dueLocal}} ({{daysLeft}} day(s) left). Finish it in time and submit it yourself on the official portal.", sms: "Uniplanr: {{title}} is due in {{daysLeft}} day(s) ({{dueLocal}}). Reply STOP to opt out.", inappTitle: "{{title}} due in {{daysLeft}} day(s)", inappBody: "Due {{dueLocal}}." },
  deadline_overdue: { subject: "Overdue: {{title}}", body: "Hi {{name}},\n\n{{title}} was due on {{dueLocal}} and is {{daysOverdue}} day(s) overdue. Check the official portal: some institutions still accept late applications.", sms: "Uniplanr: {{title}} is {{daysOverdue}} day(s) overdue. Check the portal. Reply STOP to opt out.", inappTitle: "{{title}} is overdue", inappBody: "Was due {{dueLocal}}." },
  deadline_changed: { subject: "Deadline changed: {{title}}", body: "Hi {{name}},\n\nThe deadline for {{title}} changed to {{dueLocal}}. We updated your reminders.", sms: "", inappTitle: "Deadline changed: {{title}}", inappBody: "New date: {{dueLocal}}." },
  requirement_changed: { subject: "A requirement changed for {{programme}}", body: "Hi {{name}},\n\nA requirement for {{programme}} changed: {{summary}}. Review your plan.", sms: "", inappTitle: "Requirement changed", inappBody: "{{summary}}" },
  step_stalled: { subject: "Still working on {{title}}?", body: "Hi {{name}},\n\nYou have not made progress on {{title}} for a while. A small next step today keeps you on track.", sms: "", inappTitle: "{{title}} is waiting", inappBody: "Pick it up where you left off." },
  visa_appointment: { subject: "Visa appointment: {{title}}", body: "Hi {{name}},\n\nYour appointment is on {{dueLocal}} at {{place}}. Bring your documents and arrive early.", sms: "Uniplanr: appointment {{dueLocal}} {{place}}. Reply STOP to opt out.", inappTitle: "Appointment: {{title}}", inappBody: "{{dueLocal}} {{place}}" },
  profile_completion: { subject: "Finish your profile for better matches", body: "Hi {{name}},\n\nA complete profile gives you more accurate programme matches.", sms: "", inappTitle: "Complete your profile", inappBody: "More detail means better matches." },
  recommendations: { subject: "Programmes picked for you this week", body: "Hi {{name}},\n\nWe found programmes that fit your profile. Take a look.", sms: "", inappTitle: "New programme picks", inappBody: "See this week's matches." },
  abandonment: { subject: "Continue your application plan", body: "Hi {{name}},\n\nYou started a plan and did not finish. Pick it up whenever you are ready.", sms: "", inappTitle: "Pick up where you left off", inappBody: "Your plan is waiting." },
  payment_reminder: { subject: "Payment pending for your Uniplanr plan", body: "Hi {{name}},\n\nYour Uniplanr subscription payment is still pending. This is about your Uniplanr plan only, not university fees.", sms: "Uniplanr: your plan payment is pending. Reply STOP to opt out.", inappTitle: "Payment pending", inappBody: "Complete your Uniplanr plan payment." },
  reactivation: { subject: "We saved your plan", body: "Hi {{name}},\n\nYour plan is still here and your deadlines are still running.", sms: "", inappTitle: "Your plan is waiting", inappBody: "Come back and check your deadlines." },
  advisor_note: { subject: "A note from your advisor", body: "Hi {{name}},\n\nYour advisor wrote: {{note}}", sms: "", inappTitle: "Advisor note", inappBody: "{{note}}" },
  receipt: { subject: "Receipt for your Uniplanr plan", body: "Hi {{name}},\n\nThanks. Receipt {{receiptId}} for {{amount}} ({{plan}} plan).", sms: "", inappTitle: "Payment received", inappBody: "Receipt {{receiptId}}: {{amount}}" },
};

const FORBIDDEN: RegExp[] = [
  /\b(we|uniplanr)\s+(will\s+|can\s+)?submit(s)?\s+(your|the|an?)\s+(application|applications)/i,
  /\bsubmitted\s+(for you|on your behalf)/i,
  /\b(we|uniplanr)\s+(will\s+)?(collect|take|process|handle)(s)?\s+(your\s+)?(university|tuition|application)\s+fees?/i,
  /\bpay\s+(university|tuition|application)\s+fees?\s+(to|through|via)\s+(us|uniplanr)/i,
];

/** Copy policy: Uniplanr never submits applications or collects university fees. */
export function copyViolations(text: string): string[] {
  return FORBIDDEN.filter((r) => r.test(text)).map((r) => r.source);
}

export class TemplateError extends Error {}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function interpolate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new TemplateError(`missing variable "${k}"`);
    return String(vars[k]);
  });
}

export function render(key: string, vars: Record<string, string | number>, overrides?: Partial<Record<string, TemplateDef>>): Rendered {
  const def = overrides?.[key] ?? TEMPLATES[key];
  if (!def) throw new TemplateError(`unknown template "${key}"`);
  const text = interpolate(def.body, vars) + "\n\n" + EMAIL_FOOTER;
  const out: Rendered = {
    subject: interpolate(def.subject, vars),
    text,
    html: text.split("\n\n").map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("\n"),
    sms: def.sms ? interpolate(def.sms, vars) : "",
    inapp: { title: interpolate(def.inappTitle, vars), body: interpolate(def.inappBody, vars) },
  };
  const bad = copyViolations([out.subject, out.text, out.sms, out.inapp.title, out.inapp.body].join("\n"));
  if (bad.length) throw new TemplateError(`copy policy violation in "${key}"`);
  return out;
}
