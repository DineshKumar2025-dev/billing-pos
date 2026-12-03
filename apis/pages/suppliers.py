from psycopg import sql

from db import billing
from dbconnection import _resolve_store
from pages.inventory_data import InventoryError, _ensure_inventory


def list_suppliers(store_id: int | None = None) -> list[dict]:
    _, schema_name = _resolve_store(store_id)
    with billing() as conn:
        _ensure_inventory(conn, schema_name)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT id, supplier_name, contact_person, phone, email,
                       address, gst_number, is_active
                FROM {}.suppliers
                WHERE is_active IS TRUE
                ORDER BY supplier_name
                """
            ).format(sql.Identifier(schema_name))
        ).fetchall()
    return [
        {
            "id": row[0],
            "supplier_name": row[1],
            "contact_person": row[2] or "",
            "phone": row[3] or "",
            "email": row[4] or "",
            "address": row[5] or "",
            "gst_number": row[6] or "",
            "is_active": row[7],
        }
        for row in rows
    ]


def create_supplier(
    store_id: int,
    supplier_name: str,
    contact_person: str = "",
    phone: str = "",
    email: str = "",
    address: str = "",
    gst_number: str = "",
) -> dict:
    name = supplier_name.strip()
    if not name:
        raise InventoryError("Enter a supplier name.")
    _, schema_name = _resolve_store(store_id)
    with billing() as conn:
        _ensure_inventory(conn, schema_name)
        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.suppliers
                    (supplier_name, contact_person, phone, email, address, gst_number)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, supplier_name, contact_person, phone, email,
                          address, gst_number, is_active
                """
            ).format(sql.Identifier(schema_name)),
            (
                name,
                contact_person.strip(),
                phone.strip(),
                email.strip(),
                address.strip(),
                gst_number.strip(),
            ),
        ).fetchone()
    return {
        "id": row[0],
        "supplier_name": row[1],
        "contact_person": row[2] or "",
        "phone": row[3] or "",
        "email": row[4] or "",
        "address": row[5] or "",
        "gst_number": row[6] or "",
        "is_active": row[7],
    }