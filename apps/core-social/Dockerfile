FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/core-social/package.json apps/core-social/

RUN pnpm install --filter @neira/core-social... --frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/core-social apps/core-social

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/core-social build \
  && pnpm prune --prod

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/contracts ./packages/contracts
COPY --from=builder --chown=node:node /app/packages/common ./packages/common
COPY --from=builder --chown=node:node /app/apps/core-social/package.json ./apps/core-social/
COPY --from=builder --chown=node:node /app/apps/core-social/node_modules ./apps/core-social/node_modules
COPY --from=builder --chown=node:node /app/apps/core-social/drizzle ./apps/core-social/drizzle
COPY --from=builder --chown=node:node /app/apps/core-social/dist ./apps/core-social/dist

RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health/live >/dev/null 2>&1 || exit 1
CMD ["node", "apps/core-social/dist/main.js"]
