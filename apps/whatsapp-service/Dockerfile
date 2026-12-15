FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/whatsapp-service/package.json apps/whatsapp-service/

RUN pnpm install --filter @neira/whatsapp-service... --frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/whatsapp-service apps/whatsapp-service

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/whatsapp-service build \
  && pnpm prune --prod

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV WA_SESSIONS_DIR=/data/wa-sessions

RUN mkdir -p /data/wa-sessions /app/logs && chown -R node:node /data/wa-sessions /app/logs

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/contracts ./packages/contracts
COPY --from=builder --chown=node:node /app/packages/common ./packages/common
COPY --from=builder --chown=node:node /app/apps/whatsapp-service/package.json ./apps/whatsapp-service/
COPY --from=builder --chown=node:node /app/apps/whatsapp-service/node_modules ./apps/whatsapp-service/node_modules
COPY --from=builder --chown=node:node /app/apps/whatsapp-service/dist ./apps/whatsapp-service/dist

USER node
EXPOSE 3003
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3003/health/live >/dev/null 2>&1 || exit 1
CMD ["node", "apps/whatsapp-service/dist/main.js"]
