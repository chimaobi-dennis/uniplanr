# WS-C Design system and app shell

**Mission:** a fast, accessible, mobile-first UI kit and the layouts every other agent builds on.

**Owns:** `src/components/**`, `src/app/(marketing)/**`, `src/app/layout.tsx`, `src/app/globals.css`, design tokens, Storybook (or equivalent) if adopted.

**Provides:** primitives (Button, Input, Select, Dialog, Tabs, Toast, Skeleton, EmptyState), layout shells (marketing, chat, student, admin), chat-specific components (MessageBubble, StreamingText, ToolCard slot, SidePanel), data components (ProgramCard, StepCard, DeadlineTimeline, ProgressRing), tokens (brand yellow/black, Outfit + DM Sans), dark/light as decided.

**Deliverables:** component library with accessible patterns (keyboard, focus, ARIA, reduced motion); responsive shells; marketing home (exists, refine) with primary CTA → `/start`; copy rules page (tone, "we never submit for you"); loading/error/empty states; i18n scaffolding (`next-intl`) with English only initially.

**Legacy parity (S10, S11):** cookie/analytics consent banner, legal/contact/partnerships pages, country dial-code picker, no unverifiable marketing claims in copy ("98% success", "guarantee").

**Targets:** E3 (LCP < 2.5 s mobile, Lighthouse a11y ≥ 95); every component has an example and a11y test; no page uses inline one-off styles that duplicate a component.

**Out of scope:** business logic and data fetching.
