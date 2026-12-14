from fastapi import FastAPI

from .db import Base, database_kind, engine
from . import models  # noqa: F401  (registers the tables)
from .routers import admin, auth

Base.metadata.create_all(engine)

app = FastAPI(title="Dopamine", version="1.0.0")
app.include_router(auth.router)
app.include_router(admin.router)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "database": database_kind()}
