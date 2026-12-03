"""Dashboard reads. These never create or alter tables."""

from __future__ import annotations

from datetime import date, timedelta

from pages.employee.directory import summary as directory_summary
from pages.employee.query import SETUP_MESSAGE, SchemaNotReady, load_many, load_rows

_ACTIVE = (
    "lower(coalesce(s.status, 'active')) NOT IN ('deactivated', 'archived', 'inactive') "
    "AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'"
)
_PERSON = "COALESCE(NULLIF(btrim(s.full_name), ''), s.employee_id, 'Employee')"
_ROLE = "COALESCE(NULLIF(btrim(dg.name), ''), NULLIF(btrim(s.designation), ''), '')"
_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _section(store_id: int, schema_name: str, statement: str, params: tuple = ()):
    try:
        return load_rows(store_id, schema_name, statement, params), ""
    except SchemaNotReady as exc:
        return None, exc.message or SETUP_MESSAGE


def headcount(store_id: int, schema_name: str = "") -> dict:
    rows, message = _section(
        store_id,
        schema_name,
        f"""
        SELECT COUNT(*)
        FROM {{}}.staff AS s
        WHERE {_ACTIVE}
        """,
    )
    if rows is None:
        return {"ready": False, "message": message, "total": 0}
    return {"ready": True, "message": "", "total": int(rows[0][0] or 0)}


def _pair(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    try:
        return load_many(store_id, schema_name, jobs), ""
    except SchemaNotReady as exc:
        return None, exc.message or SETUP_MESSAGE


def attendance_today(store_id: int, schema_name: str = "") -> dict:
    found, message = _pair(
        store_id,
        schema_name,
        [
            (
                """
                SELECT lower(a.status), COUNT(*)
                FROM {}.emp_attendance AS a
                JOIN {}.staff AS s ON s.id = a.staff_id
                WHERE a.work_date = CURRENT_DATE
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                GROUP BY lower(a.status)
                """,
                (),
            ),
            (
                f"""
                SELECT {_PERSON}
                FROM {{}}.emp_attendance AS a
                JOIN {{}}.staff AS s ON s.id = a.staff_id
                WHERE a.work_date = CURRENT_DATE
                  AND lower(a.status) = 'absent'
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY 1
                LIMIT 12
                """,
                (),
            ),
        ],
    )
    day_off = 0
    day_off_names: list[str] = []
    try:
        snapshot = directory_summary(store_id, schema_name)
        if snapshot.get("attendance_ready"):
            day_off = int(snapshot.get("day_off") or 0)
            day_off_names = list(snapshot.get("day_off_names") or [])[:12]
    except Exception:
        day_off = 0
        day_off_names = []
    if found is None:
        return {
            "ready": False,
            "message": message,
            "present": 0,
            "absent": 0,
            "absent_names": [],
            "day_off": day_off,
            "day_off_names": day_off_names,
        }
    counts, names = found
    present = 0
    absent = 0
    for status, count in counts:
        if status in {"present", "late"}:
            present += int(count or 0)
        elif status == "absent":
            absent += int(count or 0)
    return {
        "ready": True,
        "message": "",
        "present": present,
        "absent": absent,
        "absent_names": [str(row[0]) for row in names if row[0]],
        "day_off": day_off,
        "day_off_names": day_off_names,
    }


def leave_today(store_id: int, schema_name: str = "") -> dict:
    found, message = _pair(
        store_id,
        schema_name,
        [
            (
                """
                SELECT COUNT(DISTINCT r.staff_id)
                FROM {}.emp_leave_requests AS r
                JOIN {}.staff AS s ON s.id = r.staff_id
                WHERE r.status = 'approved'
                  AND r.start_date <= CURRENT_DATE
                  AND r.end_date >= CURRENT_DATE
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                """,
                (),
            ),
            (
                f"""
                SELECT DISTINCT {_PERSON}
                FROM {{}}.emp_leave_requests AS r
                JOIN {{}}.staff AS s ON s.id = r.staff_id
                WHERE r.status = 'approved'
                  AND r.start_date <= CURRENT_DATE
                  AND r.end_date >= CURRENT_DATE
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY 1
                LIMIT 12
                """,
                (),
            ),
        ],
    )
    if found is None:
        return {"ready": False, "message": message, "on_leave": 0, "names": []}
    counts, names = found
    return {
        "ready": True,
        "message": "",
        "on_leave": int(counts[0][0] or 0),
        "names": [str(row[0]) for row in names if row[0]],
    }


def _clock(value) -> str:
    if value is None:
        return ""
    text = value.strftime("%I:%M %p")
    return text[1:] if text.startswith("0") else text


def upcoming_shifts(store_id: int, schema_name: str = "") -> dict:
    rows, message = _section(
        store_id,
        schema_name,
        f"""
        SELECT
            {_PERSON},
            {_ROLE},
            sc.work_date,
            CASE
                WHEN sc.is_weekly_off THEN 'Weekly off'
                ELSE COALESCE(sh.name, 'Unassigned')
            END,
            CASE WHEN sc.is_weekly_off THEN NULL ELSE sh.start_time END,
            CASE WHEN sc.is_weekly_off THEN NULL ELSE sh.end_time END
        FROM {{}}.emp_schedules AS sc
        JOIN {{}}.staff AS s ON s.id = sc.staff_id
        LEFT JOIN {{}}.emp_designations AS dg ON dg.id = s.designation_id
        LEFT JOIN {{}}.emp_shifts AS sh ON sh.id = sc.shift_id
        WHERE sc.work_date >= CURRENT_DATE
          AND sc.work_date < CURRENT_DATE + 7
          AND {_ACTIVE}
        ORDER BY sc.work_date, 1
        LIMIT 8
        """,
    )
    if rows is None:
        return {"ready": False, "message": message, "items": []}
    items = []
    for name, role, work_date, shift_name, start_time, end_time in rows:
        items.append(
            {
                "employee_name": str(name or "Employee"),
                "designation": str(role or ""),
                "work_date": work_date.isoformat() if hasattr(work_date, "isoformat") else str(work_date),
                "shift_name": str(shift_name or "Unassigned"),
                "start_time": _clock(start_time),
                "end_time": _clock(end_time),
            }
        )
    return {"ready": True, "message": "", "items": items}


def _day(value) -> date | None:
    if isinstance(value, date):
        return value
    return None


def week_attendance(store_id: int, schema_name: str = "") -> dict:
    found, message = _pair(
        store_id,
        schema_name,
        [
            (
                """
                SELECT a.work_date, lower(a.status), COUNT(*)
                FROM {}.emp_attendance AS a
                JOIN {}.staff AS s ON s.id = a.staff_id
                WHERE a.work_date >= CURRENT_DATE - 6
                  AND a.work_date <= CURRENT_DATE
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                GROUP BY a.work_date, lower(a.status)
                """,
                (),
            ),
            (
                """
                SELECT r.staff_id, r.start_date, r.end_date
                FROM {}.emp_leave_requests AS r
                JOIN {}.staff AS s ON s.id = r.staff_id
                WHERE r.status = 'approved'
                  AND r.start_date <= CURRENT_DATE
                  AND r.end_date >= CURRENT_DATE - 6
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                """,
                (),
            ),
        ],
    )
    today = date.today()
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    if found is None:
        return {"ready": False, "message": message, "days": []}
    attendance_rows, leave_rows = found
    present = {day: 0 for day in days}
    absent = {day: 0 for day in days}
    for work_date, status, count in attendance_rows:
        day = _day(work_date)
        if day not in present:
            continue
        if status in {"present", "late"}:
            present[day] += int(count or 0)
        elif status == "absent":
            absent[day] += int(count or 0)
    away = {day: set() for day in days}
    for staff_id, start, end in leave_rows:
        start_day = _day(start)
        end_day = _day(end)
        if not start_day or not end_day:
            continue
        for day in days:
            if start_day <= day <= end_day:
                away[day].add(staff_id)
    return {
        "ready": True,
        "message": "",
        "days": [
            {
                "date": day.isoformat(),
                "label": _WEEKDAYS[day.weekday()],
                "present": present[day],
                "absent": absent[day],
                "on_leave": len(away[day]),
            }
            for day in days
        ],
    }


def departments(store_id: int, schema_name: str = "") -> dict:
    rows, message = _section(
        store_id,
        schema_name,
        f"""
        SELECT COALESCE(NULLIF(btrim(d.name), ''), 'Unassigned'), COUNT(*)
        FROM {{}}.staff AS s
        LEFT JOIN {{}}.emp_departments AS d ON d.id = s.department_id
        WHERE {_ACTIVE}
        GROUP BY 1
        ORDER BY 2 DESC, 1
        """,
    )
    if rows is None:
        return {"ready": False, "message": message, "items": []}
    return {
        "ready": True,
        "message": "",
        "items": [{"name": str(name or "Unassigned"), "count": int(count or 0)} for name, count in rows],
    }


def _iso(value) -> str:
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value or "")


def _short_day(value) -> str:
    day = _day(value)
    if not day:
        return ""
    return f"{_WEEKDAYS[day.weekday()]} {day.day} {day.strftime('%b')}"


def recent_activity(store_id: int, schema_name: str = "") -> dict:
    found, message = _pair(
        store_id,
        schema_name,
        [
            (
                f"""
                SELECT {_PERSON}, {_ROLE}, a.check_in, a.check_out
                FROM {{}}.emp_attendance AS a
                JOIN {{}}.staff AS s ON s.id = a.staff_id
                LEFT JOIN {{}}.emp_designations AS dg ON dg.id = s.designation_id
                WHERE (a.check_in IS NOT NULL OR a.check_out IS NOT NULL)
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY GREATEST(a.check_in, a.check_out) DESC NULLS LAST
                LIMIT 8
                """,
                (),
            ),
            (
                f"""
                SELECT {_PERSON}, {_ROLE}, r.status, r.start_date, r.end_date, r.created_at
                FROM {{}}.emp_leave_requests AS r
                JOIN {{}}.staff AS s ON s.id = r.staff_id
                LEFT JOIN {{}}.emp_designations AS dg ON dg.id = s.designation_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY r.created_at DESC
                LIMIT 8
                """,
                (),
            ),
            (
                f"""
                SELECT {_PERSON}, {_ROLE}, sc.work_date, sc.is_weekly_off, sh.name, sc.created_at
                FROM {{}}.emp_schedules AS sc
                JOIN {{}}.staff AS s ON s.id = sc.staff_id
                LEFT JOIN {{}}.emp_designations AS dg ON dg.id = s.designation_id
                LEFT JOIN {{}}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY sc.created_at DESC
                LIMIT 8
                """,
                (),
            ),
        ],
    )
    if found is None:
        return {"ready": False, "message": message, "items": []}
    punches, leaves, schedules = found
    items = []
    for name, role, check_in, check_out in punches:
        person = str(name or "Employee")
        designation = str(role or "")
        if check_in is not None:
            items.append(
                {
                    "kind": "check_in",
                    "text": f"{person} checked in",
                    "detail": designation,
                    "at": _iso(check_in),
                }
            )
        if check_out is not None:
            items.append(
                {
                    "kind": "check_out",
                    "text": f"{person} checked out",
                    "detail": designation,
                    "at": _iso(check_out),
                }
            )
    for name, role, status, start, end, created_at in leaves:
        person = str(name or "Employee")
        span = _short_day(start)
        end_label = _short_day(end)
        if end_label and end_label != span:
            span = f"{span} – {end_label}" if span else end_label
        state = str(status or "pending").replace("_", " ")
        items.append(
            {
                "kind": "leave",
                "text": f"{person} applied for leave",
                "detail": " · ".join(part for part in (str(role or ""), span, state) if part),
                "at": _iso(created_at),
            }
        )
    for name, role, work_date, weekly_off, shift_name, created_at in schedules:
        person = str(name or "Employee")
        shift = "Weekly off" if weekly_off else str(shift_name or "Unassigned")
        when = _short_day(work_date)
        items.append(
            {
                "kind": "schedule",
                "text": f"{shift} set for {person}",
                "detail": " · ".join(part for part in (str(role or ""), when) if part),
                "at": _iso(created_at),
            }
        )
    items.sort(key=lambda item: item["at"], reverse=True)
    return {"ready": True, "message": "", "items": items[:8]}


def _next_birthday(born: date, today: date) -> date:
    def on_year(year: int) -> date:
        try:
            return date(year, born.month, born.day)
        except ValueError:
            return date(year, 2, 28)

    coming = on_year(today.year)
    if coming < today:
        coming = on_year(today.year + 1)
    return coming


def birthdays(store_id: int, schema_name: str = "") -> dict:
    rows, message = _section(
        store_id,
        schema_name,
        f"""
        SELECT
            COALESCE(NULLIF(btrim(s.full_name), ''), NULLIF(u.email, ''), s.employee_id, 'Employee'),
            s.date_of_birth
        FROM {{}}.staff AS s
        LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
        WHERE s.date_of_birth IS NOT NULL
          AND {_ACTIVE}
        """,
    )
    if rows is None:
        return {"ready": False, "message": message, "items": []}
    today = date.today()
    horizon = today + timedelta(days=30)
    items = []
    for name, born in rows:
        if not isinstance(born, date):
            continue
        coming = _next_birthday(born, today)
        if coming > horizon:
            continue
        items.append(
            {
                "employee_name": str(name or "Employee"),
                "date_of_birth": born.isoformat(),
                "next_on": coming.isoformat(),
                "days_until": (coming - today).days,
            }
        )
    items.sort(key=lambda item: (item["days_until"], item["employee_name"]))
    return {"ready": True, "message": "", "items": items[:20]}
