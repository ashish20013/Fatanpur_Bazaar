# syntax=docker/dockerfile:1.7
# Fatanpur Bazaar website (Next.js standalone) — production image.
# NEXT_PUBLIC_* build ke waqt bundle me jaate hain, isliye build-args hain.

# Node 26 LTS. bookworm hi (trixie nahi): mariadb-client 10.11 server ke version se mel khata hai (mysqldump).
ARG NODE_IMAGE=node:26-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_BUILD_OFFLINE=1 NODE_OPTIONS=--max-old-space-size=2048
COPY package.json package-lock.json .npmrc ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages packages
COPY apps/web apps/web
ARG NEXT_PUBLIC_SITE_URL=https://fatanpurbazaar.com
ARG NEXT_PUBLIC_API_URL=https://api.fatanpurbazaar.com
ARG NEXT_PUBLIC_SOCKET_URL=https://api.fatanpurbazaar.com
ARG NEXT_PUBLIC_SOCKET_PATH=/socket
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY=
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL} \
    NEXT_PUBLIC_SOCKET_PATH=${NEXT_PUBLIC_SOCKET_PATH} \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY=${NEXT_PUBLIC_VAPID_PUBLIC_KEY} \
    API_INTERNAL_URL=http://api:3000
RUN npm run build:types && npm run build --workspace=apps/web

FROM ${NODE_IMAGE} AS runtime
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends tzdata \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production TZ=Asia/Kolkata NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 PORT=3000 \
    NODE_OPTIONS="--max-old-space-size=384 --max-semi-space-size=16"
# P12b: bina seema ke 50 log ek saath aane par website 1.3 GB RAM tak chali jaati thi; seema ke saath 250-450 MB, speed wahi (naapa)
WORKDIR /app
# standalone monorepo shape rakhta hai: /app/apps/web/server.js + /app/node_modules
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
# ISR cache disk par likhta hai
RUN mkdir -p /app/apps/web/.next/cache && chown -R node:node /app/apps/web/.next
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
