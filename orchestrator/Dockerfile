FROM node:22-alpine AS base
WORKDIR /app

# Dependencies
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev

# Build
FROM base AS builder
RUN npm ci 2>/dev/null || npm install
COPY tsconfig.json ./
COPY src/ ./src/
RUN npm run build

# Production
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=base /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./

EXPOSE 3100
CMD ["node", "dist/index.js"]
