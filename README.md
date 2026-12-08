# Workspace

Developer-first project & task manager synced with GitHub commits alongside a standalone **Yearly → Monthly → Weekly → Daily** personal goal hierarchy.

## Architecture

- **`apps/web`** — Next.js App Router + Tailwind CSS v4 + `@workspace/ui` (shadcn) + TanStack Query
- **`apps/api`** — Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + Alembic + Gemini Flash (`google-genai`)
- **`packages/ui`** — Shared shadcn UI primitives and theme tokens
- **`packages/api-client`** — Type-safe Fetch client auto-generated from FastAPI's OpenAPI spec

## Quick Start

### 1. Install Dependencies

```bash
pnpm install
cd apps/api && uv sync && cd ../..
```

### 2. Configure Environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

- **Zero-config local DB**: `apps/api/.env.example` defaults to `sqlite+aiosqlite:///./dev.db`.
- **Local PostgreSQL** (via Podman or Docker):
  ```bash
  podman compose up -d   # or: docker compose up -d
  ```
  Then set `DATABASE_URL=postgresql://workspace:workspace_dev_password@localhost:5432/workspace` in `apps/api/.env`.
- **Neon PostgreSQL**: Paste your Neon `-pooler` URL into `DATABASE_URL` — `app/core/database.py` automatically normalizes `sslmode` / `channel_binding` for `asyncpg`.

Run database migrations:

```bash
cd apps/api && uv run alembic upgrade head
```

### 3. Run Development Servers

```bash
pnpm dev
```

- Frontend: `http://localhost:3000`
- FastAPI Docs: `http://localhost:8000/api/docs`

### 4. Sync Typed API Client After Backend Schema Changes

```bash
pnpm openapi:sync
```

### 5. Run Tests & Checks

```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

## Deploying to Vercel + Neon

1. Create two Vercel projects connected to this repository:
   - **API (`apps/api`)**: Set `VERCEL=true`, `ENVIRONMENT=production`, `DATABASE_URL` (Neon pooled URL), `SECRET_KEY`, `ENCRYPTION_KEY`, `FRONTEND_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, and `GEMINI_API_KEY`.
   - **Web (`apps/web`)**: Set `API_URL` to your deployed FastAPI Vercel URL so `/api/*` rewrites stay first-party.
2. Run `uv run alembic upgrade head` against your Neon database before opening traffic.
