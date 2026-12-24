# ---- dependencies ----
# Debian (glibc) images: the built-in embedding model runs on onnxruntime, which has no Alpine build.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- build ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build && npm run build:scripts

# ---- runtime ----
FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/app/uploads \
    MODEL_CACHE_DIR=/app/models \
    DEFAULT_EMBEDDINGS=builtin
RUN groupadd --system app && useradd --system --gid app --home /app app \
 && mkdir -p /app/uploads /app/models && chown app:app /app/uploads /app/models
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/drizzle ./drizzle
COPY --from=build --chown=app:app /app/dist-scripts ./scripts
COPY --chown=app:app docker/entrypoint.sh ./entrypoint.sh
# The build's file tracing copies only part of onnxruntime, so copy the whole package, then keep
# only this platform's build (~300 MB → ~50 MB).
COPY --from=build --chown=app:app /app/node_modules/onnxruntime-node ./node_modules/onnxruntime-node
COPY --from=build --chown=app:app /app/node_modules/onnxruntime-common ./node_modules/onnxruntime-common
RUN cd node_modules/onnxruntime-node/bin \
 && for d in napi-v*; do rm -rf "$d/darwin" "$d/win32"; find "$d/linux" -mindepth 1 -maxdepth 1 ! -name "$(node -p process.arch)" -exec rm -rf {} +; done
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["sh", "./entrypoint.sh"]
