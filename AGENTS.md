<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Workspace UI & Form Conventions

- **Icons**: Always use icons from the installed icon library (`@hugeicons/react` with `@hugeicons/core-free-icons`, or wrappers exported from `apps/web/components/icons.tsx` backed by Hugeicons). Do not write hand-coded inline `<svg>` elements for UI icons. Never use literal text symbols (such as "+", "×", "✓", "→", "←", or "↗") as icons inside buttons or actions — always render an icon component from Hugeicons.
- **Buttons**: Always use shadcn `Button` (`@workspace/ui/components/button`) with `size="lg"` (or `size="icon-lg"` for square icon-only buttons).
- **Forms & Dialogs**: Place creation/editing forms inside shadcn `Dialog` components and validate them with `react-hook-form`, `zod` (`@hookform/resolvers/zod`), and shadcn `Field`/`Label` primitives.
