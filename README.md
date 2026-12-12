# Workspace

Developer-first public project & task manager synced with GitHub commits alongside a standalone **Yearly → Monthly → Weekly → Daily** personal goal hierarchy.

## Architecture

- **`apps/web`** — Next.js App Router + Tailwind CSS v4 + `@workspace/ui` (shadcn) + TanStack Query + React Hook Form + Zod + React Flow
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

Generate production cryptographic keys for `apps/api/.env`:

```bash
# Session signing secret
python -c "import secrets; print(secrets.token_urlsafe(32))"

# Fernet token encryption key (required when ENVIRONMENT=production)
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

- **Zero-config local DB**: `apps/api/.env.example` defaults to `sqlite+aiosqlite:///./dev.db`.
- **Local PostgreSQL** (via Podman or Docker):
  ```bash
  podman compose up -d   # or: docker compose up -d
  ```
  Then set `DATABASE_URL=postgresql://workspace:workspace_dev_password@localhost:5432/workspace` in `apps/api/.env`.
- **Neon PostgreSQL**: Paste your Neon `-pooler` URL into `DATABASE_URL` — [database.py](apps/api/app/core/database.py) automatically normalizes `sslmode` / `channel_binding` for `asyncpg`.

Run database migrations:

```bash
cd apps/api && uv run alembic upgrade head
```

### 3. GitHub OAuth & Per-Repo Webhooks

1. Create a **GitHub App** or **OAuth App** with callback URL `https://<your-domain>/api/v1/auth/github/callback` (locally `http://localhost:3000/api/v1/auth/github/callback`).
2. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and optionally `GITHUB_APP_SLUG` in `apps/api/.env`.
3. For real-time push webhooks on any linked repository, open a project page and click the **Webhook** icon on the repository pill to generate (and optionally auto-register) a per-repo HMAC secret.

### 4. Run Development Servers

```bash
pnpm dev
```

- Frontend: `http://localhost:3000`
- FastAPI Docs: `http://localhost:8000/api/docs`

### 5. Sync Typed API Client After Backend Schema Changes

```bash
pnpm openapi:sync
```

### 6. Run Tests & Checks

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

## Deploying to Vercel + Neon

1. Create two Vercel projects connected to this repository:
   - **API (`apps/api`)**: Set `VERCEL=true`, `ENVIRONMENT=production`, `DATABASE_URL` (Neon pooled URL), `SECRET_KEY`, `ENCRYPTION_KEY`, `FRONTEND_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GEMINI_API_KEY`, and optionally `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QSTASH_TOKEN`, `QSTASH_CALLBACK_BASE_URL`, `QSTASH_CURRENT_SIGNING_KEY`, `SENTRY_DSN`.
   - **Web (`apps/web`)**: Set `API_URL` to your deployed FastAPI Vercel URL so `/api/*` rewrites stay first-party.
2. Run pre-deploy migrations against Neon before promoting traffic:
   ```bash
   cd apps/api && DATABASE_URL="<neon-url>" uv run alembic upgrade head
   ```
3. Verify `/api/health` returns `{"status":"ok","service":"workspace-api","database":"ok"}`.
