FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/admin-web/package.json apps/admin-web/

RUN pnpm install --filter @neira/admin-web... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY apps/admin-web apps/admin-web

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/admin-web build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder /app/apps/admin-web/build ./build
COPY --from=builder /app/apps/admin-web/package.json ./package.json

EXPOSE 4000
CMD ["node", "build/index.js"]
