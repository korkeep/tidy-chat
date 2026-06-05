<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# tidy-chat Agent Rules

## Operational Commands

- Package manager: `pnpm` only (`packageManager: pnpm@12.23.0`). Never run `npm`, `yarn`, or `bun`; never create `package-lock.json` or `yarn.lock`.
- Dev server: `pnpm dev` (Turbopack, http://localhost:3000)
- Production build: `pnpm build`
- Lint: `pnpm lint`
- Add dependency: `pnpm add <pkg>` / `pnpm add -D <pkg>`
- Add shadcn component: `pnpm dlx shadcn@latest add <name>`
- No test runner is configured yet. Verify changes with `pnpm lint` and `pnpm build` before reporting work as done.

## Golden Rules

### Immutable

- Do not edit or remove the `nextjs-agent-rules` block above; `next dev` regenerates it.
- Never hardcode secrets or API keys. Use `.env.local` (git-ignored) and access server-only values only from server code.
- Do not hand-edit `pnpm-lock.yaml`.

### Do's

- Read the matching guide in `node_modules/next/dist/docs/` before using any Next.js API; this project runs Next.js 16 with `cacheComponents` and `partialPrefetching` enabled in `next.config.ts`.
- Default to Server Components. Add `"use client"` only to the smallest component that needs state, effects, or browser APIs.
- Use `@/` imports (`@/components`, `@/lib`, `@/hooks`) instead of deep relative paths.
- Build UI from shadcn components in `components/ui` before writing custom primitives.
- Style with Tailwind CSS v4 utilities and the theme tokens in `app/globals.css` (`bg-background`, `text-foreground`, `bg-primary`, etc.).
- Merge class names with `cn` from `@/lib/utils`.

### Don'ts

- Do not add a `tailwind.config.*` file; Tailwind v4 is configured in CSS (`app/globals.css`).
- Do not install another UI library (MUI, Chakra, Radix Themes) or a second icon set; use `lucide-react`.
- Do not hardcode hex/rgb colors when a theme token exists.
- Do not apply patterns from older Next.js versions (Pages Router, `getServerSideProps`, `next/router`).

## Project Context

- Goal: a chat web application (`tidy-chat`). Routes so far: `/` (chat UI), `/api/chat` (Gemini streaming), `/inspector` (MCP Inspector UI in `components/inspector`), `/api/mcp/*` (MCP client API in `lib/mcp`), and `/api/data/*` (Supabase-backed storage). Chat history, the active conversation, and MCP server configs (with each server's `chat_enabled` flag) live in Supabase Postgres.
- MCP Inspector: `lib/mcp/session-manager.ts` holds live `@modelcontextprotocol/client` (v2) sessions on the server (STDIO child processes, Streamable HTTP). The browser talks to it through `POST /api/mcp/{connect,call,respond,disconnect}` and the SSE stream `GET /api/mcp/events`, which carries logs, progress, list changes and server→client requests (elicitation, sampling). Protocol era is negotiated per server (`auto` probes 2026-07-28 `server/discover`, falls back to 2025 `initialize`). OAuth for HTTP servers is intentionally out of scope (toy project); use a manual `Authorization` header instead.
- Data (Supabase): server-only access. `lib/supabase/server.ts` creates the client with `SUPABASE_SECRET_KEY` (bypasses RLS); only Route Handlers under `app/api/data/*` (via `lib/db/*`, guarded by `lib/db/http.ts`) may use it, and the browser calls them through `lib/data-api.ts`. RLS is on with no policies, so the publishable key can read nothing. There is no login: everyone who can reach the app shares the data; MCP server configs are only served while the MCP API is enabled. Schema changes go in `supabase/migrations/*.sql`, applied with the Supabase MCP (`.mcp.json`) `apply_migration`; regenerate `lib/supabase/database.types.ts` afterwards. `hooks/use-conversations.ts` keeps local state and syncs diffs in the background (a streaming reply is saved when it ends). `lib/local-import.ts` moves pre-Supabase localStorage data over once and then deletes those keys. Images / audio that MCP tools return go to the private Storage bucket `chat-assets` as `<conversation_id>/<uuid>.<ext>` (`lib/db/assets.ts`, uploaded by `lib/mcp/chat-tools.ts`, so `POST /api/chat` takes a `conversationId`); messages keep only a `src` under `/api/data/assets/`, which `components/inspector/content-view.tsx` trusts, and deleting a conversation removes its files.
- Chat + MCP tools: the chat page holds its own MCP sessions (`hooks/use-chat-mcp.ts`; servers and the enabled flag come from `/api/data/mcp-servers`) and sends their `{ sessionId, serverName }` with each `POST /api/chat`. The route runs the Gemini function-calling loop server-side (`lib/mcp/chat-tools.ts`: tool names are `<server>__<tool>`, max 8 tool rounds) and streams NDJSON `ChatStreamEvent`s (`lib/chat.ts`: `text`, `tool_call`, `tool_result`, `error`); tool calls render as `components/chat/tool-call-card.tsx`. Only message text is replayed as history, not earlier tool calls. To test the loop without Gemini quota, point `GOOGLE_GEMINI_BASE_URL` at a local mock of `streamGenerateContent?alt=sse`.
- Security: `/api/mcp/*` spawns arbitrary commands, so it only runs when `NODE_ENV !== "production"` or `MCP_INSPECTOR_ENABLED=true`, and rejects cross-origin / non-JSON requests (`lib/mcp/api-guard.ts`). `/api/chat` applies the same guard (`checkMcpAccess`) whenever a request carries MCP sessions. Never enable it on a public deployment. The `prod-inspector` launch config (port 3101) sets the flag for local testing.
- Stack: Next.js 16 (App Router), React 19, TypeScript 5, Supabase (Postgres, `@supabase/supabase-js`), Tailwind CSS 4, shadcn/ui (`base-nova` style, Base UI primitives), lucide-react, ESLint 9.

## Standards & References

- Language: TypeScript only (`.ts` / `.tsx`). Avoid `any`; type route props with the generated `PageProps<"/route">` / `LayoutProps<"/route">` helpers.
- Naming: route files follow App Router conventions (`page.tsx`, `layout.tsx`, `loading.tsx`, `error.tsx`); component files use kebab-case (`chat-input.tsx`), exported components use PascalCase.
- shadcn configuration: `components.json`. UI component rules: `components/ui/AGENTS.md`.
- Git: branch from `master` as `feat/<topic>`, `fix/<topic>`, `chore/<topic>`. Commit messages use Conventional Commits: `<type>(<scope>): <summary>` (types: feat, fix, refactor, style, docs, chore, test).
- Maintenance Policy: when these rules and the code diverge (new tooling, changed commands, new top-level modules), propose an update to the relevant `AGENTS.md` in the same change.
