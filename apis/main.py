import json
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html
from fastapi.openapi.utils import get_openapi
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from db import (
    BranchCreateError,
    SchemaNameError,
    StoreUserCreateError,
    RoleCreateError,
    RoleStatusError,
    UserCreateError,
    UserStatusError,
    KotError,
    create_organization,
    create_role,
    create_store,
    create_store_user,
    create_user,
    delete_kot_ticket,
    delete_store,
    list_app_records,
    list_app_record_snapshot,
    list_store_modules,
    save_app_records,
    list_kot_tickets,
    list_roles,
    list_store_schemas,
    list_store_users,
    reset_user_password,
    save_store_module,
    save_kot_ticket,
    set_role_status,
    set_store_user_status,
    set_user_status,
    update_organization,
    update_store,
    database_status,
    ensure_organizations,
    ensure_roles,
    ensure_stores,
    ensure_users,
    find_login,
    find_store_for_user,
    hash_password,
    get_organization,
    get_store,
    get_user,
    list_organizations,
    list_stores,
    list_users,
)
from pages.materials import (
    MaterialShortage,
    adjust_material,
    consume_sale,
    create_material,
    delete_material,
    assign_material_use,
    clear_material_use,
    list_material_snapshot,
    list_material_uses,
    list_materials,
    list_preparation,
    list_recipes,
    list_stock_adjustments,
    create_stock_adjustment,
    revert_stock_adjustment,
    material_report,
    produce,
    create_purchase_order,
    list_purchase_orders,
    purchase_material,
    receive_purchase_order,
    quote_materials,
    restore_sale,
    save_preparation,
    update_material,
)
from pages.inventory_data import (
    InventoryError,
    adjust_inventory_stock,
    create_inventory_category,
    create_inventory_item,
    delete_inventory_item,
    get_inventory_item,
    inventory_summary,
    list_inventory,
    list_inventory_categories,
    list_inventory_movements,
    list_store_inventory_movements,
    list_inventory_units,
    update_inventory_item,
)
from pages.employee.routes import router as employee_router
from pages.suppliers import create_supplier, list_suppliers

NORMAL_TAGS = [
    {"name": "Health", "description": "Service health checks"},
    {"name": "Auth", "description": "Sign-in for all users"},
    {"name": "Session", "description": "Local client session for auto login"},
    {"name": "Inventory", "description": "Store inventory stock and reorder levels"},
    {"name": "Employees", "description": "Employee management. POST /employees/ensure-schema creates tables; the other employee routes only read."},
    {"name": "Database", "description": "Database connectivity"},
]

CLIENT_SESSION_FILE = Path(__file__).with_name("data") / "client_session.json"
QUICK_LOGIN_FILE = Path(__file__).with_name("data") / "quick_login.json"
LAST_USERNAME_FILE = Path(__file__).with_name("data") / "last_username.json"
LOCAL_REALM_DIR = Path(__file__).with_name("data") / "realm"
_REALM_WRITER_URL = "http://127.0.0.1:47331/write"
_realm_writer_proc = None


def _ensure_realm_writer():
    global _realm_writer_proc
    if _realm_writer_proc is not None and _realm_writer_proc.poll() is None:
        return
    writer = Path(__file__).with_name("realm-writer") / "write.js"
    node = shutil.which("node") or "node"
    _realm_writer_proc = subprocess.Popen(
        [node, str(writer), "--serve"],
        cwd=str(writer.parent),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def _write_realm_file(payload: dict, realm_path: Path) -> str:
    body = json.dumps({"target": str(realm_path), "payload": payload}, default=str).encode("utf-8")

    def post():
        request = urllib.request.Request(
            _REALM_WRITER_URL,
            data=body,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))

    parsed = None
    try:
        parsed = post()
    except urllib.error.URLError:
        _ensure_realm_writer()
        for _ in range(20):
            time.sleep(0.25)
            try:
                parsed = post()
                break
            except urllib.error.URLError:
                parsed = None
    if not parsed:
        raise HTTPException(status_code=500, detail="Could not write the Realm file.")
    return str(parsed.get("path") or realm_path.resolve())


def _write_realm_later(payload: dict, realm_path: Path) -> str:
    path = str(realm_path.resolve())

    def run():
        try:
            _write_realm_file(payload, realm_path)
        except Exception:
            return

    threading.Thread(target=run, daemon=True).start()
    return path


INVENTORY_IMAGE_DIR = Path(__file__).with_name("data") / "inventory-images"
INVENTORY_IMAGE_TYPES = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
INVENTORY_IMAGE_LIMIT = 5 * 1024 * 1024

SUPERADMIN_TAGS = [
    {
        "name": "Organizations",
        "description": "Super Admin organization management",
    },
    {
        "name": "Stores",
        "description": "Super Admin store, schema, and store-user management",
    },
    {
        "name": "Users",
        "description": "Super Admin users in superadmin.users",
    },
    {
        "name": "Roles",
        "description": "Super Admin role types in superadmin.role",
    },
]

NORMAL_TAG_NAMES = {item["name"] for item in NORMAL_TAGS}
SUPERADMIN_TAG_NAMES = {item["name"] for item in SUPERADMIN_TAGS}

app = FastAPI(
    title="Billing API",
    description=(
        "Normal docs: `/docs` | Super Admin docs: `/superadmin/docs` | "
        "ReDoc: `/redoc` and `/superadmin/redoc`"
    ),
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(employee_router)


class LoginRequest(BaseModel):
    email: str = ""
    password: str = ""


class LoginResponse(BaseModel):
    ok: bool = True
    email: str
    role: str = Field(description="Role from the matching schema users table")
    schema_name: str = Field(default="", description="Schema where the user was found")
    store_id: int = Field(default=0, description="Active store assigned to the user")


class ClientSessionBody(BaseModel):
    ok: bool = True
    email: str = ""
    role: str = "home"
    schema_name: str = ""
    store_id: int = 0


class DbStatusResponse(BaseModel):
    ok: bool
    connected: bool
    database: str | None = None
    users: int | None = None
    error: str | None = None


class OrganizationBody(BaseModel):
    name: str = ""
    email: str = ""
    schema_name: str = ""


class OrganizationResponse(BaseModel):
    id: int
    name: str
    email: str
    created_at: str
    schema_name: str


class StoreBody(BaseModel):
    name: str = ""
    organization_id: int = 0
    branch_code: str = ""
    address: str = ""
    is_active: bool = True


class StoreResponse(BaseModel):
    id: int
    name: str
    organization_id: int
    organization_name: str
    schema_name: str
    created_at: str


class StoreUserBody(BaseModel):
    email: str = ""
    password: str = ""
    role: str = "admin"


class StoreUserResponse(BaseModel):
    id: str
    email: str
    role: str
    status: str = "active"
    schema_name: str
    store_id: int
    store_name: str
    created_at: str


class UserBody(BaseModel):
    email: str = ""
    password: str = ""
    role: str = "superAdmin"


class ResetPasswordBody(BaseModel):
    password: str = ""


class UserStatusBody(BaseModel):
    status: str = ""


class UserResponse(BaseModel):
    id: int
    email: str
    role: str
    status: str = "active"
    created_at: str


class RoleBody(BaseModel):
    name: str = ""
    description: str = ""


class RoleResponse(BaseModel):
    id: int
    name: str
    description: str
    status: str = "active"
    created_at: str


class StoreSchemaResponse(BaseModel):
    store_id: int
    store_name: str
    schema_name: str
    organization_name: str


class InventoryItemBody(BaseModel):
    name: str = ""
    sku: str = ""
    category: str = "ingredients"
    quantity: float = 0
    unit: str = "kg"
    reorder_level: float = 0
    unit_cost: float = 0
    notes: str = ""
    prep_minutes: int = 0
    image_url: str = ""
    schema_name: str = ""
    store_id: int = 0
    supplier_id: int = 0


class InventoryAdjustBody(BaseModel):
    mode: str = "in"
    amount: float = 0
    reason: str = ""
    schema_name: str = ""
    store_id: int = 0


class InventoryItemResponse(BaseModel):
    id: int
    name: str
    sku: str = ""
    category: str
    quantity: float
    unit: str
    reorder_level: float
    unit_cost: float
    notes: str = ""
    prep_minutes: int = 0
    image_url: str = ""
    out_of_stock: bool = False
    status: str = "active"
    created_at: str
    stock: str
    reorder: str
    value: float = 0
    low: bool
    schema_name: str = ""
    supplier_id: int = 0
    supplier_name: str = ""
    stock_mode: str = "produced"
    uses_materials: bool = False
    missing_materials: list[str] = []
    makeable: int = 0


class InventorySummaryResponse(BaseModel):
    items: int
    low_stock: int
    stock_value: float
    categories: int
    schema_name: str = ""


class InventoryCategoryBody(BaseModel):
    category_name: str = ""
    stock_type: str = "item"
    schema_name: str = ""
    store_id: int = 0


class InventoryCategoryResponse(BaseModel):
    id: int
    category_name: str
    stock_type: str = "item"


class InventoryUnitResponse(BaseModel):
    id: int
    unit_name: str
    symbol: str
    type: str


class SupplierBody(BaseModel):
    store_id: int
    supplier_name: str = ""
    contact_person: str = ""
    phone: str = ""
    email: str = ""
    address: str = ""
    gst_number: str = ""


class SupplierResponse(BaseModel):
    id: int
    supplier_name: str
    contact_person: str = ""
    phone: str = ""
    email: str = ""
    address: str = ""
    gst_number: str = ""
    is_active: bool = True


class InventoryMovementResponse(BaseModel):
    id: int
    inventory_id: int
    change_qty: float
    balance_after: float
    reason: str
    created_at: str


@app.on_event("startup")
def startup():
    threading.Thread(target=_ensure_image_picker, daemon=True).start()
    from db import DATABASE_URL

    if not DATABASE_URL:
        print("DATABASE_URL is not set. The API will stay up, but database calls will fail.")
        return
    try:
        ensure_users()
        ensure_roles()
        ensure_organizations()
        ensure_stores()
        _ensure_realm_writer()
    except Exception as exc:
        print(f"Database startup failed: {exc}")


def _full_openapi() -> dict:
    return get_openapi(
        title=app.title,
        version=app.version or "1.0.0",
        description=app.description,
        routes=app.routes,
        tags=NORMAL_TAGS + SUPERADMIN_TAGS,
    )


def _filter_openapi(title: str, description: str, allowed_tags: set[str]) -> dict:
    full = _full_openapi()
    paths: dict = {}
    used_tags: set[str] = set()
    for path, methods in full.get("paths", {}).items():
        filtered: dict = {}
        for method, operation in methods.items():
            if method.startswith("x-"):
                filtered[method] = operation
                continue
            tags = set(operation.get("tags") or [])
            if tags & allowed_tags:
                filtered[method] = operation
                used_tags |= tags
        if filtered:
            paths[path] = filtered

    tag_meta = [
        item
        for item in (NORMAL_TAGS + SUPERADMIN_TAGS)
        if item["name"] in used_tags
    ]
    return {
        **full,
        "info": {
            **full.get("info", {}),
            "title": title,
            "description": description,
        },
        "paths": paths,
        "tags": tag_meta,
    }


@app.get("/openapi.json", include_in_schema=False)
def normal_openapi():
    return JSONResponse(
        _filter_openapi(
            "Billing API - Normal",
            "Normal APIs for health, auth, and shared access.",
            NORMAL_TAG_NAMES,
        )
    )


@app.get("/superadmin/openapi.json", include_in_schema=False)
def superadmin_openapi():
    return JSONResponse(
        _filter_openapi(
            "Billing API - Super Admin",
            "Super Admin APIs for organizations, stores, users, and roles.",
            SUPERADMIN_TAG_NAMES,
        )
    )


@app.get("/docs", include_in_schema=False)
def normal_docs():
    return get_swagger_ui_html(
        openapi_url="/openapi.json",
        title="Billing API - Normal",
    )


@app.get("/superadmin/docs", include_in_schema=False)
def superadmin_docs():
    return get_swagger_ui_html(
        openapi_url="/superadmin/openapi.json",
        title="Billing API - Super Admin",
    )


@app.get("/redoc", include_in_schema=False)
def normal_redoc():
    return get_redoc_html(
        openapi_url="/openapi.json",
        title="Billing API - Normal",
    )


@app.get("/superadmin/redoc", include_in_schema=False)
def superadmin_redoc():
    return get_redoc_html(
        openapi_url="/superadmin/openapi.json",
        title="Billing API - Super Admin",
    )


@app.get("/", tags=["Health"], summary="API is running")
def root():
    return {
        "ok": True,
        "service": "billing",
        "docs": {
            "normal": "/docs",
            "superadmin": "/superadmin/docs",
            "normal_redoc": "/redoc",
            "superadmin_redoc": "/superadmin/redoc",
        },
    }


@app.get(
    "/db/status",
    response_model=DbStatusResponse,
    tags=["Database"],
    summary="Check database status",
)
def db_status():
    status = database_status()
    code = 200 if status["connected"] else 503
    return JSONResponse(status, status_code=code)


@app.post(
    "/login",
    response_model=LoginResponse,
    tags=["Auth"],
    summary="Sign in",
)
def login(body: LoginRequest):
    from db import DATABASE_URL

    if not DATABASE_URL:
        raise HTTPException(
            status_code=503,
            detail="Database is not configured. Set DATABASE_URL in apis/.env.",
        )
    email = body.email.strip()
    cached = _read_quick_login(email, body.password)
    if cached:
        return cached
    match = find_login(email, body.password)
    status = str(match.get("status") or "")
    if not match["ok"] and status in ("deactivated", "archived"):
        raise HTTPException(
            status_code=403,
            detail=f"This account is {status}.",
        )
    if match["ok"]:
        _write_quick_login(email, body.password, match["role"], match["schema"], match.get("store_id", 0))
    return LoginResponse(
        ok=match["ok"],
        email=email,
        role=match["role"],
        schema_name=match["schema"],
        store_id=match.get("store_id", 0),
    )


def _read_quick_login(email: str, password: str) -> LoginResponse | None:
    if not QUICK_LOGIN_FILE.exists():
        return None
    try:
        data = json.loads(QUICK_LOGIN_FILE.read_text(encoding="utf-8"))
    except Exception:
        return None
    if str(data.get("email") or "").lower() != email.lower():
        return None
    if str(data.get("password_hash") or "") != hash_password(password):
        return None
    return LoginResponse(
        ok=True,
        email=email,
        role=str(data.get("role") or "home"),
        schema_name=str(data.get("schema") or ""),
        store_id=int(data.get("store_id") or 0),
    )


def _write_quick_login(email: str, password: str, role: str, schema_name: str, store_id: int) -> None:
    QUICK_LOGIN_FILE.parent.mkdir(parents=True, exist_ok=True)
    QUICK_LOGIN_FILE.write_text(
        json.dumps(
            {
                "email": email,
                "password_hash": hash_password(password),
                "role": role,
                "schema": schema_name,
                "store_id": store_id,
            }
        ),
        encoding="utf-8",
    )


def _read_client_session() -> dict | None:
    if not CLIENT_SESSION_FILE.exists():
        return None
    try:
        data = json.loads(CLIENT_SESSION_FILE.read_text(encoding="utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or not data.get("ok") or not data.get("email"):
        return None
    return {
        "ok": True,
        "email": str(data.get("email") or ""),
        "role": str(data.get("role") or "home"),
        "schema_name": str(data.get("schema_name") or ""),
        "store_id": int(data.get("store_id") or 0)
        or find_store_for_user(
            str(data.get("email") or ""),
            str(data.get("schema_name") or ""),
        ),
    }


@app.get(
    "/client-session",
    response_model=LoginResponse,
    tags=["Session"],
    summary="Load saved client session",
)
def get_client_session():
    row = _read_client_session()
    if not row:
        raise HTTPException(status_code=404, detail="No saved session.")
    return row


@app.put(
    "/client-session",
    response_model=LoginResponse,
    tags=["Session"],
    summary="Save client session",
)
def put_client_session(body: ClientSessionBody):
    email = body.email.strip()
    if not body.ok or not email:
        raise HTTPException(status_code=400, detail="Enter a valid session.")
    payload = {
        "ok": True,
        "email": email,
        "role": body.role.strip() or "home",
        "schema_name": body.schema_name.strip(),
        "store_id": body.store_id,
    }
    CLIENT_SESSION_FILE.parent.mkdir(parents=True, exist_ok=True)
    CLIENT_SESSION_FILE.write_text(json.dumps(payload), encoding="utf-8")
    LAST_USERNAME_FILE.write_text(json.dumps({"email": email}), encoding="utf-8")
    return payload


@app.delete(
    "/client-session",
    status_code=204,
    tags=["Session"],
    summary="Clear client session",
)
def delete_client_session():
    if CLIENT_SESSION_FILE.exists():
        CLIENT_SESSION_FILE.unlink()
    return Response(status_code=204)


@app.get("/last-username", tags=["Session"], summary="Username to show after logout")
def get_last_username():
    if not LAST_USERNAME_FILE.exists():
        return {"email": ""}
    try:
        data = json.loads(LAST_USERNAME_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {"email": ""}
    return {"email": str(data.get("email") or "") if isinstance(data, dict) else ""}


@app.get(
    "/inventory",
    response_model=list[InventoryItemResponse],
    tags=["Inventory"],
    summary="List inventory items",
)
def inventory_list(
    schema_name: str = "",
    store_id: int = 0,
    category: str | None = None,
    low_only: bool = False,
    q: str = "",
):
    try:
        return list_inventory(
            store_id=store_id or None,
            schema_name=schema_name,
            category=category,
            low_only=low_only,
            query=q,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get(
    "/inventory/summary",
    response_model=InventorySummaryResponse,
    tags=["Inventory"],
    summary="Inventory summary cards",
)
def inventory_summary_route(schema_name: str = "", store_id: int = 0):
    try:
        return inventory_summary(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get(
    "/inventory/categories",
    response_model=list[InventoryCategoryResponse],
    tags=["Inventory"],
    summary="List inventory categories",
)
def inventory_categories(schema_name: str = "", store_id: int = 0):
    try:
        return list_inventory_categories(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/inventory/categories",
    response_model=InventoryCategoryResponse,
    tags=["Inventory"],
    summary="Save an inventory category",
)
def inventory_category_create(body: InventoryCategoryBody):
    try:
        return create_inventory_category(
            body.category_name,
            store_id=body.store_id or None,
            schema_name=body.schema_name,
            stock_type=body.stock_type,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get(
    "/inventory/units",
    response_model=list[InventoryUnitResponse],
    tags=["Inventory"],
    summary="List supported inventory units",
)
def inventory_units(store_id: int = 0):
    try:
        return list_inventory_units(store_id=store_id or None)
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get(
    "/inventory/suppliers",
    response_model=list[SupplierResponse],
    tags=["Inventory"],
    summary="List store suppliers",
)
def inventory_suppliers(store_id: int = 0):
    try:
        return list_suppliers(store_id=store_id or None)
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/inventory/suppliers",
    response_model=SupplierResponse,
    status_code=201,
    tags=["Inventory"],
    summary="Create supplier",
)
def inventory_supplier_create(body: SupplierBody):
    try:
        return create_supplier(
            store_id=body.store_id,
            supplier_name=body.supplier_name,
            contact_person=body.contact_person,
            phone=body.phone,
            email=body.email,
            address=body.address,
            gst_number=body.gst_number,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _copy_inventory_image(source: Path) -> str:
    suffix = source.suffix.lower()
    if suffix not in INVENTORY_IMAGE_TYPES:
        raise HTTPException(status_code=400, detail="Choose a png, jpg, webp, or gif image.")
    if not source.is_file():
        raise HTTPException(status_code=400, detail="That image file could not be read.")
    if source.stat().st_size > INVENTORY_IMAGE_LIMIT:
        raise HTTPException(status_code=400, detail="Image must be under 5 MB.")
    INVENTORY_IMAGE_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    shutil.copyfile(source, INVENTORY_IMAGE_DIR / filename)
    return f"http://127.0.0.1:8000/inventory-images/{filename}"


_image_picker = None
_image_picker_lock = threading.Lock()


def _picker_ready() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", 47332), 0.2) as sock:
            sock.sendall(b"GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
            sock.settimeout(0.4)
            return bool(sock.recv(32))
    except OSError:
        return False


def _ensure_image_picker():
    global _image_picker
    if _picker_ready():
        return _image_picker
    if _image_picker is not None and _image_picker.poll() is None:
        return _image_picker
    picker = Path(__file__).with_name("realm-writer") / "pick-image.exe"
    if not picker.is_file():
        raise HTTPException(status_code=400, detail="Could not open the image folder.")
    process = subprocess.Popen(
        [str(picker)],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(80):
        if _picker_ready():
            _image_picker = process
            return process
        if process.poll() is not None:
            break
        time.sleep(0.1)
    process.kill()
    raise HTTPException(status_code=400, detail="Could not open the image folder.")


def _pick_local_image() -> str:
    with _image_picker_lock:
        _ensure_image_picker()
        request = urllib.request.Request(
            "http://127.0.0.1:47332/pick",
            data=b"{}",
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                body = json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise HTTPException(status_code=400, detail="Could not open the image folder.") from exc
        return str(body.get("path") or "")


@app.post(
    "/inventory/pick-image",
    tags=["Inventory"],
    summary="Open the image folder and return the chosen file",
)
def inventory_pick_image():
    chosen = _pick_local_image()
    if not chosen:
        return {"path": "", "cancelled": True}
    return {"path": chosen, "cancelled": False}


@app.get(
    "/inventory-images/{filename}",
    tags=["Inventory"],
    summary="Inventory item image file",
)
def inventory_image_file(filename: str):
    safe = Path(filename).name
    path = INVENTORY_IMAGE_DIR / safe
    if safe != filename or not path.is_file():
        raise HTTPException(status_code=404, detail="Image not found.")
    return FileResponse(path)


@app.get(
    "/inventory/{item_id}",
    response_model=InventoryItemResponse,
    tags=["Inventory"],
    summary="Inventory item details",
)
def inventory_details(item_id: int, schema_name: str = "", store_id: int = 0):
    try:
        row = get_inventory_item(
            item_id,
            store_id=store_id or None,
            schema_name=schema_name,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row


@app.get(
    "/inventory/{item_id}/movements",
    response_model=list[InventoryMovementResponse],
    tags=["Inventory"],
    summary="Inventory stock movement history",
)
def inventory_movements(item_id: int, schema_name: str = "", store_id: int = 0):
    try:
        rows = list_inventory_movements(
            item_id,
            store_id=store_id or None,
            schema_name=schema_name,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if rows is None:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return rows


def _material_error(exc: Exception):
    if isinstance(exc, MaterialShortage):
        raise HTTPException(status_code=409, detail={"message": str(exc), "shortages": exc.shortages}) from exc
    raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/materials", tags=["Inventory"], summary="List raw materials")
def materials_list(schema_name: str = "", store_id: int = 0, q: str = ""):
    try:
        return list_materials(store_id=store_id or None, schema_name=schema_name, query=q)
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials", tags=["Inventory"], summary="Create a raw material")
def materials_create(body: dict = Body(...)):
    try:
        return create_material(body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.put("/materials/{material_id}", tags=["Inventory"], summary="Update a raw material")
def materials_update(material_id: int, body: dict = Body(...)):
    try:
        row = update_material(material_id, body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)
    if not row:
        raise HTTPException(status_code=404, detail="Raw material not found.")
    return row


@app.delete("/materials/{material_id}", tags=["Inventory"], summary="Archive a raw material")
def materials_delete(material_id: int, schema_name: str = "", store_id: int = 0):
    try:
        if not delete_material(material_id, store_id=store_id or None, schema_name=schema_name):
            raise HTTPException(status_code=404, detail="Raw material not found.")
    except InventoryError as exc:
        _material_error(exc)
    return Response(status_code=204)


@app.get("/materials/{material_id}/uses", tags=["Inventory"], summary="Inventory items that use this material")
def material_uses(material_id: int, schema_name: str = "", store_id: int = 0):
    try:
        return list_material_uses(material_id, store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)


@app.put("/materials/{material_id}/uses", tags=["Inventory"], summary="Set how much of this material one item uses")
def material_use_save(material_id: int, body: dict = Body(...)):
    try:
        return assign_material_use(
            material_id,
            int(body.get("inventory_id") or 0),
            float(body.get("quantity") or 0),
            store_id=body.get("store_id") or None,
            schema_name=body.get("schema_name") or "",
        )
    except InventoryError as exc:
        _material_error(exc)


@app.delete("/materials/{material_id}/uses/{inventory_id}", tags=["Inventory"], summary="Remove this material from an item")
def material_use_delete(material_id: int, inventory_id: int, schema_name: str = "", store_id: int = 0):
    try:
        if not clear_material_use(material_id, inventory_id, store_id=store_id or None, schema_name=schema_name):
            raise HTTPException(status_code=404, detail="That item does not use this material.")
    except InventoryError as exc:
        _material_error(exc)
    return Response(status_code=204)


@app.get("/purchase-orders", tags=["Inventory"], summary="Purchase orders and receipts")
def purchase_orders_list(schema_name: str = "", store_id: int = 0):
    try:
        return list_purchase_orders(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)


@app.post("/purchase-orders", tags=["Inventory"], summary="Create a pending purchase order")
def purchase_orders_create(body: dict = Body(...)):
    try:
        return create_purchase_order(body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.post("/purchase-orders/{order_id}/receive", tags=["Inventory"], summary="Receive a purchase order into raw stock")
def purchase_orders_receive(order_id: int, body: dict = Body(...)):
    try:
        return receive_purchase_order(order_id, body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials/purchase", tags=["Inventory"], summary="Restock a raw material")
def materials_purchase(body: dict = Body(...)):
    try:
        return purchase_material(body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.get("/stock/adjustments", tags=["Inventory"], summary="Stock adjustment ledger")
def stock_adjustments_list(schema_name: str = "", store_id: int = 0):
    try:
        return list_stock_adjustments(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)


@app.post("/stock/adjustments", tags=["Inventory"], summary="Apply a restock, waste, or audit adjustment")
def stock_adjustments_create(body: dict = Body(...)):
    try:
        return create_stock_adjustment(body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.post("/stock/adjustments/revert", tags=["Inventory"], summary="Undo a stock adjustment")
def stock_adjustments_revert(body: dict = Body(...)):
    try:
        return revert_stock_adjustment(body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials/{material_id}/adjust", tags=["Inventory"], summary="Adjust or waste a raw material")
def materials_adjust(material_id: int, body: dict = Body(...)):
    try:
        return adjust_material(material_id, body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)


@app.get("/materials/report", tags=["Inventory"], summary="Raw material stock and consumption report")
def materials_report(schema_name: str = "", store_id: int = 0):
    try:
        return material_report(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)


@app.get("/inventory/{item_id}/preparation", tags=["Inventory"], summary="Product preparation materials")
def preparation_get(item_id: int, schema_name: str = "", store_id: int = 0):
    try:
        row = list_preparation(item_id, store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)
    if not row:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row


@app.get("/materials/recipes", tags=["Inventory"], summary="Recipes used to deduct raw materials on a sale")
def materials_recipes(schema_name: str = "", store_id: int = 0):
    try:
        return list_recipes(store_id=store_id or None, schema_name=schema_name)
    except InventoryError as exc:
        _material_error(exc)


@app.put("/inventory/{item_id}/preparation", tags=["Inventory"], summary="Save preparation materials")
def preparation_save(item_id: int, body: dict = Body(...)):
    try:
        row = save_preparation(item_id, body, store_id=body.get("store_id") or None, schema_name=body.get("schema_name") or "")
    except InventoryError as exc:
        _material_error(exc)
    if not row:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row


@app.post("/materials/quote", tags=["Inventory"], summary="Calculate materials for a quantity")
def materials_quote(body: dict = Body(...)):
    try:
        return quote_materials(
            int(body.get("inventory_id") or 0),
            float(body.get("quantity") or 0),
            store_id=body.get("store_id") or None,
            schema_name=body.get("schema_name") or "",
        )
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials/produce", tags=["Inventory"], summary="Produce finished stock from raw materials")
def materials_produce(body: dict = Body(...)):
    try:
        return produce(
            int(body.get("inventory_id") or 0),
            float(body.get("quantity") or 0),
            str(body.get("idempotency_key") or ""),
            str(body.get("actor") or ""),
            bool(body.get("allow_negative")),
            store_id=body.get("store_id") or None,
            schema_name=body.get("schema_name") or "",
        )
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials/consume-sale", tags=["Inventory"], summary="Deduct stock for a paid sale once")
def materials_consume(body: dict = Body(...)):
    try:
        return consume_sale(
            str(body.get("sale_id") or ""),
            body.get("lines") or [],
            str(body.get("actor") or ""),
            bool(body.get("allow_negative")),
            store_id=body.get("store_id") or None,
            schema_name=body.get("schema_name") or "",
        )
    except InventoryError as exc:
        _material_error(exc)


@app.post("/materials/restore-sale", tags=["Inventory"], summary="Restore stock for a cancelled sale")
def materials_restore(body: dict = Body(...)):
    try:
        return restore_sale(
            str(body.get("sale_id") or ""),
            str(body.get("actor") or ""),
            store_id=body.get("store_id") or None,
            schema_name=body.get("schema_name") or "",
        )
    except InventoryError as exc:
        _material_error(exc)


def _prepare_image(value: str) -> str:
    image = (value or "").strip()
    if not image or image.startswith("http://") or image.startswith("https://"):
        return image
    if image.lower().startswith("file:"):
        image = image.split("file:", 1)[1].lstrip("/")
        if len(image) > 2 and image[1] == ":":
            image = image[0] + ":" + image[2:].replace("/", "\\")
    return _copy_inventory_image(Path(image))


@app.post(
    "/inventory",
    response_model=InventoryItemResponse,
    status_code=201,
    tags=["Inventory"],
    summary="Create inventory item",
)
def inventory_create(body: InventoryItemBody):
    try:
        body.image_url = _prepare_image(body.image_url)
        return create_inventory_item(
            name=body.name,
            sku=body.sku,
            category=body.category,
            quantity=body.quantity,
            unit=body.unit,
            reorder_level=body.reorder_level,
            unit_cost=body.unit_cost,
            notes=body.notes,
            prep_minutes=body.prep_minutes,
            image_url=body.image_url,
            store_id=body.store_id or None,
            schema_name=body.schema_name,
            supplier_id=body.supplier_id or None,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put(
    "/inventory/{item_id}",
    response_model=InventoryItemResponse,
    tags=["Inventory"],
    summary="Update inventory item",
)
def inventory_update(item_id: int, body: InventoryItemBody):
    try:
        body.image_url = _prepare_image(body.image_url)
        row = update_inventory_item(
            item_id,
            name=body.name,
            sku=body.sku,
            category=body.category,
            quantity=body.quantity,
            unit=body.unit,
            reorder_level=body.reorder_level,
            unit_cost=body.unit_cost,
            notes=body.notes,
            prep_minutes=body.prep_minutes,
            image_url=body.image_url,
            store_id=body.store_id or None,
            schema_name=body.schema_name,
            supplier_id=body.supplier_id or None,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row


@app.post(
    "/inventory/{item_id}/adjust",
    response_model=InventoryItemResponse,
    tags=["Inventory"],
    summary="Stock in, stock out, or set quantity",
)
def inventory_adjust(item_id: int, body: InventoryAdjustBody):
    try:
        row = adjust_inventory_stock(
            item_id,
            mode=body.mode,
            amount=body.amount,
            reason=body.reason,
            store_id=body.store_id or None,
            schema_name=body.schema_name,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return row


@app.delete(
    "/inventory/{item_id}",
    status_code=204,
    tags=["Inventory"],
    summary="Delete inventory item",
)
def inventory_delete(item_id: int, schema_name: str = "", store_id: int = 0):
    try:
        ok = delete_inventory_item(
            item_id,
            store_id=store_id or None,
            schema_name=schema_name,
        )
    except InventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not ok:
        raise HTTPException(status_code=404, detail="Inventory item not found.")
    return Response(status_code=204)


@app.get(
    "/organizations",
    response_model=list[OrganizationResponse],
    tags=["Organizations"],
    summary="List organizations",
)
def organizations():
    return list_organizations()


@app.post(
    "/organizations",
    response_model=OrganizationResponse,
    status_code=201,
    tags=["Organizations"],
    summary="Create organization",
)
def create_organization_route(body: OrganizationBody):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter an organization name.")
    try:
        return create_organization(name, body.email.strip(), body.schema_name.strip())
    except SchemaNameError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put(
    "/organizations/{organization_id}",
    response_model=OrganizationResponse,
    tags=["Organizations"],
    summary="Edit organization",
)
def update_organization_route(organization_id: int, body: OrganizationBody):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter an organization name.")
    row = update_organization(organization_id, name, body.email.strip())
    if not row:
        raise HTTPException(status_code=404, detail="Organization not found.")
    return row


@app.get(
    "/organizations/{organization_id}",
    response_model=OrganizationResponse,
    tags=["Organizations"],
    summary="Organization details",
)
def organization_details(organization_id: int):
    row = get_organization(organization_id)
    if not row:
        raise HTTPException(status_code=404, detail="Organization not found.")
    return row


@app.get(
    "/stores",
    response_model=list[StoreResponse],
    tags=["Stores"],
    summary="List stores",
)
def stores():
    return list_stores()


@app.post(
    "/stores",
    response_model=StoreResponse,
    status_code=201,
    tags=["Stores"],
    summary="Create a branch using its organization's schema",
)
def create_store_route(body: StoreBody):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a branch name.")
    if len(name) > 20:
        raise HTTPException(status_code=400, detail="Branch name must be 20 characters or fewer.")
    branch_code = body.branch_code.strip()
    if len(branch_code) > 10:
        raise HTTPException(status_code=400, detail="Branch code must be 10 characters or fewer.")
    if body.organization_id <= 0:
        raise HTTPException(status_code=400, detail="Choose an organization.")
    try:
        row = create_store(
            name,
            body.organization_id,
            branch_code,
            body.address.strip(),
            body.is_active,
        )
    except BranchCreateError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Organization not found.")
    return row


@app.put(
    "/stores/{store_id}",
    response_model=StoreResponse,
    tags=["Stores"],
    summary="Edit branch",
)
def update_store_route(store_id: int, body: StoreBody):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a branch name.")
    if len(name) > 20:
        raise HTTPException(status_code=400, detail="Branch name must be 20 characters or fewer.")
    if body.organization_id <= 0:
        raise HTTPException(status_code=400, detail="Choose an organization.")
    if not get_organization(body.organization_id):
        raise HTTPException(status_code=404, detail="Organization not found.")
    try:
        row = update_store(store_id, name, body.organization_id)
    except BranchCreateError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Store not found.")
    return row


@app.delete(
    "/stores/{store_id}",
    status_code=204,
    tags=["Stores"],
    summary="Remove store and deactivate its branch",
)
def delete_store_route(store_id: int):
    if not delete_store(store_id):
        raise HTTPException(status_code=404, detail="Store not found.")


@app.get(
    "/stores/{store_id}/users",
    response_model=list[StoreUserResponse],
    tags=["Stores"],
    summary="List users in the store schema",
)
def store_users(store_id: int, role: str | None = None):
    rows = list_store_users(store_id, role)
    if rows is None:
        raise HTTPException(status_code=404, detail="Store not found.")
    return rows


@app.get(
    "/schemas",
    response_model=list[StoreSchemaResponse],
    tags=["Stores"],
    summary="List store schemas",
)
def schemas():
    return list_store_schemas()


@app.get(
    "/roles",
    response_model=list[RoleResponse],
    tags=["Roles"],
    summary="List roles",
)
def roles(active_only: bool = False):
    return list_roles(active_only=active_only)


@app.post(
    "/roles",
    response_model=RoleResponse,
    status_code=201,
    tags=["Roles"],
    summary="Create role",
)
def create_role_route(body: RoleBody):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Enter a role name.")
    try:
        return create_role(name, body.description.strip())
    except RoleCreateError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put(
    "/roles/{role_id}/status",
    response_model=RoleResponse,
    tags=["Roles"],
    summary="Set role status",
)
def set_role_status_route(role_id: int, body: UserStatusBody):
    try:
        row = set_role_status(role_id, body.status)
    except RoleStatusError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Role not found.")
    return row


@app.post(
    "/stores/{store_id}/users",
    response_model=StoreUserResponse,
    status_code=201,
    tags=["Stores"],
    summary="Create admin user in the store schema",
)
def create_store_user_route(store_id: int, body: StoreUserBody):
    email = body.email.strip()
    password = body.password
    role = body.role.strip() or "admin"
    if not email:
        raise HTTPException(status_code=400, detail="Enter an email.")
    if not password:
        raise HTTPException(status_code=400, detail="Enter a password.")
    try:
        row = create_store_user(store_id, email, password, role)
    except StoreUserCreateError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="Store not found.")
    return row


@app.get(
    "/stores/{store_id}",
    response_model=StoreResponse,
    tags=["Stores"],
    summary="Store details",
)
def store_details(store_id: int):
    row = get_store(store_id)
    if not row:
        raise HTTPException(status_code=404, detail="Store not found.")
    return row


@app.get(
    "/users",
    response_model=list[UserResponse],
    tags=["Users"],
    summary="List superadmin users",
)
def users():
    return list_users()


@app.post(
    "/users",
    response_model=UserResponse,
    status_code=201,
    tags=["Users"],
    summary="Create superadmin user",
)
def create_user_route(body: UserBody):
    email = body.email.strip()
    password = body.password
    role = body.role.strip() or "superAdmin"
    if not email:
        raise HTTPException(status_code=400, detail="Enter an email.")
    if not password:
        raise HTTPException(status_code=400, detail="Enter a password.")
    try:
        return create_user(email, password, role)
    except UserCreateError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put(
    "/users/{user_id}/password",
    response_model=UserResponse,
    tags=["Users"],
    summary="Reset user password",
)
def reset_password_route(user_id: int, body: ResetPasswordBody):
    password = body.password
    if not password:
        raise HTTPException(status_code=400, detail="Enter a password.")
    row = reset_user_password(user_id, password)
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return row


@app.put(
    "/users/{user_id}/status",
    response_model=UserResponse,
    tags=["Users"],
    summary="Set superadmin user status",
)
def set_user_status_route(user_id: int, body: UserStatusBody):
    try:
        row = set_user_status(user_id, body.status)
    except UserStatusError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return row


@app.put(
    "/stores/{store_id}/users/{user_id}/status",
    response_model=StoreUserResponse,
    tags=["Stores"],
    summary="Set store user status",
)
def set_store_user_status_route(store_id: int, user_id: str, body: UserStatusBody):
    try:
        row = set_store_user_status(store_id, user_id, body.status)
    except UserStatusError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except StoreUserCreateError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return row


@app.get(
    "/users/{user_id}",
    response_model=UserResponse,
    tags=["Users"],
    summary="User details",
)
def user_details(user_id: int):
    row = get_user(user_id)
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return row


class KotItemBody(BaseModel):
    id: str
    name: str
    qty: int = 1
    status: str = "New"
    code: str = ""


class KotTicketBody(BaseModel):
    id: str
    status: str = "New"
    type: str = ""
    place: str = ""
    items: list[KotItemBody] = Field(default_factory=list)
    doneAt: str = ""
    createdOn: str = ""
    completedOn: str = ""


@app.get("/kot", tags=["KOT"], summary="List kitchen tickets")
def kot_list(schema_name: str = "", store_id: int = 0):
    try:
        return list_kot_tickets(store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put("/kot", tags=["KOT"], summary="Save a kitchen ticket")
def kot_save(body: KotTicketBody, schema_name: str = "", store_id: int = 0):
    try:
        payload = body.model_dump() if hasattr(body, "model_dump") else body.dict()
        return save_kot_ticket(payload, store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/kot/{ticket_id}", tags=["KOT"], summary="Remove a kitchen ticket")
def kot_delete(ticket_id: str, schema_name: str = "", store_id: int = 0):
    try:
        delete_kot_ticket(ticket_id, store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(status_code=204)


@app.post("/local-data", tags=["Store"], summary="Write this store's local data file and return its path")
def write_local_data(schema_name: str = "", store_id: int = 0):
    try:
        payload = {
            "schema_name": schema_name,
            "store_id": store_id,
            "store": list_store_modules(store_id or None, schema_name),
            "inventory": list_inventory(store_id=store_id or None, schema_name=schema_name),
            "summary": inventory_summary(store_id=store_id or None, schema_name=schema_name),
            "categories": list_inventory_categories(store_id=store_id or None, schema_name=schema_name),
            "units": list_inventory_units(store_id=store_id or None),
            "suppliers": list_suppliers(store_id=store_id or None),
            "movements": list_store_inventory_movements(store_id=store_id or None, schema_name=schema_name),
            **list_material_snapshot(store_id=store_id or None, schema_name=schema_name),
        }
    except (KotError, InventoryError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", schema_name or "store")
    LOCAL_REALM_DIR.mkdir(parents=True, exist_ok=True)
    realm_path = LOCAL_REALM_DIR / f"{safe}-{store_id or 0}.realm"
    written = _write_realm_file(payload, realm_path)
    _remove_other_realm_files(realm_path)
    return {"path": written}


def _remove_other_realm_files(realm_path: Path):
    keep = realm_path.resolve()
    prefix = keep.name
    if not LOCAL_REALM_DIR.exists():
        return
    for child in LOCAL_REALM_DIR.iterdir():
        if child.resolve() == keep or child.name.startswith(prefix) or child.name.startswith("client-state.realm"):
            continue
        if ".realm" not in child.name and child.suffix != ".realm":
            continue
        if child.is_dir():
            shutil.rmtree(child, ignore_errors=True)
        else:
            try:
                child.unlink()
            except OSError:
                pass


@app.get("/app-records", tags=["Store"], summary="Load one module table for this store")
def app_records_list(module: str, schema_name: str = "", store_id: int = 0, since: str = ""):
    try:
        if module == "*":
            parsed: dict = {}
            if since:
                loaded = json.loads(since)
                parsed = loaded if isinstance(loaded, dict) else {}
            return list_app_record_snapshot(store_id or None, schema_name, parsed)
        return list_app_records(module, store_id or None, schema_name)
    except (KotError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class AppRecordsBody(BaseModel):
    rows: list = Field(default_factory=list)


@app.put("/app-records/{module}", tags=["Store"], summary="Replace one module table for this store")
def app_records_save(module: str, body: AppRecordsBody, schema_name: str = "", store_id: int = 0):
    try:
        return save_app_records(module, body.rows, store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/store-data", tags=["Store"], summary="Load every module saved for this store")
def store_data_list(schema_name: str = "", store_id: int = 0):
    try:
        return list_store_modules(store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put("/store-data/{module}", tags=["Store"], summary="Save one module for this store")
def store_data_save(module: str, body: dict = Body(...), schema_name: str = "", store_id: int = 0):
    try:
        return save_store_module(module, body.get("payload", body), store_id or None, schema_name)
    except KotError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
