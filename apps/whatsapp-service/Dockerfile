FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/whatsapp-service/package.json apps/whatsapp-service/

RUN pnpm install --filter @neira/whatsapp-service... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/whatsapp-service apps/whatsapp-service

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/whatsapp-service build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV WA_SESSIONS_DIR=/data/wa-sessions

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/common ./packages/common
COPY --from=builder /app/apps/whatsapp-service/package.json ./apps/whatsapp-service/
COPY --from=builder /app/apps/whatsapp-service/node_modules ./apps/whatsapp-service/node_modules
COPY --from=builder /app/apps/whatsapp-service/dist ./apps/whatsapp-service/dist

EXPOSE 3003
CMD ["node", "apps/whatsapp-service/dist/main.js"]
