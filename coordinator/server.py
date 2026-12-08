"""Coordinator FastAPI server.

Local dev:  python -m coordinator.server          (:8000, UI on Vite :5173)
Production: same process also serves the built UI (UI_DIST) on $PORT —
one container, Scout/Scribe internal on localhost.

Endpoints:
  GET  /health, /api/health, /healthz
                                probes both Agent Cards, reports per-agent
                                ok/down — the UI shows this before a run
  POST /run, /api/run           {"role": ..., "location": ...} -> full
                                result + trace as one JSON document
  GET  /stream, /api/stream     same run as SSE (role/location query)
  POST /stream, /api/stream     same run as SSE (JSON body) — this is
                                what the UI uses, because it can send the
                                visitor's own Gemini key in the
                                X-Gemini-Key header (BYOK). The key is
                                forwarded to Scribe for that run only:
                                never stored, never logged, never echoed
                                in trace events.
  GET  /                        built UI in production, service info in dev
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Header
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .pipeline import SCOUT_URL, SCRIBE_URL, check_agents, run_pipeline, run_pipeline_sync

app = FastAPI(title="A2A Job Team — Coordinator")

UI_DIST = Path(os.environ.get("UI_DIST", Path(__file__).parent.parent / "ui" / "dist"))


class RunRequest(BaseModel):
    role: str = "web developer"
    location: str = "Patna"


async def _health() -> dict:
    agents = await check_agents()
    return {
        "ok": True,
        "coordinator": "ok",
        "agents": agents,
        "all_ok": all(a["status"] == "ok" for a in agents.values()),
    }


app.get("/health")(_health)
app.get("/api/health")(_health)
app.get("/healthz")(_health)


@app.post("/run")
@app.post("/api/run")
async def run(
    request: RunRequest,
    x_gemini_key: str | None = Header(default=None),
) -> dict:
    return await run_pipeline_sync(request.role, request.location, x_gemini_key)


def _sse(role: str, location: str, gemini_api_key: str | None) -> StreamingResponse:
    async def event_source():
        async for evt in run_pipeline(role, location, gemini_api_key):
            yield f"data: {json.dumps(evt)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/stream")
@app.get("/api/stream")
async def stream_get(role: str = "web developer", location: str = "Patna"):
    return _sse(role, location, None)


@app.post("/stream")
@app.post("/api/stream")
async def stream_post(
    request: RunRequest,
    x_gemini_key: str | None = Header(default=None),
):
    return _sse(request.role, request.location, x_gemini_key)


if (UI_DIST / "index.html").exists():
    # Production: serve the built React UI from this same process.
    if (UI_DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=UI_DIST / "assets"), name="assets")

    @app.get("/")
    def index() -> FileResponse:
        return FileResponse(UI_DIST / "index.html")
else:

    @app.get("/")
    def info() -> dict:
        return {
            "service": "coordinator",
            "status": "ok",
            "scout_url": SCOUT_URL,
            "scribe_url": SCRIBE_URL,
        }


if __name__ == "__main__":
    # COORDINATOR_HOST=0.0.0.0 in the container; localhost stays the
    # default for local dev.
    uvicorn.run(
        app,
        host=os.environ.get("COORDINATOR_HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "8000")),
        workers=1,
    )
