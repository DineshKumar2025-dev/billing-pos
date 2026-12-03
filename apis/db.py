import hashlib
import json
import os
import re
import secrets
import threading
from contextlib import contextmanager
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg import sql
from psycopg.types.json import Json

load_dotenv(Path(__file__).with_name(".env"), override=True)

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
SQL_DIR = Path(__file__).with_name("sql")


def _sql_script(name: str) -> str:
    return (SQL_DIR / name).read_text(encoding="utf-8")


def _run_sql_script(conn, name: str, *identifiers):
    for raw in _sql_script(name).split(";"):
        statement = "\n".join(
            line
            for line in raw.splitlines()
            if line.strip() and not line.strip().startswith("--")
        ).strip()
        if not statement:
            continue
        placeholder_count = statement.count("{}")
        if placeholder_count and not identifiers:
            raise ValueError(f"SQL script statement in {name} has no identifier.")
        format_identifiers = tuple(
            identifiers[0] for _ in range(placeholder_count)
        )
        conn.execute(sql.SQL(statement).format(*format_identifiers))


def connect(database="postgres"):
    if not DATABASE_URL:
        raise RuntimeError(
            "DATABASE_URL is not set. Add it to apis/.env, then restart the API."
        )
    return psycopg.connect(DATABASE_URL, dbname=database, connect_timeout=15)


_billing_lock = threading.RLock()
_billing = None


@contextmanager
def billing():
    """Reuse one database connection. Opening a new one to RDS takes several seconds."""
    global _billing
    with _billing_lock:
        if _billing is None or _billing.closed:
            _billing = connect("billing")
        conn = _billing
        try:
            yield conn
            if not conn.closed:
                conn.commit()
        except Exception:
            if conn.closed:
                _billing = None
            else:
                try:
                    conn.rollback()
                except Exception:
                    conn.close()
                    _billing = None
            raise


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


USER_STATUSES = ("active", "deactivated", "archived")


class UserStatusError(Exception):
    pass


def _normalize_user_status(status: str) -> str:
    value = (status or "").strip().lower()
    if value not in USER_STATUSES:
        raise UserStatusError("Status must be active, deactivated, or archived.")
    return value


def _ensure_users_status_column(conn, schema_name: str):
    conn.execute(
        sql.SQL(
            """
            ALTER TABLE {}.users
            ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
            """
        ).format(sql.Identifier(schema_name))
    )


def _ensure_users_branch_column(conn, schema_name: str):
    """Store the branch on login rows. Existing schemas were created before this column."""
    schema = sql.Identifier(schema_name)
    users = conn.execute(
        """
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = %s AND table_name = 'users' AND table_type = 'BASE TABLE'
        """,
        (schema_name,),
    ).fetchone()
    if not users:
        return
    conn.execute(
        sql.SQL(
            """
            ALTER TABLE {}.users
            ADD COLUMN IF NOT EXISTS branch_id BIGINT
            """
        ).format(schema)
    )
    branches = conn.execute(
        """
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = %s AND table_name = 'branches' AND table_type = 'BASE TABLE'
        """,
        (schema_name,),
    ).fetchone()
    if not branches:
        return
    linked = conn.execute(
        """
        SELECT 1
        FROM pg_constraint AS c
        JOIN pg_namespace AS n ON n.oid = c.connamespace
        WHERE n.nspname = %s AND c.conname = 'users_branch_id_fkey'
        """,
        (schema_name,),
    ).fetchone()
    if linked:
        return
    conn.execute(
        sql.SQL(
            """
            ALTER TABLE {}.users
            ADD CONSTRAINT users_branch_id_fkey
            FOREIGN KEY (branch_id) REFERENCES {}.branches (id)
            """
        ).format(schema, schema)
    )


def ensure_database():
    with connect() as conn:
        conn.autocommit = True
        exists = conn.execute(
            "SELECT 1 FROM pg_database WHERE datname = 'billing'"
        ).fetchone()
        if not exists:
            conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier("billing")))


def ensure_users():
    ensure_database()
    with billing() as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS superadmin")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS superadmin.users (
                id SERIAL PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active'
            )
            """
        )
        _ensure_users_status_column(conn, "superadmin")
        _ensure_users_status_column(conn, "public")
        for schema_name in _user_schemas(conn):
            _ensure_users_status_column(conn, schema_name)
        legacy = conn.execute(
            "SELECT email, password_hash, role FROM users"
        ).fetchall()
        for email, password_hash, role in legacy:
            conn.execute(
                """
                INSERT INTO superadmin.users (email, password_hash, role)
                VALUES (%s, %s, %s)
                ON CONFLICT (email) DO NOTHING
                """,
                (email, password_hash, role),
            )
        conn.execute(
            """
            INSERT INTO superadmin.users (email, password_hash, role)
            VALUES (%s, %s, %s)
            ON CONFLICT (email) DO NOTHING
            """,
            ("admin", hash_password("1234"), "superAdmin"),
        )
        conn.commit()
    ensure_roles()


class RoleCreateError(Exception):
    pass


ROLE_STATUSES = ("active", "deactivated", "archived", "deleted")


class RoleStatusError(Exception):
    pass


def _normalize_role_status(status: str) -> str:
    value = (status or "").strip().lower()
    if value not in ROLE_STATUSES:
        raise RoleStatusError(
            "Status must be active, deactivated, archived, or deleted."
        )
    return value


def _ensure_role_status_column(conn):
    conn.execute(
        """
        ALTER TABLE superadmin.role
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
        """
    )


def ensure_roles():
    ensure_database()
    with billing() as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS superadmin")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS superadmin.role (
                id SERIAL PRIMARY KEY,
                name TEXT UNIQUE NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        _ensure_role_status_column(conn)
        for name, description in (
            ("superAdmin", "Super administrator"),
            ("admin", "Store administrator"),
            ("home", "Standard home access"),
            ("storeAdmin", "Store admin access"),
        ):
            conn.execute(
                """
                INSERT INTO superadmin.role (name, description)
                VALUES (%s, %s)
                ON CONFLICT (name) DO NOTHING
                """,
                (name, description),
            )
        conn.commit()


def _role(row) -> dict:
    created = row[3]
    if hasattr(created, "isoformat"):
        created = created.isoformat()
    status = row[4] if len(row) > 4 and row[4] else "active"
    return {
        "id": row[0],
        "name": row[1],
        "description": row[2] or "",
        "created_at": str(created),
        "status": str(status),
    }


def list_roles(active_only: bool = False) -> list[dict]:
    with billing() as conn:
        _ensure_role_status_column(conn)
        if active_only:
            rows = conn.execute(
                """
                SELECT id, name, description, created_at, status
                FROM superadmin.role
                WHERE lower(status) = 'active'
                ORDER BY name
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, name, description, created_at, status
                FROM superadmin.role
                ORDER BY name
                """
            ).fetchall()
    return [_role(row) for row in rows]


def create_role(name: str, description: str = "") -> dict:
    with billing() as conn:
        _ensure_role_status_column(conn)
        exists = conn.execute(
            "SELECT 1 FROM superadmin.role WHERE lower(name) = lower(%s)",
            (name,),
        ).fetchone()
        if exists:
            raise RoleCreateError("That role name is already used.")
        row = conn.execute(
            """
            INSERT INTO superadmin.role (name, description, status)
            VALUES (%s, %s, 'active')
            RETURNING id, name, description, created_at, status
            """,
            (name, description),
        ).fetchone()
    return _role(row)


def set_role_status(role_id: int, status: str) -> dict | None:
    next_status = _normalize_role_status(status)
    with billing() as conn:
        _ensure_role_status_column(conn)
        row = conn.execute(
            """
            UPDATE superadmin.role
            SET status = %s
            WHERE id = %s
            RETURNING id, name, description, created_at, status
            """,
            (next_status, role_id),
        ).fetchone()
    if not row:
        return None
    return _role(row)


def list_store_schemas() -> list[dict]:
    with billing() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.name, s.schema_name, o.name
            FROM superadmin.store AS s
            JOIN superadmin.organization AS o ON o.id = s.organization_id
            WHERE s.schema_name IS NOT NULL AND s.schema_name <> ''
            ORDER BY s.schema_name
            """
        ).fetchall()
    return [
        {
            "store_id": row[0],
            "store_name": row[1],
            "schema_name": row[2],
            "organization_name": row[3],
        }
        for row in rows
    ]


def _user(row) -> dict:
    created = row[3]
    if hasattr(created, "isoformat"):
        created = created.isoformat()
    status = row[4] if len(row) > 4 and row[4] else "active"
    return {
        "id": row[0],
        "email": row[1],
        "role": row[2],
        "created_at": str(created),
        "status": str(status),
    }


def list_users() -> list[dict]:
    with billing() as conn:
        _ensure_users_status_column(conn, "superadmin")
        rows = conn.execute(
            """
            SELECT id, email, role, created_at, status
            FROM superadmin.users
            ORDER BY id DESC
            """
        ).fetchall()
    return [_user(row) for row in rows]


def get_user(user_id: int) -> dict | None:
    with billing() as conn:
        _ensure_users_status_column(conn, "superadmin")
        row = conn.execute(
            """
            SELECT id, email, role, created_at, status
            FROM superadmin.users
            WHERE id = %s
            """,
            (user_id,),
        ).fetchone()
    if not row:
        return None
    return _user(row)


class UserCreateError(Exception):
    pass


def create_user(email: str, password: str, role: str) -> dict:
    with billing() as conn:
        _ensure_users_status_column(conn, "superadmin")
        exists = conn.execute(
            "SELECT 1 FROM superadmin.users WHERE lower(email) = lower(%s)",
            (email,),
        ).fetchone()
        if exists:
            raise UserCreateError("That email is already used.")
        row = conn.execute(
            """
            INSERT INTO superadmin.users (email, password_hash, role, status)
            VALUES (%s, %s, %s, 'active')
            RETURNING id, email, role, created_at, status
            """,
            (email, hash_password(password), role),
        ).fetchone()
    return _user(row)


def reset_user_password(user_id: int, password: str) -> dict | None:
    with billing() as conn:
        _ensure_users_status_column(conn, "superadmin")
        row = conn.execute(
            """
            UPDATE superadmin.users
            SET password_hash = %s
            WHERE id = %s
            RETURNING id, email, role, created_at, status
            """,
            (hash_password(password), user_id),
        ).fetchone()
    if not row:
        return None
    return _user(row)


def set_user_status(user_id: int, status: str) -> dict | None:
    next_status = _normalize_user_status(status)
    with billing() as conn:
        _ensure_users_status_column(conn, "superadmin")
        row = conn.execute(
            """
            UPDATE superadmin.users
            SET status = %s
            WHERE id = %s
            RETURNING id, email, role, created_at, status
            """,
            (next_status, user_id),
        ).fetchone()
    if not row:
        return None
    return _user(row)


def ensure_organizations():
    ensure_database()
    with billing() as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS superadmin")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS superadmin.organization (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                schema_name TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        conn.execute(
            """
            ALTER TABLE superadmin.organization
            ADD COLUMN IF NOT EXISTS schema_name TEXT
            """
        )
        conn.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS organization_schema_name_key
            ON superadmin.organization (schema_name)
            """
        )
        missing = conn.execute(
            """
            SELECT id, name
            FROM superadmin.organization
            WHERE schema_name IS NULL OR schema_name = ''
            ORDER BY id
            """
        ).fetchall()
        taken = _schema_names(conn)
        for organization_id, name in missing:
            schema_name = store_schema_name(name, organization_id, taken)
            _create_store_schema(conn, schema_name)
            conn.execute(
                "UPDATE superadmin.organization SET schema_name = %s WHERE id = %s",
                (schema_name, organization_id),
            )
            taken.add(schema_name)
        conn.commit()


def _organization(row) -> dict:
    created = row[3]
    if hasattr(created, "isoformat"):
        created = created.isoformat()
    return {
        "id": row[0],
        "name": row[1],
        "email": row[2] or "",
        "created_at": str(created),
        "schema_name": row[4] or "",
    }


def list_organizations() -> list[dict]:
    with billing() as conn:
        rows = conn.execute(
            """
            SELECT id, name, email, created_at, schema_name
            FROM superadmin.organization
            ORDER BY id DESC
            """
        ).fetchall()
    return [_organization(row) for row in rows]


def create_organization(name: str, email: str, requested_schema: str = "") -> dict:
    with billing() as conn:
        organization_id = conn.execute(
            """
            INSERT INTO superadmin.organization (name, email)
            VALUES (%s, %s)
            RETURNING id
            """,
            (name, email),
        ).fetchone()[0]
        schema_name = chosen_schema_name(
            requested_schema, name, organization_id, _schema_names(conn)
        )
        _create_store_schema(conn, schema_name)
        row = conn.execute(
            """
            UPDATE superadmin.organization
            SET schema_name = %s
            WHERE id = %s
            RETURNING id, name, email, created_at, schema_name
            """,
            (schema_name, organization_id),
        ).fetchone()
        conn.commit()
    return _organization(row)


def update_organization(organization_id: int, name: str, email: str) -> dict | None:
    with billing() as conn:
        row = conn.execute(
            """
            UPDATE superadmin.organization
            SET name = %s, email = %s
            WHERE id = %s
            RETURNING id, name, email, created_at, schema_name
            """,
            (name, email, organization_id),
        ).fetchone()
    if not row:
        return None
    return _organization(row)


def get_organization(organization_id: int) -> dict | None:
    with billing() as conn:
        row = conn.execute(
            """
            SELECT id, name, email, created_at, schema_name
            FROM superadmin.organization
            WHERE id = %s
            """,
            (organization_id,),
        ).fetchone()
    if not row:
        return None
    return _organization(row)


class BranchCreateError(Exception):
    pass


RESERVED_SCHEMAS = {
    "public",
    "superadmin",
    "pg_catalog",
    "information_schema",
    "pg_toast",
    "pg_temp",
}


class SchemaNameError(Exception):
    pass


def clean_schema_name(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    if not slug or slug[0].isdigit():
        slug = f"store_{slug}".strip("_") if slug else ""
    return slug[:63]


def store_schema_name(name: str, store_id: int, taken: set[str]) -> str:
    slug = clean_schema_name(name) or "store"
    candidate = slug
    if candidate in RESERVED_SCHEMAS or candidate in taken:
        suffix = f"_{store_id}"
        candidate = f"{slug[: 63 - len(suffix)]}{suffix}"
    return candidate


def chosen_schema_name(requested: str, store_name: str, store_id: int, taken: set[str]) -> str:
    if not requested.strip():
        return store_schema_name(store_name, store_id, taken)
    candidate = clean_schema_name(requested)
    if not candidate:
        raise SchemaNameError("Enter a schema name using letters and numbers.")
    if candidate in RESERVED_SCHEMAS or candidate in taken:
        raise SchemaNameError("That schema name is already used.")
    return candidate


def _schema_names(conn) -> set[str]:
    rows = conn.execute("SELECT nspname FROM pg_namespace").fetchall()
    return {row[0] for row in rows}


def _create_store_schema(conn, schema_name: str):
    schema = sql.Identifier(schema_name)
    _run_sql_script(conn, "create_store_schema.sql", schema)
    _ensure_users_status_column(conn, schema_name)
    _ensure_users_branch_column(conn, schema_name)
    _ensure_kot(conn, schema_name)
    _ensure_store_modules(conn, schema_name)
    _ensure_app_records(conn, schema_name)


def _store_schema_names(conn) -> list[str]:
    rows = conn.execute(
        """
        SELECT nspname
        FROM pg_namespace
        WHERE nspname NOT LIKE 'pg_%'
          AND nspname NOT IN ('information_schema', 'public', 'superadmin')
        """
    ).fetchall()
    names = set()
    for row in rows:
        name = str(row[0] or "").strip()
        if name and name not in RESERVED_SCHEMAS and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
            names.add(name)
    return sorted(names)


def _run_sql_script_best_effort(conn, name: str, *identifiers):
    for raw in _sql_script(name).split(";"):
        statement = "\n".join(
            line
            for line in raw.splitlines()
            if line.strip() and not line.strip().startswith("--")
        ).strip()
        if not statement:
            continue
        placeholder_count = statement.count("{}")
        format_identifiers = tuple(identifiers[0] for _ in range(placeholder_count))
        conn.execute("SAVEPOINT repair_statement")
        try:
            conn.execute(sql.SQL(statement).format(*format_identifiers))
            conn.execute("RELEASE SAVEPOINT repair_statement")
        except Exception:
            conn.execute("ROLLBACK TO SAVEPOINT repair_statement")


def _ensure_staff_tables(conn, schema_name: str):
    schema = sql.Identifier(schema_name)
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.staff (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                employee_id VARCHAR(10) UNIQUE,
                designation VARCHAR(10) NOT NULL,
                joining_date DATE DEFAULT CURRENT_DATE,
                status VARCHAR(10) DEFAULT 'active'
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.staff_branches (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                staff_id VARCHAR,
                branch_id VARCHAR,
                role_id BIGINT
            )
            """
        ).format(schema)
    )


KELVIN_TABLES = (
    "app_records",
    "branches",
    "cash_denominations",
    "cash_registers",
    "cash_sessions",
    "cash_transactions",
    "categories",
    "expense_categories",
    "expenses",
    "inventory_management",
    "inventory_movements",
    "raw_materials",
    "preparation_materials",
    "recipe_versions",
    "recipe_version_lines",
    "production_records",
    "raw_material_txns",
    "stock_adjustments",
    "raw_material_purchases",
    "sale_stock_applies",
    "purchase_orders",
    "kot_tickets",
    "order_items",
    "orders",
    "payments",
    "permissions",
    "product_branch_prices",
    "product_recipes",
    "product_variants",
    "products",
    "products_branch_settings",
    "purchase_order_items",
    "purchase_orders",
    "refunds",
    "role_permissions",
    "roles",
    "staff",
    "staff_branches",
    "store_modules",
    "suppliers",
    "units",
    "users",
)


def _schemas_missing_kelvin_tables(conn):
    names = _store_schema_names(conn)
    if not names:
        return []
    rows = conn.execute(
        """
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE table_schema = ANY(%s)
          AND table_type = 'BASE TABLE'
        """,
        (names,),
    ).fetchall()
    present: dict[str, set[str]] = {}
    for schema_name, table_name in rows:
        present.setdefault(schema_name, set()).add(table_name)
    required = set(KELVIN_TABLES)
    return [name for name in names if not required <= present.get(name, set())]


def _drop_unused_location_tables(conn):
    """Remove the unused warehouse location, balance, ledger, and document tables."""
    for name in _store_schema_names(conn):
        schema = sql.Identifier(name)
        for table in ("erp_ledger", "erp_balances", "erp_documents", "erp_locations"):
            conn.execute("SAVEPOINT drop_unused")
            try:
                conn.execute(
                    sql.SQL("DROP TABLE IF EXISTS {}.{} CASCADE").format(schema, sql.Identifier(table))
                )
                conn.execute("RELEASE SAVEPOINT drop_unused")
            except Exception:
                conn.execute("ROLLBACK TO SAVEPOINT drop_unused")


def repair_store_schemas(conn):
    """Create any Kelvin tables that are missing from existing store schemas."""
    for name in _schemas_missing_kelvin_tables(conn):
        schema = sql.Identifier(name)
        _run_sql_script_best_effort(conn, "create_store_schema.sql", schema)
        _ensure_staff_tables(conn, name)
        for ensure in (
            _ensure_users_status_column,
            _ensure_users_branch_column,
            _ensure_kot,
            _ensure_store_modules,
            _ensure_app_records,
        ):
            conn.execute("SAVEPOINT repair_statement")
            try:
                ensure(conn, name)
                conn.execute("RELEASE SAVEPOINT repair_statement")
            except Exception:
                conn.execute("ROLLBACK TO SAVEPOINT repair_statement")


def ensure_stores():
    ensure_organizations()
    with billing() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS superadmin.store (
                id SERIAL PRIMARY KEY,
                organization_id INTEGER NOT NULL REFERENCES superadmin.organization (id),
                name TEXT NOT NULL,
                schema_name TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            """
        )
        conn.execute(
            """
            ALTER TABLE superadmin.store
            ADD COLUMN IF NOT EXISTS schema_name TEXT
            """
        )
        conn.execute(
            """
            ALTER TABLE superadmin.store
            ADD COLUMN IF NOT EXISTS branch_id BIGINT
            """
        )
        conn.execute("DROP INDEX IF EXISTS superadmin.store_schema_name_key")
        conn.execute(
            """
            UPDATE superadmin.store AS s
            SET schema_name = o.schema_name
            FROM superadmin.organization AS o
            WHERE s.organization_id = o.id
              AND (s.schema_name IS NULL OR s.schema_name = '')
            """
        )
        repair_store_schemas(conn)
        _drop_unused_location_tables(conn)
        for schema_name in _store_schema_names(conn):
            conn.execute("SAVEPOINT users_branch")
            try:
                _ensure_users_branch_column(conn, schema_name)
                conn.execute("RELEASE SAVEPOINT users_branch")
            except Exception:
                conn.execute("ROLLBACK TO SAVEPOINT users_branch")
        conn.commit()


def _store(row) -> dict:
    created = row[4]
    if hasattr(created, "isoformat"):
        created = created.isoformat()
    return {
        "id": row[0],
        "name": row[1],
        "organization_id": row[2],
        "organization_name": row[3],
        "created_at": str(created),
        "schema_name": row[5] or "",
        "branch_id": row[6],
    }


def list_stores() -> list[dict]:
    with billing() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.name, s.organization_id, o.name, s.created_at, s.schema_name,
                   s.branch_id
            FROM superadmin.store AS s
            JOIN superadmin.organization AS o ON o.id = s.organization_id
            ORDER BY s.id DESC
            """
        ).fetchall()
    return [_store(row) for row in rows]


def create_store(
    name: str,
    organization_id: int,
    branch_code: str = "",
    address: str = "",
    is_active: bool = True,
) -> dict | None:
    organization = get_organization(organization_id)
    if not organization:
        return None
    schema_name = organization["schema_name"]
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        raise BranchCreateError("This organization has no valid schema.")

    try:
        with billing() as conn:
            branch_id = conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.branches
                        (branch_name, branch_code, address, is_active)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id
                    """
                ).format(sql.Identifier(schema_name)),
                (name, branch_code or None, address, is_active),
            ).fetchone()[0]
            if not branch_code:
                branch_code = f"B{branch_id:09X}"[-10:]
                conn.execute(
                    sql.SQL("UPDATE {}.branches SET branch_code = %s WHERE id = %s").format(
                        sql.Identifier(schema_name)
                    ),
                    (branch_code, branch_id),
                )
            store_id = conn.execute(
                """
                INSERT INTO superadmin.store
                    (name, organization_id, schema_name, branch_id)
                VALUES (%s, %s, %s, %s)
                RETURNING id
                """,
                (name, organization_id, schema_name, branch_id),
            ).fetchone()[0]
    except psycopg.errors.UniqueViolation as exc:
        raise BranchCreateError(
            "That branch code is already used in this organization."
        ) from exc
    return get_store(store_id)


class StoreUserCreateError(Exception):
    pass


def _store_branch(conn, schema_name: str, store: dict):
    schema = sql.Identifier(schema_name)
    if store.get("branch_id"):
        return conn.execute(
            sql.SQL("SELECT id, branch_code FROM {}.branches WHERE id = %s").format(
                schema
            ),
            (store["branch_id"],),
        ).fetchone()
    return conn.execute(
        sql.SQL(
            """
            SELECT id, branch_code
            FROM {}.branches
            WHERE branch_name = %s
            ORDER BY id DESC
            LIMIT 1
            """
        ).format(schema),
        (store["name"],),
    ).fetchone()


def _is_admin_login_role(role: str) -> bool:
    value = (role or "").strip().lower().replace(" ", "")
    return value in {"admin", "storeadmin"}


def list_store_users(store_id: int, role: str | None = None) -> list[dict] | None:
    store = get_store(store_id)
    if not store:
        return None
    schema_name = store["schema_name"]
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        return []
    with billing() as conn:
        _create_store_schema(conn, schema_name)
        branch = _store_branch(conn, schema_name, store)
        if not branch:
            return []
        # Include branch staff and admin logins that live only in users (no staff row).
        rows = conn.execute(
            sql.SQL(
                """
                SELECT DISTINCT u.id, u.email, u.role, u.created_at, u.status
                FROM {}.users AS u
                WHERE (
                        lower(replace(u.role, ' ', '')) IN ('admin', 'storeadmin')
                        AND (u.branch_id = %s OR u.branch_id IS NULL)
                   )
                   OR EXISTS (
                        SELECT 1
                        FROM {}.staff AS s
                        JOIN {}.staff_branches AS sb ON sb.staff_id = s.employee_id
                        JOIN {}.branches AS b ON b.branch_code = sb.branch_id
                        WHERE s.employee_id = u.id AND b.id = %s
                   )
                ORDER BY u.id DESC
                """
            ).format(*(sql.Identifier(schema_name) for _ in range(4))),
            (branch[0], branch[0]),
        ).fetchall()
    users = []
    for row in rows:
        user = _user(row)
        if role and role.lower() not in str(user["role"]).lower():
            continue
        user["schema_name"] = schema_name
        user["store_id"] = store_id
        user["store_name"] = store["name"]
        users.append(user)
    return users


def create_store_user(
    store_id: int, email: str, password: str, role: str = "admin"
) -> dict | None:
    store = get_store(store_id)
    if not store:
        return None
    schema_name = store["schema_name"]
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        raise StoreUserCreateError("This store has no schema.")
    with billing() as conn:
        _create_store_schema(conn, schema_name)
        branch = _store_branch(conn, schema_name, store)
        if not branch or not branch[1]:
            raise StoreUserCreateError("This store is not linked to a branch code.")
        exists = conn.execute(
            sql.SQL("SELECT 1 FROM {}.users WHERE lower(email) = lower(%s)").format(
                sql.Identifier(schema_name)
            ),
            (email,),
        ).fetchone()
        if exists:
            raise StoreUserCreateError("That email is already used in this store.")
        role_row = conn.execute(
            """
            SELECT name, description
            FROM superadmin.role
            WHERE lower(name) = lower(%s) AND lower(status) = 'active'
            """,
            (role,),
        ).fetchone()
        if not role_row:
            raise StoreUserCreateError("Choose an active role.")
        role_name = role_row[0]
        if len(role_name) > 10:
            raise StoreUserCreateError("Store roles must be 10 characters or fewer.")

        schema = sql.Identifier(schema_name)
        admin_only = _is_admin_login_role(role_name)
        role_id = None
        if not admin_only:
            store_role = conn.execute(
                sql.SQL(
                    """
                    SELECT id
                    FROM {}.roles
                    WHERE lower(role_name) = lower(%s)
                    ORDER BY id
                    LIMIT 1
                    """
                ).format(schema),
                (role_name,),
            ).fetchone()
            if store_role:
                role_id = store_role[0]
            else:
                role_id = conn.execute(
                    sql.SQL(
                        """
                        INSERT INTO {}.roles (role_name, description)
                        VALUES (%s, %s)
                        RETURNING id
                        """
                    ).format(schema),
                    (role_name, (role_row[1] or "")[:20]),
                ).fetchone()[0]

        user_id = None
        for _ in range(5):
            candidate = secrets.token_hex(5)
            if not conn.execute(
                sql.SQL("SELECT 1 FROM {}.users WHERE id = %s").format(schema),
                (candidate,),
            ).fetchone():
                user_id = candidate
                break
        if user_id is None:
            raise StoreUserCreateError("Could not allocate a user ID. Please try again.")
        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.users (id, email, password_hash, role, status, branch_id)
                VALUES (%s, %s, %s, %s, 'active', %s)
                RETURNING id, email, role, created_at, status
                """
            ).format(schema),
            (user_id, email, hash_password(password), role_name, branch[0]),
        ).fetchone()
        # Admin logins stay in users only. Staff / cashier / manager still get staff rows.
        if not admin_only:
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.staff (employee_id, designation, status)
                    VALUES (%s, %s, 'active')
                    """
                ).format(schema),
                (user_id, role_name),
            )
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.staff_branches (staff_id, branch_id, role_id)
                    VALUES (%s, %s, %s)
                    """
                ).format(schema),
                (user_id, branch[1], role_id),
            )
    user = _user(row)
    user["schema_name"] = schema_name
    user["store_id"] = store_id
    user["store_name"] = store["name"]
    return user


def set_store_user_status(store_id: int, user_id: str, status: str) -> dict | None:
    next_status = _normalize_user_status(status)
    store = get_store(store_id)
    if not store:
        return None
    schema_name = store["schema_name"]
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        raise StoreUserCreateError("This store has no schema.")
    with billing() as conn:
        _create_store_schema(conn, schema_name)
        branch = _store_branch(conn, schema_name, store)
        if not branch or not branch[1]:
            raise StoreUserCreateError("This store is not linked to a branch code.")
        membership = conn.execute(
            sql.SQL(
                """
                SELECT 1
                FROM {}.staff_branches
                WHERE staff_id = %s AND branch_id = %s
                """
            ).format(sql.Identifier(schema_name)),
            (user_id, branch[1]),
        ).fetchone()
        current = conn.execute(
            sql.SQL(
                """
                SELECT id, email, role, created_at, status
                FROM {}.users
                WHERE id = %s
                """
            ).format(sql.Identifier(schema_name)),
            (user_id,),
        ).fetchone()
        if not current:
            return None
        if not membership and not _is_admin_login_role(str(current[2] or "")):
            return None
        row = conn.execute(
            sql.SQL(
                """
                UPDATE {}.users
                SET status = %s
                WHERE id = %s
                RETURNING id, email, role, created_at, status
                """
            ).format(sql.Identifier(schema_name)),
            (next_status, user_id),
        ).fetchone()
        if row and membership:
            conn.execute(
                sql.SQL(
                    "UPDATE {}.staff SET status = %s WHERE employee_id = %s"
                ).format(sql.Identifier(schema_name)),
                (next_status, user_id),
            )
    if not row:
        return None
    user = _user(row)
    user["schema_name"] = schema_name
    user["store_id"] = store_id
    user["store_name"] = store["name"]
    return user


def delete_store(store_id: int) -> bool:
    store = get_store(store_id)
    if not store:
        return False
    schema_name = store["schema_name"]
    with billing() as conn:
        if store["branch_id"] and schema_name and schema_name not in RESERVED_SCHEMAS:
            conn.execute(
                sql.SQL("UPDATE {}.branches SET is_active = FALSE WHERE id = %s").format(
                    sql.Identifier(schema_name)
                ),
                (store["branch_id"],),
            )
        deleted = conn.execute(
            "DELETE FROM superadmin.store WHERE id = %s RETURNING id",
            (store_id,),
        ).fetchone()
    return deleted is not None


def update_store(store_id: int, name: str, organization_id: int) -> dict | None:
    store = get_store(store_id)
    if not store:
        return None
    if organization_id != store["organization_id"]:
        raise BranchCreateError("A branch cannot be moved to another organization.")
    if not get_organization(organization_id):
        return None
    with billing() as conn:
        schema_name = store["schema_name"]
        if (
            store["branch_id"]
            and schema_name
            and schema_name not in RESERVED_SCHEMAS
        ):
            conn.execute(
                sql.SQL("UPDATE {}.branches SET branch_name = %s WHERE id = %s").format(
                    sql.Identifier(schema_name)
                ),
                (name, store["branch_id"]),
            )
        updated = conn.execute(
            """
            UPDATE superadmin.store
            SET name = %s
            WHERE id = %s
            RETURNING id
            """,
            (name, store_id),
        ).fetchone()
    if not updated:
        return None
    return get_store(store_id)


def get_store(store_id: int) -> dict | None:
    with billing() as conn:
        row = conn.execute(
            """
            SELECT s.id, s.name, s.organization_id, o.name, s.created_at, s.schema_name,
                   s.branch_id
            FROM superadmin.store AS s
            JOIN superadmin.organization AS o ON o.id = s.organization_id
            WHERE s.id = %s
            """,
            (store_id,),
        ).fetchone()
    if not row:
        return None
    return _store(row)


def get_store_by_schema(schema_name: str) -> dict | None:
    needle = (schema_name or "").strip()
    if not needle or needle in RESERVED_SCHEMAS:
        return None
    with billing() as conn:
        row = conn.execute(
            """
            SELECT s.id, s.name, s.organization_id, o.name, s.created_at, s.schema_name,
                   s.branch_id
            FROM superadmin.store AS s
            JOIN superadmin.organization AS o ON o.id = s.organization_id
            WHERE s.schema_name = %s
            """,
            (needle,),
        ).fetchone()
    if not row:
        return None
    return _store(row)


class InventoryError(Exception):
    """Raised when an inventory request cannot be completed."""
    pass


INVENTORY_SELECT = """
    id, name, sku, category, quantity, unit, reorder_level,
    unit_cost, prep_minutes, image_url, notes, status, created_at, stock_mode
"""

def _inventory_item(row, schema_name: str = "") -> dict:
    quantity = float(row[4] or 0)
    reorder = float(row[6] or 0)
    unit_cost = float(row[7] or 0)
    unit = row[5] or "pcs"
    created = row[12]
    if hasattr(created, "isoformat"):
        created = created.isoformat()
    return {
        "id": row[0],
        "name": row[1],
        "sku": row[2] or "",
        "category": row[3] or "General",
        "quantity": quantity,
        "unit": unit,
        "reorder_level": reorder,
        "unit_cost": unit_cost,
        "prep_minutes": int(row[8] or 0),
        "image_url": row[9] or "",
        "notes": row[10] or "",
        "status": row[11] or "active",
        "created_at": str(created),
        "stock": f"{quantity:g} {unit}",
        "reorder": f"{reorder:g} {unit}",
        "value": round(quantity * unit_cost, 2),
        "low": 0 < quantity <= reorder,
        "out_of_stock": quantity <= 0,
        "schema_name": schema_name,
        "supplier_id": 0,
        "supplier_name": "",
        "stock_mode": (row[13] if len(row) > 13 else None) or "produced",
        "uses_materials": False,
    }


def _require_text(conn, schema_name: str, table: str, column: str):
    schema = sql.Identifier(schema_name)
    relation = sql.Identifier(table)
    field = sql.Identifier(column)
    conn.execute(
        sql.SQL("UPDATE {}.{} SET {} = '' WHERE {} IS NULL").format(schema, relation, field, field)
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET DEFAULT ''").format(schema, relation, field)
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET NOT NULL").format(schema, relation, field)
    )


_inventory_ready: set[str] = set()


def _ensure_inventory(conn, schema_name: str):
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        raise InventoryError("Invalid store schema.")
    if schema_name in _inventory_ready:
        return
    present = conn.execute(
        """
        SELECT COUNT(*)
        FROM information_schema.tables
        WHERE table_schema = %s
          AND table_name IN ('inventory_management', 'inventory_movements', 'categories', 'suppliers')
        """,
        (schema_name,),
    ).fetchone()[0]
    if int(present or 0) >= 4:
        conn.execute(
            sql.SQL(
                "ALTER TABLE {}.inventory_management ADD COLUMN IF NOT EXISTS stock_mode VARCHAR(20) NOT NULL DEFAULT 'produced'"
            ).format(sql.Identifier(schema_name))
        )
        _inventory_ready.add(schema_name)
        return
    _create_store_schema(conn, schema_name)
    schema = sql.Identifier(schema_name)
    ready = conn.execute(
        "SELECT to_regclass(%s)",
        (f"{schema_name}.inventory_management",),
    ).fetchone()[0]
    if not ready:
        conn.execute(
            sql.SQL(
                """
                CREATE TABLE IF NOT EXISTS {}.inventory_management (
                    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    name VARCHAR(200) NOT NULL,
                    sku VARCHAR(100) NOT NULL DEFAULT '',
                    category VARCHAR(80) NOT NULL DEFAULT 'General',
                    quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
                    unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
                    reorder_level NUMERIC(12,3) NOT NULL DEFAULT 0,
                    unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
                    prep_minutes INTEGER NOT NULL DEFAULT 0,
                    image_url TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    status VARCHAR(20) NOT NULL DEFAULT 'active',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            ).format(schema)
        )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.inventory_movements (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                inventory_id BIGINT NOT NULL,
                change_qty NUMERIC(12,3) NOT NULL,
                balance_after NUMERIC(12,3) NOT NULL,
                reason TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            "ALTER TABLE {}.inventory_management ADD COLUMN IF NOT EXISTS stock_mode VARCHAR(20) NOT NULL DEFAULT 'produced'"
        ).format(schema)
    )
    _ensure_categories(conn, schema_name)
    for table, column in (
        ("categories", "category_name"),
        ("suppliers", "contact_person"),
        ("suppliers", "phone"),
        ("suppliers", "email"),
        ("suppliers", "address"),
        ("suppliers", "gst_number"),
    ):
        conn.execute("SAVEPOINT inventory_require")
        try:
            _require_text(conn, schema_name, table, column)
            conn.execute("RELEASE SAVEPOINT inventory_require")
        except Exception:
            conn.execute("ROLLBACK TO SAVEPOINT inventory_require")
    for column, fill in (("is_active", "true"), ("created_at", "CURRENT_TIMESTAMP")):
        conn.execute("SAVEPOINT inventory_require")
        try:
            _require_filled(conn, schema_name, "suppliers", column, fill)
            conn.execute("RELEASE SAVEPOINT inventory_require")
        except Exception:
            conn.execute("ROLLBACK TO SAVEPOINT inventory_require")
    _inventory_ready.add(schema_name)


def _require_filled(conn, schema_name: str, table: str, column: str, fill: str):
    schema = sql.Identifier(schema_name)
    relation = sql.Identifier(table)
    field = sql.Identifier(column)
    expression = sql.SQL(fill)
    conn.execute(
        sql.SQL("UPDATE {}.{} SET {} = {} WHERE {} IS NULL").format(
            schema, relation, field, expression, field
        )
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET DEFAULT {}").format(
            schema, relation, field, expression
        )
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.{} ALTER COLUMN {} SET NOT NULL").format(schema, relation, field)
    )


_categories_ready: set[str] = set()


def _ensure_categories(conn, schema_name: str):
    if schema_name in _categories_ready:
        return
    schema = sql.Identifier(schema_name)
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.categories (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                category_name VARCHAR(80) NOT NULL DEFAULT ''
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            "ALTER TABLE {}.categories ALTER COLUMN category_name TYPE VARCHAR(80)"
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            "ALTER TABLE {}.categories ADD COLUMN IF NOT EXISTS stock_type VARCHAR(20) NOT NULL DEFAULT 'item'"
        ).format(schema)
    )
    _categories_ready.add(schema_name)


def list_inventory_categories(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema_name = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_categories(conn, schema_name)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT id, category_name, COALESCE(stock_type, 'item')
                FROM {}.categories
                WHERE category_name IS NOT NULL AND btrim(category_name) <> ''
                ORDER BY category_name
                """
            ).format(sql.Identifier(schema_name))
        ).fetchall()
    return [{"id": row[0], "category_name": row[1], "stock_type": row[2] or "item"} for row in rows]


def create_inventory_category(
    name: str,
    store_id: int | None = None,
    schema_name: str = "",
    stock_type: str = "item",
) -> dict:
    category_name = (name or "").strip()
    if not category_name:
        raise InventoryError("Enter a category name.")
    if len(category_name) > 80:
        raise InventoryError("Use a category name of 80 characters or less.")
    kind = (stock_type or "item").strip().lower()
    if kind not in ("item", "material"):
        raise InventoryError("Choose item stock or raw material stock.")
    schema_name = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_categories(conn, schema_name)
        existing = conn.execute(
            sql.SQL(
                """
                SELECT id, category_name, COALESCE(stock_type, 'item')
                FROM {}.categories
                WHERE lower(category_name) = lower(%s) AND COALESCE(stock_type, 'item') = %s
                ORDER BY id
                LIMIT 1
                """
            ).format(sql.Identifier(schema_name)),
            (category_name, kind),
        ).fetchone()
        if existing:
            return {"id": existing[0], "category_name": existing[1], "stock_type": existing[2] or "item"}
        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.categories (category_name, stock_type)
                VALUES (%s, %s)
                RETURNING id, category_name, stock_type
                """
            ).format(sql.Identifier(schema_name)),
            (category_name, kind),
        ).fetchone()
    return {"id": row[0], "category_name": row[1], "stock_type": row[2] or kind}


def _resolve_inventory_schema(store_id: int | None = None, schema_name: str = "") -> str:
    if store_id:
        store = get_store(store_id)
        if not store:
            raise InventoryError("Store not found.")
        name = store.get("schema_name") or ""
        if not name:
            raise InventoryError("This store has no schema.")
        return name
    name = (schema_name or "").strip()
    if not name:
        raise InventoryError("Enter a schema name.")
    if name in RESERVED_SCHEMAS:
        raise InventoryError("Invalid store schema.")
    return name


def list_inventory(
    store_id: int | None = None,
    schema_name: str = "",
    category: str | None = None,
    low_only: bool = False,
    query: str = "",
) -> list[dict]:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        rows = conn.execute(
            sql.SQL(
                f"""
                SELECT {INVENTORY_SELECT}
                FROM {{}}.inventory_management
                WHERE lower(status) = 'active'
                ORDER BY name
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
    items = [_inventory_item(row, schema) for row in rows]
    try:
        from pages.materials import recipe_availability

        for item_id, state in recipe_availability(store_id=store_id, schema_name=schema).items():
            for item in items:
                if item["id"] != item_id:
                    continue
                item["uses_materials"] = True
                item["out_of_stock"] = bool(state["out_of_stock"])
                item["low"] = bool(state["low"]) and not item["out_of_stock"]
                item["missing_materials"] = list(state.get("missing") or [])
                item["makeable"] = int(state.get("makeable") or 0)
                item["quantity"] = 0
                item["stock"] = (
                    "Out: " + ", ".join(item["missing_materials"])
                    if item["out_of_stock"]
                    else "From raw materials"
                )
    except Exception:
        pass
    if category:
        needle = category.strip().lower()
        items = [item for item in items if item["category"].lower() == needle]
    if low_only:
        items = [item for item in items if item["low"]]
    if query.strip():
        needle = query.strip().lower()
        items = [
            item
            for item in items
            if needle in item["name"].lower()
            or needle in item["sku"].lower()
            or needle in item["category"].lower()
        ]
    return items


def inventory_summary(store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        row = conn.execute(
            sql.SQL(
                """
                SELECT
                    COUNT(*),
                    COUNT(*) FILTER (WHERE quantity <= reorder_level),
                    COALESCE(SUM(quantity * unit_cost), 0),
                    COUNT(DISTINCT category)
                FROM {}.inventory_management
                WHERE lower(status) = 'active'
                """
            ).format(sql.Identifier(schema))
        ).fetchone()
    return {
        "items": int(row[0] or 0),
        "low_stock": int(row[1] or 0),
        "stock_value": round(float(row[2] or 0), 2),
        "categories": int(row[3] or 0),
        "schema_name": schema,
    }


def get_inventory_item(
    item_id: int,
    store_id: int | None = None,
    schema_name: str = "",
) -> dict | None:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        row = conn.execute(
            sql.SQL(
                f"""
                SELECT {INVENTORY_SELECT}
                FROM {{}}.inventory_management
                WHERE id = %s AND lower(status) = 'active'
                """
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
    if not row:
        return None
    return _inventory_item(row, schema)


def create_inventory_item(
    name: str,
    category: str = "General",
    quantity: float = 0,
    unit: str = "pcs",
    reorder_level: float = 0,
    unit_cost: float = 0,
    sku: str = "",
    notes: str = "",
    prep_minutes: int = 0,
    image_url: str = "",
    store_id: int | None = None,
    schema_name: str = "",
    supplier_id: int | None = None,
) -> dict:
    del supplier_id
    schema = _resolve_inventory_schema(store_id, schema_name)
    next_name = name.strip()
    if not next_name:
        raise InventoryError("Enter an item name.")
    next_category = (category or "General").strip() or "General"
    next_unit = (unit or "pcs").strip() or "pcs"
    with billing() as conn:
        _ensure_inventory(conn, schema)
        row = conn.execute(
            sql.SQL(
                f"""
                INSERT INTO {{}}.inventory_management
                    (name, sku, category, quantity, unit, reorder_level, unit_cost, prep_minutes, image_url, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING {INVENTORY_SELECT}
                """
            ).format(sql.Identifier(schema)),
            (
                next_name,
                sku.strip(),
                next_category,
                quantity,
                next_unit,
                reorder_level,
                unit_cost,
                max(0, int(prep_minutes or 0)),
                (image_url or "").strip(),
                notes.strip(),
            ),
        ).fetchone()
        _record_movement(conn, schema, int(row[0]), float(quantity or 0), float(quantity or 0), "created")
    return _inventory_item(row, schema)


def _record_movement(conn, schema_name: str, item_id: int, change_qty: float, balance_after: float, reason: str):
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.inventory_movements
                (inventory_id, change_qty, balance_after, reason)
            VALUES (%s, %s, %s, %s)
            """
        ).format(sql.Identifier(schema_name)),
        (item_id, change_qty, balance_after, (reason or "").strip()),
    )


def update_inventory_item(
    item_id: int,
    name: str,
    category: str = "General",
    quantity: float = 0,
    unit: str = "pcs",
    reorder_level: float = 0,
    unit_cost: float = 0,
    sku: str = "",
    notes: str = "",
    prep_minutes: int = 0,
    image_url: str = "",
    store_id: int | None = None,
    schema_name: str = "",
    supplier_id: int | None = None,
) -> dict | None:
    del supplier_id
    schema = _resolve_inventory_schema(store_id, schema_name)
    next_name = name.strip()
    if not next_name:
        raise InventoryError("Enter an item name.")
    next_category = (category or "General").strip() or "General"
    next_unit = (unit or "pcs").strip() or "pcs"
    with billing() as conn:
        _ensure_inventory(conn, schema)
        previous = conn.execute(
            sql.SQL(
                "SELECT quantity FROM {}.inventory_management WHERE id = %s AND lower(status) = 'active'"
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
        row = conn.execute(
            sql.SQL(
                f"""
                UPDATE {{}}.inventory_management
                SET name = %s,
                    sku = %s,
                    category = %s,
                    quantity = %s,
                    unit = %s,
                    reorder_level = %s,
                    unit_cost = %s,
                    prep_minutes = %s,
                    image_url = %s,
                    notes = %s
                WHERE id = %s AND lower(status) = 'active'
                RETURNING {INVENTORY_SELECT}
                """
            ).format(sql.Identifier(schema)),
            (
                next_name,
                sku.strip(),
                next_category,
                quantity,
                next_unit,
                reorder_level,
                unit_cost,
                max(0, int(prep_minutes or 0)),
                (image_url or "").strip(),
                notes.strip(),
                item_id,
            ),
        ).fetchone()
        if row and previous is not None and float(previous[0] or 0) != float(quantity or 0):
            _record_movement(
                conn,
                schema,
                item_id,
                float(quantity or 0) - float(previous[0] or 0),
                float(quantity or 0),
                "updated",
            )
    if not row:
        return None
    return _inventory_item(row, schema)


def adjust_inventory_stock(
    item_id: int,
    mode: str,
    amount: float,
    reason: str = "",
    store_id: int | None = None,
    schema_name: str = "",
) -> dict | None:
    schema = _resolve_inventory_schema(store_id, schema_name)
    next_mode = (mode or "").strip().lower()
    if next_mode not in ("in", "out", "set"):
        raise InventoryError("Adjust mode must be in, out, or set.")
    if amount < 0:
        raise InventoryError("Enter a valid amount.")
    with billing() as conn:
        _ensure_inventory(conn, schema)
        current = conn.execute(
            sql.SQL(
                f"""
                SELECT {INVENTORY_SELECT}
                FROM {{}}.inventory_management
                WHERE id = %s AND lower(status) = 'active'
                """
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
        if not current:
            return None
        old_qty = float(current[4] or 0)
        if next_mode == "in":
            new_qty = old_qty + amount
        elif next_mode == "out":
            if amount > old_qty:
                raise InventoryError("Not enough stock for this adjustment.")
            new_qty = old_qty - amount
        else:
            new_qty = amount
        row = conn.execute(
            sql.SQL(
                f"""
                UPDATE {{}}.inventory_management
                SET quantity = %s
                WHERE id = %s
                RETURNING {INVENTORY_SELECT}
                """
            ).format(sql.Identifier(schema)),
            (new_qty, item_id),
        ).fetchone()
        _record_movement(conn, schema, item_id, new_qty - old_qty, new_qty, reason or next_mode)
    return _inventory_item(row, schema)


def list_inventory_movements(
    item_id: int,
    store_id: int | None = None,
    schema_name: str = "",
) -> list[dict] | None:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        exists = conn.execute(
            sql.SQL(
                "SELECT 1 FROM {}.inventory_management WHERE id = %s AND lower(status) = 'active'"
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
        if not exists:
            return None
        rows = conn.execute(
            sql.SQL(
                """
                SELECT id, inventory_id, change_qty, balance_after, reason, created_at
                FROM {}.inventory_movements
                WHERE inventory_id = %s
                ORDER BY id DESC
                """
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchall()
    return [
        {
            "id": row[0],
            "inventory_id": row[1],
            "change_qty": float(row[2] or 0),
            "balance_after": float(row[3] or 0),
            "reason": row[4] or "",
            "created_at": row[5].isoformat() if hasattr(row[5], "isoformat") else str(row[5]),
        }
        for row in rows
    ]


def list_store_inventory_movements(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT id, inventory_id, change_qty, balance_after, reason, created_at
                FROM {}.inventory_movements
                ORDER BY id
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
    return [
        {
            "id": row[0],
            "inventory_id": row[1],
            "change_qty": float(row[2] or 0),
            "balance_after": float(row[3] or 0),
            "reason": row[4] or "",
            "created_at": row[5].isoformat() if hasattr(row[5], "isoformat") else str(row[5]),
        }
        for row in rows
    ]


def delete_inventory_item(
    item_id: int,
    store_id: int | None = None,
    schema_name: str = "",
) -> bool:
    schema = _resolve_inventory_schema(store_id, schema_name)
    with billing() as conn:
        _ensure_inventory(conn, schema)
        row = conn.execute(
            sql.SQL(
                """
                UPDATE {}.inventory_management
                SET status = 'deleted'
                WHERE id = %s AND lower(status) = 'active'
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
    return row is not None


def database_status() -> dict:
    try:
        with billing() as conn:
            conn.execute("SELECT 1").fetchone()
            database = conn.execute("SELECT current_database()").fetchone()[0]
            users = conn.execute("SELECT COUNT(*) FROM superadmin.users").fetchone()[0]
        return {
            "ok": True,
            "connected": True,
            "database": database,
            "users": users,
        }
    except Exception as exc:
        message = str(exc)
        if "://" in message or "password" in message.lower():
            message = exc.__class__.__name__
        return {
            "ok": False,
            "connected": False,
            "error": message,
        }


def _user_schemas(conn) -> list[str]:
    rows = conn.execute(
        """
        SELECT table_schema
        FROM information_schema.tables
        WHERE table_name = 'users'
          AND table_type = 'BASE TABLE'
          AND table_schema NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
          AND table_schema NOT LIKE 'pg_temp%%'
          AND table_schema NOT LIKE 'pg_toast_temp%%'
        ORDER BY
          CASE
            WHEN table_schema = 'superadmin' THEN 0
            WHEN table_schema = 'public' THEN 1
            ELSE 2
          END,
          table_schema
        """
    ).fetchall()
    return [row[0] for row in rows]


def _store_from_user_branch(conn, email: str, schema_name: str) -> int | None:
    """Match the login row's branch_id to the store. Older rows have no branch."""
    has_column = conn.execute(
        """
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = %s AND table_name = 'users' AND column_name = 'branch_id'
        """,
        (schema_name,),
    ).fetchone()
    if not has_column:
        return None
    row = conn.execute(
        sql.SQL(
            """
            SELECT st.id
            FROM {}.users AS u
            JOIN superadmin.store AS st
              ON st.branch_id = u.branch_id AND st.schema_name = %s
            WHERE lower(u.email) = lower(%s)
              AND u.branch_id IS NOT NULL
            ORDER BY st.id
            LIMIT 1
            """
        ).format(sql.Identifier(schema_name)),
        (schema_name, email),
    ).fetchone()
    return int(row[0]) if row else None


def find_store_for_user(email: str, schema_name: str) -> int:
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        return 0
    with billing() as conn:
        linked = _store_from_user_branch(conn, email, schema_name)
        if linked:
            return linked
        has_memberships = conn.execute(
            """
            SELECT EXISTS (
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = %s
                  AND table_name = 'staff_branches'
                  AND table_type = 'BASE TABLE'
            )
            """,
            (schema_name,),
        ).fetchone()[0]
        if has_memberships:
            row = conn.execute(
                sql.SQL(
                    """
                    SELECT st.id
                    FROM {}.users AS u
                    JOIN {}.staff AS s ON s.employee_id = u.id
                    JOIN {}.staff_branches AS sb ON sb.staff_id = s.employee_id
                    JOIN {}.branches AS b ON b.branch_code = sb.branch_id
                    JOIN superadmin.store AS st
                      ON st.branch_id = b.id AND st.schema_name = %s
                    WHERE lower(u.email) = lower(%s) AND b.is_active IS TRUE
                    ORDER BY st.id
                    LIMIT 1
                    """
                ).format(*(sql.Identifier(schema_name) for _ in range(4))),
                (schema_name, email),
            ).fetchone()
            if row:
                return int(row[0])
        # Admin users may exist only in users (no staff row).
        fallback = conn.execute(
            """
            SELECT id
            FROM superadmin.store
            WHERE schema_name = %s
            ORDER BY id
            LIMIT 1
            """,
            (schema_name,),
        ).fetchone()
    return int(fallback[0]) if fallback else 0


def find_login(email: str, password: str) -> dict:
    """Check the password on its own connection so a store sync cannot hold up sign-in."""
    password_hash = hash_password(password)
    matched_user = None
    conn = connect("billing")
    try:
        for schema_name in _user_schemas(conn):
            conn.execute("SAVEPOINT login_schema")
            try:
                row = conn.execute(
                    sql.SQL(
                        """
                        SELECT password_hash, role, COALESCE(status, 'active')
                        FROM {}.users
                        WHERE lower(email) = lower(%s)
                        """
                    ).format(sql.Identifier(schema_name)),
                    (email,),
                ).fetchone()
                conn.execute("RELEASE SAVEPOINT login_schema")
            except Exception:
                conn.execute("ROLLBACK TO SAVEPOINT login_schema")
                continue
            if not row or row[0] != password_hash:
                continue
            status = (row[2] or "active").lower()
            if status != "active":
                return {
                    "ok": False,
                    "role": "home",
                    "schema": schema_name,
                    "status": status,
                }
            matched_user = (row[1], schema_name, _store_id_on_conn(conn, email, schema_name))
            break
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
    if not matched_user:
        return {"ok": False, "role": "home", "schema": "", "status": ""}
    role, schema_name, store_id = matched_user
    return {
        "ok": True,
        "role": role,
        "schema": schema_name,
        "status": "active",
        "store_id": store_id,
    }


def _store_id_on_conn(conn, email: str, schema_name: str) -> int:
    if not schema_name or schema_name in RESERVED_SCHEMAS:
        return 0
    conn.execute("SAVEPOINT login_store")
    try:
        linked = _store_from_user_branch(conn, email, schema_name)
        if linked:
            conn.execute("RELEASE SAVEPOINT login_store")
            return linked
        row = conn.execute(
            sql.SQL(
                """
                SELECT st.id
                FROM {}.users AS u
                JOIN {}.staff AS s ON s.employee_id = u.id
                JOIN {}.staff_branches AS sb ON sb.staff_id = s.employee_id
                JOIN {}.branches AS b ON b.branch_code = sb.branch_id
                JOIN superadmin.store AS st
                  ON st.branch_id = b.id AND st.schema_name = %s
                WHERE lower(u.email) = lower(%s) AND b.is_active IS TRUE
                ORDER BY st.id
                LIMIT 1
                """
            ).format(*(sql.Identifier(schema_name) for _ in range(4))),
            (schema_name, email),
        ).fetchone()
        if row:
            conn.execute("RELEASE SAVEPOINT login_store")
            return int(row[0])
        fallback = conn.execute(
            """
            SELECT id
            FROM superadmin.store
            WHERE schema_name = %s
            ORDER BY id
            LIMIT 1
            """,
            (schema_name,),
        ).fetchone()
        conn.execute("RELEASE SAVEPOINT login_store")
        return int(fallback[0]) if fallback else 0
    except Exception:
        conn.execute("ROLLBACK TO SAVEPOINT login_store")
        return 0


class KotError(Exception):
    pass


def _resolve_kot_schema(store_id: int | None = None, schema_name: str = "") -> str:
    if store_id:
        store = get_store(store_id)
        if not store:
            raise KotError("Store not found.")
        name = store.get("schema_name") or ""
        if not name:
            raise KotError("This store has no schema.")
        return name
    name = (schema_name or "").strip()
    if not name or name in RESERVED_SCHEMAS or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
        raise KotError("Invalid store schema.")
    return name


def _ensure_kot(conn, schema_name: str):
    schema = sql.Identifier(_resolve_kot_schema(schema_name=schema_name))
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.kot_tickets (
                id VARCHAR(40) PRIMARY KEY,
                order_type VARCHAR(40) NOT NULL DEFAULT '',
                place VARCHAR(80) NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'New',
                items JSONB NOT NULL DEFAULT '[]'::jsonb,
                done_at VARCHAR(40) NOT NULL DEFAULT '',
                created_on DATE NOT NULL DEFAULT CURRENT_DATE,
                completed_on DATE,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )


def _kot_ticket(row) -> dict:
    created = row[6].isoformat() if hasattr(row[6], "isoformat") else str(row[6] or "")
    completed = row[7].isoformat() if hasattr(row[7], "isoformat") else (str(row[7]) if row[7] else "")
    items = row[4] if isinstance(row[4], list) else []
    return {
        "id": row[0],
        "type": row[1] or "",
        "place": row[2] or "",
        "status": row[3] or "New",
        "items": items,
        "doneAt": row[5] or "",
        "createdOn": created[:10],
        "completedOn": completed[:10],
    }


def list_kot_tickets(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_kot(conn, schema_name)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT id, order_type, place, status, items, done_at, created_on, completed_on
                FROM {}.kot_tickets
                ORDER BY created_on DESC, id DESC
                """
            ).format(schema)
        ).fetchall()
    return [_kot_ticket(row) for row in rows]


def save_kot_ticket(ticket: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    schema = sql.Identifier(schema_name)
    ticket_id = str(ticket.get("id") or "").strip()
    if not ticket_id:
        raise KotError("KOT id is missing.")
    completed = str(ticket.get("completedOn") or "").strip() or None
    created = str(ticket.get("createdOn") or "").strip() or None
    with billing() as conn:
        _ensure_kot(conn, schema_name)
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.kot_tickets
                    (id, order_type, place, status, items, done_at, created_on, completed_on, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, COALESCE(%s::date, CURRENT_DATE), %s::date, CURRENT_TIMESTAMP)
                ON CONFLICT (id) DO UPDATE SET
                    order_type = EXCLUDED.order_type,
                    place = EXCLUDED.place,
                    status = EXCLUDED.status,
                    items = EXCLUDED.items,
                    done_at = EXCLUDED.done_at,
                    completed_on = EXCLUDED.completed_on,
                    updated_at = CURRENT_TIMESTAMP
                """
            ).format(schema),
            (
                ticket_id,
                str(ticket.get("type") or ""),
                str(ticket.get("place") or ""),
                str(ticket.get("status") or "New"),
                Json(ticket.get("items") or []),
                str(ticket.get("doneAt") or ""),
                created,
                completed,
            ),
        )
        row = conn.execute(
            sql.SQL(
                """
                SELECT id, order_type, place, status, items, done_at, created_on, completed_on
                FROM {}.kot_tickets WHERE id = %s
                """
            ).format(schema),
            (ticket_id,),
        ).fetchone()
    return _kot_ticket(row)


def delete_kot_ticket(ticket_id: str, store_id: int | None = None, schema_name: str = "") -> bool:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_kot(conn, schema_name)
        deleted = conn.execute(
            sql.SQL("DELETE FROM {}.kot_tickets WHERE id = %s").format(schema),
            (ticket_id,),
        )
    return deleted.rowcount > 0


def _ensure_store_modules(conn, schema_name: str):
    schema = sql.Identifier(_resolve_kot_schema(schema_name=schema_name))
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.store_modules (
                module VARCHAR(40) PRIMARY KEY,
                payload JSONB NOT NULL DEFAULT '{{}}'::jsonb,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )


def list_store_modules(store_id: int | None = None, schema_name: str = "") -> dict:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_store_modules(conn, schema_name)
        rows = conn.execute(
            sql.SQL("SELECT module, payload FROM {}.store_modules").format(schema)
        ).fetchall()
    return {row[0]: row[1] for row in rows}


def save_store_module(module: str, payload, store_id: int | None = None, schema_name: str = "") -> dict:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    name = (module or "").strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,39}", name):
        raise KotError("Invalid module name.")
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_store_modules(conn, schema_name)
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.store_modules (module, payload, updated_at)
                VALUES (%s, %s, CURRENT_TIMESTAMP)
                ON CONFLICT (module) DO UPDATE SET
                    payload = EXCLUDED.payload,
                    updated_at = CURRENT_TIMESTAMP
                """
            ).format(schema),
            (name, Json(payload if payload is not None else {})),
        )
    return {"module": name, "payload": payload}


def _ensure_app_records(conn, schema_name: str):
    schema = sql.Identifier(_resolve_kot_schema(schema_name=schema_name))
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.app_records (
                module VARCHAR(40) NOT NULL,
                record_id VARCHAR(80) NOT NULL,
                payload JSONB NOT NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (module, record_id)
            )
            """
        ).format(schema)
    )


def _record_key(index: int, row) -> str:
    if isinstance(row, dict):
        for key in ("id", "name", "title", "label", "note"):
            value = row.get(key)
            if value:
                return str(value)[:80]
    return f"{index:04d}"


def _seed_keliven_records(conn, schema_name: str):
    if schema_name != "keliven":
        return
    schema = sql.Identifier(schema_name)
    count = conn.execute(
        sql.SQL("SELECT COUNT(*) FROM {}.app_records").format(schema)
    ).fetchone()[0]
    if count:
        return
    path = Path(__file__).resolve().parent / "sql" / "keliven_app_records.json"
    modules = json.loads(path.read_text(encoding="utf-8"))
    for module, rows in modules.items():
        for index, row in enumerate(rows):
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.app_records (module, record_id, payload)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (module, record_id) DO NOTHING
                    """
                ).format(schema),
                (module[:40], _record_key(index, row), Json(row)),
            )


def list_app_record_snapshot(store_id: int | None = None, schema_name: str = "", since: dict | None = None) -> dict:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_app_records(conn, schema_name)
        _seed_keliven_records(conn, schema_name)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT module, payload, updated_at
                FROM {}.app_records
                ORDER BY module, record_id
                """
            ).format(schema)
        ).fetchall()
    modules: dict[str, list] = {}
    stamps: dict[str, str] = {}
    for module, payload, updated_at in rows:
        stamp = updated_at.isoformat() if updated_at is not None else ""
        current = stamps.get(module)
        if current is None or stamp > current:
            stamps[module] = stamp
        modules.setdefault(module, []).append(payload)
    if since:
        modules = {
            module: payloads
            for module, payloads in modules.items()
            if since.get(module) != stamps.get(module)
        }
    return {"modules": modules, "stamps": stamps}


def list_app_records(module: str, store_id: int | None = None, schema_name: str = "") -> list:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    name = (module or "").strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,39}", name):
        raise KotError("Invalid module name.")
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_app_records(conn, schema_name)
        _seed_keliven_records(conn, schema_name)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT payload FROM {}.app_records
                WHERE module = %s
                ORDER BY record_id
                """
            ).format(schema),
            (name,),
        ).fetchall()
    return [row[0] for row in rows]


def save_app_records(module: str, rows, store_id: int | None = None, schema_name: str = "") -> list:
    schema_name = _resolve_kot_schema(store_id, schema_name)
    name = (module or "").strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,39}", name):
        raise KotError("Invalid module name.")
    if not isinstance(rows, list):
        raise KotError("Records must be a list.")
    schema = sql.Identifier(schema_name)
    with billing() as conn:
        _ensure_app_records(conn, schema_name)
        conn.execute(
            sql.SQL("DELETE FROM {}.app_records WHERE module = %s").format(schema),
            (name,),
        )
        for index, row in enumerate(rows):
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.app_records (module, record_id, payload)
                    VALUES (%s, %s, %s)
                    """
                ).format(schema),
                (name, _record_key(index, row), Json(row)),
            )
    return rows


def find_role(email: str, password: str) -> str:
    return find_login(email, password)["role"]
