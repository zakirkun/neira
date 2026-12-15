FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/core-social/package.json apps/core-social/

RUN pnpm install --filter @neira/core-social... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/core-social apps/core-social

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/core-social build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/common ./packages/common
COPY --from=builder /app/apps/core-social/package.json ./apps/core-social/
COPY --from=builder /app/apps/core-social/node_modules ./apps/core-social/node_modules
COPY --from=builder /app/apps/core-social/drizzle ./apps/core-social/drizzle
COPY --from=builder /app/apps/core-social/dist ./apps/core-social/dist

EXPOSE 3001
CMD ["node", "apps/core-social/dist/main.js"]
