# A2A Job Team — single-container production image (SnapDeploy free tier).
# Stage 1 builds the React UI. Stage 2 runs Scout + Scribe + Coordinator
# in one container; the Coordinator serves the built UI and the SSE API
# on $PORT, the two agents stay internal on localhost.
# No API key is baked in: visitors bring their own Gemini key (BYOK),
# saved in their browser and sent per run.

FROM node:22-alpine AS ui
WORKDIR /build
COPY ui/package*.json ./
RUN npm ci
COPY ui/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    COORDINATOR_HOST=0.0.0.0 \
    UI_DIST=/app/ui_dist \
    PORT=10000
WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY scout/ ./scout/
COPY scribe/ ./scribe/
COPY coordinator/ ./coordinator/
COPY --from=ui /build/dist ./ui_dist
COPY entrypoint.sh ./entrypoint.sh
RUN chmod +x entrypoint.sh

EXPOSE 10000
CMD ["./entrypoint.sh"]
