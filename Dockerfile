# syntax=docker/dockerfile:1.7
#
# Root Dockerfile for Scalix Build (builds the Next.js app in ./website).
# Mirrors website/Dockerfile with repo-root build context.

ARG NODE_VERSION=22.14.0
ARG SITE_ENV=production
ARG LEADS_DRIVER=nova

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY website/package.json website/package-lock.json* ./
RUN npm ci

FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

ARG SITE_ENV
ARG LEADS_DRIVER
ENV SITE_ENV=${SITE_ENV}
ENV LEADS_DRIVER=${LEADS_DRIVER}

COPY --from=deps /app/node_modules ./node_modules
COPY website/ .

RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

ARG SITE_ENV
ARG LEADS_DRIVER
ENV SITE_ENV=${SITE_ENV}
ENV LEADS_DRIVER=${LEADS_DRIVER}

RUN groupadd --system --gid 1001 nodejs \
 && useradd  --system --uid 1001 --gid nodejs nextjs

COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public

RUN install -d -o nextjs -g nodejs /app/data

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
