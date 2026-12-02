FROM node:24.16.0-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@10.28.2
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node web/package.json web/
FROM base AS api
RUN pnpm install --frozen-lockfile --filter splitwisely --prod
COPY --chown=node:node server server
COPY --chown=node:node migrations migrations
COPY --chown=node:node providers providers
COPY --chown=node:node scripts scripts
USER node
CMD ["node","server/api.mjs"]
FROM base AS development
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
CMD ["pnpm","--filter","@splitwisely/web","dev"]
FROM development AS web
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @splitwisely/web build
USER node
CMD ["pnpm","--filter","@splitwisely/web","start"]
