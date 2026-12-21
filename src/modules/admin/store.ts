/** In-memory admin state with deterministic synthetic data (no real personal data). */
import type { PlanKey, Role } from "@/contracts";
import type * as T from "./types";

export const NOW = "2026-12-22T09:00:00Z";
const iso = (daysAgo: number) => new Date(Date.parse(NOW) - daysAgo * 86_400_000).toISOString();

export function prng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const pick = <A,>(r: () => number, a: readonly A[]): A => a[Math.floor(r() * a.length)]!;

const COUNTRIES = ["NG", "GH", "KE", "IN", "PK", "BD", "EG", "ET", "NP", "LK"] as const;
const FIRST = ["Ada", "Kofi", "Amara", "Ravi", "Sana", "Tunde", "Lina", "Omar", "Zara", "Ife", "Nia", "Femi", "Asha", "Kwame"] as const;
const LAST = ["Test", "Sample", "Demo", "Example", "Synthetic"] as const;
const INTAKES = ["HT_2027", "VT_2028", "HT_2028"] as const;
const PLANS: PlanKey[] = ["free", "free", "free", "free", "pro", "pro", "premium"];

export function generateUsers(n: number, seed = 7): T.AdminUser[] {
  const r = prng(seed);
  const out: T.AdminUser[] = [];
  for (let i = 0; i < n; i++) {
    const first = pick(r, FIRST);
    const plan = pick(r, PLANS);
    out.push({
      id: `usr_${i + 1}`, email: `${first.toLowerCase()}.${i + 1}@example.test`, name: `${first} ${pick(r, LAST)}`,
      roles: ["student"], status: r() < 0.03 ? "suspended" : "active", plan,
      country: pick(r, COUNTRIES), nationality: pick(r, COUNTRIES), intake: pick(r, INTAKES),
      profileCompleteness: Math.round(r() * 100), lastActiveAt: iso(Math.floor(r() * 60)), createdAt: iso(60 + Math.floor(r() * 300)),
      advisorId: plan === "premium" ? `adv_${1 + Math.floor(r() * 3)}` : null,
      emailVerified: r() < 0.9, phoneVerified: r() < 0.4, grants: [],
    });
  }
  return out;
}

export interface AdminState {
  users: Map<string, T.AdminUser>;
  staff: Map<string, T.AdminUser>;
  notes: T.Note[]; gdpr: T.GdprRequest[]; impersonations: T.ImpersonationSession[];
  assignments: T.Assignment[]; thread: T.ThreadMessage[]; docReviews: T.DocReview[]; portal: Map<string, T.PortalAccessInfo>;
  coupons: T.CouponRow[]; payments: T.PaymentRow[]; providers: T.ProviderSettings[]; routing: T.RoutingRule[]; plans: T.PlanConfigRow[];
  templates: T.EmailTemplate[]; rules: T.EmailRule[]; queue: T.QueueItem[]; comms: T.CommsSettings;
  aiProviders: T.AiProviderRow[]; aiModels: T.AiModelRow[]; aiRoutes: T.AiRouteRow[]; aiSettings: T.AiSettings; aiSpend: { task: string; model: string; plan: string; costMicroUsd: number; calls: number }[]; aiHealth: T.AiHealthRow[];
  flags: T.FeatureFlag[]; site: T.SiteSettings; jobs: T.JobRow[];
  campaigns: { id: string; at: string; by: string; channel: string; recipients: number; subject: string }[];
  sessionsRevoked: Set<string>;
}

const staffUser = (id: string, name: string, roles: Role[]): T.AdminUser => ({
  id, email: `${id}@staff.example.test`, name, roles, status: "active", plan: "free", country: "SE", nationality: "SE", intake: "",
  profileCompleteness: 100, lastActiveAt: iso(0), createdAt: iso(400), advisorId: null, emailVerified: true, phoneVerified: true, grants: [],
});

export function createState(userCount = 240): AdminState {
  const users = new Map(generateUsers(userCount).map((u) => [u.id, u]));
  const staff = new Map([
    staffUser("own_1", "Olivia Owner", ["owner"]), staffUser("adm_1", "Adam Admin", ["admin"]), staffUser("sup_1", "Sue Support", ["support"]),
    staffUser("adv_1", "Ada Advisor", ["advisor"]), staffUser("adv_2", "Ben Advisor", ["advisor"]), staffUser("adv_3", "Cleo Advisor", ["advisor"]),
    staffUser("ed_1", "Ed Editor", ["content_editor"]), staffUser("cm_1", "Cam Manager", ["catalog_manager"]), staffUser("cc_1", "Cy Contributor", ["catalog_contributor"]),
  ].map((u) => [u.id, u]));
  const premium = [...users.values()].filter((u) => u.advisorId);
  const assignments: T.Assignment[] = premium.slice(0, 40).map((u, i) => ({
    advisorId: u.advisorId!, studentId: u.id, since: iso(5 + i), slaDueAt: iso(-(i % 5) + 1),
    milestone: (["intake", "documents", "applications", "decisions", "visa"] as const)[i % 5]!,
  }));
  const s0 = assignments[0]?.studentId ?? "usr_1";
  return {
    users, staff, notes: [], gdpr: [
      { id: "gdpr_1", userId: "usr_9", kind: "export", status: "queued", requestedAt: iso(2), dueBy: iso(-28) },
      { id: "gdpr_2", userId: "usr_14", kind: "delete", status: "queued", requestedAt: iso(1), dueBy: iso(-29) },
    ], impersonations: [],
    assignments,
    thread: [
      { id: "m1", studentId: s0, from: "student", fromId: s0, body: "Can you check my transcript before the deadline?", at: iso(1), },
      { id: "m2", studentId: s0, from: "advisor", fromId: assignments[0]?.advisorId ?? "adv_1", body: "Yes, uploading notes today.", at: iso(0.5), readAt: iso(0.4) },
    ],
    docReviews: [
      { id: "d1", studentId: s0, name: "Transcript.pdf", type: "transcript", state: "in_review", version: 1, updatedAt: iso(1), comments: [] },
      { id: "d2", studentId: s0, name: "CV.pdf", type: "cv", state: "needs_changes", reason: "Missing dates for the 2024 role", version: 2, updatedAt: iso(2), comments: [{ by: "adv_1", body: "Add month/year.", at: iso(2) }] },
    ],
    portal: new Map([[s0, { studentId: s0, system: "universityadmissions.se", sharedAt: iso(3), expiresAt: iso(-27), revoked: false, history: [{ at: iso(3), event: "shared by student" }] }]]),
    coupons: [
      { code: "WELCOME10", percentOff: 10, maxRedemptions: 500, redeemed: 41, expiresAt: iso(-60), plans: ["pro"], active: true },
      { code: "LEGACY25", percentOff: 25, maxRedemptions: null, redeemed: 12, expiresAt: null, plans: ["pro", "premium"], active: true },
    ],
    payments: Array.from({ length: 30 }, (_, i) => {
      const list = [...users.values()]; const u = list[(i * 3) % list.length]!;
      const st = (["paid", "paid", "paid", "failed", "refunded", "pending", "disputed"] as const)[i % 7]!;
      return { id: `ord_${i + 1}`, userId: u.id, userEmail: u.email, plan: u.plan === "free" ? "pro" : u.plan, provider: (["stripe", "paystack", "flutterwave", "remita"] as const)[i % 4]!, status: st, amountMinor: u.plan === "premium" ? 14900 : 2900, currency: i % 4 === 0 ? "USD" : "NGN", refundedMinor: st === "refunded" ? 2900 : 0, createdAt: iso(i), providerRef: `ref_${1000 + i}` };
    }),
    providers: (["stripe", "paystack", "flutterwave", "remita"] as const).map((key, i) => ({
      key, enabled: key === "stripe", mode: "test" as const,
      keys: key === "remita" ? [{ name: "merchantId", set: false }, { name: "apiKey", set: false }, { name: "serviceTypeId", set: false }] : [{ name: "publicKey", set: key === "stripe", last4: key === "stripe" ? "a1b2" : undefined }, { name: "secretKey", set: key === "stripe", last4: key === "stripe" ? "9z8y" : undefined }],
      webhookUrl: `https://uniplanr.example/api/webhooks/${key}`, webhookSecretSet: key === "stripe",
      currencies: key === "stripe" ? ["USD", "EUR", "SEK"] : key === "remita" ? ["NGN"] : ["NGN", "GHS", "KES", "USD"],
      countries: key === "stripe" ? ["*"] : key === "paystack" ? ["NG", "GH", "KE", "ZA"] : key === "flutterwave" ? ["NG", "GH", "KE", "UG"] : ["NG"],
      methods: key === "stripe" ? ["card"] : key === "remita" ? ["bank_transfer"] : ["card", "bank_transfer", "ussd", "mobile_money"], priority: i + 1,
    })),
    routing: [
      { id: "r1", countries: ["NG"], currencies: ["NGN"], providers: ["paystack", "flutterwave", "remita", "stripe"] },
      { id: "r2", countries: ["*"], currencies: ["*"], providers: ["stripe"] },
    ],
    plans: [
      { key: "free", name: "Free", monthlyMinor: 0, seasonMinor: 0, currency: "USD", documentsPerPeriod: 0, aiBudgetMicroUsd: 200_000, smsMonthlyCap: 0, features: { scholarshipMatching: false, aiDocuments: false, advisor: false, documentReview: false }, providerPriceIds: {} },
      { key: "pro", name: "Pro", monthlyMinor: 1900, seasonMinor: 7900, currency: "USD", documentsPerPeriod: 6, aiBudgetMicroUsd: 3_000_000, smsMonthlyCap: 20, features: { scholarshipMatching: true, aiDocuments: true, advisor: false, documentReview: false }, providerPriceIds: { stripe: "price_pro_test" } },
      { key: "premium", name: "Premium", monthlyMinor: 4900, seasonMinor: 19900, currency: "USD", documentsPerPeriod: null, aiBudgetMicroUsd: 8_000_000, smsMonthlyCap: 60, features: { scholarshipMatching: true, aiDocuments: true, advisor: true, documentReview: true }, providerPriceIds: { stripe: "price_premium_test" } },
    ],
    templates: [
      { key: "welcome", name: "Welcome", subject: "Welcome to Uniplanr, {{name}}", body: "Hi {{name}}, let's plan your studies.", vars: ["name"], updatedAt: iso(20), updatedBy: "adm_1", channel: "email" },
      { key: "deadline.alert", name: "Deadline alert", subject: "{{programme}} closes {{when}}", body: "Your deadline for {{programme}} is {{deadline}} ({{timezone}}).", vars: ["programme", "when", "deadline", "timezone"], updatedAt: iso(9), updatedBy: "adm_1", channel: "email" },
      { key: "deadline.sms", name: "Deadline SMS", subject: "", body: "Uniplanr: {{programme}} closes {{when}}.", vars: ["programme", "when"], updatedAt: iso(9), updatedBy: "adm_1", channel: "sms" },
    ],
    rules: [
      { key: "welcome", name: "Welcome", enabled: true, cadence: "on signup", channels: ["email", "in_app"], templateKey: "welcome", lastRunAt: iso(0), lastRunSent: 18, lastRunFailed: 0 },
      { key: "verify_reminder", name: "Verification reminder", enabled: true, cadence: "day 1, 3, 7", channels: ["email"], templateKey: "welcome", lastRunAt: iso(0), lastRunSent: 9, lastRunFailed: 1 },
      { key: "profile_completion", name: "Profile completion", enabled: true, cadence: "max 3, every 4 days", channels: ["email", "in_app"], templateKey: "welcome", lastRunAt: iso(0), lastRunSent: 31, lastRunFailed: 0 },
      { key: "deadline_alert", name: "Deadline alerts", enabled: true, cadence: "-30, -14, -7, -3, -1 days", channels: ["email", "in_app", "sms"], templateKey: "deadline.alert", lastRunAt: iso(0), lastRunSent: 120, lastRunFailed: 4 },
      { key: "reengagement", name: "Re-engagement", enabled: false, cadence: "after 14 idle days", channels: ["email"], templateKey: "welcome" },
      { key: "payment_reminder", name: "Payment reminders", enabled: true, cadence: "failed payment: day 1, 3", channels: ["email"], templateKey: "welcome", lastRunAt: iso(1), lastRunSent: 3, lastRunFailed: 0 },
    ],
    queue: Array.from({ length: 24 }, (_, i) => ({ id: `q${i + 1}`, to: `${FIRST[i % FIRST.length]!.toLowerCase()}.${i + 1}@example.test`, templateKey: i % 3 ? "deadline.alert" : "welcome", channel: (i % 6 === 0 ? "sms" : "email") as "sms" | "email", status: (["sent", "delivered", "delivered", "failed", "queued", "bounced"] as const)[i % 6]!, attempts: 1 + (i % 3), at: iso(i / 10), error: i % 6 === 3 ? "provider timeout" : undefined, costMicroUsd: i % 6 === 0 ? 45_000 : undefined })),
    comms: { dailySendLimit: 5000, alertThresholdFailurePct: 5, quietHoursStart: "21:00", quietHoursEnd: "08:00", supportWhatsApp: "+46000000000", supportHours: "Mon-Fri 09:00-17:00 CET" },
    aiProviders: [{ id: "prov_anthropic", key: "anthropic", name: "Anthropic", keyStatus: "env", lastTestAt: iso(1), lastTestOk: true }, { id: "prov_openrouter", key: "openrouter", name: "OpenRouter", keyStatus: "missing" }],
    aiModels: [
      { id: "m_main", provider: "anthropic", providerModelId: "seed-main", displayName: "Main (seed)", inPerMTokMicroUsd: 3_000_000, outPerMTokMicroUsd: 15_000_000, status: "active", tools: true, structuredOutput: true, vision: true, tested: {} },
      { id: "m_small", provider: "anthropic", providerModelId: "seed-small", displayName: "Small (seed)", inPerMTokMicroUsd: 800_000, outPerMTokMicroUsd: 4_000_000, status: "active", tools: true, structuredOutput: true, vision: false, tested: {} },
      { id: "m_or", provider: "openrouter", providerModelId: "seed-or", displayName: "OpenRouter candidate", inPerMTokMicroUsd: 500_000, outPerMTokMicroUsd: 2_000_000, status: "draft", tools: true, structuredOutput: false, vision: false, tested: {} },
    ],
    aiRoutes: [
      { id: "rt1", task: "chat.main", version: 3, primaryModelId: "m_main", fallbackModelIds: ["m_small"], planOverrides: { premium: "m_main" }, canaryPercent: 0, updatedAt: iso(4), updatedBy: "adm_1", active: true },
      { id: "rt2", task: "chat.light", version: 1, primaryModelId: "m_small", fallbackModelIds: ["m_main"], planOverrides: {}, canaryPercent: 0, updatedAt: iso(30), updatedBy: "adm_1", active: true },
      { id: "rt3", task: "ingest.extract", version: 2, primaryModelId: "m_small", fallbackModelIds: ["m_main"], planOverrides: {}, canaryPercent: 10, updatedAt: iso(8), updatedBy: "adm_1", active: true },
    ],
    aiSettings: { globalKillSwitch: false, budgetAlertPct: 80, monthlyBudgetMicroUsd: 600_000_000 },
    aiSpend: [
      { task: "chat.main", model: "m_main", plan: "pro", costMicroUsd: 41_000_000, calls: 5200 }, { task: "chat.main", model: "m_main", plan: "premium", costMicroUsd: 29_000_000, calls: 2100 },
      { task: "chat.light", model: "m_small", plan: "free", costMicroUsd: 8_000_000, calls: 9100 }, { task: "ingest.extract", model: "m_small", plan: "free", costMicroUsd: 12_500_000, calls: 3300 },
    ],
    aiHealth: [{ modelId: "m_main", calls: 7300, errorRatePct: 0.7, p95Ms: 4100, breaker: "closed" }, { modelId: "m_small", calls: 12400, errorRatePct: 1.9, p95Ms: 1300, breaker: "closed" }],
    flags: [
      { key: "chat.streaming", description: "Stream chat tokens", enabled: true, rolloutPct: 100, updatedAt: iso(12), updatedBy: "adm_1" },
      { key: "scholarships.track", description: "Scholarship track in plans", enabled: true, rolloutPct: 50, updatedAt: iso(6), updatedBy: "adm_1" },
      { key: "sms.reminders", description: "SMS reminders (Pro/Premium)", enabled: false, rolloutPct: 0, updatedAt: iso(30), updatedBy: "own_1" },
    ],
    site: { siteName: "Uniplanr", maintenanceMode: false, supportEmail: "support@example.test", supportWhatsApp: "+46000000000", supportHours: "Mon-Fri 09:00-17:00 CET", emailVerificationRequired: true, auditRetentionDays: 730, softDeleteRetentionDays: 30, chatRetentionDays: 365, ipAllowList: [] },
    jobs: [
      { id: "j1", name: "ingestion.link-health", status: "ok", lastRunAt: iso(0.2), durationMs: 42_000, retries: 0 },
      { id: "j2", name: "reminders.dispatch", status: "ok", lastRunAt: iso(0.01), durationMs: 3_200, retries: 0 },
      { id: "j3", name: "billing.reconcile", status: "failed", lastRunAt: iso(0.5), durationMs: 9_100, error: "provider timeout (paystack)", retries: 2 },
      { id: "j4", name: "portal-access.expiry", status: "ok", lastRunAt: iso(0.3), durationMs: 800, retries: 0 },
    ],
    campaigns: [], sessionsRevoked: new Set(),
  };
}
