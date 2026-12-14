"""Bring an existing database up to date without losing data.

New tables are created as usual. For tables that already exist, any column the models now have but the
database doesn't is added. That is all an upgrade from v1 to v2 needs: v2 only adds tables and columns.
"""
from sqlalchemy import inspect, text

from .db import Base, engine


def _default_sql(column) -> str:
    default = column.default
    if default is None or not getattr(default, "is_scalar", False):
        return ""
    value = default.arg
    if isinstance(value, bool):
        return " DEFAULT " + ("TRUE" if value else "FALSE")
    if isinstance(value, (int, float)):
        return f" DEFAULT {value}"
    if isinstance(value, str):
        return " DEFAULT '" + value.replace("'", "''") + "'"
    return ""


def upgrade() -> list[str]:
    """Create missing tables and add missing columns. Returns the columns it added."""
    Base.metadata.create_all(engine)
    inspector = inspect(engine)
    added = []
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            have = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in have:
                    continue
                kind = column.type.compile(dialect=engine.dialect)
                conn.execute(text(f'ALTER TABLE {table.name} ADD COLUMN {column.name} {kind}{_default_sql(column)}'))
                added.append(f"{table.name}.{column.name}")
    return added
