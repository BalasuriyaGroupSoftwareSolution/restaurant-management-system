# DineFlow Cloud API: production image (Stage 12).
# Build from the repository root, because the API uses the shared packages:
#   docker build -f apps/api/Dockerfile -t dineflow-api .
# Settings come from environment variables (see apps/api/example.prod.env);
# the API refuses to start in production with unsafe ones.

FROM node:22-alpine AS build
RUN npm install -g pnpm@12.26.0
WORKDIR /repo
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 CI=true
COPY . .
RUN pnpm install --frozen-lockfile --filter "@dineflow/api..."
RUN pnpm exec turbo run build --filter=@dineflow/api
# A self-contained folder with only the API, its built packages and production dependencies.
RUN pnpm --filter @dineflow/api deploy --legacy --prod /out

FROM node:22-alpine
RUN apk add --no-cache postgresql17-client
ENV NODE_ENV=production TZ=UTC PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/main.js"]
