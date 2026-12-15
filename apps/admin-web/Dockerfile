FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/admin-web/package.json apps/admin-web/

RUN pnpm install --filter @neira/admin-web... --frozen-lockfile

COPY packages/contracts packages/contracts
COPY apps/admin-web apps/admin-web

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/admin-web build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder --chown=node:node /app/apps/admin-web/build ./build
COPY --from=builder --chown=node:node /app/apps/admin-web/package.json ./package.json

RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/login >/dev/null 2>&1 || exit 1
CMD ["node", "build/index.js"]
