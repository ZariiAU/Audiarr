# ---- build the web UI ----
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- runtime: Node runs the TypeScript server directly (type stripping), no compile step ----
FROM node:24-alpine
ENV NODE_ENV=production \
    PORT=5055 \
    DATA_DIR=/config
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir -p /config
VOLUME /config
EXPOSE 5055
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:5055/api/status >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
