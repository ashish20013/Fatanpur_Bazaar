# syntax=docker/dockerfile:1.7
# Fatanpur Bazaar API (NestJS) — production image.
# Build context: repo root.  docker build -f infra/docker/api.Dockerfile .
# Same image runs 3 roles: api (default CMD), migrate (deploy step), worker (cron loop).

# Node 26 LTS. bookworm hi (trixie nahi): mariadb-client 10.11 server ke version se mel khata hai (mysqldump).
ARG NODE_IMAGE=node:26-bookworm-slim

# ── 1. build: full deps + tsc ───────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages packages
COPY scripts scripts
COPY apps/api apps/api
RUN npm run check:no-spread && npm run build:api

# ── 2. prod-deps: sirf runtime packages (no .npmrc → include=dev lagu nahi hota) ──
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --workspace=apps/api --no-audit --no-fund \
 && rm -rf apps/web packages/config \
 && mkdir -p apps/api/node_modules

# ── 3. runtime ──────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runtime
# tzdata: Date() ko Asia/Kolkata chahiye (env.ts TZ literal check karta hai)
# mariadb-client: app ka apna `backup:db` cron task mysqldump chalata hai (10.11 = server jaisa)
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends tzdata mariadb-client \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    HOST=0.0.0.0 \
    PORT=3000 \
    NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# Jo package root par hoist nahi ho paata (jaise web ke next ko sharp ka purana version chahiye, to API
# ka sharp apps/api/node_modules me rehta hai) wo yahan se aata hai. Ye na ho to image me sharp hi nahi.
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/package.json ./package.json
COPY --from=build /repo/packages/shared-types/package.json ./packages/shared-types/package.json
COPY --from=build /repo/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
COPY --from=build /repo/apps/api/dist ./apps/api/dist
# Storage volume yahan mount hota hai; code read-only rehta hai (root ka), process `node` user.
RUN mkdir -p /app/storage && chown node:node /app/storage
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
