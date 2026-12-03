from psycopg import sql

from db import (
    InventoryError,
    adjust_inventory_stock,
    billing,
    create_inventory_category,
    create_inventory_item,
    delete_inventory_item,
    get_inventory_item,
    inventory_summary,
    list_inventory,
    list_inventory_categories,
    list_inventory_movements,
    list_store_inventory_movements,
    update_inventory_item,
    _ensure_inventory,
)
from dbconnection import StoreContextError, _resolve_store
from pages.common_values import get_units

__all__ = [
    "InventoryError",
    "adjust_inventory_stock",
    "create_inventory_category",
    "create_inventory_item",
    "delete_inventory_item",
    "get_inventory_item",
    "inventory_summary",
    "list_inventory",
    "list_inventory_categories",
    "list_inventory_movements",
    "list_store_inventory_movements",
    "list_inventory_units",
    "update_inventory_item",
    "_ensure_inventory",
]


def list_inventory_units(store_id: int | None = None) -> list[dict]:
    try:
        _, schema_name = _resolve_store(store_id)
    except StoreContextError as exc:
        raise InventoryError(str(exc)) from exc
    with billing() as conn:
        _ensure_inventory(conn, schema_name)
        return get_units(conn, schema_name)
