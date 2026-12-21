import axe from "axe-core";
import { expect } from "vitest";

/** Runs axe on a rendered container and fails with a readable list of violations. */
export async function expectNoA11yViolations(container: Element) {
  const results = await axe.run(container, {
    iframes: false,
    rules: { region: { enabled: false }, "color-contrast": { enabled: false } }, // jsdom has no layout/colours
  });
  const msg = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  expect(msg).toEqual([]);
}
