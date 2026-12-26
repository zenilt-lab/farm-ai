# OpenWA-OTP by Umang Sattawan (MIT licence), exactly the version that was read and checked
FROM node:22-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/openwa
RUN git init -q . \
 && git fetch -q --depth 1 https://github.com/UmangSattawan/OpenWA-OTP.git 1e86b6e94bcb0a54bfc06c017af1869918f36def \
 && git checkout -q FETCH_HEAD && rm -rf .git \
 && npm install -g pnpm@10 \
 && pnpm install --frozen-lockfile --ignore-scripts \
 && pnpm run build \
 && CI=true pnpm prune --prod --ignore-scripts

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/openwa ./openwa
COPY start.mjs .
USER node
CMD ["node", "start.mjs"]
