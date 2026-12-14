FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/media-worker/package.json apps/media-worker/

RUN pnpm install --filter @neira/media-worker... --no-frozen-lockfile

COPY packages/contracts packages/contracts
COPY packages/common packages/common
COPY apps/media-worker apps/media-worker

RUN pnpm --filter @neira/contracts build \
  && pnpm --filter @neira/common build \
  && pnpm --filter @neira/media-worker build

FROM node:22-alpine AS runner
RUN apk add --no-cache ffmpeg
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/contracts ./packages/contracts
COPY --from=builder /app/packages/common ./packages/common
COPY --from=builder /app/apps/media-worker/package.json ./apps/media-worker/
COPY --from=builder /app/apps/media-worker/node_modules ./apps/media-worker/node_modules
COPY --from=builder /app/apps/media-worker/dist ./apps/media-worker/dist

CMD ["node", "apps/media-worker/dist/main.js"]
