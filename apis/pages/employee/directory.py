"""Employee directory. Reads and saves rows. Does not create tables."""

from __future__ import annotations

import csv
import re
import secrets
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import psycopg
from psycopg import sql

from db import connect, hash_password
from pages.employee.query import SETUP_MESSAGE, EmployeeError, SchemaNotReady, _lookup_schema, load_many, load_rows
from pages.employee.shifts import _shift_started_over_hour

_ACTIVE = (
    "lower(coalesce(s.status, 'active')) NOT IN ('archived') "
    "AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'"
)
_NAME = "COALESCE(NULLIF(btrim(s.full_name), ''), NULLIF(u.email, ''), s.employee_id, 'Employee')"
_ROLE = "COALESCE(NULLIF(btrim(dg.name), ''), NULLIF(btrim(s.designation), ''), '')"
_SHIFT = """
CASE
    WHEN s.shift_preference = 'rotational' THEN 'Rotational'
    WHEN s.shift_preference = 'flexible' THEN 'Flexible'
    ELSE COALESCE(sh.name, 'Not set')
END
"""
_PRIVATE_ROLES = {"admin", "storeadmin", "store admin", "superadmin", "super admin", "manager"}
_STATUSES = {"active", "inactive", "suspended", "resigned"}
_EMPLOYMENT = {"full_time", "part_time", "contract", "daily_wage"}
_PREFERENCES = {"fixed", "rotational", "flexible"}
_WEEKDAYS = {"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"}
_PAY = {"monthly", "daily", "hourly", "per_shift"}
_LOGIN_ROLES = {"Cashier", "Manager", "Staff"}
_CODE = re.compile(r"^EMP(\d+)$", re.IGNORECASE)
_EXPORTS = Path(__file__).resolve().parents[2] / "data" / "exports"


def can_view_private(role: str) -> bool:
    return (role or "").strip().lower() in _PRIVATE_ROLES


def _iso(value) -> str:
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _status_label(status: str, on_leave: bool) -> str:
    if on_leave:
        return "On Leave"
    value = (status or "active").strip().lower()
    if value in {"deactivated", "inactive"}:
        return "Inactive"
    if value == "suspended":
        return "Suspended"
    if value == "resigned":
        return "Resigned"
    return "Active"


def _clock(value) -> str:
    if value is None:
        return ""
    text = value.strftime("%I:%M %p")
    return text[1:] if text.startswith("0") else text


def _pattern_off(pattern: str, day: date) -> bool:
    text = (pattern or "").lower()
    if not text:
        return False
    return day.strftime("%A").lower() in text or day.strftime("%a").lower() in text


def summary(store_id: int, schema_name: str = "") -> dict:
    """Employee tab cards: total, present, absent, on leave, day off."""
    day = date.today()
    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    conn = connect("billing")
    try:
        conn.autocommit = True

        def run(statement: str, params: tuple = ()):
            count = statement.count("{}")
            query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
            return conn.execute(query, params).fetchall()

        try:
            staff = run(
                f"""
                SELECT s.id, COALESCE(s.weekly_off, ''), s.default_shift_id, {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                """
            )
            schedules = run(
                """
                SELECT sc.staff_id, sc.shift_id, sc.is_weekly_off,
                       sh.start_time, COALESCE(sh.crosses_midnight, FALSE)
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.work_date = %s
                """,
                (day,),
            )
            attendance = run(
                """
                SELECT staff_id, lower(COALESCE(status, '')), check_in
                FROM {}.emp_attendance
                WHERE work_date = %s
                """,
                (day,),
            )
            leaves = run(
                """
                SELECT DISTINCT staff_id
                FROM {}.emp_leave_requests
                WHERE status = 'approved' AND start_date <= %s AND end_date >= %s
                """,
                (day, day),
            )
            shifts = run(
                """
                SELECT id, start_time, COALESCE(crosses_midnight, FALSE)
                FROM {}.emp_shifts
                WHERE is_active
                """
            )
            exceptions = run(
                """
                SELECT staff_id, is_off
                FROM {}.emp_weekly_off_exceptions
                WHERE work_date = %s
                """,
                (day,),
            )
            settings = run("SELECT setting_key, setting_value FROM {}.emp_settings")
        except psycopg.Error as exc:
            if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
                total = len(
                    run(
                        f"""
                        SELECT s.id
                        FROM {{}}.staff AS s
                        WHERE {_ACTIVE}
                        """
                    )
                )
                return {
                    "total": total,
                    "present": 0,
                    "absent": 0,
                    "on_leave": 0,
                    "day_off": 0,
                    "day_off_names": [],
                    "attendance_ready": False,
                }
            raise
    finally:
        conn.close()

    zone_name = "Asia/Kolkata"
    for key, value in settings:
        if str(key) == "timezone" and value:
            zone_name = str(value)
            break
    try:
        zone = ZoneInfo(zone_name)
    except Exception:
        zone = ZoneInfo("Asia/Kolkata")
    now = datetime.now(zone)
    now_minutes = now.hour * 60 + now.minute

    schedule_map = {int(row[0]): row for row in schedules}
    attendance_map = {int(row[0]): row for row in attendance}
    leave_ids = {int(row[0]) for row in leaves}
    shift_map = {int(row[0]): row for row in shifts}
    exception_map = {int(row[0]): bool(row[1]) for row in exceptions}

    present = absent = on_leave = day_off = 0
    day_off_names: list[str] = []
    for person in staff:
        staff_id = int(person[0])
        schedule = schedule_map.get(staff_id)
        record = attendance_map.get(staff_id)
        status = str(record[1] or "").strip().lower() if record else ""
        checked_in = bool(record and record[2])
        is_present = checked_in or status in {"present", "late", "incomplete", "on_break"}
        is_marked_absent = status == "absent"
        person_name = str(person[3] or "Employee")

        if staff_id in leave_ids:
            on_leave += 1
            continue

        if staff_id in exception_map:
            weekly_off = exception_map[staff_id]
        elif schedule is not None:
            weekly_off = bool(schedule[2])
        else:
            weekly_off = _pattern_off(str(person[1] or ""), day)
        if weekly_off:
            day_off += 1
            day_off_names.append(person_name)
            continue

        if is_present:
            present += 1
            continue

        if is_marked_absent:
            absent += 1
            continue

        shift_id = int(schedule[1] or 0) if schedule is not None and schedule[1] else int(person[2] or 0)
        if schedule is not None and schedule[1]:
            start = schedule[3]
            crosses = bool(schedule[4])
        else:
            shift_row = shift_map.get(shift_id)
            if not shift_row:
                continue
            start = shift_row[1]
            crosses = bool(shift_row[2])
        if shift_id and _shift_started_over_hour(start, crosses, now_minutes):
            absent += 1

    return {
        "total": len(staff),
        "present": present,
        "absent": absent,
        "on_leave": on_leave,
        "day_off": day_off,
        "day_off_names": day_off_names[:12],
        "attendance_ready": True,
    }


def _store_created_date(store_id: int) -> date | None:
    """Calendar date the branch/store row was created (local Asia/Kolkata day)."""
    if store_id <= 0:
        return None
    conn = connect("billing")
    try:
        row = conn.execute(
            "SELECT created_at FROM superadmin.store WHERE id = %s",
            (store_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row or row[0] is None:
        return None
    value = row[0]
    if isinstance(value, datetime):
        try:
            zone = ZoneInfo("Asia/Kolkata")
            if value.tzinfo is None:
                value = value.replace(tzinfo=zone)
            return value.astimezone(zone).date()
        except Exception:
            return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def attendance_day_summary(store_id: int, schema_name: str = "", work_date: str = "") -> dict:
    """Store-wide attendance totals for one work date (History calendar)."""
    day = _parse_work_date(work_date)
    branch_created = _store_created_date(store_id)
    if branch_created and day < branch_created:
        raise EmployeeError(
            f"Attendance history starts from the branch created date ({branch_created.strftime('%d %b %Y')})."
        )
    if day > date.today():
        raise EmployeeError("Attendance history is not available for future dates.")
    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    conn = connect("billing")
    try:
        conn.autocommit = True

        def run(statement: str, params: tuple = ()):
            count = statement.count("{}")
            query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
            return conn.execute(query, params).fetchall()

        try:
            staff = run(
                f"""
                SELECT s.id, COALESCE(s.weekly_off, ''), s.default_shift_id,
                       {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 4, s.id
                """
            )
            schedules = run(
                """
                SELECT sc.staff_id, sc.shift_id, sc.is_weekly_off,
                       sh.start_time, COALESCE(sh.crosses_midnight, FALSE)
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.work_date = %s
                """,
                (day,),
            )
            attendance = run(
                """
                SELECT staff_id, lower(COALESCE(status, '')), check_in
                FROM {}.emp_attendance
                WHERE work_date = %s
                """,
                (day,),
            )
            leaves = run(
                f"""
                SELECT DISTINCT r.staff_id, {_NAME}
                FROM {{}}.emp_leave_requests AS r
                JOIN {{}}.staff AS s ON s.id = r.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE r.status = 'approved' AND r.start_date <= %s AND r.end_date >= %s
                  AND {_ACTIVE}
                ORDER BY 2
                """,
                (day, day),
            )
            shifts = run(
                """
                SELECT id, start_time, COALESCE(crosses_midnight, FALSE)
                FROM {}.emp_shifts
                WHERE is_active
                """
            )
            exceptions = run(
                """
                SELECT staff_id, is_off
                FROM {}.emp_weekly_off_exceptions
                WHERE work_date = %s
                """,
                (day,),
            )
            holidays = run(
                """
                SELECT name
                FROM {}.emp_holidays
                WHERE is_active AND holiday_date = %s
                ORDER BY id
                LIMIT 1
                """,
                (day,),
            )
            settings = run("SELECT setting_key, setting_value FROM {}.emp_settings")
        except psycopg.Error as exc:
            if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
                return {
                    "ready": False,
                    "message": SETUP_MESSAGE,
                    "work_date": day.isoformat(),
                    "work_label": day.strftime("%d %b %Y"),
                    "branch_created_date": branch_created.isoformat() if branch_created else "",
                    "total": 0,
                    "present": 0,
                    "late": 0,
                    "absent": 0,
                    "on_leave": 0,
                    "day_off": 0,
                    "unmarked": 0,
                    "holiday": "",
                    "present_names": [],
                    "late_names": [],
                    "absent_names": [],
                    "leave_names": [],
                }
            raise
    finally:
        conn.close()

    zone_name = "Asia/Kolkata"
    for key, value in settings:
        if str(key) == "timezone" and value:
            zone_name = str(value)
            break
    try:
        zone = ZoneInfo(zone_name)
    except Exception:
        zone = ZoneInfo("Asia/Kolkata")
    now = datetime.now(zone)
    now_minutes = now.hour * 60 + now.minute
    is_today = day == now.date()

    schedule_map = {int(row[0]): row for row in schedules}
    attendance_map = {int(row[0]): row for row in attendance}
    leave_map = {int(row[0]): str(row[1] or "Employee") for row in leaves}
    shift_map = {int(row[0]): row for row in shifts}
    exception_map = {int(row[0]): bool(row[1]) for row in exceptions}
    holiday_name = str(holidays[0][0] or "") if holidays else ""

    present = late = absent = on_leave = day_off = unmarked = 0
    present_names: list[str] = []
    late_names: list[str] = []
    absent_names: list[str] = []
    leave_names = list(leave_map.values())

    for person in staff:
        staff_id = int(person[0])
        name = str(person[3] or "Employee")
        schedule = schedule_map.get(staff_id)
        record = attendance_map.get(staff_id)
        status = str(record[1] or "").strip().lower() if record else ""
        checked_in = bool(record and record[2])

        if staff_id in leave_map:
            on_leave += 1
            continue

        if staff_id in exception_map:
            weekly_off = exception_map[staff_id]
        elif schedule is not None:
            weekly_off = bool(schedule[2])
        else:
            weekly_off = _pattern_off(str(person[1] or ""), day)
        if weekly_off:
            day_off += 1
            continue

        if status == "late":
            late += 1
            late_names.append(name)
            continue
        if checked_in or status in {"present", "incomplete", "on_break"}:
            present += 1
            present_names.append(name)
            continue
        if status == "absent":
            absent += 1
            absent_names.append(name)
            continue

        if is_today:
            shift_id = int(schedule[1] or 0) if schedule is not None and schedule[1] else int(person[2] or 0)
            if schedule is not None and schedule[1]:
                start = schedule[3]
                crosses = bool(schedule[4])
            else:
                shift_row = shift_map.get(shift_id)
                if not shift_row:
                    unmarked += 1
                    continue
                start = shift_row[1]
                crosses = bool(shift_row[2])
            if shift_id and _shift_started_over_hour(start, crosses, now_minutes):
                absent += 1
                absent_names.append(name)
                continue
        unmarked += 1

    return {
        "ready": True,
        "message": "",
        "work_date": day.isoformat(),
        "work_label": day.strftime("%d %b %Y"),
        "branch_created_date": branch_created.isoformat() if branch_created else "",
        "total": len(staff),
        "present": present,
        "late": late,
        "absent": absent,
        "on_leave": on_leave,
        "day_off": day_off,
        "unmarked": unmarked,
        "holiday": holiday_name,
        "present_names": present_names[:20],
        "late_names": late_names[:20],
        "absent_names": absent_names[:20],
        "leave_names": leave_names[:20],
    }


def _parse_work_date(value: str) -> date:
    text = (value or "").strip()
    if not text:
        return date.today()
    try:
        return date.fromisoformat(text[:10])
    except ValueError as exc:
        raise EmployeeError("Enter a valid work date.") from exc


def _filters(args: dict) -> tuple[str, list]:
    clauses = [f"({_ACTIVE})"]
    params: list = []
    if args.get("q"):
        clauses.append(
            f"({_NAME} ILIKE %s OR COALESCE(s.staff_code, '') ILIKE %s OR COALESCE(s.employee_id, '') ILIKE %s OR COALESCE(s.phone, '') ILIKE %s)"
        )
        like = f"%{args['q'].strip()}%"
        params.extend([like, like, like, like])
    if args.get("department_id"):
        clauses.append("s.department_id = %s")
        params.append(args["department_id"])
    if args.get("designation"):
        clauses.append("lower(btrim(COALESCE(s.designation, ''))) = lower(%s)")
        params.append(str(args["designation"]).strip())
    elif args.get("designation_id"):
        clauses.append("s.designation_id = %s")
        params.append(args["designation_id"])
    if args.get("employment_type"):
        clauses.append("s.employment_type = %s")
        params.append(args["employment_type"])
    if args.get("status"):
        status = args["status"]
        if status == "inactive":
            clauses.append("lower(coalesce(s.status, 'active')) IN ('inactive', 'deactivated')")
        else:
            clauses.append("lower(coalesce(s.status, 'active')) = %s")
            params.append(status)
    if args.get("shift") == "rotational":
        clauses.append("s.shift_preference = 'rotational'")
    elif args.get("shift"):
        clauses.append("sh.name ILIKE %s")
        params.append(args["shift"])
    if args.get("joined_from"):
        clauses.append("s.joining_date >= %s")
        params.append(args["joined_from"])
    if args.get("joined_to"):
        clauses.append("s.joining_date <= %s")
        params.append(args["joined_to"])
    if args.get("ids"):
        clauses.append("s.id = ANY(%s)")
        params.append(list(args["ids"]))
    return " AND ".join(clauses), params


_RICH_FROM = """
FROM {}.staff AS s
LEFT JOIN {}.users AS u ON u.id = s.employee_id
LEFT JOIN {}.emp_departments AS d ON d.id = s.department_id
LEFT JOIN {}.emp_designations AS dg ON dg.id = s.designation_id
LEFT JOIN {}.emp_shifts AS sh ON sh.id = s.default_shift_id
"""

_RICH_SELECT = f"""
SELECT
    s.id,
    COALESCE(s.staff_code, s.employee_id, ''),
    {_NAME},
    COALESCE(s.phone, ''),
    COALESCE(d.name, ''),
    {_ROLE},
    {_SHIFT},
    s.joining_date,
    COALESCE(s.status, 'active'),
    COALESCE(s.photo_path, ''),
    COALESCE(s.shift_preference, 'flexible'),
    EXISTS (
        SELECT 1
        FROM {{}}.emp_leave_requests AS lv
        WHERE lv.staff_id = s.id
          AND lv.status = 'approved'
          AND lv.start_date <= CURRENT_DATE
          AND lv.end_date >= CURRENT_DATE
    ),
    COALESCE((
        SELECT to_char(lv.start_date, 'DD Mon YYYY') || ' to ' || to_char(lv.end_date, 'DD Mon YYYY')
        FROM {{}}.emp_leave_requests AS lv
        WHERE lv.staff_id = s.id
          AND lv.status = 'approved'
          AND lv.start_date <= CURRENT_DATE
          AND lv.end_date >= CURRENT_DATE
        ORDER BY lv.start_date
        LIMIT 1
    ), '')
"""


def _item(row, rich: bool) -> dict:
    if not rich:
        status = str(row[4] or "active")
        return {
            "id": int(row[0]),
            "staff_code": str(row[1] or ""),
            "name": str(row[2] or "Employee"),
            "phone": "",
            "department": "",
            "designation": str(row[3] or ""),
            "shift": "Not set",
            "joining_date": _iso(row[5])[:10],
            "status": status,
            "display_status": _status_label(status, False),
            "photo_path": "",
            "on_leave": False,
            "leave_label": "",
        }
    status = str(row[8] or "active")
    on_leave = bool(row[11])
    return {
        "id": int(row[0]),
        "staff_code": str(row[1] or ""),
        "name": str(row[2] or "Employee"),
        "phone": str(row[3] or ""),
        "department": str(row[4] or ""),
        "designation": str(row[5] or ""),
        "shift": str(row[6] or "Not set"),
        "joining_date": _iso(row[7])[:10],
        "status": status,
        "display_status": _status_label(status, on_leave),
        "photo_path": str(row[9] or ""),
        "on_leave": on_leave,
        "leave_label": str(row[12] or ""),
    }


def _page(store_id: int, schema_name: str, where: str, params: list, page: int, page_size: int, rich: bool, ids: list[int] | None):
    offset = (page - 1) * page_size
    if rich:
        select_sql = _RICH_SELECT + " " + _RICH_FROM + f" WHERE {where} ORDER BY 3, s.id LIMIT %s OFFSET %s"
        count_sql = "SELECT COUNT(*) " + _RICH_FROM + f" WHERE {where}"
        query_params = list(params)
    else:
        id_sql = " AND s.id = ANY(%s)" if ids else ""
        select_sql = f"""
            SELECT s.id, COALESCE(s.employee_id, ''), COALESCE(u.email, s.employee_id, 'Employee'),
                   COALESCE(s.designation, ''), COALESCE(s.status, 'active'), s.joining_date
            FROM {{}}.staff AS s
            LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
            WHERE lower(coalesce(s.status, 'active')) <> 'archived'
              AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'{id_sql}
            ORDER BY 3, s.id
            LIMIT %s OFFSET %s
        """
        count_sql = f"""
            SELECT COUNT(*)
            FROM {{}}.staff AS s
            WHERE lower(coalesce(s.status, 'active')) <> 'archived'
              AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'{id_sql}
        """
        query_params = [ids] if ids else []
    rows, totals = load_many(
        store_id,
        schema_name,
        [
            (select_sql, tuple(query_params + [page_size, offset])),
            (count_sql, tuple(query_params)),
        ],
    )
    return [_item(row, rich) for row in rows], int(totals[0][0] or 0)


def list_directory(store_id: int, schema_name: str = "", **filters) -> dict:
    page = max(1, int(filters.get("page") or 1))
    page_size = min(50, max(1, int(filters.get("page_size") or 10)))
    where, params = _filters(filters)
    ids = list(filters.get("ids") or [])
    try:
        items, total = _page(store_id, schema_name, where, params, page, page_size, True, ids or None)
        ready = True
    except SchemaNotReady:
        items, total = _page(store_id, schema_name, where, params, page, page_size, False, ids or None)
        ready = False
    return {
        "profile_ready": ready,
        "page": page,
        "page_size": page_size,
        "total": total,
        "items": items,
    }


def _role_choices(store_id: int, schema_name: str) -> list[dict]:
    try:
        rows = load_rows(
            store_id,
            schema_name,
            """
            SELECT id, role_name
            FROM {}.roles
            WHERE role_name IS NOT NULL AND btrim(role_name) <> ''
              AND lower(btrim(role_name)) <> 'admin'
            ORDER BY role_name
            """,
        )
    except SchemaNotReady:
        rows = []
    roles = [{"id": int(row[0]), "name": str(row[1])} for row in rows]
    # Include designations already on staff so filters still work when roles is empty.
    try:
        staff_rows = load_rows(
            store_id,
            schema_name,
            f"""
            SELECT DISTINCT btrim(s.designation)
            FROM {{}}.staff AS s
            WHERE {_ACTIVE}
              AND btrim(coalesce(s.designation, '')) <> ''
            ORDER BY 1
            """,
        )
    except SchemaNotReady:
        staff_rows = []
    seen = {item["name"].casefold() for item in roles}
    next_id = -1
    for row in staff_rows:
        name = str(row[0] or "").strip()
        if not name or name.casefold() in seen:
            continue
        roles.append({"id": next_id, "name": name})
        seen.add(name.casefold())
        next_id -= 1
    roles.sort(key=lambda item: item["name"].casefold())
    return roles


def options(store_id: int, schema_name: str = "") -> dict:
    roles = _role_choices(store_id, schema_name)
    try:
        departments, designations, shifts = load_many(
            store_id,
            schema_name,
            [
                ("SELECT id, name FROM {}.emp_departments WHERE is_active ORDER BY name", ()),
                ("SELECT id, name, department_id FROM {}.emp_designations WHERE is_active ORDER BY name", ()),
                (
                    "SELECT id, name, start_time, end_time FROM {}.emp_shifts WHERE is_active ORDER BY name",
                    (),
                ),
            ],
        )
        return {
            "profile_ready": True,
            "departments": [{"id": row[0], "name": row[1]} for row in departments],
            "designations": [{"id": row[0], "name": row[1], "department_id": row[2]} for row in designations],
            "shifts": [
                {"id": row[0], "name": row[1], "start_time": _clock(row[2]), "end_time": _clock(row[3])}
                for row in shifts
            ],
            "roles": roles,
        }
    except SchemaNotReady:
        return {
            "profile_ready": False,
            "departments": [],
            "designations": [],
            "shifts": [],
            "roles": roles,
        }


def _blank_profile(row) -> dict:
    return {
        "id": int(row[0]),
        "staff_code": str(row[1] or ""),
        "name": str(row[2] or ""),
        "phone": "",
        "email": str(row[3] or ""),
        "designation": str(row[4] or ""),
        "joining_date": _iso(row[5])[:10],
        "status": str(row[6] or "active"),
        "login_id": "",
        "login_email": str(row[3] or ""),
        "login_role": str(row[7] or ""),
        "login_status": "",
        "profile_ready": False,
        "salary_hidden": True,
    }


def get_employee(store_id: int, schema_name: str, staff_id: int, role: str = "") -> dict:
    private = can_view_private(role)
    try:
        profile, attendance, salary, documents, history = load_many(
            store_id,
            schema_name,
            [
                (
                    f"""
                    SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}, COALESCE(s.phone, ''), COALESCE(s.email, u.email, ''),
                           s.date_of_birth, COALESCE(s.gender, ''), COALESCE(s.address, ''),
                           COALESCE(s.emergency_name, ''), COALESCE(s.emergency_phone, ''),
                           COALESCE(s.photo_path, ''), s.joining_date, COALESCE(s.employment_type, ''),
                           s.department_id, COALESCE(d.name, ''), s.designation_id, {_ROLE},
                           COALESCE(s.shift_preference, 'flexible'), s.default_shift_id,
                           COALESCE(sh.name, ''), COALESCE(s.weekly_off, ''), s.shift_effective_from,
                           COALESCE(s.status, 'active'), s.exit_date, COALESCE(s.employee_id, ''),
                           COALESCE(u.email, ''), COALESCE(u.role, ''), COALESCE(u.status, '')
                    {_RICH_FROM}
                    WHERE s.id = %s
                    """,
                    (staff_id,),
                ),
                (
                    """
                    SELECT work_date, status, check_in, check_out
                    FROM {}.emp_attendance
                    WHERE staff_id = %s
                    ORDER BY work_date DESC
                    LIMIT 12
                    """,
                    (staff_id,),
                ),
                (
                    """
                    SELECT pay_basis, basic, allowances, effective_from
                    FROM {}.emp_salary_structures
                    WHERE staff_id = %s AND is_active
                    ORDER BY effective_from DESC
                    LIMIT 1
                    """,
                    (staff_id,),
                ),
                (
                    """
                    SELECT doc_type, title, file_name
                    FROM {}.emp_documents
                    WHERE staff_id = %s
                    ORDER BY uploaded_at DESC
                    """,
                    (staff_id,),
                ),
                (
                    """
                    SELECT status, note, changed_at
                    FROM {}.emp_status_history
                    WHERE staff_id = %s
                    ORDER BY changed_at DESC
                    LIMIT 12
                    """,
                    (staff_id,),
                ),
            ],
        )
    except SchemaNotReady:
        rows = load_rows(
            store_id,
            schema_name,
            """
            SELECT s.id, COALESCE(s.employee_id, ''), COALESCE(u.email, s.employee_id, 'Employee'),
                   COALESCE(u.email, ''), COALESCE(s.designation, ''), s.joining_date,
                   COALESCE(s.status, 'active'), COALESCE(u.role, '')
            FROM {}.staff AS s
            LEFT JOIN {}.users AS u ON u.id = s.employee_id
            WHERE s.id = %s
            """,
            (staff_id,),
        )
        if not rows:
            raise EmployeeError("Employee not found.")
        return _blank_profile(rows[0])
    if not profile:
        raise EmployeeError("Employee not found.")
    row = profile[0]
    salary_row = salary[0] if salary else None
    payload = {
        "profile_ready": True,
        "salary_hidden": not private,
        "id": int(row[0]),
        "staff_code": str(row[1] or ""),
        "name": str(row[2] or ""),
        "phone": str(row[3] or ""),
        "email": str(row[4] or ""),
        "date_of_birth": _iso(row[5])[:10],
        "gender": str(row[6] or ""),
        "address": str(row[7] or "") if private else "",
        "emergency_name": str(row[8] or "") if private else "",
        "emergency_phone": str(row[9] or "") if private else "",
        "photo_path": str(row[10] or ""),
        "joining_date": _iso(row[11])[:10],
        "employment_type": str(row[12] or ""),
        "department_id": row[13],
        "department": str(row[14] or ""),
        "designation_id": row[15],
        "designation": str(row[16] or ""),
        "shift_preference": str(row[17] or "flexible"),
        "default_shift_id": row[18],
        "shift_name": str(row[19] or ""),
        "weekly_off": str(row[20] or ""),
        "shift_effective_from": _iso(row[21])[:10],
        "status": str(row[22] or "active"),
        "exit_date": _iso(row[23])[:10],
        "login_id": str(row[24] or ""),
        "login_email": str(row[25] or ""),
        "login_role": str(row[26] or ""),
        "login_status": str(row[27] or ""),
        "attendance": [
            {
                "work_date": _iso(item[0])[:10],
                "status": str(item[1] or ""),
                "check_in": _clock(item[2]),
                "check_out": _clock(item[3]),
            }
            for item in attendance
        ],
        "documents": [
            {"doc_type": item[0], "title": item[1], "file_name": item[2]}
            for item in documents
        ] if private else [],
        "status_history": [
            {"status": item[0], "note": item[1], "changed_at": _iso(item[2])}
            for item in history
        ],
        "pay_basis": str(salary_row[0] or "") if private and salary_row else "",
        "salary_amount": float(salary_row[1] or 0) if private and salary_row else None,
        "allowances": float(salary_row[2] or 0) if private and salary_row else None,
    }
    return payload


def attendance_calendar(store_id: int, schema_name: str, staff_id: int, month: str = "") -> dict:
    """One employee’s month view: present, absent, shift, leave, holiday, day off."""
    today = date.today()
    raw = (month or "").strip()
    if raw:
        try:
            year = int(raw[:4])
            mon = int(raw[5:7])
            start = date(year, mon, 1)
        except ValueError as exc:
            raise EmployeeError("Month should look like YYYY-MM.") from exc
    else:
        start = today.replace(day=1)
    if start.month == 12:
        end = date(start.year + 1, 1, 1) - timedelta(days=1)
    else:
        end = date(start.year, start.month + 1, 1) - timedelta(days=1)
    conn, schema = _open(store_id, schema_name)
    try:
        person = conn.execute(
            sql.SQL(
                """
                SELECT s.id,
                       COALESCE(NULLIF(btrim(s.full_name), ''), NULLIF(u.email, ''), s.employee_id, 'Employee'),
                       COALESCE(s.weekly_off, ''),
                       COALESCE(sh.name, ''),
                       COALESCE(sh.code, ''),
                       s.joining_date
                FROM {}.staff AS s
                LEFT JOIN {}.users AS u ON u.id = s.employee_id
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = s.default_shift_id
                WHERE s.id = %s
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not person:
            raise EmployeeError("Employee not found.")
        joining = person[5] if isinstance(person[5], date) else None
        if joining is None and person[5]:
            try:
                joining = date.fromisoformat(str(person[5])[:10])
            except ValueError:
                joining = None
        attendance = conn.execute(
            sql.SQL(
                """
                SELECT work_date, status, check_in, check_out
                FROM {}.emp_attendance
                WHERE staff_id = %s AND work_date >= %s AND work_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id, start, end),
        ).fetchall()
        schedules = conn.execute(
            sql.SQL(
                """
                SELECT sc.work_date, sc.is_weekly_off, sc.shift_id, COALESCE(sh.name, ''), COALESCE(sh.code, '')
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.staff_id = %s AND sc.work_date >= %s AND sc.work_date <= %s
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id, start, end),
        ).fetchall()
        leaves = conn.execute(
            sql.SQL(
                """
                SELECT start_date, end_date
                FROM {}.emp_leave_requests
                WHERE staff_id = %s AND status = 'approved' AND end_date >= %s AND start_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id, start, end),
        ).fetchall()
        holidays = conn.execute(
            sql.SQL(
                """
                SELECT holiday_date, name
                FROM {}.emp_holidays
                WHERE is_active AND holiday_date >= %s AND holiday_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (start, end),
        ).fetchall()
        exceptions = conn.execute(
            sql.SQL(
                """
                SELECT work_date, is_off
                FROM {}.emp_weekly_off_exceptions
                WHERE staff_id = %s AND work_date >= %s AND work_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id, start, end),
        ).fetchall()
    except psycopg.Error as exc:
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        raise EmployeeError("Could not load attendance history.") from exc
    finally:
        conn.close()

    attendance_map = {row[0]: row for row in attendance}
    schedule_map = {row[0]: row for row in schedules}
    holiday_map = {row[0]: str(row[1] or "Holiday") for row in holidays}
    exception_map = {row[0]: bool(row[1]) for row in exceptions}
    leave_days: set[date] = set()
    for leave_start, leave_end in leaves:
        cursor = max(leave_start, start)
        last = min(leave_end, end)
        while cursor <= last:
            leave_days.add(cursor)
            cursor += timedelta(days=1)

    pattern = str(person[2] or "")
    default_shift = str(person[4] or person[3] or "").strip()
    days = []
    counts = {
        "present": 0,
        "late": 0,
        "absent": 0,
        "leave": 0,
        "holiday": 0,
        "day_off": 0,
        "other": 0,
    }
    cursor = start
    while cursor <= end:
        schedule = schedule_map.get(cursor)
        record = attendance_map.get(cursor)
        holiday_name = holiday_map.get(cursor, "")
        on_leave = cursor in leave_days
        pattern_off = _pattern_off(pattern, cursor)
        if cursor in exception_map:
            day_off = exception_map[cursor]
        elif schedule is not None and bool(schedule[1]):
            day_off = True
        elif pattern_off and not (record and str(record[1] or "").strip()):
            # Keep Sundays / weekly offs even if a roster row still has a shift id.
            day_off = True
        else:
            day_off = False
        shift = ""
        if not day_off and schedule is not None and schedule[2]:
            shift = str(schedule[4] or schedule[3] or "").strip()
        elif not day_off:
            shift = default_shift
        status = str(record[1] or "").strip().lower() if record else ""
        before_join = bool(joining and cursor < joining)
        # Do not invent attendance before the employee joined, and do not mark
        # historical days Absent unless attendance was actually saved as absent.
        if before_join and status not in {"present", "late", "incomplete", "on_break", "absent"}:
            kind = "before_join"
            label = "Not joined"
            shift = ""
        elif on_leave and not before_join:
            kind = "leave"
            label = "Leave"
            counts["leave"] += 1
        elif status in {"present", "late", "incomplete", "on_break", "absent"}:
            kind = status
            label = status.replace("_", " ").title()
            if status in counts:
                counts[status] += 1
            else:
                counts["other"] += 1
        elif before_join:
            kind = "before_join"
            label = "Not joined"
            shift = ""
        elif day_off:
            kind = "day_off"
            label = "Day off"
            counts["day_off"] += 1
        elif holiday_name:
            kind = "holiday"
            label = holiday_name
            counts["holiday"] += 1
        elif cursor > today:
            kind = "upcoming"
            label = shift or "—"
        elif shift:
            kind = "no_mark"
            label = "No mark"
        else:
            kind = "empty"
            label = "—"
        days.append(
            {
                "work_date": cursor.isoformat(),
                "day": cursor.day,
                "kind": kind,
                "label": label,
                "shift": shift,
                "status": status,
                "check_in": _clock(record[2]) if record else "",
                "check_out": _clock(record[3]) if record else "",
                "holiday": holiday_name,
                "on_leave": on_leave,
                "day_off": day_off,
            }
        )
        cursor += timedelta(days=1)

    return {
        "ready": True,
        "message": "",
        "staff_id": int(person[0]),
        "name": str(person[1] or "Employee"),
        "joining_date": joining.isoformat() if joining else "",
        "month": f"{start.year:04d}-{start.month:02d}",
        "month_label": start.strftime("%B %Y"),
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "counts": counts,
        "days": days,
    }


def _require(value, label: str) -> str:
    text = str(value or "").strip()
    if not text:
        raise EmployeeError(f"Enter {label}.")
    return text


def _date_or_none(value: str, label: str):
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError as exc:
        raise EmployeeError(f"{label} must be YYYY-MM-DD.") from exc


def _next_code(conn, schema: str) -> str:
    rows = conn.execute(
        sql.SQL("SELECT staff_code FROM {}.staff WHERE staff_code ILIKE 'EMP%%'").format(sql.Identifier(schema))
    ).fetchall()
    highest = 0
    for (code,) in rows:
        match = _CODE.match(str(code or ""))
        if match:
            highest = max(highest, int(match.group(1)))
    return f"EMP{highest + 1:03d}"


def _ensure_named(conn, schema: str, table: str, name: str, extra: str = "") -> int | None:
    clean = name.strip()
    if not clean:
        return None
    found = conn.execute(
        sql.SQL(f"SELECT id FROM {{}}.{table} WHERE lower(name) = lower(%s) LIMIT 1").format(sql.Identifier(schema)),
        (clean,),
    ).fetchone()
    if found:
        return int(found[0])
    if extra:
        row = conn.execute(
            sql.SQL(f"INSERT INTO {{}}.{table} (name, {extra}) VALUES (%s, %s) RETURNING id").format(sql.Identifier(schema)),
            (clean, None),
        ).fetchone()
    else:
        row = conn.execute(
            sql.SQL(f"INSERT INTO {{}}.{table} (name) VALUES (%s) RETURNING id").format(sql.Identifier(schema)),
            (clean,),
        ).fetchone()
    return int(row[0])


def _duplicates(conn, schema: str, phone: str, email: str, staff_id: int | None, login_id: str) -> None:
    if phone:
        row = conn.execute(
            sql.SQL(
                "SELECT id FROM {}.staff WHERE phone = %s AND (%s::bigint IS NULL OR id <> %s::bigint) LIMIT 1"
            ).format(sql.Identifier(schema)),
            (phone, staff_id, staff_id),
        ).fetchone()
        if row:
            raise EmployeeError("Another employee already uses this phone number.")
    if email:
        row = conn.execute(
            sql.SQL(
                "SELECT id FROM {}.staff WHERE lower(email) = lower(%s) AND (%s::bigint IS NULL OR id <> %s::bigint) LIMIT 1"
            ).format(sql.Identifier(schema)),
            (email, staff_id, staff_id),
        ).fetchone()
        if row:
            raise EmployeeError("Another employee already uses this email.")
        row = conn.execute(
            sql.SQL(
                "SELECT id FROM {}.users WHERE lower(email) = lower(%s) AND id <> %s LIMIT 1"
            ).format(sql.Identifier(schema)),
            (email, login_id or ""),
        ).fetchone()
        if row:
            raise EmployeeError("This email is already used for a POS login.")


def _write_salary(conn, schema: str, staff_id: int, body: dict) -> None:
    basis = str(body.get("pay_basis") or "").strip().lower()
    amount = body.get("salary_amount")
    if not basis and amount in (None, ""):
        return
    if basis and basis not in _PAY:
        raise EmployeeError("Salary basis must be monthly, daily, hourly, or per shift.")
    basis = basis or "monthly"
    try:
        basic = float(amount or 0)
    except (TypeError, ValueError) as exc:
        raise EmployeeError("Enter a salary amount.") from exc
    if basic < 0:
        raise EmployeeError("Salary amount cannot be negative.")
    try:
        allowances = float(body.get("allowances") or 0)
    except (TypeError, ValueError) as exc:
        raise EmployeeError("Enter allowances as a number.") from exc
    conn.execute(
        sql.SQL("UPDATE {}.emp_salary_structures SET is_active = FALSE WHERE staff_id = %s").format(sql.Identifier(schema)),
        (staff_id,),
    )
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_salary_structures (staff_id, basic, is_active, pay_basis, allowances)
            VALUES (%s, %s, TRUE, %s, %s)
            """
        ).format(sql.Identifier(schema)),
        (staff_id, basic, basis, allowances),
    )


def _write_documents(conn, schema: str, staff_id: int, documents: list) -> None:
    for item in documents or []:
        title = str(item.get("title") or "").strip()
        doc_type = str(item.get("doc_type") or "other").strip() or "other"
        file_name = str(item.get("file_name") or "").strip()
        if not title and not file_name:
            continue
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_documents (staff_id, doc_type, title, file_name, stored_path)
                VALUES (%s, %s, %s, %s, %s)
                """
            ).format(sql.Identifier(schema)),
            (staff_id, doc_type[:40], title or file_name, file_name, str(item.get("stored_path") or "")),
        )


def _history(conn, schema: str, staff_id: int, status: str, note: str) -> None:
    conn.execute(
        sql.SQL(
            "INSERT INTO {}.emp_status_history (staff_id, status, note) VALUES (%s, %s, %s)"
        ).format(sql.Identifier(schema)),
        (staff_id, status, note),
    )


def _shift_history(conn, schema: str, staff_id: int, preference: str, shift_id, weekly_off: str, effective) -> None:
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_shift_history
                (staff_id, shift_preference, default_shift_id, weekly_off, effective_from)
            VALUES (%s, %s, %s, %s, %s)
            """
        ).format(sql.Identifier(schema)),
        (staff_id, preference, shift_id, weekly_off, effective),
    )


def _open(store_id: int, schema_name: str):
    from pages.employee.query import _lookup_schema

    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    conn = connect("billing")
    return conn, schema


def save_employee(store_id: int, schema_name: str, body: dict, staff_id: int | None = None) -> dict:
    name = _require(body.get("name"), "a name")
    phone = str(body.get("phone") or "").strip()
    email = str(body.get("email") or "").strip()
    preference = str(body.get("shift_preference") or "flexible").strip().lower()
    if preference not in _PREFERENCES:
        raise EmployeeError("Shift assignment must be fixed, rotational, or flexible.")
    employment = str(body.get("employment_type") or "").strip().lower()
    if employment and employment not in _EMPLOYMENT:
        raise EmployeeError("Employment type must be full-time, part-time, contract, or daily wage.")
    status = str(body.get("status") or "active").strip().lower()
    if status == "deactivated":
        status = "inactive"
    if status not in _STATUSES:
        raise EmployeeError("Status must be active, inactive, suspended, or resigned.")
    joining = _date_or_none(body.get("joining_date"), "Joining date") or date.today()
    born = _date_or_none(body.get("date_of_birth"), "Date of birth")
    exit_date = date.today() if status in {"inactive", "resigned"} else None
    conn, schema = _open(store_id, schema_name)
    try:
        previous = None
        if staff_id:
            previous = conn.execute(
                sql.SQL(
                    """
                    SELECT shift_preference, default_shift_id, weekly_off, status, employee_id, shift_effective_from
                    FROM {}.staff WHERE id = %s
                    """
                ).format(sql.Identifier(schema)),
                (staff_id,),
            ).fetchone()
            if not previous:
                raise EmployeeError("Employee not found.")
        login_id = str(previous[4] or "") if previous else ""
        _duplicates(conn, schema, phone, email, staff_id, login_id)
        requested = str(body.get("designation") or "").strip()
        if not requested:
            raise EmployeeError("Choose a designation.")
        named = conn.execute(
            sql.SQL(
                """
                SELECT role_name FROM {}.roles
                WHERE role_name IS NOT NULL AND lower(btrim(role_name)) = lower(%s)
                LIMIT 1
                """
            ).format(sql.Identifier(schema)),
            (requested,),
        ).fetchone()
        if named:
            designation_name = str(named[0])
        else:
            # Keep designations already stored on staff even when roles is empty/incomplete.
            current = conn.execute(
                sql.SQL(
                    """
                    SELECT COALESCE(NULLIF(btrim(designation), ''), '')
                    FROM {}.staff WHERE id = %s
                    """
                ).format(sql.Identifier(schema)),
                (staff_id,),
            ).fetchone() if staff_id else None
            if current and str(current[0] or "").casefold() == requested.casefold():
                designation_name = str(current[0])
            else:
                raise EmployeeError("Choose a designation from the roles list.")
        shift_id = body.get("default_shift_id") or None
        if preference != "fixed":
            shift_id = shift_id or None
        weekly_off = str(body.get("weekly_off") or "").strip()
        if weekly_off.lower() not in _WEEKDAYS:
            raise EmployeeError("Choose one weekly-off day.")
        weekly_off = weekly_off.title()
        assignment_changed = previous is None or (
            previous[0] != preference or previous[1] != shift_id or (previous[2] or "") != weekly_off
        )
        if assignment_changed:
            effective = date.today() + timedelta(days=1) if shift_id else None
        else:
            effective = previous[5]
        code = str(body.get("staff_code") or "").strip()
        if not code:
            code = _next_code(conn, schema) if not staff_id else ""
        fields = {
            "full_name": name,
            "phone": phone,
            "email": email,
            "date_of_birth": born,
            "gender": str(body.get("gender") or "").strip(),
            "address": str(body.get("address") or "").strip(),
            "emergency_name": str(body.get("emergency_name") or "").strip(),
            "emergency_phone": str(body.get("emergency_phone") or "").strip(),
            "photo_path": str(body.get("photo_path") or "").strip(),
            "joining_date": joining,
            "employment_type": employment,
            "department_id": None,
            "designation_id": None,
            "designation": designation_name[:80],
            "reporting_manager_id": None,
            "shift_preference": preference,
            "default_shift_id": shift_id,
            "weekly_off": weekly_off,
            "shift_effective_from": effective,
            "status": status,
            "exit_date": exit_date,
        }
        if staff_id:
            if code:
                fields["staff_code"] = code
            assignments = ", ".join(f"{column} = %s" for column in fields)
            conn.execute(
                sql.SQL(f"UPDATE {{}}.staff SET {assignments} WHERE id = %s").format(sql.Identifier(schema)),
                tuple(fields.values()) + (staff_id,),
            )
            if previous and assignment_changed:
                _shift_history(conn, schema, staff_id, previous[0] or "flexible", previous[1], previous[2] or "", effective)
            if previous and (previous[3] or "active") != status:
                _history(conn, schema, staff_id, status, "Status updated")
        else:
            fields["staff_code"] = code
            columns = ", ".join(fields)
            placeholders = ", ".join(["%s"] * len(fields))
            staff_id = conn.execute(
                sql.SQL(f"INSERT INTO {{}}.staff ({columns}) VALUES ({placeholders}) RETURNING id").format(sql.Identifier(schema)),
                tuple(fields.values()),
            ).fetchone()[0]
            _history(conn, schema, staff_id, status, "Joined")
            _shift_history(conn, schema, staff_id, preference, shift_id, weekly_off, effective or joining)
        if can_view_private(str(body.get("viewer_role") or "")):
            _write_salary(conn, schema, staff_id, body)
            _write_documents(conn, schema, staff_id, body.get("documents") or [])
        login_email = str(body.get("login_email") or "").strip()
        login_password = str(body.get("login_password") or "")
        login_role = str(body.get("login_role") or "").strip()
        if login_email and login_password:
            if login_role not in _LOGIN_ROLES:
                raise EmployeeError("POS role must be Cashier, Manager, or Staff.")
            if login_id:
                conn.execute(
                    sql.SQL("UPDATE {}.users SET email = %s, password_hash = %s, role = %s WHERE id = %s").format(
                        sql.Identifier(schema)
                    ),
                    (login_email, hash_password(login_password), login_role, login_id),
                )
            else:
                user_id = secrets.token_hex(5)
                conn.execute(
                    sql.SQL(
                        "INSERT INTO {}.users (id, email, password_hash, role, status) VALUES (%s, %s, %s, %s, 'active')"
                    ).format(sql.Identifier(schema)),
                    (user_id, login_email, hash_password(login_password), login_role),
                )
                conn.execute(
                    sql.SQL("UPDATE {}.staff SET employee_id = %s WHERE id = %s").format(sql.Identifier(schema)),
                    (user_id, staff_id),
                )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        if getattr(exc, "sqlstate", "") == "23505":
            raise EmployeeError("That employee ID, phone, or email is already in use.") from exc
        raise EmployeeError("Could not save this employee.") from exc
    finally:
        conn.close()
    return get_employee(store_id, schema_name, staff_id, str(body.get("viewer_role") or ""))


def update_default_shift(store_id: int, schema_name: str, staff_id: int, body: dict) -> dict:
    """Quick default-shift change without revalidating the full employee form."""
    shift_raw = body.get("default_shift_id")
    shift_id = int(shift_raw) if shift_raw not in (None, "", 0, "0") else None
    preference = str(body.get("shift_preference") or ("fixed" if shift_id else "flexible")).strip().lower()
    if preference not in _PREFERENCES:
        raise EmployeeError("Shift assignment must be fixed, rotational, or flexible.")
    if preference != "fixed":
        shift_id = None
    conn, schema = _open(store_id, schema_name)
    try:
        previous = conn.execute(
            sql.SQL(
                """
                SELECT shift_preference, default_shift_id, weekly_off, shift_effective_from
                FROM {}.staff WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not previous:
            raise EmployeeError("Employee not found.")
        if shift_id is not None:
            exists = conn.execute(
                sql.SQL("SELECT 1 FROM {}.emp_shifts WHERE id = %s").format(sql.Identifier(schema)),
                (shift_id,),
            ).fetchone()
            if not exists:
                raise EmployeeError("Choose an active shift.")
        weekly_off = str(previous[2] or "").strip()
        assignment_changed = (previous[0] or "") != preference or previous[1] != shift_id
        effective = (date.today() + timedelta(days=1) if shift_id else None) if assignment_changed else previous[3]
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.staff
                SET shift_preference = %s, default_shift_id = %s, shift_effective_from = %s
                WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (preference, shift_id, effective, staff_id),
        )
        if assignment_changed:
            _shift_history(conn, schema, staff_id, previous[0] or "flexible", previous[1], weekly_off, effective)
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        raise EmployeeError("Could not update the default shift.") from exc
    finally:
        conn.close()
    return get_employee(store_id, schema_name, staff_id, str(body.get("viewer_role") or ""))


def set_login_access(store_id: int, schema_name: str, staff_id: int, body: dict) -> dict:
    action = str(body.get("action") or "").strip().lower()
    if action not in {"create", "grant", "revoke"}:
        raise EmployeeError("Choose create, grant, or revoke.")
    conn, schema = _open(store_id, schema_name)
    try:
        row = conn.execute(
            sql.SQL(
                """
                SELECT COALESCE(s.employee_id, ''), COALESCE(u.status, ''), COALESCE(u.email, ''), COALESCE(u.role, '')
                FROM {}.staff AS s
                LEFT JOIN {}.users AS u ON u.id = s.employee_id
                WHERE s.id = %s
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not row:
            raise EmployeeError("Employee not found.")
        login_id = str(row[0] or "")
        if action == "revoke":
            if not login_id:
                raise EmployeeError("This employee has no login to revoke.")
            conn.execute(
                sql.SQL("UPDATE {}.users SET status = 'deactivated' WHERE id = %s").format(sql.Identifier(schema)),
                (login_id,),
            )
        elif action == "grant":
            if not login_id:
                raise EmployeeError("This employee has no login yet. Create one first.")
            conn.execute(
                sql.SQL("UPDATE {}.users SET status = 'active' WHERE id = %s").format(sql.Identifier(schema)),
                (login_id,),
            )
        else:
            email = str(body.get("email") or "").strip()
            password = str(body.get("password") or "")
            login_role = str(body.get("role") or "").strip()
            if not email or not password:
                raise EmployeeError("Enter a login email and a password.")
            if login_role not in _LOGIN_ROLES:
                raise EmployeeError("POS role must be Cashier, Manager, or Staff.")
            if login_id:
                conn.execute(
                    sql.SQL(
                        "UPDATE {}.users SET email = %s, password_hash = %s, role = %s, status = 'active' WHERE id = %s"
                    ).format(sql.Identifier(schema)),
                    (email, hash_password(password), login_role, login_id),
                )
            else:
                user_id = secrets.token_hex(5)
                conn.execute(
                    sql.SQL(
                        "INSERT INTO {}.users (id, email, password_hash, role, status) VALUES (%s, %s, %s, %s, 'active')"
                    ).format(sql.Identifier(schema)),
                    (user_id, email, hash_password(password), login_role),
                )
                conn.execute(
                    sql.SQL("UPDATE {}.staff SET employee_id = %s WHERE id = %s").format(sql.Identifier(schema)),
                    (user_id, staff_id),
                )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        if getattr(exc, "sqlstate", "") == "23505":
            raise EmployeeError("That login email is already in use.") from exc
        raise EmployeeError("Could not update login access.") from exc
    finally:
        conn.close()
    return get_employee(store_id, schema_name, staff_id, str(body.get("viewer_role") or ""))


def deactivate_employee(store_id: int, schema_name: str, staff_id: int) -> dict:
    conn, schema = _open(store_id, schema_name)
    try:
        row = conn.execute(
            sql.SQL("SELECT employee_id FROM {}.staff WHERE id = %s").format(sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not row:
            raise EmployeeError("Employee not found.")
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.staff
                SET status = 'inactive', exit_date = COALESCE(exit_date, CURRENT_DATE)
                WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id,),
        )
        _history(conn, schema, staff_id, "inactive", "Deactivated. Attendance and payroll were kept.")
        if row[0]:
            conn.execute(
                sql.SQL("UPDATE {}.users SET status = 'deactivated' WHERE id = %s").format(sql.Identifier(schema)),
                (row[0],),
            )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        raise EmployeeError("Could not deactivate this employee.") from exc
    finally:
        conn.close()
    return {"id": staff_id, "status": "inactive"}


def update_statuses(store_id: int, schema_name: str, ids: list[int], status: str) -> dict:
    if status not in _STATUSES:
        raise EmployeeError("Status must be active, inactive, suspended, or resigned.")
    if not ids:
        raise EmployeeError("Select at least one employee.")
    conn, schema = _open(store_id, schema_name)
    try:
        for staff_id in ids:
            row = conn.execute(
                sql.SQL("SELECT employee_id, status FROM {}.staff WHERE id = %s").format(sql.Identifier(schema)),
                (staff_id,),
            ).fetchone()
            if not row or (row[1] or "active") == status:
                continue
            exit_date = date.today() if status in {"inactive", "resigned"} else None
            conn.execute(
                sql.SQL(
                    """
                    UPDATE {}.staff
                    SET status = %s,
                        exit_date = CASE
                            WHEN %s = 'active' THEN NULL
                            WHEN %s IN ('inactive', 'resigned') THEN COALESCE(exit_date, %s)
                            ELSE exit_date
                        END
                    WHERE id = %s
                    """
                ).format(sql.Identifier(schema)),
                (status, status, status, exit_date, staff_id),
            )
            _history(conn, schema, staff_id, status, "Updated from the directory")
            if row[0]:
                login_status = "active" if status == "active" else "deactivated"
                conn.execute(
                    sql.SQL("UPDATE {}.users SET status = %s WHERE id = %s").format(sql.Identifier(schema)),
                    (login_status, row[0]),
                )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        raise EmployeeError("Could not update these employees.") from exc
    finally:
        conn.close()
    return {"updated": len(ids), "status": status}


def export_directory(store_id: int, schema_name: str = "", **filters) -> dict:
    filters["page"] = 1
    filters["page_size"] = 50
    first = list_directory(store_id, schema_name, **filters)
    items = list(first["items"])
    page = 2
    while len(items) < first["total"]:
        filters["page"] = page
        items.extend(list_directory(store_id, schema_name, **filters)["items"])
        page += 1
    _EXPORTS.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r"[^A-Za-z0-9_-]", "", schema_name or "store") or "store"
    path = _EXPORTS / f"{safe}-employees.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["Employee ID", "Name", "Phone", "Designation", "Default shift", "Joining date", "Status"])
        for item in items:
            writer.writerow([
                item["staff_code"],
                item["name"],
                item["phone"],
                item["designation"],
                item["shift"],
                item["joining_date"],
                item["display_status"],
            ])
    return {"path": str(path), "rows": len(items)}
