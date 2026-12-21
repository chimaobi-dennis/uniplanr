import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fail on serious/critical axe violations (WCAG 2.1 A/AA). Pass `exclude` selectors for known third-party widgets. */
export async function expectNoA11yViolations(page: Page, opts: { exclude?: string[]; impacts?: string[] } = {}) {
  let b = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  for (const s of opts.exclude ?? []) b = b.exclude(s);
  const { violations } = await b.analyze();
  const bad = violations.filter((v) => (opts.impacts ?? ["serious", "critical"]).includes(v.impact ?? ""));
  expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s) e.g. ${v.nodes[0]?.target.join(" ")}`), "axe violations").toEqual([]);
}
