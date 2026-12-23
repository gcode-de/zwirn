FROM docker.io/library/node:24-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@10.2.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* ./

FROM base AS web
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN pnpm build

FROM base AS deps
# The Linux CPU runtime is part of the package, the other platforms are ballast
RUN pnpm install --frozen-lockfile --prod --ignore-scripts \
 && find node_modules -path '*onnxruntime-node*/bin/napi-v6/*' -mindepth 1 \( -path '*/darwin' -o -path '*/win32' -o -path '*/linux/arm64' \) -prune -exec rm -rf {} +

FROM docker.io/library/node:24-bookworm-slim AS models
WORKDIR /app
COPY scripts/fetch-models.ts ./scripts/
RUN ZWIRN_MODELS=/models node scripts/fetch-models.ts

FROM docker.io/library/node:24-bookworm-slim
WORKDIR /app
ARG ZWIRN_REVISION=dev
ENV ORT_DISABLE_TELEMETRY=1 NODE_ENV=production ZWIRN_HOST=0.0.0.0 ZWIRN_PORT=4180 ZWIRN_DATA=/data ZWIRN_MODELS=/models ZWIRN_WEB=/app/dist ZWIRN_REVISION=$ZWIRN_REVISION
# Named volumes inherit the owner of the mount point
RUN mkdir /data && chown node:node /data
COPY --from=models /models /models
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src/shared.ts ./src/shared.ts
COPY src/style ./src/style
COPY src/server ./src/server
COPY --from=web /app/dist ./dist
USER node
VOLUME /data
EXPOSE 4180
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:4180/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server/main.ts"]
