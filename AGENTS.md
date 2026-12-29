# hr-chatbot

RAG-based internal HR chatbot for company HR/내규 documents (Next.js app). Built for
**air-gapped / closed-network (폐쇄망) deployment** — this is the primary design
constraint, not an afterthought. See DEPLOYMENT CONSTRAINT below before suggesting
anything that assumes internet access at runtime.

## Tech stack

Next.js 14 (App Router, `src/app`), React 18, PostgreSQL (`pg`) with optional `pgvector`
extension, `multer` (upload), `pdf-parse` + `mammoth` (doc text extraction), `axios`,
plain JS (no TypeScript — `jsconfig.json`, not `tsconfig.json`). PM2 for process
management (`ecosystem.config.cjs`), deployed behind nginx.

## DEPLOYMENT CONSTRAINT: closed network

The deployed runtime is assumed to have **no outbound internet access**. This is
selectable via `AI_MODE` (`src/lib/ai.js` factory → `src/lib/adapters/*.js`):

| `AI_MODE`  | Internet required? | Notes |
|---|---|---|
| `search` (default, recommended) | No | PostgreSQL full-text search (`ts_rank_cd`/tsquery) only, no LLM, no embeddings (`embed()` returns `null`). This is the mode intended for actual 폐쇄망 deployment. |
| `ollama` | No (local LLM) | Calls `OLLAMA_BASE_URL` (default `http://localhost:11434`) — must be a server reachable inside the closed network, not the public internet. |
| `claude` | **Yes** | Calls the Claude API — only valid when the deployment target does have internet. |
| `openai` | **Yes** | Calls the OpenAI API — same caveat. |

Do not assume `claude`/`openai` adapters are reachable or wire new features to them by
default — the `.env.example` header literally warns `AI_MODE=search` is "완전 폐쇄망,
권장" (fully closed-network, recommended). Fonts are also vendored locally
(`public/fonts/*.woff2` via `scripts/download-assets.mjs`, run once with internet) rather
than pulled from Google Fonts at request time, for the same reason.

## Commands

```bash
npm install
npm run dev              # next dev
npm run build             # next build
npm run start              # next start -p 3000
npm run setup-db           # node scripts/setup-db.mjs — creates tables, tries pgvector
npm run download-assets    # node scripts/download-assets.mjs — fetch fonts (needs internet, run once before an offline deploy)
npm run package-offline    # node scripts/package-offline.mjs — bundle .next+public+src+scripts for copying into a closed network
npm run lint
```

`scripts/deploy.sh --init-db` (see `DEPLOY-CAFE24.md`) wraps install+build+setup-db+PM2
start for the reference Cafe24 Ubuntu deployment.

## Key files / dirs

- `src/lib/ai.js` — adapter factory keyed on `AI_MODE`.
- `src/lib/adapters/{search,ollama,claude,openai}.js` — one adapter per mode; each
  exports `searchChunks`, `generateAnswer`, `embed`.
- `src/lib/ingest.js` — upload → chunk (600 chars, 100 overlap, sentence-boundary aware)
  → embed → store pipeline; extracts text from PDF/DOCX/TXT.
- `src/lib/db.js` — pg `Pool` singleton, reads `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/
  `DB_PASSWORD`.
- `src/lib/rateLimit.js`, `src/lib/limits.js` — per-IP hourly limit
  (`CHAT_RATE_LIMIT_PER_IP`, only effective behind a trusted reverse proxy setting
  `X-Forwarded-For`) and a server-wide daily cap (`CHAT_DAILY_LIMIT`) that protects API
  cost (claude/openai modes) or internal GPU load (ollama mode) and can't be bypassed by
  IP spoofing.
- `src/lib/adminAuth.js` — admin auth; note `ADMIN_PASSWORD` has no default — if unset,
  admin login/doc upload/delete/stats are all disabled outright (no fallback password).
- `src/app/api/*/route.js` — chat (+ resume/SSE), admin, auth, docs, feedback, stats
  endpoints.
- `scripts/nginx-hr-chatbot.conf` — reference nginx reverse-proxy config (port 3001
  internal → 80/443).
- `data/rate-limit-state.json` — persisted rate-limit counters (gitignored data, not
  source).

## Gotchas

- `AI_MODE=search` requires no `pgvector`; the other modes need it for embedding
  storage/similarity search — `setup-db.mjs` tries to install the extension and warns if
  it's unavailable.
- `CHAT_PASSWORD` empty means the public chat endpoint has no password gate; pair with
  `NEXT_PUBLIC_CHAT_PW_REQUIRED=true` only when `CHAT_PASSWORD` is actually set.
- This is JS, not TS — `jsconfig.json` provides path/editor config only, no type
  checking.
