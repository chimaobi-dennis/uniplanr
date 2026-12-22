# WS-C status (design system)

**Done** (branch `claude/design-system-c50c62`; merged `ws-0/foundations` for contracts)
- Primitives `src/components/ui/*`: Button/ButtonLink, Input/Textarea/Select/Checkbox/Switch (`field.tsx`), Dialog/Sheet/BottomSheet (native `<dialog>`), Tabs, Toast (`ToastProvider`, `useToast`), Skeleton, EmptyState, Badge, Tooltip, DataTable (+`toCsv`, `onExportCsv`).
- Shells `src/components/shells/*`: MarketingShell, ChatShell, StudentShell, AdminShell, AppChrome (root layout picks marketing vs bare by path prefix `APP_PREFIXES`). Student/Admin shells read `usePathname()` unless `activeHref` is passed.
- Chat `src/components/chat/*`: MessageBubble, StreamingText, ToolCard, SidePanel, SuggestedReplies, UsageMeter, Composer.
- Display: ProgramCard (optional `edition`), EditionBadge, DeadlineTimeline, ProgressRing, ConsentBanner/AnalyticsGate/useConsent, UpgradePrompt; `StepCard` in `src/components/step` renders the contract `ContentBlock` union; actions via injected `ActionRegistry` keyed by `ButtonAction.kind`.
- `/design` kitchen sink (404 in production). 28 Vitest + axe tests.
- Root layout: skip link, ToastProvider, ConsentBanner (analytics must be wrapped in `<AnalyticsGate>`).
- Checks run: typecheck, lint, test (28 pass), build all green.
- Deps added (devDeps): @testing-library/react, user-event, dom, jsdom, @vitejs/plugin-react, axe-core. `vitest.config.mts` added (root file; WS-0/WS-Q may merge).

**Next**: i18n scaffolding (next-intl), country dial-code picker, copy-rules page, Lighthouse check; color-contrast axe check needs a real browser.

**Blocked**: none.

**Asks**
- WS-0/WS-Q: `vitest.config.mts` + `src/components/test/setup.ts` are mine; adopt or replace. jest-dom skipped (peer conflict with vitest 4).
- Next.js 16.4.2 prints a security-vulnerability notice during build; root `package.json` owner (WS-0) decides on upgrade.
- Loading: skeletons in src/components/skeletons (ProgramList/Detail, StudentDashboard, PlanBoard, Chat, Documents, AdminTable/Form, StepBuilder, AuthForm); InlineLoading replaces spinners. no-spinner.test.ts guards src.
- Ask (route owners): add loading.tsx per group, e.g. (catalog) -> ProgramListSkeleton, (student) -> StudentDashboardSkeleton, (chat) -> ChatSkeleton, (admin) -> AdminTableSkeleton, (auth) -> AuthFormSkeleton. I only own /design/loading.tsx.

