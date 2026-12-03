FROM node:24-bookworm
RUN npm install -g pnpm@11.20.0
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
COPY packages/api/package.json ./packages/api/
COPY packages/auth/package.json ./packages/auth/
COPY packages/config/package.json ./packages/config/
COPY packages/db/package.json ./packages/db/
COPY packages/env/package.json ./packages/env/
COPY packages/replay/package.json ./packages/replay/
COPY packages/ui/package.json ./packages/ui/
RUN --mount=type=cache,target=/pnpm-store pnpm install --frozen-lockfile --store-dir /pnpm-store
RUN pnpm --filter @internal-os/replay exec playwright install --with-deps chromium

COPY . .
RUN pnpm --filter worker build

WORKDIR /app/apps/worker
CMD ["pnpm", "start"]
