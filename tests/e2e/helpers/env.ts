/**
 * Admin screens are served under /admin/* (target layout; src/proxy.ts already guards "/admin").
 * Until WS-J1 moves them (see docs/QA.md "Open defects"), a local run can use E2E_ADMIN_PREFIX="" to hit the current root paths.
 */
export const ADMIN_PREFIX = process.env.E2E_ADMIN_PREFIX ?? "/admin";
export const adminUrl = (screen: string) => `${ADMIN_PREFIX}${screen.startsWith("/") ? screen : `/${screen}`}`;

/** Seed data of the catalogue fake (src/modules/catalog/fixtures.ts). */
export const PROGRAMME = { slug: "data-science-msc", name: "Data Science (MSc)", editionId: "ed_ds_ht2027", university: "Nordtest University" };

export const uniqueEmail = (tag: string) => `${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.test`;
export const STRONG_PASSWORD = "correct-horse-battery-9";
