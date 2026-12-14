from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import models  # noqa: F401  (registers the tables)
from .config import FRONTEND_DIST, UPLOAD_DIR
from .db import database_kind
from .migrate import upgrade
from .routers import admin, auth, customers, guests, insights, kitchen, people, public, reports, staff

upgrade()  # creates the tables, and adds any columns an older database lacks

app = FastAPI(title="Dopamine", version="2.3.0")
for r in (auth, admin, public, customers, staff, insights, people, kitchen, guests, reports):
    app.include_router(r.router)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "database": database_kind()}


app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

# The built frontend. Any path that isn't a file or the API gets index.html, so the app's own routes work on reload.
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        if path.startswith("api/"):
            raise HTTPException(404, "Not found.")
        file = (FRONTEND_DIST / path).resolve()
        if path and file.is_file() and FRONTEND_DIST.resolve() in file.parents:
            return FileResponse(file)
        return FileResponse(FRONTEND_DIST / "index.html")
