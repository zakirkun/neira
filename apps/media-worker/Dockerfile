FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/media-worker/package.json apps/media-worker/

RUN pnpm install --filter @neira/media-worker... --frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/media-worker apps/media-worker

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/media-worker build \
  && pnpm prune --prod

FROM node:22-alpine AS runner
RUN apk add --no-cache ffmpeg \
  && mkdir -p /tmp/neira-media-scratch \
  && chown -R node:node /tmp/neira-media-scratch
WORKDIR /app
ENV NODE_ENV=production
ENV MEDIA_SCRATCH_DIR=/tmp/neira-media-scratch

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/contracts ./packages/contracts
COPY --from=builder --chown=node:node /app/packages/common ./packages/common
COPY --from=builder --chown=node:node /app/apps/media-worker/package.json ./apps/media-worker/
COPY --from=builder --chown=node:node /app/apps/media-worker/node_modules ./apps/media-worker/node_modules
COPY --from=builder --chown=node:node /app/apps/media-worker/dist ./apps/media-worker/dist

RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD pgrep -f "apps/media-worker/dist/main.js" >/dev/null 2>&1 || exit 1
CMD ["node", "apps/media-worker/dist/main.js"]
