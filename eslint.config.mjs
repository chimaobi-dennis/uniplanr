import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Architecture rules (REBUILD_PLAN §3, E1, E9). Enforced with core rules so there is no plugin
 * version risk; they express the same constraints as eslint-plugin-boundaries would:
 *   1. A module is imported only through its `index.ts` (`@/modules/<name>`), never its internals.
 *      Module-internal and `_shared` imports are allowed from inside the module itself.
 *   2. `src/app` and `src/components` may not import module internals either.
 *   3. `src/contracts` is a leaf: it imports nothing from modules, app or components.
 *   4. Provider SDKs (LLM, payments, email, SMS) are imported only inside the module that owns the adapter.
 *   5. No hard-coded model IDs outside `src/modules/ai`.
 */

const INTERNALS = {
  group: ["@/modules/*/*", "!@/modules/_shared/*", "@/modules/*/**", "!@/modules/_shared/**"],
  message: "Import another module only through its index.ts (e.g. '@/modules/catalog'), never its internals.",
};
const SDKS = {
  llm: { regex: "^(ai|@ai-sdk/.+|@anthropic-ai/.+|@openrouter/.+|openai(/.+)?|@google/genai|@google/generative-ai)$", message: "LLM provider SDKs are only allowed in src/modules/ai. Call ai.run(taskKey, ...) instead (E9)." },
  payments: { regex: "^(stripe|@stripe/.+|paystack.*|flutterwave.*)$", message: "Payment SDKs are only allowed in src/modules/billing." },
  messaging: { regex: "^(@getbrevo/.+|@sendinblue/.+|twilio|@vonage/.+)$", message: "Email/SMS SDKs are only allowed in src/modules/notifications." },
};

const MODEL_ID = String.raw`^(claude-(?:fable|opus|sonnet|haiku|\d)|(?:anthropic|openai|google|meta-llama|mistralai|deepseek|x-ai)\x2f[\w.:-]+|gpt-[\w.-]+|gemini-[\w.-]+|o[134]-[\w.-]+)`;
const noModelIds = [
  "error",
  { selector: `Literal[value=/${MODEL_ID}/]`, message: "Hard-coded model IDs are forbidden outside src/modules/ai. Models are data; use a task key (E9)." },
  { selector: `TemplateElement[value.raw=/${MODEL_ID}/]`, message: "Hard-coded model IDs are forbidden outside src/modules/ai. Models are data; use a task key (E9)." },
];

const restrict = (...patterns) => ["error", { patterns }];
const allSdks = [SDKS.llm, SDKS.payments, SDKS.messaging];

const MODULES = ["accounts", "catalog", "ingestion", "matching", "guides", "chat", "documents", "notifications", "billing", "knowledge", "admin", "ai"];
/** Which SDK groups a module owns. */
const OWNS = { ai: [SDKS.llm], billing: [SDKS.payments], notifications: [SDKS.messaging] };
const NO_UI = { group: ["@/app/**", "@/components/**"], message: "Modules must not import from src/app or src/components." };

/** Relative cross-module imports: from depth d inside a module, `../`*d + `<other>/<file>` reaches another module's internals. */
const relativeInternals = (depth) => {
  const up = "../".repeat(depth);
  return { group: [`${up}*/*`, `${up}*/**`, `!${up}_shared/*`, `!${up}_shared/**`], message: "Import another module only through its index.ts, never its internals." };
};

const moduleBlocks = MODULES.flatMap((m) => {
  const owned = OWNS[m] ?? [];
  const forbiddenSdks = allSdks.filter((s) => !owned.includes(s));
  return [1, 2, 3].map((depth) => ({
    files: [`src/modules/${m}/${Array(depth).fill("*").join("/")}.{ts,tsx}`, ...(depth === 3 ? [`src/modules/${m}/${Array(depth).fill("*").join("/")}/**/*.{ts,tsx}`] : [])],
    rules: {
      "no-restricted-imports": restrict(INTERNALS, relativeInternals(depth), NO_UI, ...forbiddenSdks),
      ...(m === "ai" ? { "no-restricted-syntax": "off" } : {}),
    },
  }));
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "legacy/**", "src/generated/**", "coverage/**"]),

  // Default for all src: module internals + every SDK + model IDs forbidden.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": restrict(INTERNALS, ...allSdks),
      "no-restricted-syntax": noModelIds,
    },
  },
  // Per-module blocks (own SDKs allowed, relative cross-module internals forbidden, no UI imports).
  ...moduleBlocks,
  // Crypto helpers may use payment/crypto libs.
  { files: ["src/lib/crypto/**"], rules: { "no-restricted-imports": restrict(INTERNALS, SDKS.llm, SDKS.messaging) } },
  // Contracts are a leaf.
  {
    files: ["src/contracts/**"],
    rules: {
      "no-restricted-imports": restrict(
        { group: ["@/modules/**", "@/app/**", "@/components/**", "@/lib/**", "../modules/**", "../app/**", "../components/**"], message: "src/contracts is a leaf: it may import only zod and itself." },
        ...allSdks,
      ),
    },
  },
  // Tests and evals may mention model strings in test data.
  { files: ["**/*.test.ts", "**/*.test.tsx", "tests/**", "evals/**"], rules: { "no-restricted-syntax": "off" } },
]);

export default eslintConfig;
