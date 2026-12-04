# 0007 — Design system: palette, components and dashboards

- **Status:** Accepted — palette, neutrals, error/warning colours, Inter and packages approved by the
  owner on 2026-11-29 (Mint changed to "Fresh mint" at the owner's request).
- **Date:** 2026-11-29
- **Source:** Plan Phase 1.4 (UI design system) and Phase 1.5 (role-based dashboards); `.claude/CLAUDE.md` §5.

## Decisions

1. **Palette:** the five brand scales in [design-system.md](../architecture/design-system.md), semantic tokens
   for light and dark themes in `packages/ui/src/styles/theme.css`. Slate for text/borders; red and amber only
   for error and warning states.
2. **Accessibility gate:** an automated test checks WCAG 2.2 AA contrast for every token pairing in both
   themes; the primary-button hover uses Indigo 700 (not shadcn's 80 % opacity default, which lowers contrast).
3. **Components:** shadcn/ui 4.23 with Radix primitives (`radix-ui`), vendored into `packages/ui`.
   - shadcn 4.23 now generates a `cn` package dependency; it was **not** adopted (not approved). `cn()` is
     implemented with the approved `clsx` + `tailwind-merge`.
   - shadcn's base stylesheet (`shadcn/tailwind.css`, MIT) is **copied** into `packages/ui/src/styles/shadcn.css`
     instead of depending on the `shadcn` CLI package at runtime.
4. **Font:** Inter via `next/font/google` (downloaded at build time, served from our own origin).
5. **Forms:** React Hook Form + `@hookform/resolvers/zod` with the shared Zod schemas.
6. **Dashboards:** one configuration (`apps/web/lib/navigation.ts`) and one `AppShell`; each dashboard is
   `/<role>` plus `/<role>/[section]` prerendered with `generateStaticParams`.

## Consequences

- With Cache Components, an unknown `/<role>/<section>` renders the not-found page with `noindex` but an
  HTTP 200 status (the prerendered shell is sent first — documented Next.js 16 behaviour). These pages hold
  no data.
- The dashboard role check in the browser is a convenience; the API enforces every permission (ADR 0006).
- Updating shadcn components later means regenerating them in a scratch project and re-applying the import
  rewrite and the Dhiyora variants (badge success/info/highlight/warning/error, button highlight/hover,
  and the solid-primary selected tab added in Sprint 6 because the default was hard to see).
