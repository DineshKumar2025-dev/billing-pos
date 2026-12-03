"""Reusable shift definitions. Does not create tables and does not publish the roster."""

from __future__ import annotations

import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

import psycopg
from psycopg import sql

from db import connect
from pages.employee.query import SETUP_MESSAGE, EmployeeError, SchemaNotReady, _lookup_schema, load_rows

_COLORS = {"#1d4ed8", "#7c3aed", "#b45309", "#047857", "#b91c1c", "#0f766e"}
_CLOCK = re.compile(r"^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$")
_NAME = "COALESCE(NULLIF(btrim(s.full_name), ''), NULLIF(u.email, ''), s.employee_id, 'Employee')"
logger = logging.getLogger(__name__)


def _open(store_id: int, schema_name: str):
    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    return connect("billing"), schema


def _one(store_id: int, schema_name: str, statement: str, params: tuple = ()):
    try:
        return load_rows(store_id, schema_name, statement, params), True
    except SchemaNotReady:
        return [], False


def _together(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    with ThreadPoolExecutor(max_workers=max(1, len(jobs))) as pool:
        futures = [pool.submit(_one, store_id, schema_name, statement, params) for statement, params in jobs]
        return [future.result() for future in futures]


def _week(raw: str) -> tuple[date, date]:
    if raw:
        try:
            anchor = date.fromisoformat(raw[:10])
        except ValueError as exc:
            raise EmployeeError("Week should look like YYYY-MM-DD.") from exc
    else:
        anchor = date.today()
    start = anchor - timedelta(days=anchor.weekday())
    return start, start + timedelta(days=6)


def _month(today: date) -> tuple[date, date]:
    start = today.replace(day=1)
    if start.month == 12:
        return start, date(start.year + 1, 1, 1)
    return start, date(start.year, start.month + 1, 1)


def _clock(value, label: str, required: bool = True) -> int | None:
    text = str(value or "").strip().upper().replace(".", ":")
    if not text:
        if required:
            raise EmployeeError(f"Enter {label}.")
        return None
    match = _CLOCK.fullmatch(text)
    if not match:
        raise EmployeeError(f"{label} should look like 09:00 AM.")
    hour = int(match.group(1))
    minute = int(match.group(2) or 0)
    suffix = match.group(3)
    if minute > 59:
        raise EmployeeError(f"{label} has too many minutes.")
    if suffix:
        if hour < 1 or hour > 12:
            raise EmployeeError(f"{label} should use an hour from 1 to 12.")
        hour = 0 if hour == 12 and suffix == "AM" else hour
        hour = hour if hour == 12 or suffix == "AM" else hour + 12
    elif hour > 23:
        raise EmployeeError(f"{label} should use an hour from 0 to 23.")
    return hour * 60 + minute


def _ampm(minutes: int) -> str:
    hour, minute = divmod(int(minutes), 60)
    suffix = "AM" if hour < 12 else "PM"
    shown = hour % 12 or 12
    return f"{shown:02d}:{minute:02d} {suffix}"


def _sql_time(minutes: int) -> str:
    hour, minute = divmod(int(minutes), 60)
    return f"{hour:02d}:{minute:02d}:00"


def _from_time(value) -> int | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        value = value.time()
    return int(value.hour) * 60 + int(value.minute)


def _shift_started_over_hour(start, crosses_midnight: bool, now_minutes: int) -> bool:
    """True when the shift start was at least 60 minutes ago (handles overnight)."""
    start_m = _from_time(start)
    if start_m is None:
        return False
    if bool(crosses_midnight) and now_minutes < start_m:
        elapsed = (now_minutes + 1440) - start_m
    else:
        elapsed = now_minutes - start_m
        if elapsed < 0:
            return False
    return elapsed >= 60


def _qty(minutes: int) -> str:
    minutes = int(minutes or 0)
    if minutes < 60:
        return f"{minutes} min"
    hours = minutes / 60
    if minutes % 60 == 0:
        whole = minutes // 60
        return f"{whole} hour" if whole == 1 else f"{whole} hours"
    text = f"{hours:.1f}".rstrip("0").rstrip(".")
    return f"{text} hours"


def _span(start: int, end: int, crosses: bool) -> int:
    if crosses:
        if end >= start:
            raise EmployeeError("End time is after the start. Turn off Ends Next Day, or set an end time after midnight.")
        return (1440 - start) + end
    if end == start:
        raise EmployeeError("End time is the same as the start time.")
    if end < start:
        raise EmployeeError("End time is before the start. Turn on Ends Next Day for an overnight shift.")
    return end - start


def _offset(minute: int, start: int, crosses: bool) -> int:
    if crosses and minute < start:
        return minute + 1440
    return minute


def _date_or_today(value, label: str) -> date:
    text = str(value or "").strip()
    if not text:
        return date.today()
    try:
        return date.fromisoformat(text[:10])
    except ValueError as exc:
        raise EmployeeError(f"{label} should look like YYYY-MM-DD.") from exc


def _number(value, label: str, allow_blank: bool = False) -> int | None:
    text = str(value if value is not None else "").strip()
    if not text:
        if allow_blank:
            return None
        return 0
    try:
        number = float(text)
    except ValueError as exc:
        raise EmployeeError(f"{label} must be a number.") from exc
    if number < 0:
        raise EmployeeError(f"{label} cannot be negative.")
    return int(round(number))


def _hours_to_minutes(value, label: str, allow_blank: bool = False) -> int | None:
    text = str(value if value is not None else "").strip()
    if not text:
        if allow_blank:
            return None
        return 0
    try:
        number = float(text)
    except ValueError as exc:
        raise EmployeeError(f"{label} must be a number of hours.") from exc
    if number < 0:
        raise EmployeeError(f"{label} cannot be negative.")
    return int(round(number * 60))


def _break_rows(raw, start: int, end: int, crosses: bool, span: int) -> list[dict]:
    rows = []
    windows = []
    unpaid = 0
    paid = 0
    for index, item in enumerate(raw or [], start=1):
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name and not any(item.get(key) for key in ("start_time", "end_time", "duration_minutes")):
            continue
        if not name:
            raise EmployeeError(f"Name break {index}.")
        flexible = bool(item.get("is_flexible"))
        paid_break = bool(item.get("is_paid"))
        mandatory = bool(item.get("is_mandatory", True))
        begin = _clock(item.get("start_time"), f"{name} start", required=not flexible)
        finish = _clock(item.get("end_time"), f"{name} end", required=not flexible)
        if (begin is None) != (finish is None):
            raise EmployeeError(f"{name} needs both a start and an end, or neither for a flexible break.")
        if begin is None:
            duration = _number(item.get("duration_minutes"), f"{name} duration") or 0
            if duration <= 0:
                raise EmployeeError(f"{name} needs a duration in minutes.")
        else:
            assert finish is not None
            begin_at = _offset(begin, start, crosses)
            finish_at = _offset(finish, start, crosses)
            if crosses and finish < begin:
                finish_at = finish + 1440
            if finish_at <= begin_at:
                raise EmployeeError(f"{name} ends before it starts.")
            shift_end = start + span
            if begin_at < start or finish_at > shift_end:
                raise EmployeeError(f"{name} sits outside this shift.")
            window = finish_at - begin_at
            stated = _number(item.get("duration_minutes"), f"{name} duration") or 0
            duration = stated if flexible and stated else window
            if flexible and stated and stated > window:
                raise EmployeeError(f"{name} is longer than the time window.")
            windows.append((begin_at, finish_at, name))
        if paid_break:
            paid += duration
        else:
            unpaid += duration
        rows.append({
            "name": name[:40],
            "start": None if begin is None else _sql_time(begin),
            "end": None if finish is None else _sql_time(finish),
            "duration": duration,
            "is_paid": paid_break,
            "is_mandatory": mandatory,
            "is_flexible": flexible,
        })
    windows.sort()
    for previous, current in zip(windows, windows[1:]):
        if current[0] < previous[1]:
            raise EmployeeError(f"{current[2]} overlaps {previous[2]}.")
    if unpaid > span:
        raise EmployeeError("Unpaid breaks are longer than the shift.")
    return rows


def _snapshot(rows: list[dict]) -> list[dict]:
    return [
        {
            "name": row["name"],
            "start_time": "" if row["start"] is None else _ampm(_from_time(_as_time(row["start"])) or 0),
            "end_time": "" if row["end"] is None else _ampm(_from_time(_as_time(row["end"])) or 0),
            "duration_minutes": row["duration"],
            "is_paid": row["is_paid"],
            "is_mandatory": row["is_mandatory"],
            "is_flexible": row["is_flexible"],
        }
        for row in rows
    ]


def _as_time(value: str):
    hour, minute, _second = value.split(":")
    return datetime(2000, 1, 1, int(hour), int(minute)).time()


def _detail(working: int, unpaid: int, paid: int) -> str:
    if unpaid and paid:
        return f"{_qty(working)} working · Unpaid break {_qty(unpaid)} · Paid break {_qty(paid)}"
    if unpaid:
        return f"{_qty(working)} working · Break: {_qty(unpaid)}"
    if paid:
        return f"{_qty(working)} working · Paid break {_qty(paid)}"
    return f"{_qty(working)} working · No break"


def summary(store_id: int, schema_name: str = "", week: str = "") -> dict:
    start, end = _week(week)
    month_start, month_end = _month(date.today())
    next_week = end + timedelta(days=1)
    counts, assigned_defaults, assigned_roster, coverage_rows, active_rows, change_rows = _together(
        store_id,
        schema_name,
        [
            (
                """
                SELECT COUNT(*),
                       COUNT(*) FILTER (WHERE is_active),
                       COUNT(*) FILTER (WHERE NOT is_active)
                FROM {}.emp_shifts
                """,
                (),
            ),
            (
                """
                SELECT id
                FROM {}.staff
                WHERE default_shift_id IS NOT NULL
                  AND lower(coalesce(status, 'active')) <> 'archived'
                  AND lower(btrim(coalesce(designation, ''))) <> 'admin'
                  AND (shift_effective_from IS NULL OR shift_effective_from <= CURRENT_DATE)
                """,
                (),
            ),
            (
                """
                SELECT DISTINCT sc.staff_id
                FROM {}.emp_schedules AS sc
                JOIN {}.staff AS s ON s.id = sc.staff_id
                WHERE sc.shift_id IS NOT NULL
                  AND sc.work_date >= %s
                  AND sc.work_date < %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                """,
                (month_start, month_end),
            ),
            (
                """
                SELECT COUNT(*)
                FROM {}.emp_schedules AS sc
                JOIN {}.staff AS s ON s.id = sc.staff_id
                WHERE sc.work_date >= %s AND sc.work_date <= %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                """,
                (start, end),
            ),
            (
                """
                SELECT COUNT(*)
                FROM {}.staff
                WHERE lower(coalesce(status, 'active')) = 'active'
                  AND lower(btrim(coalesce(designation, ''))) <> 'admin'
                """,
                (),
            ),
            (
                """
                SELECT COUNT(*)
                FROM {}.emp_shift_events
                WHERE event <> 'created'
                  AND changed_at >= %s
                  AND changed_at < %s
                """,
                (start, next_week),
            ),
        ],
    )
    ready = counts[1]
    if not ready:
        return {
            "ready": False,
            "message": SETUP_MESSAGE,
            "total": 0,
            "active": 0,
            "inactive": 0,
            "assigned": 0,
            "assigned_ready": False,
            "coverage": None,
            "coverage_ready": False,
            "changes": 0,
            "changes_ready": False,
            "week_start": start.isoformat(),
            "week_end": end.isoformat(),
        }
    people = {int(row[0]) for row in assigned_defaults[0]}
    if assigned_roster[1]:
        people.update(int(row[0]) for row in assigned_roster[0])
    assigned_ready = assigned_defaults[1] or assigned_roster[1]
    coverage_ready = coverage_rows[1] and active_rows[1]
    coverage = None
    if coverage_ready:
        scheduled = int(coverage_rows[0][0][0] or 0) if coverage_rows[0] else 0
        active = int(active_rows[0][0][0] or 0) if active_rows[0] else 0
        expected = active * 7
        coverage = 0 if expected == 0 else min(100.0, round(scheduled / expected * 1000) / 10)
    total, active_shifts, inactive = (int(counts[0][0][0] or 0), int(counts[0][0][1] or 0), int(counts[0][0][2] or 0))
    return {
        "ready": True,
        "message": "",
        "total": total,
        "active": active_shifts,
        "inactive": inactive,
        "assigned": len(people) if assigned_ready else 0,
        "assigned_ready": assigned_ready,
        "coverage": coverage,
        "coverage_ready": coverage_ready,
        "changes": int(change_rows[0][0][0] or 0) if change_rows[1] and change_rows[0] else 0,
        "changes_ready": change_rows[1],
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
    }


def _durations(start: int, end: int, crosses: bool, breaks: list[dict]) -> tuple[int, int, int, int]:
    span = _span(start, end, crosses)
    unpaid = 0
    paid = 0
    for item in breaks:
        minutes = int(item["duration"] or 0)
        if minutes <= 0 and item["start_minutes"] is not None and item["end_minutes"] is not None:
            begin = _offset(item["start_minutes"], start, crosses)
            finish = _offset(item["end_minutes"], start, crosses)
            if crosses and item["end_minutes"] < item["start_minutes"]:
                finish = item["end_minutes"] + 1440
            minutes = max(0, finish - begin)
        if item["is_paid"]:
            paid += minutes
        else:
            unpaid += minutes
    return span, max(0, span - unpaid), unpaid, paid


def list_shifts(store_id: int, schema_name: str = "") -> dict:
    shifts, breaks, counts, versions = _together(
        store_id,
        schema_name,
        [
            (
                """
                SELECT id, name, COALESCE(code, ''), COALESCE(color, '#1d4ed8'),
                       start_time, end_time, crosses_midnight, is_active,
                       COALESCE(overtime_eligible, FALSE), COALESCE(overtime_after_minutes, 0)
                FROM {}.emp_shifts
                ORDER BY is_active DESC, name, id
                """,
                (),
            ),
            (
                """
                SELECT shift_id, break_start, break_end, duration_minutes, is_paid
                FROM {}.emp_shift_breaks
                """,
                (),
            ),
            (
                """
                SELECT default_shift_id, COUNT(*)
                FROM {}.staff
                WHERE default_shift_id IS NOT NULL
                  AND lower(coalesce(status, 'active')) <> 'archived'
                  AND lower(btrim(coalesce(designation, ''))) <> 'admin'
                  AND (shift_effective_from IS NULL OR shift_effective_from <= CURRENT_DATE)
                GROUP BY default_shift_id
                """,
                (),
            ),
            (
                """
                SELECT DISTINCT ON (shift_id) shift_id, effective_from
                FROM {}.emp_shift_versions
                ORDER BY shift_id, version_no DESC
                """,
                (),
            ),
        ],
    )
    if not shifts[1]:
        return {"ready": False, "message": SETUP_MESSAGE, "items": []}
    grouped: dict[int, list[dict]] = {}
    if breaks[1]:
        for row in breaks[0]:
            grouped.setdefault(int(row[0]), []).append({
                "start_minutes": _from_time(row[1]),
                "end_minutes": _from_time(row[2]),
                "duration": int(row[3] or 0),
                "is_paid": bool(row[4]),
            })
    assigned = {int(row[0]): int(row[1]) for row in counts[0]} if counts[1] else {}
    applies = {int(row[0]): row[1] for row in versions[0]} if versions[1] else {}
    today = date.today()
    items = []
    for row in shifts[0]:
        start = _from_time(row[4]) or 0
        end = _from_time(row[5]) or 0
        crosses = bool(row[6])
        _span_minutes, working, unpaid, paid = _durations(start, end, crosses, grouped.get(int(row[0]), []))
        effective = applies.get(int(row[0]))
        after_minutes = int(row[9] or 0)
        items.append({
            "id": int(row[0]),
            "name": str(row[1] or ""),
            "code": str(row[2] or ""),
            "color": str(row[3] or "#1d4ed8"),
            "time_label": f"{_ampm(start)} – {_ampm(end)}",
            "ends_next_day": crosses,
            "detail": _detail(working, unpaid, paid),
            "is_active": bool(row[7]),
            "assigned": assigned.get(int(row[0]), 0),
            "applies_from": effective.isoformat() if effective and effective > today else "",
            "overtime_eligible": bool(row[8]),
            "overtime_after_hours": round(after_minutes / 60, 2) if after_minutes else 0,
        })
    return {"ready": True, "message": "", "items": items}


def _break_payload(row) -> dict:
    start = _from_time(row[2])
    end = _from_time(row[3])
    return {
        "id": int(row[0]),
        "name": str(row[1] or "Break"),
        "start_time": "" if start is None else _ampm(start),
        "end_time": "" if end is None else _ampm(end),
        "duration_minutes": int(row[4] or 0),
        "is_paid": bool(row[5]),
        "is_mandatory": bool(row[6]),
        "is_flexible": bool(row[7]),
    }


def get_shift(store_id: int, schema_name: str, shift_id: int) -> dict:
    try:
        shift, breaks, departments, designations = _together(
            store_id,
            schema_name,
            [
                (
                    """
                    SELECT id, name, COALESCE(code, ''), COALESCE(description, ''), COALESCE(color, '#1d4ed8'),
                           start_time, end_time, crosses_midnight, grace_in_minutes, early_in_minutes,
                           late_out_minutes, min_working_minutes, half_day_minutes, overtime_eligible,
                           overtime_after_minutes, auto_absent, allow_swaps, require_swap_approval,
                           min_rest_minutes, COALESCE(notes, ''), is_active
                    FROM {}.emp_shifts
                    WHERE id = %s
                    """,
                    (shift_id,),
                ),
                (
                    """
                    SELECT id, label, break_start, break_end, duration_minutes, is_paid, is_mandatory, is_flexible
                    FROM {}.emp_shift_breaks
                    WHERE shift_id = %s
                    ORDER BY id
                    """,
                    (shift_id,),
                ),
                ("SELECT department_id FROM {}.emp_shift_departments WHERE shift_id = %s ORDER BY department_id", (shift_id,)),
                ("SELECT designation_id FROM {}.emp_shift_designations WHERE shift_id = %s ORDER BY designation_id", (shift_id,)),
            ],
        )
    except EmployeeError:
        raise
    if not shift[1]:
        raise EmployeeError(SETUP_MESSAGE)
    if not shift[0]:
        raise EmployeeError("Shift not found.")
    row = shift[0][0]
    start = _from_time(row[5]) or 0
    end = _from_time(row[6]) or 0
    return {
        "id": int(row[0]),
        "name": str(row[1] or ""),
        "code": str(row[2] or ""),
        "description": str(row[3] or ""),
        "color": str(row[4] or "#1d4ed8"),
        "start_time": _ampm(start),
        "end_time": _ampm(end),
        "ends_next_day": bool(row[7]),
        "grace_minutes": int(row[8] or 0),
        "early_checkin_minutes": int(row[9] or 0),
        "late_checkout_minutes": int(row[10] or 0),
        "min_working_hours": round(int(row[11] or 0) / 60, 2),
        "half_day_hours": None if row[12] is None else round(int(row[12]) / 60, 2),
        "overtime_eligible": bool(row[13]),
        "overtime_after_hours": round(int(row[14] or 0) / 60, 2),
        "auto_absent": None if row[15] is None else bool(row[15]),
        "allow_swaps": bool(row[16]),
        "require_swap_approval": bool(row[17]),
        "min_rest_hours": None if row[18] is None else round(int(row[18]) / 60, 2),
        "notes": str(row[19] or ""),
        "is_active": bool(row[20]),
        "breaks": [_break_payload(item) for item in breaks[0]] if breaks[1] else [],
        "department_ids": [int(item[0]) for item in departments[0]] if departments[1] else [],
        "designation_ids": [int(item[0]) for item in designations[0]] if designations[1] else [],
    }


def _ids(values) -> list[int]:
    result = []
    for value in values or []:
        try:
            number = int(value)
        except (TypeError, ValueError):
            continue
        if number > 0 and number not in result:
            result.append(number)
    return result


def _prepared(body: dict) -> dict:
    name = str(body.get("name") or "").strip()
    code = str(body.get("code") or "").strip().upper()
    if not name:
        raise EmployeeError("Enter a shift name.")
    if not code:
        raise EmployeeError("Enter a shift code.")
    if not re.fullmatch(r"[A-Z0-9-]{2,12}", code):
        raise EmployeeError("Shift code should be 2 to 12 letters or numbers.")
    color = str(body.get("color") or "#1d4ed8").strip().lower()
    if color not in _COLORS:
        raise EmployeeError("Choose one of the shift colors.")
    start = _clock(body.get("start_time"), "Start time")
    end = _clock(body.get("end_time"), "End time")
    assert start is not None and end is not None
    crosses = bool(body.get("ends_next_day"))
    span = _span(start, end, crosses)
    breaks = _break_rows(body.get("breaks"), start, end, crosses, span)
    unpaid = sum(item["duration"] for item in breaks if not item["is_paid"])
    paid = sum(item["duration"] for item in breaks if item["is_paid"])
    grace = _number(body.get("grace_minutes"), "Grace period") or 0
    early = _number(body.get("early_checkin_minutes"), "Early check-in") or 0
    late = _number(body.get("late_checkout_minutes"), "Late check-out") or 0
    minimum = _hours_to_minutes(body.get("min_working_hours"), "Minimum working hours") or 0
    half_day = _hours_to_minutes(body.get("half_day_hours"), "Half-day threshold", allow_blank=True)
    overtime_after = _hours_to_minutes(body.get("overtime_after_hours"), "Overtime starts after") or 0
    rest = _hours_to_minutes(body.get("min_rest_hours"), "Minimum rest", allow_blank=True)
    auto_absent = body.get("auto_absent")
    if auto_absent not in (None, True, False):
        raise EmployeeError("Auto mark absent must be yes, no, or left to attendance settings.")
    if minimum and minimum > span - unpaid:
        raise EmployeeError("Minimum working hours are longer than the working time of this shift.")
    return {
        "name": name[:80],
        "code": code,
        "description": str(body.get("description") or "").strip(),
        "color": color,
        "is_active": bool(body.get("is_active", True)),
        "start": start,
        "end": end,
        "crosses": crosses,
        "span": span,
        "breaks": breaks,
        "unpaid": unpaid,
        "paid": paid,
        "grace": grace,
        "early": early,
        "late": late,
        "minimum": minimum,
        "half_day": half_day,
        "overtime": bool(body.get("overtime_eligible")),
        "overtime_after": overtime_after,
        "auto_absent": auto_absent,
        "allow_swaps": bool(body.get("allow_swaps", True)),
        "require_approval": bool(body.get("require_swap_approval", True)),
        "rest": rest,
        "notes": str(body.get("notes") or "").strip(),
        "departments": _ids(body.get("department_ids")),
        "designations": _ids(body.get("designation_ids")),
        "effective": _date_or_today(body.get("effective_from"), "Effective date"),
        "confirm": bool(body.get("confirm")),
    }


def _signature(fields: dict, breaks: list[dict]) -> tuple:
    return (
        fields["start"],
        fields["end"],
        fields["crosses"],
        fields["grace"],
        fields["early"],
        fields["late"],
        fields["minimum"],
        fields["half_day"],
        fields["overtime"],
        fields["overtime_after"],
        fields["auto_absent"],
        tuple(
            (item["name"], item["start"], item["end"], item["duration"], item["is_paid"], item["is_mandatory"], item["is_flexible"])
            for item in breaks
        ),
    )


def _raise_db(exc: psycopg.Error) -> None:
    logger.exception("Shift database operation failed")
    if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
        raise EmployeeError(SETUP_MESSAGE) from exc
    if getattr(exc, "sqlstate", "") == "23505":
        constraint = getattr(getattr(exc, "diag", None), "constraint_name", "") or ""
        if "code" in constraint:
            raise EmployeeError("That shift code is already used in this branch.") from exc
        raise EmployeeError("That shift name is already used in this branch.") from exc
    if getattr(exc, "sqlstate", "") == "23503":
        raise EmployeeError("Choose departments and designations from the lists.") from exc
    raise EmployeeError("Could not save this shift.") from exc


def save_shift(store_id: int, schema_name: str, body: dict, shift_id: int | None = None) -> dict:
    fields = _prepared(body)
    conn, schema = _open(store_id, schema_name)
    try:
        taken = conn.execute(
            sql.SQL(
                """
                SELECT id FROM {}.emp_shifts
                WHERE upper(code) = %s
                  AND (%s::bigint IS NULL OR id <> %s::bigint)
                """
            ).format(sql.Identifier(schema)),
            (fields["code"], shift_id, shift_id),
        ).fetchone()
        if taken:
            raise EmployeeError("That shift code is already used in this branch.")
        current = None
        current_breaks: list[dict] = []
        if shift_id:
            current = conn.execute(
                sql.SQL(
                    """
                    SELECT start_time, end_time, crosses_midnight, grace_in_minutes, early_in_minutes,
                           late_out_minutes, min_working_minutes, half_day_minutes, overtime_eligible,
                           overtime_after_minutes, auto_absent, is_active
                    FROM {}.emp_shifts WHERE id = %s
                    """
                ).format(sql.Identifier(schema)),
                (shift_id,),
            ).fetchone()
            if not current:
                raise EmployeeError("Shift not found.")
            current_breaks = [
                {
                    "name": row[0],
                    "start": None if row[1] is None else row[1].strftime("%H:%M:%S"),
                    "end": None if row[2] is None else row[2].strftime("%H:%M:%S"),
                    "duration": int(row[3] or 0),
                    "is_paid": bool(row[4]),
                    "is_mandatory": bool(row[5]),
                    "is_flexible": bool(row[6]),
                }
                for row in conn.execute(
                    sql.SQL(
                        """
                        SELECT label, break_start, break_end, duration_minutes, is_paid, is_mandatory, is_flexible
                        FROM {}.emp_shift_breaks WHERE shift_id = %s ORDER BY id
                        """
                    ).format(sql.Identifier(schema)),
                    (shift_id,),
                ).fetchall()
            ]
        changed = current is None or _signature(fields, fields["breaks"]) != _signature(
            {
                "start": _from_time(current[0]) or 0,
                "end": _from_time(current[1]) or 0,
                "crosses": bool(current[2]),
                "grace": int(current[3] or 0),
                "early": int(current[4] or 0),
                "late": int(current[5] or 0),
                "minimum": int(current[6] or 0),
                "half_day": None if current[7] is None else int(current[7]),
                "overtime": bool(current[8]),
                "overtime_after": int(current[9] or 0),
                "auto_absent": None if current[10] is None else bool(current[10]),
            },
            current_breaks,
        )
        if shift_id and not fields["confirm"]:
            _warn(conn, schema, shift_id, fields, changed)
        shift_id = _write_shift(conn, schema, fields, shift_id)
        _replace_children(conn, schema, shift_id, fields)
        if current is None or changed:
            _write_version(conn, schema, shift_id, fields, created=current is None)
        event = "created" if current is None else "updated"
        if current is not None and bool(current[11]) != fields["is_active"]:
            event = "activated" if fields["is_active"] else "deactivated"
        _event(conn, schema, shift_id, event, "Shift definition saved")
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _raise_db(exc)
    finally:
        conn.close()
    return get_shift(store_id, schema_name, shift_id)


def _warn(conn, schema: str, shift_id: int, fields: dict, changed: bool) -> None:
    assigned = conn.execute(
        sql.SQL(
            """
            SELECT COUNT(*)
            FROM {}.staff
            WHERE default_shift_id = %s
              AND lower(coalesce(status, 'active')) <> 'archived'
              AND lower(btrim(coalesce(designation, ''))) <> 'admin'
            """
        ).format(sql.Identifier(schema)),
        (shift_id,),
    ).fetchone()
    scheduled = conn.execute(
        sql.SQL("SELECT COUNT(*) FROM {}.emp_schedules WHERE shift_id = %s").format(sql.Identifier(schema)),
        (shift_id,),
    ).fetchone()
    outside = 0
    if fields["departments"] or fields["designations"]:
        outside_row = conn.execute(
            sql.SQL(
                """
                SELECT COUNT(*)
                FROM {}.staff
                WHERE default_shift_id = %s
                  AND lower(coalesce(status, 'active')) <> 'archived'
                  AND lower(btrim(coalesce(designation, ''))) <> 'admin'
                  AND (
                    (%s AND (department_id IS NULL OR NOT (department_id = ANY(%s))))
                    OR (%s AND (designation_id IS NULL OR NOT (designation_id = ANY(%s))))
                  )
                """
            ).format(sql.Identifier(schema)),
            (
                shift_id,
                bool(fields["departments"]),
                fields["departments"] or [0],
                bool(fields["designations"]),
                fields["designations"] or [0],
            ),
        ).fetchone()
        outside = int(outside_row[0] or 0)
    messages = []
    users = int(assigned[0] or 0)
    roster = int(scheduled[0] or 0)
    if changed and (users or roster):
        messages.append(
            f"{users} employees use this as a default and {roster} published roster rows already use it. "
            f"Past and already published days keep the previous times. New assignments use the new times from {fields['effective'].isoformat()}."
        )
    if outside:
        messages.append(
            f"{outside} assigned employees are outside the departments or designations you selected. They keep the current assignment."
        )
    if messages:
        raise EmployeeError("CONFIRM: " + " ".join(messages))


def _write_shift(conn, schema: str, fields: dict, shift_id: int | None) -> int:
    values = (
        fields["name"],
        fields["code"],
        fields["description"],
        fields["color"],
        _sql_time(fields["start"]),
        _sql_time(fields["end"]),
        fields["crosses"],
        fields["unpaid"],
        fields["grace"],
        fields["grace"],
        fields["early"],
        fields["late"],
        fields["minimum"],
        fields["half_day"],
        fields["overtime"],
        fields["overtime_after"],
        fields["auto_absent"],
        fields["allow_swaps"],
        fields["require_approval"],
        fields["rest"],
        fields["notes"],
        fields["is_active"],
    )
    if shift_id:
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.emp_shifts
                SET name = %s, code = %s, description = %s, color = %s, start_time = %s, end_time = %s,
                    crosses_midnight = %s, break_minutes = %s, grace_in_minutes = %s, grace_out_minutes = %s,
                    early_in_minutes = %s, late_out_minutes = %s, min_working_minutes = %s, half_day_minutes = %s,
                    overtime_eligible = %s, overtime_after_minutes = %s, auto_absent = %s, allow_swaps = %s,
                    require_swap_approval = %s, min_rest_minutes = %s, notes = %s, is_active = %s
                WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (*values, shift_id),
        )
        return shift_id
    row = conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_shifts (
                name, code, description, color, start_time, end_time, crosses_midnight, break_minutes,
                grace_in_minutes, grace_out_minutes, early_in_minutes, late_out_minutes, min_working_minutes,
                half_day_minutes, overtime_eligible, overtime_after_minutes, auto_absent, allow_swaps,
                require_swap_approval, min_rest_minutes, notes, is_active
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """
        ).format(sql.Identifier(schema)),
        values,
    ).fetchone()
    return int(row[0])


def _replace_children(conn, schema: str, shift_id: int, fields: dict) -> None:
    conn.execute(sql.SQL("DELETE FROM {}.emp_shift_breaks WHERE shift_id = %s").format(sql.Identifier(schema)), (shift_id,))
    for item in fields["breaks"]:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_shift_breaks
                    (shift_id, label, break_start, break_end, duration_minutes, is_paid, is_mandatory, is_flexible)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """
            ).format(sql.Identifier(schema)),
            (shift_id, item["name"], item["start"], item["end"], item["duration"], item["is_paid"], item["is_mandatory"], item["is_flexible"]),
        )
    conn.execute(sql.SQL("DELETE FROM {}.emp_shift_departments WHERE shift_id = %s").format(sql.Identifier(schema)), (shift_id,))
    conn.execute(sql.SQL("DELETE FROM {}.emp_shift_designations WHERE shift_id = %s").format(sql.Identifier(schema)), (shift_id,))
    for department_id in fields["departments"]:
        conn.execute(
            sql.SQL("INSERT INTO {}.emp_shift_departments (shift_id, department_id) VALUES (%s, %s)").format(sql.Identifier(schema)),
            (shift_id, department_id),
        )
    for designation_id in fields["designations"]:
        conn.execute(
            sql.SQL("INSERT INTO {}.emp_shift_designations (shift_id, designation_id) VALUES (%s, %s)").format(sql.Identifier(schema)),
            (shift_id, designation_id),
        )


def _write_version(conn, schema: str, shift_id: int, fields: dict, created: bool) -> None:
    previous = conn.execute(
        sql.SQL(
            """
            SELECT id, version_no, effective_from
            FROM {}.emp_shift_versions
            WHERE shift_id = %s AND effective_to IS NULL
            ORDER BY version_no DESC
            LIMIT 1
            """
        ).format(sql.Identifier(schema)),
        (shift_id,),
    ).fetchone()
    version_no = 1 if not previous else int(previous[1]) + 1
    if previous and fields["effective"] < previous[2]:
        raise EmployeeError("The new version must start on or after the current version.")
    if previous:
        close_on = fields["effective"] - timedelta(days=1)
        if close_on < previous[2]:
            close_on = previous[2]
        conn.execute(
            sql.SQL("UPDATE {}.emp_shift_versions SET effective_to = %s WHERE id = %s").format(sql.Identifier(schema)),
            (close_on, previous[0]),
        )
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.emp_schedules
                SET shift_version_id = %s
                WHERE shift_id = %s AND shift_version_id IS NULL
                """
            ).format(sql.Identifier(schema)),
            (previous[0], shift_id),
        )
    row = conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_shift_versions (
                shift_id, version_no, effective_from, name, code, start_time, end_time, crosses_midnight,
                unpaid_break_minutes, paid_break_minutes, grace_in_minutes, early_in_minutes, late_out_minutes,
                min_working_minutes, half_day_minutes, overtime_eligible, overtime_after_minutes, auto_absent,
                breaks, note
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s)
            RETURNING id
            """
        ).format(sql.Identifier(schema)),
        (
            shift_id,
            version_no,
            fields["effective"],
            fields["name"],
            fields["code"],
            _sql_time(fields["start"]),
            _sql_time(fields["end"]),
            fields["crosses"],
            fields["unpaid"],
            fields["paid"],
            fields["grace"],
            fields["early"],
            fields["late"],
            fields["minimum"],
            fields["half_day"],
            fields["overtime"],
            fields["overtime_after"],
            fields["auto_absent"],
            json.dumps(_snapshot(fields["breaks"])),
            "Created" if created else "Timing and attendance rules changed",
        ),
    ).fetchone()
    conn.execute(
        sql.SQL("UPDATE {}.emp_shifts SET current_version_id = %s WHERE id = %s").format(sql.Identifier(schema)),
        (row[0], shift_id),
    )


def _event(conn, schema: str, shift_id: int, event: str, note: str) -> None:
    conn.execute(
        sql.SQL("INSERT INTO {}.emp_shift_events (shift_id, event, note) VALUES (%s, %s, %s)").format(sql.Identifier(schema)),
        (shift_id, event, note),
    )


def set_active(store_id: int, schema_name: str, shift_id: int, active: bool) -> dict:
    conn, schema = _open(store_id, schema_name)
    try:
        row = conn.execute(
            sql.SQL("SELECT is_active FROM {}.emp_shifts WHERE id = %s").format(sql.Identifier(schema)),
            (shift_id,),
        ).fetchone()
        if not row:
            raise EmployeeError("Shift not found.")
        if bool(row[0]) == active:
            conn.rollback()
            return {"id": shift_id, "is_active": active}
        conn.execute(
            sql.SQL("UPDATE {}.emp_shifts SET is_active = %s WHERE id = %s").format(sql.Identifier(schema)),
            (active, shift_id),
        )
        _event(
            conn,
            schema,
            shift_id,
            "activated" if active else "deactivated",
            "Activated" if active else "Deactivated. Past rosters and attendance were kept.",
        )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _raise_db(exc)
    finally:
        conn.close()
    return {"id": shift_id, "is_active": active}


def assigned_employees(store_id: int, schema_name: str, shift_id: int) -> dict:
    defaults, roster = _together(
        store_id,
        schema_name,
        [
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, s.employee_id, ''), {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE s.default_shift_id = %s
                  AND lower(coalesce(s.status, 'active')) <> 'archived'
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY 3
                """,
                (shift_id,),
            ),
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, s.employee_id, ''), {_NAME}, sc.work_date
                FROM {{}}.emp_schedules AS sc
                JOIN {{}}.staff AS s ON s.id = sc.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE sc.shift_id = %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY sc.work_date DESC
                LIMIT 40
                """,
                (shift_id,),
            ),
        ],
    )
    if not defaults[1] and not roster[1]:
        return {"ready": False, "message": SETUP_MESSAGE, "items": []}
    items = [
        {"id": int(row[0]), "staff_code": str(row[1] or ""), "name": str(row[2] or "Employee"), "how": "Default shift"}
        for row in defaults[0]
    ]
    for row in roster[0]:
        items.append({
            "id": int(row[0]),
            "staff_code": str(row[1] or ""),
            "name": str(row[2] or "Employee"),
            "how": f"Scheduled {row[3].isoformat()}",
        })
    return {"ready": True, "message": "", "items": items}


def history(store_id: int, schema_name: str, shift_id: int) -> dict:
    versions, events = _together(
        store_id,
        schema_name,
        [
            (
                """
                SELECT version_no, effective_from, effective_to, start_time, end_time, crosses_midnight,
                       unpaid_break_minutes, paid_break_minutes, note, changed_at
                FROM {}.emp_shift_versions
                WHERE shift_id = %s
                ORDER BY version_no
                """,
                (shift_id,),
            ),
            (
                """
                SELECT event, note, changed_at
                FROM {}.emp_shift_events
                WHERE shift_id = %s
                ORDER BY changed_at
                """,
                (shift_id,),
            ),
        ],
    )
    if not versions[1]:
        return {"ready": False, "message": SETUP_MESSAGE, "versions": [], "events": []}
    return {
        "ready": True,
        "message": "",
        "versions": [
            {
                "version_no": int(row[0]),
                "effective_from": row[1].isoformat(),
                "effective_to": "" if row[2] is None else row[2].isoformat(),
                "time_label": f"{_ampm(_from_time(row[3]) or 0)} – {_ampm(_from_time(row[4]) or 0)}",
                "ends_next_day": bool(row[5]),
                "unpaid_break_minutes": int(row[6] or 0),
                "paid_break_minutes": int(row[7] or 0),
                "note": str(row[8] or ""),
                "changed_at": row[9].isoformat() if row[9] else "",
            }
            for row in versions[0]
        ],
        "events": [
            {"event": str(row[0] or ""), "note": str(row[1] or ""), "changed_at": row[2].isoformat() if row[2] else ""}
            for row in events[0]
        ] if events[1] else [],
    }


def preview(store_id: int, schema_name: str = "", week: str = "") -> dict:
    start, end = _week(week)
    rows, ready = _one(
        store_id,
        schema_name,
        f"""
        SELECT s.id, {_NAME}, sc.work_date, sc.is_weekly_off,
               COALESCE(pinned.code, ranged.code, sh.code, ''),
               COALESCE(sh.color, '#1d4ed8')
        FROM {{}}.emp_schedules AS sc
        JOIN {{}}.staff AS s ON s.id = sc.staff_id
        LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
        LEFT JOIN {{}}.emp_shifts AS sh ON sh.id = sc.shift_id
        LEFT JOIN {{}}.emp_shift_versions AS pinned ON pinned.id = sc.shift_version_id
        LEFT JOIN {{}}.emp_shift_versions AS ranged
          ON ranged.id = (
            SELECT v.id
            FROM {{}}.emp_shift_versions AS v
            WHERE sc.shift_version_id IS NULL
              AND v.shift_id = sc.shift_id
              AND v.effective_from <= sc.work_date
              AND (v.effective_to IS NULL OR v.effective_to >= sc.work_date)
            ORDER BY v.version_no DESC
            LIMIT 1
          )
        WHERE sc.work_date >= %s AND sc.work_date <= %s
        ORDER BY 2, sc.work_date
        """,
        (start, end),
    )
    days = []
    for index in range(7):
        day = start + timedelta(days=index)
        days.append({"date": day.isoformat(), "label": f"{day.strftime('%a')} {day.day}"})
    if not ready:
        return {"ready": False, "message": SETUP_MESSAGE, "week_start": start.isoformat(), "days": days, "people": [], "more": 0}
    people: dict[int, dict] = {}
    for row in rows:
        person = people.setdefault(int(row[0]), {"name": str(row[1] or "Employee"), "cells": [""] * 7})
        offset = (row[2] - start).days
        if 0 <= offset <= 6:
            person["cells"][offset] = "Off" if row[3] and not row[4] else str(row[4] or "Shift")
    ordered = list(people.values())
    return {
        "ready": True,
        "message": "",
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "days": days,
        "people": ordered[:6],
        "more": max(0, len(ordered) - 6),
    }
