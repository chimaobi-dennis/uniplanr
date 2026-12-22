#!/usr/bin/env bash
# Route smoke on the real stack, locally: PGlite + migrations + seed, production build, MODULE_ALL=real, then crawl every /admin and student route.
# Never touches Supabase. Usage: npm run smoke:routes   (about 3 minutes; needs ports 54329 and 3217 free)
set -euo pipefail
PORT=${SMOKE_PORT:-3217}; DBU=postgresql://postgres:postgres@127.0.0.1:54329/postgres
cleanup() { [ -n "${DB_PID:-}" ] && kill "$DB_PID" 2>/dev/null; [ -n "${APP_PID:-}" ] && kill "$APP_PID" 2>/dev/null; true; }
trap cleanup EXIT
npx tsx scripts/dev-db.ts > /dev/null 2>&1 & DB_PID=$!
until nc -z 127.0.0.1 54329 2>/dev/null; do sleep 1; done; sleep 8
CI=1 VERCEL=1 npx next build > /dev/null
DATABASE_URL=$DBU DATABASE_POOL_MAX=2 MODULE_ALL=real APP_ENV=staging AUTH_SECRET=smoke-secret-smoke-secret-smoke-secret-1 CRYPTO_MASTER_KEY="$(node -e "console.log(Buffer.alloc(32,7).toString('base64'))")" \
  APP_URL=http://127.0.0.1:$PORT NEXT_PUBLIC_APP_URL=http://127.0.0.1:$PORT npx next start -p "$PORT" > /dev/null 2>&1 & APP_PID=$!
until curl -s -o /dev/null "http://127.0.0.1:$PORT/login"; do sleep 1; done
BASE=http://127.0.0.1:$PORT DATABASE_URL=$DBU npx tsx scripts/smoke-routes.ts
