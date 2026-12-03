from db import RESERVED_SCHEMAS, get_store


class StoreContextError(Exception):
    pass


def _resolve_store(store_id: int | None, schema_name: str = "") -> tuple[dict, str]:
    if not store_id:
        raise StoreContextError("Select a store before accessing store data.")
    store = get_store(store_id)
    if not store:
        raise StoreContextError("Store not found.")
    schema = str(store.get("schema_name") or "")
    if not schema or schema in RESERVED_SCHEMAS:
        raise StoreContextError("This store has no valid schema.")
    if schema_name and schema_name.strip() != schema:
        raise StoreContextError("The selected store does not match the schema.")
    return store, schema