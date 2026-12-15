FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/admin-rbac/package.json apps/admin-rbac/

RUN pnpm install --filter @neira/admin-rbac... --frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/admin-rbac apps/admin-rbac

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/admin-rbac build \
  && pnpm prune --prod

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/contracts ./packages/contracts
COPY --from=builder --chown=node:node /app/packages/common ./packages/common
COPY --from=builder --chown=node:node /app/apps/admin-rbac/package.json ./apps/admin-rbac/
COPY --from=builder --chown=node:node /app/apps/admin-rbac/node_modules ./apps/admin-rbac/node_modules
COPY --from=builder --chown=node:node /app/apps/admin-rbac/drizzle ./apps/admin-rbac/drizzle
COPY --from=builder --chown=node:node /app/apps/admin-rbac/dist ./apps/admin-rbac/dist

RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3002/health/live >/dev/null 2>&1 || exit 1
CMD ["node", "apps/admin-rbac/dist/main.js"]
