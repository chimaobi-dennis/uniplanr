/**
 * Idempotent seed with synthetic data only. Run: `npx tsx prisma/seed.ts` (needs DATABASE_URL).
 * Never put real people, real keys or real credentials here.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  ADMISSION_PERIODS, AI_MODELS, AI_PROVIDERS, AI_ROUTES, CITIES, COUNTRIES, DOCUMENT_TYPES, EMAIL_RULES, EMAIL_TEMPLATES,
  KNOWLEDGE, PAYMENT_PROVIDERS, PERMISSIONS, PLANS, PLAN_PRICES, PORTAL_URL_TEMPLATES, PROGRAMS, ROLES, ROLE_PERMISSIONS,
  SCHOLARSHIPS, SETTINGS, TRACKS, UNIVERSITIES, USERS,
} from "./seed-data/data";

const normalise = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export async function seed(db: PrismaClient) {
  // RBAC
  const perm = new Map<string, string>();
  for (const key of PERMISSIONS) {
    const p = await db.permission.upsert({ where: { key }, update: {}, create: { key } });
    perm.set(key, p.id);
  }
  const role = new Map<string, string>();
  for (const key of ROLES) {
    const r = await db.role.upsert({ where: { key }, update: {}, create: { key, name: key.replace(/_/g, " "), isSystem: true } });
    role.set(key, r.id);
    for (const pk of ROLE_PERMISSIONS[key]) {
      const permissionId = perm.get(pk)!;
      await db.rolePermission.upsert({ where: { roleId_permissionId: { roleId: r.id, permissionId } }, update: {}, create: { roleId: r.id, permissionId } });
    }
  }
  for (const u of USERS) {
    const user = await db.user.upsert({ where: { email: u.email }, update: {}, create: { email: u.email, name: u.name, emailVerifiedAt: new Date() } });
    for (const r of u.roles) {
      const roleId = role.get(r)!;
      await db.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId } }, update: {}, create: { userId: user.id, roleId } });
    }
  }

  // Reference data
  for (const c of COUNTRIES) await db.country.upsert({ where: { code: c.code }, update: {}, create: c });
  const city = new Map<string, string>();
  for (const c of CITIES) city.set(c.slug, (await db.city.upsert({ where: { slug: c.slug }, update: {}, create: c })).id);
  for (const d of DOCUMENT_TYPES) await db.documentType.upsert({ where: { slug: d.slug }, update: {}, create: d });
  const docType = new Map((await db.documentType.findMany()).map((d) => [d.slug, d.id]));

  const period = new Map<string, string>();
  for (const p of ADMISSION_PERIODS) {
    const row = await db.admissionPeriod.upsert({
      where: { system_portalPeriodId: { system: "universityadmissions", portalPeriodId: p.portalPeriodId } },
      update: {},
      create: { ...p, opensAt: new Date(p.opensAt), closesAt: new Date(p.closesAt) },
    });
    period.set(p.portalCode, row.id);
  }
  for (const t of PORTAL_URL_TEMPLATES) {
    await db.portalUrlTemplate.upsert({ where: { system_kind_version: { system: "universityadmissions", kind: t.kind, version: 1 } }, update: {}, create: { ...t, version: 1 } });
  }

  // Catalogue
  const uni = new Map<string, string>();
  for (const u of UNIVERSITIES) {
    const row = await db.university.upsert({
      where: { slug: u.slug }, update: {},
      create: { slug: u.slug, name: u.name, universityCode: u.universityCode, countryCode: "SE", cityId: city.get(u.city), ranking: u.ranking, partnership: u.partnership },
    });
    uni.set(u.slug, row.id);
  }
  const edition = new Map<string, string>();
  for (const p of PROGRAMS) {
    const program = await db.program.upsert({
      where: { slug: p.slug }, update: {},
      create: { slug: p.slug, universityId: uni.get(p.university)!, name: p.name, normalisedName: normalise(p.name), fields: p.fields, credits: p.credits, durationMonths: p.durationMonths, keywords: p.fields },
    });
    const ed = await db.programEdition.upsert({
      where: { programId_academicYear_intakeTerm: { programId: program.id, academicYear: 2027, intakeTerm: "autumn" } },
      update: {},
      create: {
        programId: program.id, admissionPeriodId: period.get("HT_2027"), programCode: p.code, academicYear: 2027, intakeTerm: "autumn",
        status: "open", reviewStatus: "published", publishedAt: new Date(),
        applicationDeadline: new Date(p.deadline), deadlineTz: "Europe/Stockholm",
        tuitionCurrency: "SEK", tuitionTotal: p.tuitionTotal, tuitionFirstInstalment: p.tuitionFirstInstalment, siEligible: p.siEligible,
        requirements: { degree: { level: "bachelor", fields: p.fields }, language: [{ test: "ielts", min: 6.5 }], synthetic: true },
        portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "30", programCode: p.code },
      },
    });
    edition.set(p.slug, ed.id);
    await db.programCodeHistory.upsert({ where: { code_admissionPeriodId: { code: p.code, admissionPeriodId: period.get("HT_2027")! } }, update: {}, create: { programId: program.id, code: p.code, admissionPeriodId: period.get("HT_2027"), editionId: ed.id } });
    for (const d of p.documents) {
      await db.programDocumentRequirement.upsert({
        where: { editionId_documentTypeId: { editionId: ed.id, documentTypeId: docType.get(d.type)! } }, update: {},
        create: { editionId: ed.id, documentTypeId: docType.get(d.type)!, required: d.required, wordLimit: d.wordLimit },
      });
    }
  }
  for (const s of SCHOLARSHIPS) {
    const sch = await db.scholarship.upsert({ where: { slug: s.slug }, update: {}, create: { slug: s.slug, name: s.name, funder: s.funder, scope: s.scope } });
    const se = await db.scholarshipEdition.upsert({
      where: { scholarshipId_cycleYear: { scholarshipId: sch.id, cycleYear: s.cycleYear } }, update: {},
      create: { scholarshipId: sch.id, cycleYear: s.cycleYear, reviewStatus: "published", status: "open", applicationDeadline: new Date(s.deadline), siEligible: s.scope === "list" },
    });
    await db.scholarshipRequirement.upsert({ where: { scholarshipEditionId: se.id }, update: {}, create: { scholarshipEditionId: se.id, applicationMode: s.applicationMode, unknownFields: ["essayPrompts"] } });
    if (s.scope === "list") {
      for (const p of PROGRAMS.filter((x) => x.siEligible)) {
        await db.scholarshipProgramLink.upsert({
          where: { scholarshipEditionId_programEditionId: { scholarshipEditionId: se.id, programEditionId: edition.get(p.slug)! } }, update: {},
          create: { scholarshipEditionId: se.id, programEditionId: edition.get(p.slug)!, source: "manual" },
        });
      }
    }
  }

  // Tracks and phases (step templates are authored by WS-F content and the admin builder)
  for (const t of TRACKS) {
    const track = await db.track.upsert({ where: { key: t.key }, update: {}, create: { key: t.key, name: t.name, icon: t.icon, sortOrder: t.sortOrder, entitlementKey: t.entitlementKey } });
    for (const [i, key] of t.phases.entries()) {
      await db.phase.upsert({ where: { trackId_key: { trackId: track.id, key } }, update: {}, create: { trackId: track.id, key, name: key.replace(/_/g, " "), sortOrder: i } });
    }
  }

  // Billing config (data, not code)
  const plan = new Map<string, string>();
  for (const p of PLANS) plan.set(p.key, (await db.plan.upsert({ where: { key: p.key }, update: {}, create: p })).id);
  if ((await db.planPrice.count()) === 0) {
    await db.planPrice.createMany({ data: PLAN_PRICES.map((p) => ({ planId: plan.get(p.plan)!, interval: p.interval, currency: p.currency, amountMinor: p.amountMinor })) });
  }
  for (const provider of PAYMENT_PROVIDERS) {
    await db.paymentProviderConfig.upsert({ where: { provider_mode: { provider, mode: "test" } }, update: {}, create: { provider, mode: "test", enabled: false } });
  }

  // Notifications
  for (const r of EMAIL_RULES) await db.emailRule.upsert({ where: { key: r.key }, update: {}, create: r });
  for (const t of EMAIL_TEMPLATES) await db.emailTemplate.upsert({ where: { key_locale: { key: t.key, locale: "en" } }, update: {}, create: { ...t, locale: "en" } });

  // AI registry (placeholder model ids; real ones are entered in the AI console)
  const prov = new Map<string, string>();
  for (const p of AI_PROVIDERS) prov.set(p.key, (await db.aiProvider.upsert({ where: { key: p.key }, update: {}, create: p })).id);
  const model = new Map<string, string>();
  for (const m of AI_MODELS) {
    const row = await db.aiModel.upsert({
      where: { providerId_modelId: { providerId: prov.get(m.provider)!, modelId: m.modelId } }, update: {},
      create: { providerId: prov.get(m.provider)!, modelId: m.modelId, displayName: m.displayName, inputPriceMicros: m.inputPriceMicros, outputPriceMicros: m.outputPriceMicros },
    });
    model.set(m.modelId, row.id);
  }
  for (const r of AI_ROUTES) {
    const route = await db.aiRoute.upsert({ where: { taskKey: r.taskKey }, update: {}, create: { taskKey: r.taskKey } });
    if (!route.activeVersionId) {
      const v = await db.aiRouteVersion.create({ data: { routeId: route.id, version: 1, status: "active", primaryModelId: model.get(r.model)!, fallbackModelIds: [], activatedAt: new Date() } });
      await db.aiRoute.update({ where: { id: route.id }, data: { activeVersionId: v.id } });
    }
  }

  // Knowledge and settings
  for (const k of KNOWLEDGE) {
    await db.knowledgeEntry.upsert({ where: { slug: k.slug }, update: {}, create: { slug: k.slug, title: k.title, body: k.body, tags: [...k.tags], sourceUrl: k.sourceUrl, appliesTo: [...k.appliesTo], status: "published", lastVerifiedAt: new Date() } });
  }
  for (const s of SETTINGS) await db.setting.upsert({ where: { key: s.key }, update: {}, create: { key: s.key, value: s.value } });
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }, { schema: "uniplanr" }) });
  try {
    const started = Date.now();
    await seed(db);
    console.log(`seed ok in ${Date.now() - started} ms`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.endsWith("seed.ts")) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
