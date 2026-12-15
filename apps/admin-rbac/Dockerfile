FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/admin-rbac/package.json apps/admin-rbac/

RUN pnpm install --filter @neira/admin-rbac... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/admin-rbac apps/admin-rbac

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/admin-rbac build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/common ./packages/common
COPY --from=builder /app/apps/admin-rbac/package.json ./apps/admin-rbac/
COPY --from=builder /app/apps/admin-rbac/node_modules ./apps/admin-rbac/node_modules
COPY --from=builder /app/apps/admin-rbac/drizzle ./apps/admin-rbac/drizzle
COPY --from=builder /app/apps/admin-rbac/dist ./apps/admin-rbac/dist

EXPOSE 3002
CMD ["node", "apps/admin-rbac/dist/main.js"]
