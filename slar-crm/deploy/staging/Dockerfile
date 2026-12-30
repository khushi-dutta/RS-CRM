# syntax=docker/dockerfile:1
ARG NGINX_IMAGE=nginx:1.30.9-alpine
FROM node:24.24.0-bookworm-slim AS node-base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/package.json ./shared/
COPY docs/package.json ./docs/

FROM node-base AS verification
ENV PRISMA_SKIP_POSTINSTALL_GENERATE=true
RUN npm ci --no-audit --no-fund
COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY shared/ ./shared/
COPY deploy/staging/verification/ ./deploy/staging/verification/
COPY deploy/staging/env-check.cjs ./deploy/staging/env-check.cjs
RUN node node_modules/prisma/build/index.js generate --schema backend/prisma/schema.prisma
RUN npm run build --workspace=shared
RUN node node_modules/typescript/bin/tsc --noEmit -p backend/tsconfig.json \
 && node node_modules/typescript/bin/tsc --noEmit -p frontend/tsconfig.json
ARG STAGING_ORIGIN=https://staging.example.invalid:8443
# The API and Socket.IO clients derive their URLs from this one public build value.
RUN node -e 'const s=process.argv[1];const u=new URL(s);if(u.protocol!=="https:"||u.origin!==s)process.exit(1)' "$STAGING_ORIGIN" \
 && VITE_API_URL="$STAGING_ORIGIN/api" npm run build --workspace=frontend
RUN npm run build --workspace=backend

FROM verification AS backend-artifacts
# Remove only the compiled test directories from the application artifact.
RUN find /app/backend/dist -type d -name __tests__ -prune -exec rm -r -- {} +

FROM node-base AS backend
ENV NODE_ENV=production PRISMA_SKIP_POSTINSTALL_GENERATE=true
RUN npm ci --omit=dev --workspace=backend --workspace=shared --no-audit --no-fund
COPY --from=verification /app/node_modules/.prisma/client ./node_modules/.prisma/client/
COPY --from=verification /app/shared/dist ./shared/dist/
COPY --from=backend-artifacts /app/backend/dist ./backend/dist/
COPY deploy/staging/readiness.cjs deploy/staging/env-check.cjs ./deploy/staging/
USER node
WORKDIR /app/backend
CMD ["sh", "-ec", "node /app/deploy/staging/env-check.cjs && exec node dist/index.js"]

FROM ${NGINX_IMAGE} AS frontend
COPY deploy/staging/nginx.conf /etc/nginx/nginx.conf
COPY --from=verification /app/frontend/dist/ /usr/share/nginx/html/
