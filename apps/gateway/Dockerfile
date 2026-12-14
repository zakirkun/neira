FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/gateway/package.json apps/gateway/

RUN pnpm install --filter @neira/gateway... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/gateway apps/gateway

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/gateway build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/common ./packages/common
COPY --from=builder /app/apps/gateway/package.json ./apps/gateway/
COPY --from=builder /app/apps/gateway/node_modules ./apps/gateway/node_modules
COPY --from=builder /app/apps/gateway/dist ./apps/gateway/dist

EXPOSE 3000
CMD ["node", "apps/gateway/dist/main.js"]
