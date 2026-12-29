# Stage 1: Build React SPA + bundled Express server
FROM node:22-slim AS builder

WORKDIR /app
COPY package.json package-lock.json* bun.lock* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: Minimal production runtime (no devDependencies, non-root user)
FROM node:22-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV GOOGLE_GENAI_USE_ENTERPRISE=1

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server/data/offers.json ./server/data/offers.json
COPY --from=builder /app/server/data/bills.json ./server/data/bills.json
COPY --from=builder /app/server/data/pastCases.json ./server/data/pastCases.json
COPY --from=builder /app/server/data/newEvidence.json ./server/data/newEvidence.json
COPY --from=builder /app/server/data/cases.json ./server/data/cases.json

RUN chown -R node:node /app
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
