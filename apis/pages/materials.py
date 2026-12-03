"""Raw materials, product recipes, production, and sale deductions."""

import json
from datetime import datetime, timezone

from psycopg import sql
from psycopg.errors import UniqueViolation

from db import InventoryError, _ensure_inventory, _record_movement, _resolve_inventory_schema, billing

_UNITS = {
    "g": ("weight", 1.0),
    "gram": ("weight", 1.0),
    "grams": ("weight", 1.0),
    "kg": ("weight", 1000.0),
    "kilogram": ("weight", 1000.0),
    "kilograms": ("weight", 1000.0),
    "ml": ("volume", 1.0),
    "milliliter": ("volume", 1.0),
    "milliliters": ("volume", 1.0),
    "l": ("volume", 1000.0),
    "liter": ("volume", 1000.0),
    "litre": ("volume", 1000.0),
    "liters": ("volume", 1000.0),
    "litres": ("volume", 1000.0),
    "pcs": ("count", 1.0),
    "pc": ("count", 1.0),
    "piece": ("count", 1.0),
    "pieces": ("count", 1.0),
}
_CANON = {
    "g": "g",
    "gram": "g",
    "grams": "g",
    "kg": "kg",
    "kilogram": "kg",
    "kilograms": "kg",
    "ml": "ml",
    "milliliter": "ml",
    "milliliters": "ml",
    "l": "l",
    "liter": "l",
    "litre": "l",
    "liters": "l",
    "litres": "l",
    "pcs": "pcs",
    "pc": "pcs",
    "piece": "pcs",
    "pieces": "pcs",
}


class MaterialShortage(InventoryError):
    def __init__(self, shortages: list[dict]):
        self.shortages = shortages
        super().__init__("Not enough raw material.")


def canonical_unit(unit: str) -> str:
    key = (unit or "").strip().lower()
    if key in _CANON:
        return _CANON[key]
    cleaned = "".join(ch for ch in key if ch.isalnum())[:12]
    if not cleaned:
        raise InventoryError("Choose a unit such as kilogram, gram, ml, litre, or piece.")
    return cleaned


def to_base(quantity: float, unit: str) -> tuple[str, float]:
    key = canonical_unit(unit)
    if key not in _UNITS:
        return key, round(float(quantity), 6)
    family, factor = _UNITS[key]
    return family, round(float(quantity) * factor, 6)


def from_base(base_qty: float, unit: str) -> float:
    key = canonical_unit(unit)
    if key not in _UNITS:
        return round(float(base_qty), 6)
    _family, factor = _UNITS[key]
    return round(float(base_qty) / factor, 6)


_materials_ready: set[str] = set()


def _ensure_materials(conn, schema_name: str):
    if schema_name in _materials_ready:
        return
    _ensure_inventory(conn, schema_name)
    schema = sql.Identifier(schema_name)
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.raw_materials (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                name VARCHAR(200) NOT NULL,
                category VARCHAR(80) NOT NULL DEFAULT 'General',
                unit VARCHAR(20) NOT NULL,
                quantity NUMERIC(14,3) NOT NULL DEFAULT 0,
                reorder_level NUMERIC(14,3) NOT NULL DEFAULT 0,
                unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
                supplier_name VARCHAR(200) NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'active',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.preparation_materials (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                inventory_id BIGINT NOT NULL,
                material_id BIGINT NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                unit VARCHAR(20) NOT NULL,
                UNIQUE (inventory_id, material_id)
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS preparation_materials_item_material
            ON {}.preparation_materials (inventory_id, material_id)
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.recipe_versions (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                inventory_id BIGINT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.recipe_version_lines (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                version_id BIGINT NOT NULL,
                material_id BIGINT NOT NULL,
                material_name VARCHAR(200) NOT NULL DEFAULT '',
                quantity NUMERIC(14,3) NOT NULL,
                unit VARCHAR(20) NOT NULL
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.production_records (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                inventory_id BIGINT NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                version_id BIGINT NOT NULL DEFAULT 0,
                actor VARCHAR(200) NOT NULL DEFAULT '',
                idempotency_key VARCHAR(120) NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS production_idempotency
            ON {}.production_records (idempotency_key)
            WHERE idempotency_key <> ''
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.raw_material_txns (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                material_id BIGINT NOT NULL,
                material_name VARCHAR(200) NOT NULL DEFAULT '',
                txn_type VARCHAR(40) NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                previous_qty NUMERIC(14,3) NOT NULL,
                balance_after NUMERIC(14,3) NOT NULL,
                reference_type VARCHAR(40) NOT NULL DEFAULT '',
                reference_id VARCHAR(80) NOT NULL DEFAULT '',
                actor VARCHAR(200) NOT NULL DEFAULT '',
                remark VARCHAR(300) NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.raw_material_txns ADD COLUMN IF NOT EXISTS remark VARCHAR(300) NOT NULL DEFAULT ''").format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.stock_adjustments (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                client_id VARCHAR(80) NOT NULL DEFAULT '',
                target_kind VARCHAR(20) NOT NULL,
                target_id BIGINT NOT NULL,
                target_name VARCHAR(200) NOT NULL DEFAULT '',
                category VARCHAR(80) NOT NULL DEFAULT '',
                unit VARCHAR(20) NOT NULL DEFAULT '',
                adjust_type VARCHAR(20) NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                reason VARCHAR(300) NOT NULL DEFAULT '',
                actor VARCHAR(200) NOT NULL DEFAULT '',
                unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
                reverted BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS stock_adjustments_client
            ON {}.stock_adjustments (client_id)
            WHERE client_id <> ''
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.raw_material_purchases (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                material_id BIGINT NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
                supplier_name VARCHAR(200) NOT NULL DEFAULT '',
                actor VARCHAR(200) NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.sale_stock_applies (
                sale_id VARCHAR(80) PRIMARY KEY,
                payload TEXT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        ).format(schema)
    )
    conn.execute(
        sql.SQL("ALTER TABLE {}.raw_materials ADD COLUMN IF NOT EXISTS expiry_date DATE").format(schema)
    )
    conn.execute(
        sql.SQL(
            """
            CREATE TABLE IF NOT EXISTS {}.purchase_orders (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                po_no VARCHAR(40) NOT NULL DEFAULT '',
                supplier_name VARCHAR(200) NOT NULL DEFAULT '',
                material_id BIGINT NOT NULL,
                quantity NUMERIC(14,3) NOT NULL,
                unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
                status VARCHAR(20) NOT NULL DEFAULT 'pending',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                received_at TIMESTAMPTZ
            )
            """
        ).format(schema)
    )
    _materials_ready.add(schema_name)


def _schema(store_id, schema_name: str) -> str:
    return _resolve_inventory_schema(store_id, schema_name)


def _iso(value) -> str:
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value or "")


def _material_row(row) -> dict:
    quantity = float(row[4] or 0)
    cost = float(row[6] or 0)
    return {
        "id": row[0],
        "name": row[1],
        "category": row[2] or "General",
        "unit": row[3],
        "quantity": quantity,
        "reorder_level": float(row[5] or 0),
        "unit_cost": cost,
        "supplier_name": row[7] or "",
        "status": row[8] or "active",
        "created_at": _iso(row[9]),
        "expiry_date": _iso(row[10])[:10] if len(row) > 10 and row[10] else "",
        "stock_value": round(quantity * cost, 2),
        "low": 0 < quantity <= float(row[5] or 0),
        "out_of_stock": quantity <= 0,
    }


_MATERIAL_COLS = """
    id, name, category, unit, quantity, reorder_level, unit_cost, supplier_name, status, created_at, expiry_date
"""


def list_materials(store_id: int | None = None, schema_name: str = "", query: str = "") -> list[dict]:
    schema = _schema(store_id, schema_name)
    needle = f"%{query.strip().lower()}%"
    with billing() as conn:
        _ensure_materials(conn, schema)
        rows = conn.execute(
            sql.SQL(
                f"""
                SELECT {_MATERIAL_COLS}
                FROM {{}}.raw_materials
                WHERE lower(status) = 'active'
                  AND (%s = '' OR lower(name) LIKE %s OR lower(category) LIKE %s OR lower(supplier_name) LIKE %s)
                ORDER BY name
                """
            ).format(sql.Identifier(schema)),
            (query.strip().lower(), needle, needle, needle),
        ).fetchall()
    return [_material_row(row) for row in rows]


def _expiry_value(value):
    text = str(value or "").strip()
    return text[:10] if text else None


def _write_material(conn, schema: str, name, category, unit, quantity, reorder, cost, supplier, material_id=None, expiry=None, set_expiry=False):
    next_name = (name or "").strip()
    if not next_name:
        raise InventoryError("Enter a material name.")
    next_unit = canonical_unit(unit)
    values = (
        next_name,
        (category or "General").strip() or "General",
        next_unit,
        float(quantity or 0),
        float(reorder or 0),
        float(cost or 0),
        (supplier or "").strip(),
    )
    if any(number < 0 for number in values[3:6]):
        raise InventoryError("Stock, reorder, and price must be zero or more.")
    if material_id:
        row = conn.execute(
            sql.SQL(
                f"""
                UPDATE {{}}.raw_materials
                SET name = %s, category = %s, unit = %s, quantity = %s,
                    reorder_level = %s, unit_cost = %s, supplier_name = %s,
                    expiry_date = CASE WHEN %s THEN %s::date ELSE expiry_date END
                WHERE id = %s AND lower(status) = 'active'
                RETURNING {_MATERIAL_COLS}
                """
            ).format(sql.Identifier(schema)),
            (*values, set_expiry, _expiry_value(expiry) if set_expiry else None, material_id),
        ).fetchone()
        if not row:
            return None
        return row
    return conn.execute(
        sql.SQL(
            f"""
            INSERT INTO {{}}.raw_materials
                (name, category, unit, quantity, reorder_level, unit_cost, supplier_name, expiry_date)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING {_MATERIAL_COLS}
            """
        ).format(sql.Identifier(schema)),
        (*values, _expiry_value(expiry) if set_expiry else None),
    ).fetchone()


def create_material(payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        row = _write_material(
            conn,
            schema,
            payload.get("name"),
            payload.get("category"),
            payload.get("unit") or "g",
            payload.get("quantity") or 0,
            payload.get("reorder_level") or 0,
            payload.get("unit_cost") or 0,
            payload.get("supplier_name"),
            expiry=payload.get("expiry_date"),
            set_expiry="expiry_date" in payload,
        )
        _txn(
            conn,
            schema,
            int(row[0]),
            row[1],
            "purchase" if float(payload.get("quantity") or 0) else "adjustment",
            float(row[4] or 0),
            0,
            float(row[4] or 0),
            "material",
            str(row[0]),
            payload.get("actor") or "",
        )
    return _material_row(row)


def update_material(material_id: int, payload: dict, store_id: int | None = None, schema_name: str = "") -> dict | None:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        previous = conn.execute(
            sql.SQL("SELECT quantity FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active'").format(
                sql.Identifier(schema)
            ),
            (material_id,),
        ).fetchone()
        row = _write_material(
            conn,
            schema,
            payload.get("name"),
            payload.get("category"),
            payload.get("unit") or "g",
            payload.get("quantity") or 0,
            payload.get("reorder_level") or 0,
            payload.get("unit_cost") or 0,
            payload.get("supplier_name"),
            material_id,
            expiry=payload.get("expiry_date"),
            set_expiry="expiry_date" in payload,
        )
        if row and previous is not None and float(previous[0] or 0) != float(row[4] or 0):
            _txn(
                conn,
                schema,
                material_id,
                row[1],
                "adjustment",
                float(row[4] or 0) - float(previous[0] or 0),
                float(previous[0] or 0),
                float(row[4] or 0),
                "material",
                str(material_id),
                payload.get("actor") or "",
            )
    return _material_row(row) if row else None


def delete_material(material_id: int, store_id: int | None = None, schema_name: str = "") -> bool:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        used = conn.execute(
            sql.SQL("SELECT 1 FROM {}.preparation_materials WHERE material_id = %s").format(sql.Identifier(schema)),
            (material_id,),
        ).fetchone()
        if used:
            raise InventoryError("This material is used in a recipe. Remove it there first.")
        row = conn.execute(
            sql.SQL(
                """
                UPDATE {}.raw_materials SET status = 'archived'
                WHERE id = %s AND lower(status) = 'active'
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (material_id,),
        ).fetchone()
    return bool(row)


def _txn(conn, schema, material_id, name, txn_type, quantity, previous, balance, ref_type, ref_id, actor, note=""):
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.raw_material_txns
                (material_id, material_name, txn_type, quantity, previous_qty, balance_after, reference_type, reference_id, actor, remark)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """
        ).format(sql.Identifier(schema)),
        (material_id, name, txn_type, quantity, previous, balance, ref_type, str(ref_id or ""), (actor or "").strip(), (note or "").strip()[:300]),
    )


def _snapshot_recipe(conn, schema: str, item_id: int):
    version = conn.execute(
        sql.SQL("INSERT INTO {}.recipe_versions (inventory_id) VALUES (%s) RETURNING id").format(sql.Identifier(schema)),
        (item_id,),
    ).fetchone()
    rows = conn.execute(
        sql.SQL(
            """
            SELECT p.material_id, m.name, p.quantity, p.unit
            FROM {}.preparation_materials p
            JOIN {}.raw_materials m ON m.id = p.material_id
            WHERE p.inventory_id = %s
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (item_id,),
    ).fetchall()
    for row in rows:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.recipe_version_lines (version_id, material_id, material_name, quantity, unit)
                VALUES (%s, %s, %s, %s, %s)
                """
            ).format(sql.Identifier(schema)),
            (version[0], row[0], row[1], row[2], row[3]),
        )
    return int(version[0])


def list_material_uses(material_id: int, store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT i.id, i.name, p.quantity, p.unit
                FROM {}.preparation_materials p
                JOIN {}.inventory_management i ON i.id = p.inventory_id
                WHERE p.material_id = %s AND lower(i.status) = 'active'
                ORDER BY i.name
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (material_id,),
        ).fetchall()
    return [
        {"inventory_id": row[0], "item_name": row[1], "quantity": float(row[2] or 0), "unit": row[3]}
        for row in rows
    ]


def assign_material_use(
    material_id: int,
    inventory_id: int,
    quantity: float,
    store_id: int | None = None,
    schema_name: str = "",
) -> dict:
    if quantity <= 0:
        raise InventoryError("Enter how much of this material one item uses.")
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        material = conn.execute(
            sql.SQL("SELECT name, unit FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active'").format(
                sql.Identifier(schema)
            ),
            (material_id,),
        ).fetchone()
        item = conn.execute(
            sql.SQL(
                """
                UPDATE {}.inventory_management SET stock_mode = 'direct'
                WHERE id = %s AND lower(status) = 'active'
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (inventory_id,),
        ).fetchone()
        if not material or not item:
            raise InventoryError("Choose a material and an inventory item.")
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.preparation_materials (inventory_id, material_id, quantity, unit)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (inventory_id, material_id)
                DO UPDATE SET quantity = EXCLUDED.quantity, unit = EXCLUDED.unit
                """
            ).format(sql.Identifier(schema)),
            (inventory_id, material_id, quantity, material[1]),
        )
        _snapshot_recipe(conn, schema, inventory_id)
    return {"material_id": material_id, "inventory_id": inventory_id, "quantity": quantity, "unit": material[1]}


def clear_material_use(material_id: int, inventory_id: int, store_id: int | None = None, schema_name: str = "") -> bool:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        deleted = conn.execute(
            sql.SQL(
                "DELETE FROM {}.preparation_materials WHERE material_id = %s AND inventory_id = %s RETURNING id"
            ).format(sql.Identifier(schema)),
            (material_id, inventory_id),
        ).fetchone()
        if deleted:
            _snapshot_recipe(conn, schema, inventory_id)
    return bool(deleted)


def recipe_availability(store_id: int | None = None, schema_name: str = "") -> dict[int, dict]:
    """Items with a recipe follow raw-material stock. One portion must be covered."""
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT p.inventory_id, p.quantity, p.unit, m.unit, m.quantity, m.reorder_level, m.name
                FROM {}.preparation_materials p
                JOIN {}.raw_materials m ON m.id = p.material_id
                WHERE lower(m.status) = 'active'
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        ).fetchall()
    status: dict[int, dict] = {}
    for row in rows:
        item_id = int(row[0])
        name = (row[6] or "Material").strip() or "Material"
        state = status.setdefault(item_id, {"out_of_stock": False, "low": False, "missing": [], "makeable": None})
        try:
            family, need = to_base(float(row[1] or 0), row[2])
            stock_family, have = to_base(float(row[4] or 0), row[3])
            _, reorder = to_base(float(row[5] or 0), row[3])
        except InventoryError:
            state["out_of_stock"] = True
            state["makeable"] = 0
            if name not in state["missing"]:
                state["missing"].append(name)
            continue
        if family != stock_family or have + 1e-9 < need:
            state["out_of_stock"] = True
            state["makeable"] = 0
            if name not in state["missing"]:
                state["missing"].append(name)
        else:
            portions = int(have // need) if need > 1e-9 else 0
            state["makeable"] = portions if state["makeable"] is None else min(state["makeable"], portions)
            if reorder > 0 and have <= reorder:
                state["low"] = True
    for state in status.values():
        if state["makeable"] is None or state["out_of_stock"]:
            state["makeable"] = 0
    return status


def list_preparation(item_id: int, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        item = conn.execute(
            sql.SQL(
                "SELECT stock_mode FROM {}.inventory_management WHERE id = %s AND lower(status) = 'active'"
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
        if not item:
            return None
        rows = conn.execute(
            sql.SQL(
                """
                SELECT p.material_id, m.name, p.quantity, p.unit
                FROM {}.preparation_materials p
                JOIN {}.raw_materials m ON m.id = p.material_id
                WHERE p.inventory_id = %s AND lower(m.status) = 'active'
                ORDER BY m.name
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (item_id,),
        ).fetchall()
    return {
        "inventory_id": item_id,
        "stock_mode": item[0] or "produced",
        "lines": [
            {"material_id": row[0], "material_name": row[1], "quantity": float(row[2]), "unit": row[3]}
            for row in rows
        ],
    }


def list_recipes(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT inventory_id, material_id, quantity, unit
                FROM {}.preparation_materials
                ORDER BY inventory_id, material_id
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
    grouped: dict[int, list[dict]] = {}
    for row in rows:
        grouped.setdefault(int(row[0]), []).append(
            {"material_id": int(row[1]), "quantity": float(row[2] or 0), "unit": row[3]}
        )
    return [{"inventory_id": item_id, "lines": lines} for item_id, lines in grouped.items()]


def save_preparation(item_id: int, payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    mode = (payload.get("stock_mode") or "produced").strip().lower()
    if mode not in ("produced", "direct"):
        raise InventoryError("Choose prepared in advance or made to order.")
    lines = payload.get("lines") or []
    seen = set()
    cleaned = []
    for line in lines:
        material_id = int(line.get("material_id") or 0)
        quantity = float(line.get("quantity") or 0)
        if material_id <= 0 or quantity <= 0:
            continue
        if material_id in seen:
            raise InventoryError("Each raw material can be added once.")
        seen.add(material_id)
        cleaned.append((material_id, quantity, canonical_unit(line.get("unit") or "g")))
    with billing() as conn:
        _ensure_materials(conn, schema)
        item = conn.execute(
            sql.SQL(
                """
                UPDATE {}.inventory_management SET stock_mode = %s
                WHERE id = %s AND lower(status) = 'active'
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (mode, item_id),
        ).fetchone()
        if not item:
            return None
        conn.execute(
            sql.SQL("DELETE FROM {}.preparation_materials WHERE inventory_id = %s").format(sql.Identifier(schema)),
            (item_id,),
        )
        version = conn.execute(
            sql.SQL(
                "INSERT INTO {}.recipe_versions (inventory_id) VALUES (%s) RETURNING id"
            ).format(sql.Identifier(schema)),
            (item_id,),
        ).fetchone()
        for material_id, quantity, unit in cleaned:
            material = conn.execute(
                sql.SQL("SELECT name, unit FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active'").format(
                    sql.Identifier(schema)
                ),
                (material_id,),
            ).fetchone()
            if not material:
                raise InventoryError("Choose a raw material that exists.")
            to_base(quantity, unit)
            stock_family, _ = to_base(1, material[1])
            line_family, _ = to_base(1, unit)
            if stock_family != line_family:
                raise InventoryError(f"{material[0]} uses {material[1]}, which cannot convert to {unit}.")
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.preparation_materials (inventory_id, material_id, quantity, unit)
                    VALUES (%s, %s, %s, %s)
                    """
                ).format(sql.Identifier(schema)),
                (item_id, material_id, quantity, unit),
            )
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.recipe_version_lines (version_id, material_id, material_name, quantity, unit)
                    VALUES (%s, %s, %s, %s, %s)
                    """
                ).format(sql.Identifier(schema)),
                (version[0], material_id, material[0], quantity, unit),
            )
    saved = list_preparation(item_id, store_id, schema_name)
    if saved is not None:
        saved["version_id"] = int(version[0])
    return saved


def _recipe(conn, schema: str, item_id: int):
    item = conn.execute(
        sql.SQL(
            """
            SELECT id, name, quantity, unit, stock_mode
            FROM {}.inventory_management
            WHERE id = %s AND lower(status) = 'active'
            FOR UPDATE
            """
        ).format(sql.Identifier(schema)),
        (item_id,),
    ).fetchone()
    if not item:
        raise InventoryError("That product is not in inventory.")
    version = conn.execute(
        sql.SQL(
            "SELECT id FROM {}.recipe_versions WHERE inventory_id = %s ORDER BY id DESC LIMIT 1"
        ).format(sql.Identifier(schema)),
        (item_id,),
    ).fetchone()
    rows = conn.execute(
        sql.SQL(
            """
            SELECT p.material_id, m.name, p.quantity, p.unit, m.unit, m.quantity
            FROM {}.preparation_materials p
            JOIN {}.raw_materials m ON m.id = p.material_id
            WHERE p.inventory_id = %s AND lower(m.status) = 'active'
            ORDER BY m.id
            FOR UPDATE OF m
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (item_id,),
    ).fetchall()
    return item, int(version[0]) if version else 0, rows


def _requirements(item, rows, batches: float) -> list[dict]:
    needed = []
    for row in rows:
        family, base_need = to_base(float(row[2]) * batches, row[3])
        stock_family, base_have = to_base(float(row[5] or 0), row[4])
        if family != stock_family:
            raise InventoryError(f"{row[1]} cannot convert between {row[3]} and {row[4]}.")
        shortage = round(max(0, base_need - base_have), 6)
        needed.append(
            {
                "material_id": row[0],
                "material_name": row[1],
                "unit": row[4],
                "required": from_base(base_need, row[4]),
                "available": float(row[5] or 0),
                "shortage": from_base(shortage, row[4]) if shortage else 0,
                "base_need": base_need,
            }
        )
    return needed


def quote_materials(item_id: int, quantity: float, store_id: int | None = None, schema_name: str = "") -> dict:
    if quantity <= 0:
        raise InventoryError("Enter a quantity greater than zero.")
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        item, version_id, rows = _recipe(conn, schema, item_id)
        lines = _requirements(item, rows, quantity)
    return {
        "inventory_id": item_id,
        "product_name": item[1],
        "quantity": quantity,
        "stock_mode": item[4] or "produced",
        "version_id": version_id,
        "lines": [{key: value for key, value in line.items() if key != "base_need"} for line in lines],
        "ok": all(line["shortage"] <= 0 for line in lines),
    }


def _apply_materials(conn, schema, rows, batches, txn_type, ref_type, ref_id, actor, allow_negative):
    plan = []
    shortages = []
    for row in rows:
        family, base_need = to_base(float(row[2]) * batches, row[3])
        stock_family, base_have = to_base(float(row[5] or 0), row[4])
        if family != stock_family:
            raise InventoryError(f"{row[1]} cannot convert between {row[3]} and {row[4]}.")
        if base_need > base_have + 1e-9 and not allow_negative:
            shortages.append(
                {
                    "material_id": row[0],
                    "material_name": row[1],
                    "unit": row[4],
                    "required": from_base(base_need, row[4]),
                    "available": float(row[5] or 0),
                    "shortage": from_base(base_need - base_have, row[4]),
                }
            )
            continue
        next_base = base_have - base_need
        next_qty = from_base(next_base, row[4])
        plan.append((row, float(row[5] or 0), next_qty, from_base(base_need, row[4])))
    if shortages:
        raise MaterialShortage(shortages)
    applied = []
    for row, previous, next_qty, used in plan:
        conn.execute(
            sql.SQL("UPDATE {}.raw_materials SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
            (next_qty, row[0]),
        )
        _txn(conn, schema, row[0], row[1], txn_type, -used, previous, next_qty, ref_type, ref_id, actor)
        applied.append(
            {
                "kind": "material",
                "material_id": row[0],
                "material_name": row[1],
                "unit": row[4],
                "quantity": used,
                "previous": previous,
                "balance": next_qty,
            }
        )
    return applied


def _set_finished(conn, schema, item, delta, reason, allow_negative=False):
    previous = float(item[2] or 0)
    balance = round(previous + delta, 3)
    if balance < -1e-9 and not allow_negative:
        raise InventoryError(f"Not enough {item[1]} in stock.")
    conn.execute(
        sql.SQL("UPDATE {}.inventory_management SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
        (balance, item[0]),
    )
    _record_movement(conn, schema, int(item[0]), delta, balance, reason)
    return {"kind": "finished", "inventory_id": item[0], "name": item[1], "quantity": delta, "previous": previous, "balance": balance}


def produce(item_id: int, quantity: float, key: str, actor: str, allow_negative: bool, store_id: int | None = None, schema_name: str = "") -> dict:
    if quantity <= 0:
        raise InventoryError("Enter how many to produce.")
    schema = _schema(store_id, schema_name)
    token = (key or "").strip()
    with billing() as conn:
        _ensure_materials(conn, schema)
        if token:
            existing = conn.execute(
                sql.SQL(
                    "SELECT id, quantity FROM {}.production_records WHERE idempotency_key = %s"
                ).format(sql.Identifier(schema)),
                (token,),
            ).fetchone()
            if existing:
                return {"id": existing[0], "quantity": float(existing[1]), "duplicate": True}
        conn.execute("SAVEPOINT produce_item")
        try:
            item, version_id, rows = _recipe(conn, schema, item_id)
            if (item[4] or "produced") != "produced":
                raise InventoryError("Turn this product to prepared in advance before producing stock.")
            if not rows:
                raise InventoryError("Add preparation materials before producing this product.")
            record = conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.production_records
                        (inventory_id, quantity, version_id, actor, idempotency_key)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id, created_at
                    """
                ).format(sql.Identifier(schema)),
                (item_id, quantity, version_id, (actor or "").strip(), token),
            ).fetchone()
            materials = _apply_materials(
                conn, schema, rows, quantity, "production", "production", str(record[0]), actor, allow_negative
            )
            finished = _set_finished(conn, schema, item, quantity, "produced")
            conn.execute("RELEASE SAVEPOINT produce_item")
        except UniqueViolation:
            conn.execute("ROLLBACK TO SAVEPOINT produce_item")
            existing = conn.execute(
                sql.SQL("SELECT id, quantity FROM {}.production_records WHERE idempotency_key = %s").format(
                    sql.Identifier(schema)
                ),
                (token,),
            ).fetchone()
            return {"id": existing[0], "quantity": float(existing[1]), "duplicate": True}
    return {
        "id": record[0],
        "inventory_id": item_id,
        "quantity": quantity,
        "version_id": version_id,
        "created_at": _iso(record[1]),
        "materials": materials,
        "finished": finished,
        "duplicate": False,
    }


def consume_sale(sale_id: str, lines: list[dict], actor: str, allow_negative: bool, store_id: int | None = None, schema_name: str = "") -> dict:
    token = (sale_id or "").strip()
    if not token:
        raise InventoryError("A sale id is required.")
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        existing = conn.execute(
            sql.SQL("SELECT payload FROM {}.sale_stock_applies WHERE sale_id = %s").format(sql.Identifier(schema)),
            (token,),
        ).fetchone()
        if existing:
            saved = json.loads(existing[0])
            saved["duplicate"] = True
            return saved
        conn.execute("SAVEPOINT consume_sale")
        try:
            applied = []
            for line in lines:
                item_id = int(line.get("inventory_id") or line.get("id") or 0)
                qty = float(line.get("quantity") or line.get("qty") or 0)
                if item_id <= 0 or qty <= 0:
                    continue
                item, version_id, rows = _recipe(conn, schema, item_id)
                if rows:
                    materials = _apply_materials(conn, schema, rows, qty, "sale", "sale", token, actor, allow_negative)
                    for material in materials:
                        material["version_id"] = version_id
                        material["product_id"] = item_id
                    applied.extend(materials)
                else:
                    if float(item[2] or 0) + 1e-9 < qty and not allow_negative:
                        raise MaterialShortage(
                            [
                                {
                                    "material_id": 0,
                                    "material_name": item[1],
                                    "unit": item[3],
                                    "required": qty,
                                    "available": float(item[2] or 0),
                                    "shortage": round(qty - float(item[2] or 0), 3),
                                }
                            ]
                        )
                    applied.append(_set_finished(conn, schema, item, -qty, f"sale {token}", allow_negative))
            payload = {"sale_id": token, "lines": applied, "restored": False, "duplicate": False}
            conn.execute(
                sql.SQL("INSERT INTO {}.sale_stock_applies (sale_id, payload) VALUES (%s, %s)").format(
                    sql.Identifier(schema)
                ),
                (token, json.dumps(payload)),
            )
            conn.execute("RELEASE SAVEPOINT consume_sale")
        except UniqueViolation:
            conn.execute("ROLLBACK TO SAVEPOINT consume_sale")
            existing = conn.execute(
                sql.SQL("SELECT payload FROM {}.sale_stock_applies WHERE sale_id = %s").format(sql.Identifier(schema)),
                (token,),
            ).fetchone()
            saved = json.loads(existing[0])
            saved["duplicate"] = True
            return saved
    return payload


def restore_sale(sale_id: str, actor: str, store_id: int | None = None, schema_name: str = "") -> dict:
    token = (sale_id or "").strip()
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        row = conn.execute(
            sql.SQL("SELECT payload FROM {}.sale_stock_applies WHERE sale_id = %s FOR UPDATE").format(
                sql.Identifier(schema)
            ),
            (token,),
        ).fetchone()
        if not row:
            raise InventoryError("This sale has no stock deduction to restore.")
        payload = json.loads(row[0])
        if payload.get("restored"):
            payload["duplicate"] = True
            return payload
        for line in payload.get("lines") or []:
            if line.get("kind") == "material":
                current = conn.execute(
                    sql.SQL("SELECT name, quantity, unit FROM {}.raw_materials WHERE id = %s FOR UPDATE").format(
                        sql.Identifier(schema)
                    ),
                    (line["material_id"],),
                ).fetchone()
                if not current:
                    continue
                previous = float(current[1] or 0)
                balance = round(previous + float(line["quantity"] or 0), 6)
                conn.execute(
                    sql.SQL("UPDATE {}.raw_materials SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
                    (balance, line["material_id"]),
                )
                _txn(
                    conn,
                    schema,
                    line["material_id"],
                    current[0],
                    "restore",
                    float(line["quantity"] or 0),
                    previous,
                    balance,
                    "sale",
                    token,
                    actor,
                )
            elif line.get("kind") == "finished":
                current = conn.execute(
                    sql.SQL(
                        "SELECT id, name, quantity, unit, stock_mode FROM {}.inventory_management WHERE id = %s FOR UPDATE"
                    ).format(sql.Identifier(schema)),
                    (line["inventory_id"],),
                ).fetchone()
                if current:
                    _set_finished(conn, schema, current, -float(line["quantity"] or 0), f"restore {token}")
        payload["restored"] = True
        conn.execute(
            sql.SQL("UPDATE {}.sale_stock_applies SET payload = %s WHERE sale_id = %s").format(sql.Identifier(schema)),
            (json.dumps(payload), token),
        )
    return payload


def purchase_material(payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    material_id = int(payload.get("material_id") or 0)
    quantity = float(payload.get("quantity") or 0)
    if quantity <= 0:
        raise InventoryError("Enter a purchase quantity.")
    with billing() as conn:
        _ensure_materials(conn, schema)
        row = conn.execute(
            sql.SQL(
                f"SELECT {_MATERIAL_COLS} FROM {{}}.raw_materials WHERE id = %s AND lower(status) = 'active' FOR UPDATE"
            ).format(sql.Identifier(schema)),
            (material_id,),
        ).fetchone()
        if not row:
            raise InventoryError("Choose a raw material.")
        added_family, added_base = to_base(quantity, payload.get("unit") or row[3])
        stock_family, stock_base = to_base(float(row[4] or 0), row[3])
        if added_family != stock_family:
            raise InventoryError(f"Purchase unit {payload.get('unit') or row[3]} does not match {row[3]}.")
        balance = from_base(stock_base + added_base, row[3])
        cost = float(payload.get("unit_cost") if payload.get("unit_cost") is not None else row[6] or 0)
        supplier = (payload.get("supplier_name") or row[7] or "").strip()
        conn.execute(
            sql.SQL(
                "UPDATE {}.raw_materials SET quantity = %s, unit_cost = %s, supplier_name = %s WHERE id = %s"
            ).format(sql.Identifier(schema)),
            (balance, cost, supplier, material_id),
        )
        _txn(conn, schema, material_id, row[1], "purchase", from_base(added_base, row[3]), float(row[4] or 0), balance, "purchase", "", payload.get("actor") or "")
        purchase = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.raw_material_purchases (material_id, quantity, unit_cost, supplier_name, actor)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, created_at
                """
            ).format(sql.Identifier(schema)),
            (material_id, from_base(added_base, row[3]), cost, supplier, (payload.get("actor") or "").strip()),
        ).fetchone()
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.raw_material_txns SET reference_id = %s
                WHERE id = (
                    SELECT id FROM {}.raw_material_txns
                    WHERE material_id = %s AND txn_type = 'purchase' AND reference_id = ''
                    ORDER BY id DESC LIMIT 1
                )
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (str(purchase[0]), material_id),
        )
    return {"id": purchase[0], "material_id": material_id, "quantity": from_base(added_base, row[3]), "balance": balance, "created_at": _iso(purchase[1])}


def list_purchase_orders(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        ready = conn.execute(
            """
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = %s AND table_name = 'purchase_orders' AND column_name = 'po_no'
            """,
            (schema,),
        ).fetchone()
        if not ready:
            return []
        rows = conn.execute(
            sql.SQL(
                """
                SELECT o.id, o.po_no, o.supplier_name, o.material_id, m.name, o.quantity, m.unit,
                       o.unit_cost, o.status, o.created_at, o.received_at
                FROM {}.purchase_orders o
                JOIN {}.raw_materials m ON m.id = o.material_id
                ORDER BY o.id DESC
                LIMIT 100
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        ).fetchall()
    return [
        {
            "id": row[0],
            "po_no": row[1] or f"PO-{row[0]}",
            "supplier_name": row[2] or "",
            "material_id": row[3],
            "material_name": row[4],
            "quantity": float(row[5] or 0),
            "unit": row[6],
            "unit_cost": float(row[7] or 0),
            "status": row[8],
            "created_at": _iso(row[9]),
            "received_at": _iso(row[10]) if row[10] else "",
        }
        for row in rows
    ]


def create_purchase_order(payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    material_id = int(payload.get("material_id") or 0)
    quantity = float(payload.get("quantity") or 0)
    if quantity <= 0:
        raise InventoryError("Enter the quantity to order.")
    supplier = (payload.get("supplier_name") or "").strip()
    if not supplier:
        raise InventoryError("Choose a supplier.")
    with billing() as conn:
        _ensure_materials(conn, schema)
        material = conn.execute(
            sql.SQL("SELECT id FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active'").format(sql.Identifier(schema)),
            (material_id,),
        ).fetchone()
        if not material:
            raise InventoryError("Choose a raw material.")
        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.purchase_orders (supplier_name, material_id, quantity, unit_cost, status)
                VALUES (%s, %s, %s, %s, 'pending')
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (supplier, material_id, quantity, float(payload.get("unit_cost") or 0)),
        ).fetchone()
        po_no = f"PO-{row[0]}"
        conn.execute(
            sql.SQL("UPDATE {}.purchase_orders SET po_no = %s WHERE id = %s").format(sql.Identifier(schema)),
            (po_no, row[0]),
        )
    return {"id": row[0], "po_no": po_no, "status": "pending"}


def receive_purchase_order(order_id: int, payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        order = conn.execute(
            sql.SQL(
                """
                SELECT id, status, material_id, quantity, unit_cost, supplier_name
                FROM {}.purchase_orders WHERE id = %s FOR UPDATE
                """
            ).format(sql.Identifier(schema)),
            (order_id,),
        ).fetchone()
        if not order:
            raise InventoryError("That purchase order was not found.")
        if order[1] == "received":
            raise InventoryError("This purchase order is already received.")
        row = conn.execute(
            sql.SQL(
                f"SELECT {_MATERIAL_COLS} FROM {{}}.raw_materials WHERE id = %s AND lower(status) = 'active' FOR UPDATE"
            ).format(sql.Identifier(schema)),
            (order[2],),
        ).fetchone()
        if not row:
            raise InventoryError("Choose a raw material.")
        added_family, added_base = to_base(float(order[3] or 0), row[3])
        stock_family, stock_base = to_base(float(row[4] or 0), row[3])
        if added_family != stock_family:
            raise InventoryError(f"Purchase unit {row[3]} does not match {row[3]}.")
        balance = from_base(stock_base + added_base, row[3])
        cost = float(order[4] or 0) or float(row[6] or 0)
        supplier = order[5] or row[7] or ""
        conn.execute(
            sql.SQL(
                "UPDATE {}.raw_materials SET quantity = %s, unit_cost = %s, supplier_name = %s WHERE id = %s"
            ).format(sql.Identifier(schema)),
            (balance, cost, supplier, order[2]),
        )
        _txn(conn, schema, order[2], row[1], "purchase", from_base(added_base, row[3]), float(row[4] or 0), balance, "purchase", str(order_id), payload.get("actor") or "")
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.raw_material_purchases (material_id, quantity, unit_cost, supplier_name, actor)
                VALUES (%s, %s, %s, %s, %s)
                """
            ).format(sql.Identifier(schema)),
            (order[2], from_base(added_base, row[3]), cost, supplier, (payload.get("actor") or "").strip()),
        )
        conn.execute(
            sql.SQL(
                "UPDATE {}.purchase_orders SET status = 'received', received_at = CURRENT_TIMESTAMP WHERE id = %s"
            ).format(sql.Identifier(schema)),
            (order_id,),
        )
    return {"id": order_id, "status": "received", "balance": balance}


def adjust_material(material_id: int, payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    mode = (payload.get("mode") or "in").strip().lower()
    amount = float(payload.get("quantity") or 0)
    if amount < 0:
        raise InventoryError("Enter a quantity of zero or more.")
    with billing() as conn:
        _ensure_materials(conn, schema)
        row = conn.execute(
            sql.SQL(
                "SELECT name, quantity, unit FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active' FOR UPDATE"
            ).format(sql.Identifier(schema)),
            (material_id,),
        ).fetchone()
        if not row:
            raise InventoryError("That material is not available.")
        previous = float(row[1] or 0)
        remark = (payload.get("remark") or "").strip()
        if mode == "waste":
            if not remark:
                raise InventoryError("Enter why this stock was wasted.")
            txn_type = "wastage"
            balance = previous - amount
        elif mode == "in":
            txn_type = "adjustment"
            balance = previous + amount
        elif mode == "set":
            txn_type = "adjustment"
            balance = amount
        else:
            raise InventoryError("Use in, waste, or set.")
        if balance < -1e-9 and not payload.get("allow_negative"):
            raise MaterialShortage(
                [{"material_id": material_id, "material_name": row[0], "unit": row[2], "required": amount, "available": previous, "shortage": round(amount - previous, 3)}]
            )
        conn.execute(
            sql.SQL("UPDATE {}.raw_materials SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
            (balance, material_id),
        )
        _txn(conn, schema, material_id, row[0], txn_type, balance - previous, previous, balance, "adjustment", str(material_id), payload.get("actor") or "", remark)
    return {"material_id": material_id, "quantity": balance}


def _adjustment_row(row) -> dict:
    created = row[13]
    return {
        "id": int(row[0]),
        "client_id": row[1] or "",
        "target_kind": row[2],
        "target_id": int(row[3]),
        "target_name": row[4] or "",
        "category": row[5] or "",
        "unit": row[6] or "",
        "adjust_type": row[7],
        "quantity": float(row[8] or 0),
        "reason": row[9] or "",
        "actor": row[10] or "",
        "unit_cost": float(row[11] or 0),
        "reverted": bool(row[12]),
        "created_at": created.isoformat() if hasattr(created, "isoformat") else str(created or ""),
    }


_ADJUSTMENT_COLS = """
    id, client_id, target_kind, target_id, target_name, category, unit, adjust_type,
    quantity, reason, actor, unit_cost, reverted, created_at
"""


def _backfill_adjustments(conn, schema: str):
    """Copy earlier waste and sale stock changes into the ledger without moving stock again."""
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {schema}.stock_adjustments
                (client_id, target_kind, target_id, target_name, category, unit,
                 adjust_type, quantity, reason, actor, unit_cost, created_at)
            SELECT
                'hist-' || t.txn_type || '-' || t.id,
                'material',
                t.material_id,
                t.material_name,
                COALESCE(NULLIF(m.category, ''), 'Raw Material'),
                COALESCE(NULLIF(m.unit, ''), 'pcs'),
                CASE WHEN t.txn_type = 'sale' THEN 'Sale' ELSE 'Waste' END,
                t.quantity,
                COALESCE(NULLIF(t.remark, ''), CASE WHEN t.txn_type = 'sale' THEN 'Customer purchase' ELSE 'Waste' END),
                COALESCE(t.actor, ''),
                COALESCE(m.unit_cost, 0),
                t.created_at
            FROM {schema}.raw_material_txns t
            LEFT JOIN {schema}.raw_materials m ON m.id = t.material_id
            WHERE t.txn_type IN ('wastage', 'sale')
              AND NOT EXISTS (
                SELECT 1 FROM {schema}.stock_adjustments a
                WHERE a.client_id = 'hist-' || t.txn_type || '-' || t.id
                   OR (
                        a.target_id = t.material_id
                    AND a.adjust_type = CASE WHEN t.txn_type = 'sale' THEN 'Sale' ELSE 'Waste' END
                    AND a.quantity = t.quantity
                    AND a.created_at BETWEEN t.created_at - INTERVAL '2 minutes' AND t.created_at + INTERVAL '2 minutes'
                   )
              )
            """
        ).format(schema=sql.Identifier(schema))
    )


def list_stock_adjustments(store_id: int | None = None, schema_name: str = "") -> list[dict]:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        _backfill_adjustments(conn, schema)
        rows = conn.execute(
            sql.SQL(
                f"""
                SELECT {_ADJUSTMENT_COLS}
                FROM {{}}.stock_adjustments
                WHERE NOT reverted
                ORDER BY id DESC
                LIMIT 200
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
    return [_adjustment_row(row) for row in rows]


def _move_adjustment_stock(conn, schema: str, kind: str, target_id: int, delta: float, reason: str, actor: str):
    if kind == "material":
        row = conn.execute(
            sql.SQL(
                """
                SELECT name, quantity, unit, unit_cost, category
                FROM {}.raw_materials WHERE id = %s AND lower(status) = 'active' FOR UPDATE
                """
            ).format(sql.Identifier(schema)),
            (target_id,),
        ).fetchone()
        if not row:
            raise InventoryError("That raw material is not available.")
        previous = float(row[1] or 0)
        balance = round(previous + delta, 3)
        if balance < -1e-9:
            raise InventoryError(f"Not enough {row[0]}. Have {previous} {row[2]}.")
        conn.execute(
            sql.SQL("UPDATE {}.raw_materials SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
            (balance, target_id),
        )
        txn_type = "wastage" if delta < 0 else "adjustment"
        _txn(conn, schema, target_id, row[0], txn_type, delta, previous, balance, "adjustment", str(target_id), actor, reason)
        return row[0], "Raw Material", row[2], float(row[3] or 0), balance
    row = conn.execute(
        sql.SQL(
            """
            SELECT name, quantity, unit, unit_cost, category
            FROM {}.inventory_management WHERE id = %s AND lower(status) = 'active' FOR UPDATE
            """
        ).format(sql.Identifier(schema)),
        (target_id,),
    ).fetchone()
    if not row:
        raise InventoryError("That item is not available.")
    previous = float(row[1] or 0)
    balance = round(previous + delta, 3)
    if balance < -1e-9:
        raise InventoryError(f"Not enough {row[0]}. Have {previous} {row[2]}.")
    conn.execute(
        sql.SQL("UPDATE {}.inventory_management SET quantity = %s WHERE id = %s").format(sql.Identifier(schema)),
        (balance, target_id),
    )
    _record_movement(conn, schema, target_id, delta, balance, reason or "stock adjustment")
    return row[0], row[4] or "Menu Item", row[2], float(row[3] or 0), balance


def create_stock_adjustment(payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    kind = (payload.get("target_kind") or "").strip().lower()
    if kind not in ("material", "item"):
        raise InventoryError("Choose a menu item or a raw material.")
    target_id = int(payload.get("target_id") or 0)
    if target_id == 0:
        raise InventoryError("Choose an item or raw material.")
    adjust_type = (payload.get("adjust_type") or "").strip()
    if adjust_type not in ("Added", "Waste", "Sale"):
        raise InventoryError("Adjustments are recorded for a new item, waste, or a sale.")
    amount = abs(float(payload.get("quantity") or 0))
    if adjust_type != "Added" and amount <= 0:
        raise InventoryError("Enter a quantity greater than zero.")
    name = (payload.get("target_name") or "").strip()
    if not name:
        raise InventoryError("That item has no name.")
    reason = (payload.get("reason") or "").strip() or adjust_type
    client_id = (payload.get("client_id") or "").strip()
    actor = (payload.get("actor") or "").strip()
    category = (payload.get("category") or "").strip() or ("Raw Material" if kind == "material" else "Menu Item")
    unit = (payload.get("unit") or "").strip() or "pcs"
    cost = float(payload.get("unit_cost") or 0)
    delta = amount if adjust_type == "Added" else -amount
    with billing() as conn:
        _ensure_materials(conn, schema)
        if client_id:
            existing = conn.execute(
                sql.SQL(
                    f"SELECT {_ADJUSTMENT_COLS} FROM {{}}.stock_adjustments WHERE client_id = %s"
                ).format(sql.Identifier(schema)),
                (client_id,),
            ).fetchone()
            if existing:
                return _adjustment_row(existing)
        conn.execute("SAVEPOINT stock_adjustment")
        try:
            row = conn.execute(
                sql.SQL(
                    f"""
                    INSERT INTO {{}}.stock_adjustments
                        (client_id, target_kind, target_id, target_name, category, unit, adjust_type, quantity, reason, actor, unit_cost)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING {_ADJUSTMENT_COLS}
                    """
                ).format(sql.Identifier(schema)),
                (client_id, kind, target_id, name, category, unit, adjust_type, delta, reason, actor, cost),
            ).fetchone()
            conn.execute("RELEASE SAVEPOINT stock_adjustment")
        except UniqueViolation:
            conn.execute("ROLLBACK TO SAVEPOINT stock_adjustment")
            existing = conn.execute(
                sql.SQL(
                    f"SELECT {_ADJUSTMENT_COLS} FROM {{}}.stock_adjustments WHERE client_id = %s"
                ).format(sql.Identifier(schema)),
                (client_id,),
            ).fetchone()
            return _adjustment_row(existing)
    return _adjustment_row(row)


def revert_stock_adjustment(payload: dict, store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    client_id = (payload.get("client_id") or "").strip()
    adjustment_id = int(payload.get("id") or 0)
    actor = (payload.get("actor") or "").strip()
    with billing() as conn:
        _ensure_materials(conn, schema)
        if client_id:
            row = conn.execute(
                sql.SQL(
                    f"SELECT {_ADJUSTMENT_COLS} FROM {{}}.stock_adjustments WHERE client_id = %s FOR UPDATE"
                ).format(sql.Identifier(schema)),
                (client_id,),
            ).fetchone()
        else:
            row = conn.execute(
                sql.SQL(
                    f"SELECT {_ADJUSTMENT_COLS} FROM {{}}.stock_adjustments WHERE id = %s FOR UPDATE"
                ).format(sql.Identifier(schema)),
                (adjustment_id,),
            ).fetchone()
        if not row:
            raise InventoryError("That adjustment is not in the ledger.")
        saved = _adjustment_row(row)
        if saved["reverted"]:
            return saved
        _move_adjustment_stock(
            conn,
            schema,
            saved["target_kind"],
            saved["target_id"],
            -saved["quantity"],
            f"Revert: {saved['reason']}",
            actor,
        )
        updated = conn.execute(
            sql.SQL(
                f"""
                UPDATE {{}}.stock_adjustments SET reverted = TRUE WHERE id = %s
                RETURNING {_ADJUSTMENT_COLS}
                """
            ).format(sql.Identifier(schema)),
            (saved["id"],),
        ).fetchone()
    return _adjustment_row(updated)


def material_report(store_id: int | None = None, schema_name: str = "") -> dict:
    schema = _schema(store_id, schema_name)
    with billing() as conn:
        _ensure_materials(conn, schema)
        materials = [
            _material_row(row)
            for row in conn.execute(
                sql.SQL(f"SELECT {_MATERIAL_COLS} FROM {{}}.raw_materials WHERE lower(status) = 'active' ORDER BY name").format(
                    sql.Identifier(schema)
                )
            ).fetchall()
        ]
        finished = conn.execute(
            sql.SQL(
                """
                SELECT COUNT(*), COALESCE(SUM(quantity * unit_cost), 0)
                FROM {}.inventory_management WHERE lower(status) = 'active'
                """
            ).format(sql.Identifier(schema))
        ).fetchone()
        txns = conn.execute(
            sql.SQL(
                """
                SELECT id, material_name, txn_type, quantity, previous_qty, balance_after, reference_type, reference_id, actor, created_at
                FROM {}.raw_material_txns
                ORDER BY id DESC
                LIMIT 200
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
        purchases = conn.execute(
            sql.SQL(
                """
                SELECT p.id, m.name, p.quantity, p.unit_cost, p.supplier_name, p.actor, p.created_at
                FROM {}.raw_material_purchases p
                JOIN {}.raw_materials m ON m.id = p.material_id
                ORDER BY p.id DESC
                LIMIT 100
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        ).fetchall()
        productions = conn.execute(
            sql.SQL(
                """
                SELECT r.id, i.name, r.quantity, r.actor, r.created_at, r.version_id
                FROM {}.production_records r
                JOIN {}.inventory_management i ON i.id = r.inventory_id
                ORDER BY r.id DESC
                LIMIT 100
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        ).fetchall()
        usage = conn.execute(
            sql.SQL(
                """
                SELECT material_name, COALESCE(SUM(CASE WHEN quantity < 0 THEN -quantity ELSE 0 END), 0)
                FROM {}.raw_material_txns
                WHERE txn_type IN ('sale', 'production', 'wastage')
                GROUP BY material_name
                ORDER BY 2 DESC
                LIMIT 10
                """
            ).format(sql.Identifier(schema))
        ).fetchall()
        today = conn.execute(
            sql.SQL(
                """
                SELECT COALESCE(SUM(CASE WHEN quantity < 0 THEN -quantity ELSE 0 END), 0)
                FROM {}.raw_material_txns
                WHERE txn_type IN ('sale', 'production') AND created_at::date = CURRENT_DATE
                """
            ).format(sql.Identifier(schema))
        ).fetchone()
        month = conn.execute(
            sql.SQL(
                """
                SELECT COALESCE(SUM(CASE WHEN quantity < 0 THEN -quantity ELSE 0 END), 0)
                FROM {}.raw_material_txns
                WHERE txn_type IN ('sale', 'production')
                  AND date_trunc('month', created_at) = date_trunc('month', CURRENT_TIMESTAMP)
                """
            ).format(sql.Identifier(schema))
        ).fetchone()
    now = datetime.now(timezone.utc)

    def txn_row(row):
        return {
            "id": row[0],
            "material_name": row[1],
            "txn_type": row[2],
            "quantity": float(row[3] or 0),
            "previous": float(row[4] or 0),
            "balance": float(row[5] or 0),
            "reference_type": row[6] or "",
            "reference_id": row[7] or "",
            "actor": row[8] or "",
            "created_at": _iso(row[9]),
        }

    return {
        "generated_at": now.isoformat(),
        "materials": len(materials),
        "stock_value": round(sum(item["stock_value"] for item in materials), 2),
        "low_stock": sum(1 for item in materials if item["low"]),
        "out_of_stock": sum(1 for item in materials if item["out_of_stock"]),
        "finished_products": int(finished[0] or 0),
        "finished_value": round(float(finished[1] or 0), 2),
        "consumed_today": float(today[0] or 0),
        "consumed_month": float(month[0] or 0),
        "most_consumed": [{"material_name": row[0], "quantity": float(row[1] or 0)} for row in usage],
        "stock": materials,
        "transactions": [txn_row(row) for row in txns],
        "purchases": [
            {
                "id": row[0],
                "material_name": row[1],
                "quantity": float(row[2] or 0),
                "unit_cost": float(row[3] or 0),
                "supplier_name": row[4] or "",
                "actor": row[5] or "",
                "created_at": _iso(row[6]),
            }
            for row in purchases
        ],
        "productions": [
            {
                "id": row[0],
                "product_name": row[1],
                "quantity": float(row[2] or 0),
                "actor": row[3] or "",
                "created_at": _iso(row[4]),
                "version_id": row[5],
            }
            for row in productions
        ],
    }


def list_material_snapshot(store_id: int | None = None, schema_name: str = "") -> dict:
    report = material_report(store_id, schema_name)
    return {
        "materials": report["stock"],
        "transactions": report["transactions"],
        "purchases": report["purchases"],
        "productions": report["productions"],
        "purchase_orders": list_purchase_orders(store_id, schema_name),
        "adjustments": list_stock_adjustments(store_id, schema_name),
        "recipes": list_recipes(store_id, schema_name),
    }
