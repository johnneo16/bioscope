from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .apple_reader import get_apple_reader
from .engine import load_graph
from .phrase_search import enabled, get_store
from .profile_models import load_catalog
from .profile_routes import router as profile_router
from .routes import router
from .topics import load_topics


@asynccontextmanager
async def lifespan(_: FastAPI):
    load_graph()  # Fail at startup, not on the first request, if the graph is invalid.
    load_catalog()
    load_topics()
    if enabled():
        get_store()
    apple = get_apple_reader()
    if apple is not None:
        apple.warm_up()
    yield
    if apple is not None:
        await apple.close()


app = FastAPI(title="BioScope 3D API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "BIOSCOPE_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(","),
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "X-Report"],
)
app.include_router(router)
app.include_router(profile_router)

# After `npm run build`, this one process serves the UI and the API.
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
