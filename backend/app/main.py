from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import init_db
from .routers import agents, auth, fight, ranks, shop


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(title="Agent Combat", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth, agents, shop, ranks, fight):
    app.include_router(r.router)


@app.get("/health")
async def health():
    return {"ok": True, "pi_key_set": bool(settings.pi_api_key), "pi_mainnet_key_set": bool(settings.pi_api_key_mainnet)}
