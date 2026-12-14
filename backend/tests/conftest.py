"""Test setup: a throwaway database, and a record of which API routes the tests reach.

After the run, any route no test called is listed, so the checklist in CHECKLIST.md stays honest.
"""
import os
import tempfile

os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"

from fastapi.routing import APIRoute, APIWebSocketRoute  # noqa: E402

from app.main import app  # noqa: E402

REACHED: set[tuple[str, str]] = set()


class RecordRoutes:
    """Notes the route of every request that reaches an endpoint."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        await self.inner(scope, receive, send)
        route = scope.get("route")
        if route is not None and hasattr(route, "path"):
            REACHED.add((scope.get("method", "WS") if scope["type"] == "http" else "WS", route.path))


app.add_middleware(RecordRoutes)


def all_routes() -> set[tuple[str, str]]:
    out = set()
    for r in app.routes:
        if isinstance(r, APIRoute) and r.path.startswith("/api"):
            out |= {(m, r.path) for m in r.methods}
        elif isinstance(r, APIWebSocketRoute):
            out.add(("WS", r.path))
    return out


def pytest_terminal_summary(terminalreporter):
    missing = sorted(all_routes() - REACHED, key=lambda x: (x[1], x[0]))
    total = len(all_routes())
    terminalreporter.write_line(f"API routes reached by the tests: {total - len(missing)} of {total}")
    for method, path in missing:
        terminalreporter.write_line(f"  not reached: {method} {path}")
