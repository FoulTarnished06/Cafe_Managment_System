from fastapi import FastAPI

from .db import Base, database_kind, engine
from . import models  # noqa: F401  (registers the tables)
from .routers import admin, auth, insights, public, staff

Base.metadata.create_all(engine)

app = FastAPI(title="Dopamine", version="1.0.0")
for r in (auth, admin, public, staff, insights):
    app.include_router(r.router)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "database": database_kind()}
