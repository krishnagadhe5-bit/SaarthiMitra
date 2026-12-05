# One image for the whole admin dashboard: the API, the mobile app API and the built web console.
# Used by hosts that build from a Dockerfile (for example Railway, with Root Directory = admin-dashboard).

FROM node:24-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
# The server serves the console from ../../web/dist relative to its src folder.
COPY --from=web /app/web/dist /app/web/dist
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
