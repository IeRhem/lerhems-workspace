# Workspace

Workspace is an open-source project tracker, GitHub commit verifier, and personal goal planner built for solo developers and small engineering teams. It combines project task execution backed directly by GitHub commits and pull requests with a standalone **Yearly -> Monthly -> Weekly -> Daily** personal goal hierarchy, habit streaks, weekly retrospectives, and public roadmaps.

> Also available standalone in [docs/CASE_STUDY.md](docs/CASE_STUDY.md).

## The problem

Developers already log their real work in Git commits and pull requests, yet most task trackers still force manual status updates. Meanwhile, personal long-term goals (quarterly books shipped, weekly study hours, daily habits) live in separate note apps disconnected from day-to-day execution.

Existing enterprise trackers add sprint ceremony without helping individuals plan their own time. Lightweight to-do apps lack commit evidence, team roles, and shareable roadmaps for builders shipping in public.

Workspace addresses this by splitting work into two linked surfaces under one command center:

1. **GitHub-verified projects** where repositories, commits, pull requests, issues, milestones, and tasks live together and update from real Git activity.
2. **Personal goal hierarchy and habits** that roll up daily and weekly progress independently of work repositories, sharing only a unified **Today** focus queue with project tasks.

## Product scope

### Projects, tasks, and GitHub sync

- **Repository linking and history import:** Users connect GitHub repositories via OAuth or GitHub App installations. Historical commits can be imported into pre-completed milestones (from merge commits) and completed tasks (from non-merge commits).
- **Task execution and collaboration:** Tasks carry unique project keys (such as `WS-1`), milestones, due dates, time-blocking slots (`scheduled_start`, `scheduled_end`), time estimates (`estimate_minutes`), nested subtasks (`parent_task_id`), dependencies (`blocked_by_ids`), tags (`labels`), assignees, comments, and an append-only `TaskActivity` audit trail.
- **PRs, issues, and role-based access:** Syncs pull request state (`PullRequestEvent`) and imports open GitHub issues (`external_issue_number`) while letting owners invite collaborators with `owner`, `editor`, or `viewer` permissions enforced at the query boundary.

### Personal goals, habits, and retrospectives

- **Four-horizon cascade:** Goals span `yearly`, `monthly`, `weekly`, and `daily` horizons. Each goal computes progress either from numeric targets (`current_value / target_value`) or recursive bottom-up rollup across child goals in [`goal_rollup.py`](apps/api/app/services/goal_rollup.py).
- **Dual planning views:** Users switch between a spatial React Flow graph ([`goals-canvas.tsx`](apps/web/components/goals-canvas.tsx)) and a structured roadmap view, editing or filtering any horizon without losing parent links.
- **Habits and weekly retrospectives:** Recurring `daily` or `weekly` habits calculate current and longest streaks from `HabitCheckin` logs. Weekly retrospectives aggregate completed tasks, commits, merged PRs, milestones, completed daily goals, and habit check-ins, using Gemini when configured or falling back to a deterministic summary.

### Daily focus, analytics, notifications, and public sharing

- **Unified Today queue and time-blocking:** Open project tasks and due daily goals appear together in [`dashboard.py`](apps/api/app/api/v1/dashboard.py) alongside the top schedule bar ([`focus-schedule-bar.tsx`](apps/web/components/focus-schedule-bar.tsx)).
- **Delivery metrics:** Dashboard KPIs calculate 7-day throughput (`tasks_completed_this_week`), stalled open tasks older than 14 days (`stalled_tasks`), and median cycle time in hours (`median_cycle_time_hours` from `started_at` to `completed_at`).
- **Notifications and command palette:** Users receive in-app notifications (including an internal overdue-task generator gated by user notification preferences) and can search tasks, projects, commits, and goals from the live Command Palette (`Cmd+K` via `GET /api/v1/search`).
- **Build-in-public roadmaps:** Projects and personal goals marked `is_public=True` render at `/p/[slug]` with milestones, progress stats, and dynamic OpenGraph social preview images ([`opengraph-image.tsx`](apps/web/app/p/%5Bslug%5D/opengraph-image.tsx)).

## System architecture

Workspace uses a pnpm + Turborepo monorepo separating frontend rendering, API business logic, shared UI primitives, and generated API contracts.

```text
apps/
  web/          Next.js 16 (App Router), React 19, Tailwind CSS v4, TanStack Query, React Hook Form, Zod, Hugeicons, React Flow
  api/          Python 3.12, FastAPI, SQLAlchemy 2.0 (async), Alembic (7 migrations), google-genai (gemini-2.5-flash)
packages/
  ui/           Shared shadcn UI components and design tokens
  api-client/   OpenAPI JSON + generated TypeScript types (openapi-typescript)
```

```mermaid
flowchart LR
  Browser["Browser (Next.js UI + React Flow)"] --> Web["apps/web (Next.js App Router, /api/* rewrites)"]
  Web -->|"HttpOnly Session Cookie"| API["apps/api (FastAPI REST API)"]
  API --> DB["Neon PostgreSQL / Local SQLite"]
  API --> GitHub["GitHub REST API & Webhooks"]
  API --> Gemini["Gemini Flash (gemini-2.5-flash)"]
  API -.->|"Optional in prod"| Upstash["Upstash Redis (Rate Limit) & QStash (Sync Jobs)"]
```

### Contract generation instead of hand-written API types

Any change to a Pydantic schema in `apps/api/app/schemas/` flows directly into `packages/api-client`:

1. `apps/api` exports `openapi.json` without booting a database server.
2. `openapi-typescript` generates `packages/api-client/src/schema.d.ts`.
3. CI runs `pnpm openapi:sync` and checks `git diff --exit-code packages/api-client` so frontend and backend contracts cannot drift silently.

## Key engineering decisions and trade-offs

### 1. Two-tier commit-to-task verification

Sending every Git commit to an LLM is slow, expensive, and noisy. [`commit_matcher.py`](apps/api/app/services/commit_matcher.py) runs a tiered pipeline per commit against open project tasks:

- **Tier 1 (deterministic rules):** Regex matching checks commit messages for explicit task keys (for example `WS-12`, confidence `1.0`, `match_type="explicit_id"`) and checks branch names (`0.95`, `match_type="pr_merge"`). When Tier 1 matches, the task moves directly to `done` (`completion_source="commit_rule"`) without spending an AI call.
- **Noise filtering:** Before calling Gemini, `is_noise_commit` skips bot authors (`[bot]`, `dependabot`, `renovate`, `github-actions`), merge commits (`merge pull request`, `merge branch`), and `[skip ci]` chore/bump commits.
- **Tier 2 (structured AI matching):** Remaining commits run through `GeminiCommitMatcher` using `gemini-2.5-flash` at `temperature=0.1` with a strict Pydantic response schema (`AICommitMatchResponse`). Matches below `0.70` confidence are ignored. Accepted matches enter `pending_review` and set the task to `needs_review` unless an explicit `auto_approve_threshold` is passed.
- **Quota control:** `consume_ai_quota` tracks daily calls per user in `ai_usage_daily` (default `100` calls/user/day), letting teams control LLM spend in multi-tenant deployments.

### 2. Zero-config local SQLite alongside Neon PostgreSQL

Requiring Docker or remote credentials before running `pytest` or booting local dev slows contributors down. [`database.py`](apps/api/app/core/database.py) defaults to `sqlite+aiosqlite:///./dev.db` in development while normalizing `postgres://`, `postgresql://`, and Neon pooler query strings (`sslmode`, `channel_binding`) for `asyncpg` in staging and production.

Portable column definitions use `sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")` across migrations and models so tests run fast in memory or SQLite while production stores native `JSONB` in PostgreSQL.

**A real production lesson caught during `db:push`:** SQLite ignores `VARCHAR(32)` length limits, so Alembic revisions `0004_p0_sync_jobs_and_webhook_secrets` (37 chars) and `0005_p3_prs_habits_retro_and_members` (36 chars) passed the SQLite migration suite cleanly. When applied to Neon PostgreSQL, `asyncpg` rejected the update to `alembic_version.version_num` with `StringDataRightTruncationError`. We shortened the revision IDs to `0004_sync_jobs_and_webhooks` (27 chars) and `0005_prs_habits_retro_members` (29 chars) and added [`test_alembic_revisions_fit_postgres_version_column`](apps/api/tests/test_database_url.py) to enforce a 32-character cap in `pytest`.

### 3. First-party cookies, CSRF checks, and per-repo webhooks

- **Same-origin cookie proxy:** [`next.config.ts`](apps/web/next.config.ts) rewrites `/api/:path*` to the FastAPI origin (`API_URL`) so session cookies (`workspace_session`, `HttpOnly`, `SameSite=Lax`, SHA-256 hashed in `sessions`) stay first-party without third-party cookie rejections.
- **CSRF middleware:** [`main.py`](apps/api/app/main.py) verifies `Origin` (or fallback `Referer`) against `FRONTEND_URL` on state-changing cookie-authenticated requests (`POST`, `PATCH`, `PUT`, `DELETE`), while exempting HMAC-signed webhook and worker routes (`/api/v1/webhooks`, `/api/v1/internal`).
- **Token and webhook encryption:** GitHub OAuth tokens (`users.encrypted_github_token`) and per-repo webhook secrets (`project_repos.encrypted_webhook_secret`) are encrypted at rest with Fernet ([`security.py`](apps/api/app/core/security.py)). In `production`, startup fails fast if `ENCRYPTION_KEY` is missing.
- **Serverless async fallback:** Project syncs create a `SyncJob` record and publish to Upstash QStash when configured, falling back to FastAPI background or inline execution locally. Rate limiting uses Upstash Redis REST when configured and falls back to an in-memory sliding window in local/dev runs.

### 4. Multi-tenant privacy boundaries

[`get_accessible_project`](apps/api/app/services/project_access.py) returns `404 Not Found` to non-members (preventing existence enumeration) and `403 Forbidden` when an authenticated collaborator lacks the required role (`viewer` vs `editor` vs `owner`). Public goal roadmaps filter strictly on `Goal.is_public.is_(True)` so private personal goals never leak through shared `/p/[slug]` pages.

## Data model overview

The relational schema spans 20 SQLAlchemy models across 7 sequential Alembic migrations (`0001_initial_schema` through `0007_notifications`):

| Domain | Models | Key capabilities |
| --- | --- | --- |
| Identity & auth | `User`, `Session`, `GitHubInstallation` | GitHub OAuth profiles, hashed sessions, encrypted tokens, notification preferences |
| Projects & GitHub | `Project`, `ProjectRepo`, `ProjectMember`, `ProjectMilestone`, `CommitEvent`, `PullRequestEvent`, `SyncJob` | Multi-repo linking, RBAC roles, commit/PR history, async sync tracking, encrypted per-repo webhook secrets |
| Task execution | `ProjectTask`, `TaskCommitLink`, `TaskActivity`, `TaskComment` | Keys, milestones, subtasks, `blocked_by_ids`, labels, time-blocking, commit evidence review, comments, audit trail |
| Goals & habits | `Goal`, `Habit`, `HabitCheckin`, `WeeklyRetrospective` | 4-horizon recursive tree, numeric/rollup metrics, daily/weekly streaks, AI/deterministic retrospectives |
| System & usage | `AIUsageDaily`, `Notification` | Per-user daily Gemini call caps, in-app notification feed with read timestamps |

## Verification and quality gates

All automated checks run without external API keys or Docker dependencies:

- **Backend API (`apps/api`):** `47 passed` under `uv run pytest` (SQLite async test DB covering auth/CSRF, RBAC, commit import, Tier 1/2 commit matcher mocks, goal rollup, migrations/revision lengths, webhooks, public privacy boundaries, habits, retrospectives, task comments/activity, and notifications), plus `ruff check .` linting.
- **Frontend (`apps/web`):** `9 passed` across 4 test files under Vitest + Testing Library (`schemas.test.ts`, `dates.test.ts`, `legal-pages.test.tsx`, `public-roadmap.test.tsx`), ESLint (`pnpm lint`), TypeScript (`tsc --noEmit` via `pnpm typecheck`), and production `next build` covering all 11 app routes.
- **End-to-end smoke suite:** [`smoke.spec.ts`](apps/web/e2e/smoke.spec.ts) tests the public landing workspace, interactive preview toggle, legal pages, `/projects`, `/goals`, `/settings`, and missing `/p/[slug]` handling under Playwright (requires Chromium locally).
- **CI pipeline:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) enforces three jobs on every push and pull request (`master`, `main`, `qa`): backend lint/pytest/Alembic `upgrade -> downgrade -> upgrade`, frontend lint/typecheck/test/build, and OpenAPI client drift checks.

## Current boundaries and next steps

- **Migration testing engine:** CI currently verifies the full Alembic upgrade/downgrade cycle on SQLite (`aiosqlite`). Running that CI job against a PostgreSQL service container in GitHub Actions will catch Postgres-specific DDL differences alongside the existing 32-character revision ID check.
- **Email delivery:** The `Notification` model tracks `email_sent`, and `User` stores `overdue_reminders_enabled` and `weekly_digest_enabled`, ready to connect to a transactional email provider for scheduled digests.
- **Authenticated E2E tests:** Adding seeded session fixtures to Playwright would extend E2E coverage from public routes and preview mode to live OAuth-protected workflows.

## Quick start

### 1. Install dependencies

```bash
pnpm install
cd apps/api && uv sync && cd ../..
```

### 2. Configure environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Generate production cryptographic keys for `apps/api/.env`:

```bash
# Session signing secret
python -c "import secrets; print(secrets.token_urlsafe(32))"

# Fernet token encryption key (required when ENVIRONMENT=production)
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Database options:

- **Zero-config local DB:** `apps/api/.env.example` defaults to `sqlite+aiosqlite:///./dev.db`.
- **Local PostgreSQL** (via Podman or Docker):
  ```bash
  podman compose up -d   # or: docker compose up -d
  ```
  Then set `DATABASE_URL=postgresql://workspace:workspace_dev_password@localhost:5432/workspace` in `apps/api/.env`.
- **Neon PostgreSQL:** Paste your Neon `-pooler` URL into `DATABASE_URL`. [`database.py`](apps/api/app/core/database.py) automatically normalizes `sslmode` and `channel_binding` for `asyncpg`.

Run database migrations:

```bash
pnpm db:push
# or directly inside apps/api:
# cd apps/api && uv run alembic upgrade head
```

### 3. GitHub OAuth and per-repo webhooks

1. Create a **GitHub App** or **OAuth App** with callback URL `https://<your-domain>/api/v1/auth/github/callback` (locally `http://localhost:3000/api/v1/auth/github/callback`).
2. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and optionally `GITHUB_APP_SLUG` in `apps/api/.env`.
3. For real-time push, PR, and issue webhooks on any linked repository, open a project page and click the **Webhook** icon on the repository pill to generate (and optionally auto-register) a per-repo HMAC secret.

### 4. Run development servers

```bash
pnpm dev
```

- Frontend: `http://localhost:3000`
- FastAPI Docs: `http://localhost:8000/api/docs`

### 5. Sync typed API client after backend schema changes

```bash
pnpm openapi:sync
```

### 6. Run tests and checks

```bash
pnpm test        # Backend pytest + Frontend Vitest unit/component tests
pnpm lint        # Ruff + ESLint across workspace
pnpm typecheck   # TypeScript across packages and web
pnpm build       # Compile Python modules, regenerate client, Next.js build
```

Run Playwright E2E smoke tests (`apps/web`):

```bash
pnpm --filter web exec playwright install chromium
pnpm --filter web test:e2e
```

## Deploying to Vercel and Neon

1. Create two Vercel projects connected to this repository:
   - **API (`apps/api`):** Set `VERCEL=true`, `ENVIRONMENT=production`, `DATABASE_URL` (Neon pooled URL), `SECRET_KEY`, `ENCRYPTION_KEY`, `FRONTEND_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GEMINI_API_KEY`, and optionally `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QSTASH_TOKEN`, `QSTASH_CALLBACK_BASE_URL`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, and `SENTRY_DSN`.
   - **Web (`apps/web`):** Set `API_URL` to your deployed FastAPI Vercel URL so `/api/*` rewrites stay first-party.
2. Run pre-deploy migrations against Neon before promoting traffic:
   ```bash
   cd apps/api && DATABASE_URL="<neon-url>" uv run alembic upgrade head
   ```
3. Verify `/api/health` returns `{"status":"ok","service":"workspace-api","database":"ok"}`.
