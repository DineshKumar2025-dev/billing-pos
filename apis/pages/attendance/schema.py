"""Attendance table / column ensures.

New stores get staff_attendance from sql/create_store_schema.sql.
POST /staff/attendance/ensure-schema remains for a store created before that.
"""

from __future__ import annotations

from psycopg import sql

from db import RESERVED_SCHEMAS, billing, get_store


class AttendanceSchemaError(Exception):
    pass


def _resolve_schema(store_id: int | None = None, schema_name: str = "") -> str:
    if store_id:
        store = get_store(store_id)
        if not store:
            raise AttendanceSchemaError("Store not found.")
        name = store.get("schema_name") or ""
        if not name:
            raise AttendanceSchemaError("This store has no schema.")
        return name
    name = (schema_name or "").strip()
    if not name or name in RESERVED_SCHEMAS:
        raise AttendanceSchemaError("Invalid store schema.")
    return name


def ensure_attendance_table(conn, schema_name: str) -> None:
    """Create staff_attendance and add login/logout/permission columns if missing."""
    schema = sql.Identifier(schema_name)
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.staff_attendance (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                staff_id BIGINT NOT NULL,
                work_date DATE NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'Pending',
                login_time TIMESTAMPTZ,
                logout_time TIMESTAMPTZ,
                permission_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
                hours NUMERIC(8,2) NOT NULL DEFAULT 0,
                loss NUMERIC(12,2) NOT NULL DEFAULT 0,
                note TEXT NOT NULL DEFAULT '',
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT staff_attendance_staff_date_key UNIQUE (staff_id, work_date)
            )
            """
        ).format(schema)
    )
    for statement in (
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS login_time TIMESTAMPTZ",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS logout_time TIMESTAMPTZ",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS permission_hours NUMERIC(8,2) NOT NULL DEFAULT 0",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS hours NUMERIC(8,2) NOT NULL DEFAULT 0",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS loss NUMERIC(12,2) NOT NULL DEFAULT 0",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE {}.staff_attendance ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()",
    ):
        conn.execute(sql.SQL(statement).format(schema))


def ensure_attendance_schema(store_id: int | None = None, schema_name: str = "") -> dict:
    """
    Swagger entrypoint: ensures staff_attendance columns exist for a store schema.
    POST /staff/attendance/ensure-schema?store_id=&schema_name=
    """
    schema = _resolve_schema(store_id, schema_name)
    with billing() as conn:
        ensure_attendance_table(conn, schema)
        columns = conn.execute(
            """
            SELECT column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = %s
              AND table_name = 'staff_attendance'
            ORDER BY ordinal_position
            """,
            (schema,),
        ).fetchall()
    return {
        "schema_name": schema,
        "table": "staff_attendance",
        "ensured": True,
        "columns": [{"name": row[0], "type": row[1]} for row in columns],
    }
