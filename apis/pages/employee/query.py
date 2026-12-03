"""Store reads for employee management.

Each call opens its own connection. The shared billing() connection is locked,
so independent reads would wait in line if they used it.
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor

import psycopg
from psycopg import sql

from db import RESERVED_SCHEMAS, connect

SETUP_MESSAGE = (
    "Employee tables are not ready for this store. "
    "Run POST /employees/ensure-schema in Swagger, then refresh."
)

_SCHEMA = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_MISSING = {"42P01", "42703"}


class EmployeeError(Exception):
    pass


class SchemaNotReady(Exception):
    def __init__(self, message: str = SETUP_MESSAGE):
        super().__init__(message)
        self.message = message


def _valid_schema(name: str) -> bool:
    return bool(_SCHEMA.fullmatch(name)) and name not in RESERVED_SCHEMAS


def _connection(work):
    conn = connect("billing")
    try:
        conn.autocommit = True
        return work(conn)
    finally:
        conn.close()


def _lookup_schema(store_id: int) -> str:
    def read(conn):
        row = conn.execute(
            "SELECT schema_name FROM superadmin.store WHERE id = %s",
            (store_id,),
        ).fetchone()
        if not row or not row[0]:
            raise EmployeeError("Store not found.")
        name = str(row[0])
        if not _valid_schema(name):
            raise EmployeeError("This store has no valid schema.")
        return name

    return _connection(read)


def _query(schema: str, statement: str, params: tuple):
    def read(conn):
        count = statement.count("{}")
        query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
        try:
            return conn.execute(query, params).fetchall()
        except psycopg.Error as exc:
            if getattr(exc, "sqlstate", "") in _MISSING:
                raise SchemaNotReady() from exc
            raise

    return _connection(read)


def _checked(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    """Start the store check and every data query together when a schema was sent."""
    if not store_id:
        raise EmployeeError("Select a store before opening employee management.")
    hinted = (schema_name or "").strip()
    if hinted and not _valid_schema(hinted):
        raise EmployeeError("Invalid store schema.")
    schema = hinted or _lookup_schema(store_id)
    workers = len(jobs) + (1 if hinted else 0)
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(_query, schema, statement, params) for statement, params in jobs]
        store_future = pool.submit(_lookup_schema, store_id) if hinted else None
        results = []
        errors = []
        for future in futures:
            try:
                results.append(future.result())
            except Exception as exc:
                results.append(None)
                errors.append(exc)
        if store_future is not None:
            actual = store_future.result()
            if actual != schema:
                raise EmployeeError("The selected store does not match the schema.")
    for exc in errors:
        if isinstance(exc, SchemaNotReady):
            raise exc
    if errors:
        raise errors[0]
    return results


def load_rows(store_id: int, schema_name: str, statement: str, params: tuple = ()):
    return _checked(store_id, schema_name, [(statement, params)])[0]


def load_many(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    return _checked(store_id, schema_name, jobs)
