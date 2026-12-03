"""Roster, attendance, leave, holidays, payroll, documents, reports, and settings.

Reads and writes rows. Does not create tables.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

import psycopg
from psycopg import sql

from db import connect
from pages.employee.directory import can_view_private
from pages.employee.query import SETUP_MESSAGE, EmployeeError, SchemaNotReady, _lookup_schema
from pages.employee.shifts import _ampm, _clock, _from_time, _shift_started_over_hour, _sql_time, _together, _week

_NAME = "COALESCE(NULLIF(btrim(s.full_name), ''), NULLIF(u.email, ''), s.employee_id, 'Employee')"
_ACTIVE = (
    "lower(coalesce(s.status, 'active')) <> 'archived' "
    "AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'"
)
_SETTINGS = {
    "timezone",
    "max_week_hours",
    "unpaid_leave_day_rate",
    "overtime_hourly_rate",
    "late_grace_minutes",
    "late_mark_minutes",
    "late_review_minutes",
    "permission_hours_month",
}
_PUNCHES = {"in", "out", "break_start", "break_end"}
_ROLE_ACCESS_KEYS = (
    "view_salary",
    "edit_salary",
    "approve_attendance",
    "approve_overtime",
    "approve_leave",
    "generate_payroll",
    "mark_salary_paid",
    "view_employees",
)
_PAY_BASIS = {"monthly", "daily", "hourly", "per_shift"}


def _open(store_id: int, schema_name: str):
    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    return connect("billing"), schema


def _db(exc: psycopg.Error) -> None:
    if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
        raise EmployeeError(SETUP_MESSAGE) from exc
    raise EmployeeError("Could not save this change.") from exc


def _ready(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    parts = _together(store_id, schema_name, jobs)
    if any(not ready for _rows, ready in parts):
        return None
    return [rows for rows, _ready in parts]


def _ready_one(store_id: int, schema_name: str, jobs: list[tuple[str, tuple]]):
    """One RDS connection for many reads. Opening a connection per query is too slow for attendance."""
    schema = _lookup_schema(store_id)
    hinted = (schema_name or "").strip()
    if hinted and hinted != schema:
        raise EmployeeError("The selected store does not match the schema.")
    conn = connect("billing")
    try:
        conn.autocommit = True
        rows_out = []
        for statement, params in jobs:
            count = statement.count("{}")
            query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
            try:
                rows_out.append(conn.execute(query, params).fetchall())
            except psycopg.Error as exc:
                if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
                    raise SchemaNotReady() from exc
                raise
        return rows_out
    except SchemaNotReady:
        return None
    finally:
        conn.close()


def _date(value, label: str) -> date:
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError as exc:
        raise EmployeeError(f"{label} should look like YYYY-MM-DD.") from exc


def _require_today(day: date) -> date:
    if day != date.today():
        raise EmployeeError("Attendance can only be recorded for today.")
    return day


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def _setting_map(rows) -> dict[str, str]:
    return {str(row[0]): str(row[1] or "") for row in rows}


def _zone_name(settings: dict[str, str]) -> str:
    return settings.get("timezone") or "Asia/Kolkata"


def _zone(settings: dict[str, str]):
    try:
        return ZoneInfo(_zone_name(settings))
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def _clock_label(value) -> str:
    minutes = _from_time(value)
    return "" if minutes is None else _ampm(minutes)


def _shift_covers_now(start, end, crosses_midnight=False, early_minutes=0, now_minutes: int | None = None) -> bool:
    start_m = _from_time(start)
    end_m = _from_time(end)
    if start_m is None or end_m is None:
        return False
    if now_minutes is None:
        now = datetime.now()
        now_minutes = now.hour * 60 + now.minute
    early = max(0, int(early_minutes or 0))
    begin = (start_m - early) % 1440
    overnight = bool(crosses_midnight) or end_m <= start_m
    if overnight or begin > start_m:
        return now_minutes >= begin or now_minutes < end_m
    return begin <= now_minutes < end_m


def _hours(minutes: int) -> str:
    minutes = int(minutes or 0)
    sign = "-" if minutes < 0 else ""
    minutes = abs(minutes)
    return f"{sign}{minutes // 60}:{minutes % 60:02d}"


def _parse_at(raw: str, work_date: date, zone) -> datetime:
    text = (raw or "").strip()
    if not text:
        return datetime.now(zone)
    if len(text) <= 8 and ":" in text and "T" not in text:
        minutes = _clock(text, "Time")
        if minutes is None:
            raise EmployeeError("Time should look like 09:15 AM.")
        hour, minute = divmod(minutes, 60)
        return datetime(work_date.year, work_date.month, work_date.day, hour, minute, tzinfo=zone)
    text = text.replace(" ", "T")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise EmployeeError("Time should look like 09:15 or 2026-11-21T09:15.") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=zone)
    else:
        parsed = parsed.astimezone(zone)
    if parsed.date() != work_date:
        raise EmployeeError("Attendance can only be recorded for today.")
    return parsed


def _local(value, zone) -> str:
    if not value:
        return ""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(zone).strftime("%H:%M")


def roster_week(store_id: int, schema_name: str = "", week: str = "") -> dict:
    start, end = _week(week)
    loaded = _ready(
        store_id,
        schema_name,
        [
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}, COALESCE(s.weekly_off, '')
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3, s.id
                """,
                (),
            ),
            (
                """
                SELECT sc.staff_id, sc.work_date, sc.shift_id, sc.is_weekly_off, sc.status,
                       COALESCE(sc.note, ''), COALESCE(sc.reason, ''), COALESCE(sh.code, sh.name, ''),
                       sh.start_time, sh.end_time, sc.start_override, sc.end_override
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.work_date >= %s AND sc.work_date <= %s
                """,
                (start, end),
            ),
            (
                """
                SELECT id, name, COALESCE(code, ''), start_time, end_time
                FROM {}.emp_shifts
                WHERE is_active
                ORDER BY name
                """,
                (),
            ),
            (
                """
                SELECT staff_id, start_date, end_date
                FROM {}.emp_leave_requests
                WHERE status = 'approved' AND end_date >= %s AND start_date <= %s
                """,
                (start, end),
            ),
            (
                """
                SELECT holiday_date, name
                FROM {}.emp_holidays
                WHERE is_active AND holiday_date >= %s AND holiday_date <= %s
                """,
                (start, end),
            ),
            (
                """
                SELECT staff_id, work_date, is_off, reason
                FROM {}.emp_weekly_off_exceptions
                WHERE work_date >= %s AND work_date <= %s
                """,
                (start, end),
            ),
            ("SELECT setting_key, setting_value FROM {}.emp_settings", ()),
        ],
    )
    days = []
    for index in range(7):
        day = start + timedelta(days=index)
        days.append({"date": day.isoformat(), "label": f"{day.strftime('%a')} {day.day}"})
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "week_start": start.isoformat(), "week_end": end.isoformat(), "days": days, "shifts": [], "employees": [], "cells": [], "conflicts": [], "coverage": {"scheduled": 0, "employees": 0}}
    staff, cells, shifts, leaves, holidays, exceptions, settings_rows = loaded
    settings = _setting_map(settings_rows)
    holiday_days = {row[0]: str(row[1]) for row in holidays}
    for item in days:
        holiday_name = holiday_days.get(date.fromisoformat(item["date"]))
        if holiday_name:
            item["label"] = f"{item['label']} · {holiday_name}"
    exception_map = {(int(row[0]), row[1]): row for row in exceptions}
    leave_map: dict[tuple[int, date], bool] = {}
    for row in leaves:
        cursor = max(row[1], start)
        last = min(row[2], end)
        while cursor <= last:
            leave_map[(int(row[0]), cursor)] = True
            cursor += timedelta(days=1)
    cell_map = {(int(row[0]), row[1]): row for row in cells}
    conflicts = []
    scheduled = 0
    max_hours = _number_setting(settings.get("max_week_hours"))
    result_cells = []
    for person in staff:
        week_minutes = 0
        pattern = str(person[3] or "").lower()
        for index in range(7):
            day = start + timedelta(days=index)
            row = cell_map.get((int(person[0]), day))
            weekday = day.strftime("%A").lower()
            exception = exception_map.get((int(person[0]), day))
            pattern_off = weekday in pattern or day.strftime("%a").lower() in pattern
            off = bool(exception[2]) if exception else pattern_off
            on_leave = leave_map.get((int(person[0]), day), False)
            if row and not row[3] and row[2]:
                scheduled += 1
                start_minutes = _from_time(row[10] or row[8])
                end_minutes = _from_time(row[11] or row[9])
                if start_minutes is not None and end_minutes is not None:
                    span = end_minutes - start_minutes if end_minutes > start_minutes else (1440 - start_minutes) + end_minutes
                    week_minutes += span
                if on_leave:
                    conflicts.append({"staff_id": int(person[0]), "work_date": day.isoformat(), "message": f"{person[2]} is on approved leave on {day.isoformat()}."})
                elif off:
                    conflicts.append({"staff_id": int(person[0]), "work_date": day.isoformat(), "message": f"{person[2]} is scheduled on a weekly off on {day.isoformat()}."})
                elif day in holiday_days:
                    conflicts.append({"staff_id": int(person[0]), "work_date": day.isoformat(), "message": f"{person[2]} is scheduled on {holiday_days[day]}."})
            if row:
                result_cells.append({
                    "staff_id": int(row[0]),
                    "work_date": row[1].isoformat(),
                    "shift_id": int(row[2]) if row[2] else None,
                    "weekly_off": bool(row[3]),
                    "status": str(row[4] or "draft"),
                    "note": str(row[5] or ""),
                    "label": "Off" if row[3] else str(row[7] or "Shift"),
                    "start_override": _clock_label(row[10]),
                    "end_override": _clock_label(row[11]),
                })
            elif on_leave:
                result_cells.append({
                    "staff_id": int(person[0]),
                    "work_date": day.isoformat(),
                    "shift_id": None,
                    "weekly_off": False,
                    "status": "leave",
                    "note": "",
                    "label": "Approved leave",
                    "start_override": "",
                    "end_override": "",
                })
            elif off:
                result_cells.append({
                    "staff_id": int(person[0]),
                    "work_date": day.isoformat(),
                    "shift_id": None,
                    "weekly_off": True,
                    "status": "weekly_off",
                    "note": str(exception[3] or "") if exception else "",
                    "label": "Weekly off",
                    "start_override": "",
                    "end_override": "",
                })
            elif day in holiday_days:
                result_cells.append({
                    "staff_id": int(person[0]),
                    "work_date": day.isoformat(),
                    "shift_id": None,
                    "weekly_off": False,
                    "status": "holiday",
                    "note": "",
                    "label": holiday_days[day],
                    "start_override": "",
                    "end_override": "",
                })
        if max_hours is not None and week_minutes > int(max_hours * 60):
            conflicts.append({"staff_id": int(person[0]), "work_date": start.isoformat(), "message": f"{person[2]} is scheduled for more than {max_hours} hours this week."})
    return {
        "ready": True,
        "message": "",
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "days": days,
        "shifts": [
            {"id": int(row[0]), "name": str(row[1]), "code": str(row[2] or ""), "time_label": f"{_clock_label(row[3])} – {_clock_label(row[4])}"}
            for row in shifts
        ],
        "employees": [
            {"id": int(row[0]), "staff_code": str(row[1] or ""), "name": str(row[2] or "Employee"), "weekly_off": str(row[3] or "")}
            for row in staff
        ],
        "cells": result_cells,
        "conflicts": conflicts,
        "coverage": {"scheduled": scheduled, "employees": len(staff)},
    }


def _number_setting(value: str | None):
    if value is None or str(value).strip() == "":
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _cell_label(weekly_off: bool, shift_name: str) -> str:
    return "Weekly off" if weekly_off else (shift_name or "Shift")


def _pattern_off(pattern: str, day: date) -> bool:
    text = (pattern or "").lower()
    if not text:
        return False
    return day.strftime("%A").lower() in text or day.strftime("%a").lower() in text


def _save_day(conn, schema: str, staff_id: int, work_date: date, shift_id, weekly_off: bool, note: str, reason: str, version_id, clear: bool) -> None:
    current = conn.execute(
        sql.SQL(
            """
            SELECT sc.id, sc.status, sc.is_weekly_off, COALESCE(sh.name, ''), sc.shift_id
            FROM {}.emp_schedules AS sc
            LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
            WHERE sc.staff_id = %s AND sc.work_date = %s
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, work_date),
    ).fetchone()
    shift_name = "Weekly off" if weekly_off else ""
    if shift_id and not clear and not weekly_off:
        shift = conn.execute(
            sql.SQL("SELECT name FROM {}.emp_shifts WHERE id = %s").format(sql.Identifier(schema)),
            (shift_id,),
        ).fetchone()
        shift_name = str(shift[0]) if shift else "Shift"
    old_value = "" if not current else _cell_label(bool(current[2]), str(current[3] or ""))
    new_value = "Cleared" if clear else _cell_label(weekly_off, shift_name)
    if clear and not current:
        return
    if current:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_roster_changes (schedule_id, staff_id, work_date, old_value, new_value, reason)
                VALUES (%s, %s, %s, %s, %s, %s)
                """
            ).format(sql.Identifier(schema)),
            (current[0], staff_id, work_date, old_value, new_value, reason),
        )
    if clear:
        conn.execute(sql.SQL("DELETE FROM {}.emp_schedules WHERE id = %s").format(sql.Identifier(schema)), (current[0],))
        return
    if current:
        conn.execute(
            sql.SQL(
                """
                UPDATE {}.emp_schedules
                SET shift_id = %s, is_weekly_off = %s, note = %s, reason = %s,
                    shift_version_id = %s, status = 'draft', published_at = NULL
                WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (None if weekly_off else shift_id, weekly_off, note, reason, version_id, current[0]),
        )
        return
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_schedules
                (staff_id, work_date, shift_id, is_weekly_off, note, reason, shift_version_id, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, 'draft')
            """
        ).format(sql.Identifier(schema)),
        (staff_id, work_date, None if weekly_off else shift_id, weekly_off, note, reason, version_id),
    )


def assign_roster(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    work_date = _date(body.get("work_date"), "Work date")
    weekly_off = bool(body.get("weekly_off"))
    clear = bool(body.get("clear"))
    shift_id = int(body["shift_id"]) if body.get("shift_id") else None
    reason = str(body.get("reason") or "").strip()
    note = str(body.get("note") or "").strip()
    confirm = bool(body.get("confirm"))
    if not staff_id:
        raise EmployeeError("Choose an employee.")
    if not clear and not weekly_off and not shift_id:
        raise EmployeeError("Choose a shift, mark a weekly off, or clear the day.")
    conn, schema = _open(store_id, schema_name)
    try:
        current = conn.execute(
            sql.SQL(
                """
                SELECT sc.id, sc.status, sc.is_weekly_off, COALESCE(sh.name, ''), sc.shift_id
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.staff_id = %s AND sc.work_date = %s
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id, work_date),
        ).fetchone()
        person = conn.execute(
            sql.SQL("SELECT COALESCE(weekly_off, '') FROM {}.staff WHERE id = %s").format(sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not person:
            raise EmployeeError("Employee not found.")
        leave = conn.execute(
            sql.SQL(
                """
                SELECT 1 FROM {}.emp_leave_requests
                WHERE staff_id = %s AND status = 'approved' AND start_date <= %s AND end_date >= %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id, work_date, work_date),
        ).fetchone()
        exception = conn.execute(
            sql.SQL(
                "SELECT is_off FROM {}.emp_weekly_off_exceptions WHERE staff_id = %s AND work_date = %s"
            ).format(sql.Identifier(schema)),
            (staff_id, work_date),
        ).fetchone()
        pattern = str(person[0] or "").lower()
        weekday = work_date.strftime("%A").lower()
        pattern_off = weekday in pattern or work_date.strftime("%a").lower() in pattern
        is_weekly_off = bool(exception[0]) if exception else pattern_off
        holiday = conn.execute(
            sql.SQL(
                "SELECT name FROM {}.emp_holidays WHERE is_active AND holiday_date = %s ORDER BY id LIMIT 1"
            ).format(sql.Identifier(schema)),
            (work_date,),
        ).fetchone()
        published = bool(current and current[1] == "published")
        assigning_shift = bool(shift_id and not clear and not weekly_off)
        warnings = []
        if published:
            warnings.append("This day is already published.")
        if assigning_shift and leave:
            warnings.append("This employee has approved leave on this date.")
        if assigning_shift and is_weekly_off:
            warnings.append("This is the employee's weekly off.")
        if assigning_shift and holiday:
            warnings.append(f"This date is {holiday[0]}.")
        if warnings and not confirm:
            raise EmployeeError(f"CONFIRM: {' '.join(warnings)} Saving keeps the previous plan in the change record.")
        if confirm and warnings and not reason:
            raise EmployeeError("Enter a reason for this change.")
        version_id = None
        if shift_id and not clear and not weekly_off:
            shift = conn.execute(
                sql.SQL("SELECT name, current_version_id, is_active FROM {}.emp_shifts WHERE id = %s").format(sql.Identifier(schema)),
                (shift_id,),
            ).fetchone()
            if not shift or not shift[2]:
                raise EmployeeError("Choose an active shift.")
            version_id = shift[1]
        _save_day(conn, schema, staff_id, work_date, shift_id, weekly_off, note, reason, version_id, clear)
        if not clear:
            next_day = work_date + timedelta(days=7)
            if not (assigning_shift and _pattern_off(pattern, next_day)):
                _save_day(conn, schema, staff_id, next_day, shift_id, weekly_off, note, reason, version_id, False)
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def copy_roster(store_id: int, schema_name: str, body: dict) -> dict:
    start, end = _week(str(body.get("week") or ""))
    previous = start - timedelta(days=7)
    conn, schema = _open(store_id, schema_name)
    copied = 0
    try:
        rows = conn.execute(
            sql.SQL(
                """
                SELECT staff_id, work_date, shift_id, is_weekly_off, note, shift_version_id
                FROM {}.emp_schedules
                WHERE work_date >= %s AND work_date < %s
                """
            ).format(sql.Identifier(schema)),
            (previous, start),
        ).fetchall()
        for row in rows:
            target = row[1] + timedelta(days=7)
            if target < start or target > end:
                continue
            exists = conn.execute(
                sql.SQL("SELECT 1 FROM {}.emp_schedules WHERE staff_id = %s AND work_date = %s").format(sql.Identifier(schema)),
                (row[0], target),
            ).fetchone()
            if exists:
                continue
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_schedules
                        (staff_id, work_date, shift_id, is_weekly_off, note, shift_version_id, status)
                    VALUES (%s, %s, %s, %s, %s, %s, 'draft')
                    """
                ).format(sql.Identifier(schema)),
                (row[0], target, row[2], row[3], row[4], row[5]),
            )
            copied += 1
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"copied": copied}


def publish_roster(store_id: int, schema_name: str, body: dict) -> dict:
    start, end = _week(str(body.get("week") or ""))
    confirm = bool(body.get("confirm"))
    preview = roster_week(store_id, schema_name, start.isoformat())
    if not preview["ready"]:
        raise EmployeeError(preview["message"])
    if preview["conflicts"] and not confirm:
        raise EmployeeError("CONFIRM: " + " ".join(item["message"] for item in preview["conflicts"][:6]))
    conn, schema = _open(store_id, schema_name)
    try:
        changed = conn.execute(
            sql.SQL(
                """
                UPDATE {}.emp_schedules
                SET status = 'published', published_at = now()
                WHERE work_date >= %s AND work_date <= %s AND status = 'draft'
                RETURNING staff_id, work_date
                """
            ).format(sql.Identifier(schema)),
            (start, end),
        ).fetchall()
        for staff_id, work_day in changed:
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_roster_changes (staff_id, work_date, old_value, new_value, reason)
                    VALUES (%s, %s, 'draft', 'published', 'Roster published')
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_day),
            )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "published": len(changed)}


def fill_roster(store_id: int, schema_name: str, body: dict) -> dict:
    start, _end = _week(str(body.get("week") or ""))
    shift_id = int(body.get("shift_id") or 0)
    if not shift_id:
        raise EmployeeError("Choose a shift.")
    conn, schema = _open(store_id, schema_name)
    written = 0
    try:
        shift = conn.execute(
            sql.SQL("SELECT name, current_version_id, is_active FROM {}.emp_shifts WHERE id = %s").format(sql.Identifier(schema)),
            (shift_id,),
        ).fetchone()
        if not shift or not shift[2]:
            raise EmployeeError("Choose an active shift.")
        people = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id, COALESCE(s.weekly_off, '')
                FROM {{}}.staff AS s
                WHERE {_ACTIVE}
                """
            ).format(sql.Identifier(schema)),
        ).fetchall()
        horizon = start + timedelta(days=13)
        leave_rows = conn.execute(
            sql.SQL(
                """
                SELECT staff_id, start_date, end_date
                FROM {}.emp_leave_requests
                WHERE status = 'approved' AND end_date >= %s AND start_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (start, horizon),
        ).fetchall()
        holiday_rows = conn.execute(
            sql.SQL(
                """
                SELECT holiday_date FROM {}.emp_holidays
                WHERE is_active AND holiday_date >= %s AND holiday_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (start, horizon),
        ).fetchall()
        holidays = {row[0] for row in holiday_rows}
        on_leave = set()
        for staff_id, leave_start, leave_end in leave_rows:
            cursor = max(leave_start, start)
            last = min(leave_end, horizon)
            while cursor <= last:
                on_leave.add((int(staff_id), cursor))
                cursor += timedelta(days=1)
        for person in people:
            staff_id = int(person[0])
            pattern = str(person[1] or "")
            for offset in range(14):
                day = start + timedelta(days=offset)
                if day in holidays or (staff_id, day) in on_leave:
                    continue
                off = _pattern_off(pattern, day)
                _save_day(
                    conn,
                    schema,
                    staff_id,
                    day,
                    None if off else shift_id,
                    off,
                    "",
                    "Same shift for the week",
                    None if off else shift[1],
                    False,
                )
                written += 1
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "written": written}


def attendance_day(store_id: int, schema_name: str = "", work_date: str = "") -> dict:
    day = _require_today(_date(work_date or date.today().isoformat(), "Work date"))
    loaded = _ready_one(
        store_id,
        schema_name,
        [
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}, COALESCE(s.weekly_off, ''), s.default_shift_id
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3, s.id
                """,
                (),
            ),
            (
                """
                SELECT sc.staff_id, sc.shift_id, COALESCE(sh.name, ''), sh.start_time, sh.end_time, sc.is_weekly_off,
                       sh.grace_in_minutes, sh.overtime_eligible, sh.overtime_after_minutes, sh.break_minutes,
                       COALESCE(sh.crosses_midnight, FALSE), COALESCE(sh.early_in_minutes, 0), COALESCE(sh.code, '')
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.work_date = %s
                """,
                (day,),
            ),
            (
                """
                SELECT staff_id, check_in, check_out, status, late_minutes, early_minutes, overtime_minutes,
                       net_minutes, break_minutes, locked, note
                FROM {}.emp_attendance
                WHERE work_date = %s
                """,
                (day,),
            ),
            (
                """
                SELECT staff_id, event_type, punched_at, note
                FROM {}.emp_attendance_punches
                WHERE work_date = %s
                ORDER BY punched_at, id
                """,
                (day,),
            ),
            (
                """
                SELECT id, name, COALESCE(code, ''), start_time, end_time,
                       COALESCE(crosses_midnight, FALSE), COALESCE(early_in_minutes, 0)
                FROM {}.emp_shifts
                WHERE is_active
                ORDER BY start_time, name
                """,
                (),
            ),
            ("SELECT setting_key, setting_value FROM {}.emp_settings", ()),
            (
                """
                SELECT DISTINCT staff_id
                FROM {}.emp_leave_requests
                WHERE status = 'approved' AND start_date <= %s AND end_date >= %s
                """,
                (day, day),
            ),
        ],
    )
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "work_date": day.isoformat(), "rows": [], "shifts": [], "counts": {}}
    staff, schedules, records, punches, shift_defs, settings_rows, leave_rows = loaded
    zone = _zone(_setting_map(settings_rows))
    now = datetime.now(zone)
    now_minutes = now.hour * 60 + now.minute
    schedule_map = {int(row[0]): row for row in schedules}
    record_map = {int(row[0]): row for row in records}
    shift_def_map = {int(row[0]): row for row in shift_defs}
    leave_ids = {int(row[0]) for row in leave_rows}
    punch_map: dict[int, list] = {}
    for row in punches:
        punch_map.setdefault(int(row[0]), []).append(row)

    def shift_active(shift_row) -> bool:
        return _shift_covers_now(shift_row[3], shift_row[4], shift_row[5], shift_row[6], now_minutes)

    active_shift_ids = {shift_id for shift_id, row in shift_def_map.items() if shift_active(row)}
    counts = {"present": 0, "late": 0, "absent": 0, "incomplete": 0, "on_break": 0, "leave": 0}
    rows = []
    locked = False
    auto_absent_ids: list[int] = []
    shift_counts: dict[int, int] = {shift_id: 0 for shift_id in active_shift_ids}
    for person in staff:
        staff_id = int(person[0])
        record = record_map.get(staff_id)
        schedule = schedule_map.get(staff_id)
        weekly_off = bool(schedule[5]) if schedule is not None else _pattern_off(str(person[3] or ""), day)
        if weekly_off:
            continue
        if schedule is not None and schedule[1]:
            shift_id = int(schedule[1])
            shift_name = str(schedule[2] or "")
            planned = "" if not schedule[3] else f"{_clock_label(schedule[3])} – {_clock_label(schedule[4])}"
            start_time = schedule[3]
            crosses = bool(schedule[10])
            covers = _shift_covers_now(schedule[3], schedule[4], schedule[10], schedule[11], now_minutes)
        else:
            shift_id = int(person[4] or 0)
            shift_row = shift_def_map.get(shift_id)
            if not shift_row:
                continue
            shift_name = str(shift_row[1] or "")
            planned = f"{_clock_label(shift_row[3])} – {_clock_label(shift_row[4])}"
            start_time = shift_row[3]
            crosses = bool(shift_row[5])
            covers = shift_id in active_shift_ids
        if not shift_id or not covers:
            continue
        if record and record[9]:
            locked = True
        status = str(record[3] or "").strip().lower() if record else ""
        if staff_id in leave_ids:
            status = "leave"
        elif status not in {"present", "late", "incomplete", "on_break", "absent"}:
            # Shift started over 1 hour ago and still not marked → treat as absent.
            if _shift_started_over_hour(start_time, crosses, now_minutes):
                status = "absent"
                if not (record and record[9]):
                    auto_absent_ids.append(staff_id)
            else:
                status = ""
        if status in counts:
            counts[status] += 1
        shift_counts[shift_id] = shift_counts.get(shift_id, 0) + 1
        rows.append({
            "staff_id": staff_id,
            "staff_code": str(person[1] or ""),
            "name": str(person[2] or "Employee"),
            "shift_id": shift_id,
            "shift": shift_name or "Shift",
            "planned": planned,
            "check_in": _local(record[1], zone) if record else "",
            "check_out": _local(record[2], zone) if record else "",
            "break_minutes": int(record[8] or 0) if record else 0,
            "net_label": _hours(int(record[7] or 0)) if record else "",
            "late_minutes": int(record[4] or 0) if record else 0,
            "overtime_minutes": int(record[6] or 0) if record else 0,
            "status": status or "—",
            "locked": bool(record[9]) if record else False,
            "punches": [
                {"event_type": str(item[1]), "at": _local(item[2], zone), "note": str(item[3] or "")}
                for item in punch_map.get(staff_id, [])
            ],
        })
    if auto_absent_ids:
        conn, schema = _open(store_id, schema_name)
        try:
            for staff_id in auto_absent_ids:
                conn.execute(
                    sql.SQL(
                        """
                        INSERT INTO {}.emp_attendance (staff_id, work_date, status, note, updated_at)
                        VALUES (%s, %s, 'absent', %s, now())
                        ON CONFLICT (staff_id, work_date) DO UPDATE
                        SET status = 'absent', note = EXCLUDED.note, updated_at = now()
                        WHERE {}.emp_attendance.locked = FALSE
                          AND (
                            {}.emp_attendance.status IS NULL
                            OR btrim({}.emp_attendance.status) = ''
                            OR lower({}.emp_attendance.status) NOT IN ('present', 'late', 'incomplete', 'on_break', 'absent')
                          )
                        """
                    ).format(
                        sql.Identifier(schema),
                        sql.Identifier(schema),
                        sql.Identifier(schema),
                        sql.Identifier(schema),
                        sql.Identifier(schema),
                    ),
                    (staff_id, day, "Auto absent — not marked within 1 hour of shift start"),
                )
            conn.commit()
        except psycopg.Error:
            conn.rollback()
        finally:
            conn.close()
    # Every shift that covers the current clock time is listed, even with 0 employees.
    shifts = []
    for shift_id, count in shift_counts.items():
        shift_row = shift_def_map.get(shift_id)
        if not shift_row:
            sample = next((row for row in rows if row["shift_id"] == shift_id), None)
            shifts.append({
                "id": shift_id,
                "name": sample["shift"] if sample else "Shift",
                "code": "",
                "time_label": sample["planned"] if sample else "",
                "employee_count": count,
            })
            continue
        shifts.append({
            "id": shift_id,
            "name": str(shift_row[1] or "Shift"),
            "code": str(shift_row[2] or ""),
            "time_label": f"{_clock_label(shift_row[3])} – {_clock_label(shift_row[4])}",
            "employee_count": count,
        })
    shifts.sort(key=lambda item: (item["time_label"], item["name"], item["id"]))
    return {
        "ready": True,
        "message": "",
        "work_date": day.isoformat(),
        "now": now.strftime("%H:%M"),
        "locked": locked,
        "counts": counts,
        "shifts": shifts,
        "rows": rows,
    }


def _recalculate(conn, schema: str, staff_id: int, work_date: date, zone) -> None:
    punches = conn.execute(
        sql.SQL(
            """
            SELECT event_type, punched_at FROM {}.emp_attendance_punches
            WHERE staff_id = %s AND work_date = %s
            ORDER BY punched_at, id
            """
        ).format(sql.Identifier(schema)),
        (staff_id, work_date),
    ).fetchall()
    schedule = conn.execute(
        sql.SQL(
            """
            SELECT sc.shift_id, sc.shift_version_id, sc.is_weekly_off, sh.start_time, sh.end_time,
                   sh.grace_in_minutes, sh.overtime_eligible, sh.overtime_after_minutes, sh.crosses_midnight,
                   COALESCE(sh.break_minutes, 0)
            FROM {}.emp_schedules AS sc
            LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
            WHERE sc.staff_id = %s AND sc.work_date = %s
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, work_date),
    ).fetchone()
    leave = conn.execute(
        sql.SQL(
            """
            SELECT 1 FROM {}.emp_leave_requests
            WHERE staff_id = %s AND status = 'approved' AND start_date <= %s AND end_date >= %s
            """
        ).format(sql.Identifier(schema)),
        (staff_id, work_date, work_date),
    ).fetchone()
    ins = [row[1] for row in punches if row[0] == "in"]
    outs = [row[1] for row in punches if row[0] == "out"]
    check_in = ins[0] if ins else None
    check_out = outs[-1] if outs else None
    break_minutes = 0
    open_break = None
    for event, punched in punches:
        if event == "break_start":
            open_break = punched
        elif event == "break_end" and open_break is not None:
            break_minutes += max(0, int((punched - open_break).total_seconds() // 60))
            open_break = None
    net = 0
    late = 0
    early = 0
    overtime = 0
    if leave and not punches:
        status = "leave"
    elif punches and punches[-1][0] == "break_start":
        status = "on_break"
    elif check_in and not check_out:
        status = "incomplete"
    elif check_in and check_out:
        elapsed = max(0, int((check_out - check_in).total_seconds() // 60))
        net = max(0, elapsed - break_minutes)
        status = "present"
        if schedule and schedule[3] is not None:
            start_minutes = _from_time(schedule[3]) or 0
            grace = int(schedule[5] or 0)
            arrived = check_in.astimezone(zone)
            arrived_minutes = arrived.hour * 60 + arrived.minute
            late = max(0, arrived_minutes - start_minutes - grace)
            if late:
                status = "late"
            if schedule[6]:
                threshold = int(schedule[7] or 0)
                if threshold <= 0 and schedule[4] is not None:
                    end_minutes = _from_time(schedule[4]) or 0
                    span = (1440 - start_minutes + end_minutes) if schedule[8] or end_minutes <= start_minutes else end_minutes - start_minutes
                    threshold = max(0, span - int(schedule[9] or 0))
                overtime = max(0, net - threshold) if threshold else 0
    else:
        status = "absent" if schedule and not schedule[2] else "present"
        if not schedule or schedule[2]:
            status = "present" if punches else ""
    if status == "":
        conn.execute(
            sql.SQL("DELETE FROM {}.emp_attendance WHERE staff_id = %s AND work_date = %s AND locked = FALSE").format(sql.Identifier(schema)),
            (staff_id, work_date),
        )
        return
    shift_id = schedule[0] if schedule else None
    version_id = schedule[1] if schedule else None
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_attendance (
                staff_id, work_date, check_in, check_out, status, late_minutes, early_minutes,
                overtime_minutes, net_minutes, break_minutes, scheduled_shift_id, shift_version_id, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())
            ON CONFLICT (staff_id, work_date) DO UPDATE
            SET check_in = EXCLUDED.check_in, check_out = EXCLUDED.check_out, status = EXCLUDED.status,
                late_minutes = EXCLUDED.late_minutes, early_minutes = EXCLUDED.early_minutes,
                overtime_minutes = EXCLUDED.overtime_minutes, net_minutes = EXCLUDED.net_minutes,
                break_minutes = EXCLUDED.break_minutes, scheduled_shift_id = EXCLUDED.scheduled_shift_id,
                shift_version_id = EXCLUDED.shift_version_id, updated_at = now()
            WHERE {}.emp_attendance.locked = FALSE
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, work_date, check_in, check_out, status, late, early, overtime, net, break_minutes, shift_id, version_id),
    )


def _settings_for(conn, schema: str) -> dict[str, str]:
    rows = conn.execute(sql.SQL("SELECT setting_key, setting_value FROM {}.emp_settings").format(sql.Identifier(schema))).fetchall()
    return _setting_map(rows)


def _locked(conn, schema: str, staff_id: int, work_date: date) -> bool:
    row = conn.execute(
        sql.SQL("SELECT locked FROM {}.emp_attendance WHERE staff_id = %s AND work_date = %s").format(sql.Identifier(schema)),
        (staff_id, work_date),
    ).fetchone()
    return bool(row and row[0])


def punch_attendance(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    work_date = _require_today(_date(body.get("work_date") or date.today().isoformat(), "Work date"))
    event = str(body.get("event_type") or "").strip()
    if event not in _PUNCHES:
        raise EmployeeError("Punch must be in, out, break start, or break end.")
    if not staff_id:
        raise EmployeeError("Choose an employee.")
    conn, schema = _open(store_id, schema_name)
    try:
        if _locked(conn, schema, staff_id, work_date):
            raise EmployeeError("This attendance day is locked.")
        zone = _zone(_settings_for(conn, schema))
        punched = _parse_at(str(body.get("at") or ""), work_date, zone)
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_attendance_punches (staff_id, work_date, event_type, punched_at, source, note)
                VALUES (%s, %s, %s, %s, 'manager', %s)
                """
            ).format(sql.Identifier(schema)),
            (staff_id, work_date, event, punched, str(body.get("note") or "").strip()),
        )
        _recalculate(conn, schema, staff_id, work_date, zone)
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def correct_attendance(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    work_date = _require_today(_date(body.get("work_date") or date.today().isoformat(), "Work date"))
    reason = str(body.get("reason") or "").strip()
    if not reason:
        raise EmployeeError("Enter a reason for this correction.")
    conn, schema = _open(store_id, schema_name)
    try:
        if _locked(conn, schema, staff_id, work_date):
            raise EmployeeError("This attendance day is locked.")
        zone = _zone(_settings_for(conn, schema))
        for event, key in (("in", "check_in"), ("out", "check_out")):
            raw = str(body.get(key) or "").strip()
            if not raw:
                continue
            punched = _parse_at(raw, work_date, zone)
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_attendance_corrections (staff_id, work_date, field_name, new_value, reason)
                    VALUES (%s, %s, %s, %s, %s)
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_date, key, raw, reason),
            )
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_attendance_punches (staff_id, work_date, event_type, punched_at, source, note)
                    VALUES (%s, %s, %s, %s, 'correction', %s)
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_date, event, punched, reason),
            )
        _recalculate(conn, schema, staff_id, work_date, zone)
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def mark_absent(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    work_date = _require_today(_date(body.get("work_date") or date.today().isoformat(), "Work date"))
    reason = str(body.get("reason") or "").strip()
    if not reason:
        raise EmployeeError("Enter a reason for marking absent.")
    conn, schema = _open(store_id, schema_name)
    try:
        if _locked(conn, schema, staff_id, work_date):
            raise EmployeeError("This attendance day is locked.")
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_attendance (staff_id, work_date, status, note, updated_at)
                VALUES (%s, %s, 'absent', %s, now())
                ON CONFLICT (staff_id, work_date) DO UPDATE
                SET status = 'absent', note = EXCLUDED.note, updated_at = now()
                WHERE {}.emp_attendance.locked = FALSE
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id, work_date, reason),
        )
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_attendance_corrections (staff_id, work_date, field_name, new_value, reason)
                VALUES (%s, %s, 'status', 'absent', %s)
                """
            ).format(sql.Identifier(schema)),
            (staff_id, work_date, reason),
        )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def lock_attendance(store_id: int, schema_name: str, body: dict) -> dict:
    work_date = _require_today(_date(body.get("work_date") or date.today().isoformat(), "Work date"))
    locked = bool(body.get("locked", True))
    reason = str(body.get("reason") or "").strip()
    if not locked and not reason:
        raise EmployeeError("Enter a reason to reopen this day.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL("UPDATE {}.emp_attendance SET locked = %s, updated_at = now() WHERE work_date = %s").format(sql.Identifier(schema)),
            (locked, work_date),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "locked": locked}


def mark_day_attendance(store_id: int, schema_name: str, body: dict) -> dict:
    """One-click Present / Absent marks for today."""
    work_date = _require_today(_date(body.get("work_date") or date.today().isoformat(), "Work date"))
    marks = body.get("marks") or []
    if not isinstance(marks, list) or not marks:
        raise EmployeeError("Mark at least one employee Present or Absent.")
    cleaned: list[tuple[int, str]] = []
    for item in marks:
        if not isinstance(item, dict):
            continue
        staff_id = int(item.get("staff_id") or 0)
        status = str(item.get("status") or "").strip().lower()
        if not staff_id:
            continue
        if status not in {"present", "absent"}:
            raise EmployeeError("Each mark must be Present or Absent.")
        cleaned.append((staff_id, status))
    if not cleaned:
        raise EmployeeError("Mark at least one employee Present or Absent.")
    conn, schema = _open(store_id, schema_name)
    written = 0
    try:
        locked_day = conn.execute(
            sql.SQL("SELECT 1 FROM {}.emp_attendance WHERE work_date = %s AND locked = TRUE LIMIT 1").format(sql.Identifier(schema)),
            (work_date,),
        ).fetchone()
        if locked_day:
            raise EmployeeError("This attendance day is locked.")
        for staff_id, status in cleaned:
            on_leave = conn.execute(
                sql.SQL(
                    """
                    SELECT 1 FROM {}.emp_leave_requests
                    WHERE staff_id = %s AND status = 'approved' AND start_date <= %s AND end_date >= %s
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_date, work_date),
            ).fetchone()
            if on_leave:
                continue
            schedule = conn.execute(
                sql.SQL(
                    """
                    SELECT is_weekly_off FROM {}.emp_schedules
                    WHERE staff_id = %s AND work_date = %s
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_date),
            ).fetchone()
            if schedule is not None:
                weekly_off = bool(schedule[0])
            else:
                pattern = conn.execute(
                    sql.SQL("SELECT COALESCE(weekly_off, '') FROM {}.staff WHERE id = %s").format(sql.Identifier(schema)),
                    (staff_id,),
                ).fetchone()
                weekly_off = _pattern_off(str(pattern[0] if pattern else ""), work_date)
            if weekly_off:
                continue
            note = "Marked present" if status == "present" else "Marked absent"
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_attendance (staff_id, work_date, status, note, updated_at)
                    VALUES (%s, %s, %s, %s, now())
                    ON CONFLICT (staff_id, work_date) DO UPDATE
                    SET status = EXCLUDED.status, note = EXCLUDED.note, updated_at = now()
                    WHERE {}.emp_attendance.locked = FALSE
                    """
                ).format(sql.Identifier(schema), sql.Identifier(schema)),
                (staff_id, work_date, status, note),
            )
            conn.execute(
                sql.SQL(
                    """
                    INSERT INTO {}.emp_attendance_corrections (staff_id, work_date, field_name, new_value, reason)
                    VALUES (%s, %s, 'status', %s, %s)
                    """
                ).format(sql.Identifier(schema)),
                (staff_id, work_date, status, note),
            )
            written += 1
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "written": written, "work_date": work_date.isoformat()}


_OT_READY: set[str] = set()


def _ensure_ot_table(conn=None, schema: str = "") -> None:
    """Create OT tables outside the caller transaction so assign/list do not hang on locks."""
    if not schema:
        return
    if schema in _OT_READY:
        return
    ddl = connect("billing")
    try:
        ddl.autocommit = True
        ddl.execute(
            sql.SQL(
                """
                CREATE TABLE IF NOT EXISTS {}.emp_ot_assignments (
                    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    staff_id BIGINT NOT NULL,
                    work_date DATE NOT NULL,
                    start_time TIME NOT NULL,
                    end_time TIME NOT NULL,
                    pay_mode VARCHAR(20) NOT NULL DEFAULT 'hourly',
                    hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
                    fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
                    note TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT emp_ot_assignments_staff_fkey
                        FOREIGN KEY (staff_id) REFERENCES {}.staff (id) ON DELETE CASCADE
                )
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        )
        for statement in (
            "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0",
            "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS pay_mode VARCHAR(20) NOT NULL DEFAULT 'hourly'",
            "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0",
            "CREATE INDEX IF NOT EXISTS emp_ot_assignments_day_idx ON {}.emp_ot_assignments (work_date, staff_id)",
        ):
            ddl.execute(sql.SQL(statement).format(sql.Identifier(schema)))
        _OT_READY.add(schema)
    finally:
        ddl.close()


def _ot_pay_amount(minutes: int, pay_mode: str, hourly_rate, fixed_amount, fallback_rate=None) -> Decimal:
    mode = (pay_mode or "hourly").strip().lower()
    if mode == "fixed":
        amount = _money(fixed_amount)
        return amount if amount > 0 else Decimal("0.00")
    rate = _money(hourly_rate)
    if rate <= 0 and fallback_rate is not None:
        rate = _money(fallback_rate)
    if rate <= 0 or minutes <= 0:
        return Decimal("0.00")
    return _money(rate * (Decimal(minutes) / Decimal(60)))


def ot_board(store_id: int, schema_name: str = "", work_date: str = "") -> dict:
    """OT time windows assigned for one work date."""
    day = _date(work_date or date.today().isoformat(), "Work date")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.autocommit = True
        _ensure_ot_table(conn, schema)

        def run(statement: str, params: tuple = ()):
            count = statement.count("{}")
            query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
            return conn.execute(query, params).fetchall()

        try:
            staff = run(
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3, s.id
                """
            )
            slots = run(
                f"""
                SELECT o.id, o.staff_id, {_NAME}, COALESCE(s.staff_code, ''),
                       o.start_time, o.end_time,
                       COALESCE(o.pay_mode, 'hourly'), COALESCE(o.hourly_rate, 0), COALESCE(o.fixed_amount, 0),
                       COALESCE(o.note, '')
                FROM {{}}.emp_ot_assignments AS o
                JOIN {{}}.staff AS s ON s.id = o.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE o.work_date = %s
                ORDER BY o.start_time, 3, o.id
                """,
                (day,),
            )
        except psycopg.Error as exc:
            if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
                return {
                    "ready": False,
                    "message": SETUP_MESSAGE,
                    "work_date": day.isoformat(),
                    "work_label": day.strftime("%d %b %Y"),
                    "employees": [],
                    "items": [],
                }
            raise
    finally:
        conn.close()

    items = []
    for row in slots:
        start_m = _from_time(row[4]) or 0
        end_m = _from_time(row[5]) or 0
        minutes = end_m - start_m if end_m > start_m else (1440 - start_m + end_m)
        pay_mode = str(row[6] or "hourly").strip().lower() or "hourly"
        hourly_rate = float(row[7] or 0)
        fixed_amount = float(row[8] or 0)
        amount = float(_ot_pay_amount(minutes, pay_mode, hourly_rate, fixed_amount))
        items.append({
            "id": int(row[0]),
            "staff_id": int(row[1]),
            "name": str(row[2] or "Employee"),
            "staff_code": str(row[3] or ""),
            "start_time": _ampm(start_m),
            "end_time": _ampm(end_m),
            "minutes": minutes,
            "label": f"{_ampm(start_m)} – {_ampm(end_m)}",
            "pay_mode": pay_mode,
            "hourly_rate": hourly_rate,
            "fixed_amount": fixed_amount,
            "amount": amount,
            "note": str(row[9] or ""),
        })
    return {
        "ready": True,
        "message": "",
        "work_date": day.isoformat(),
        "work_label": day.strftime("%d %b %Y"),
        "employees": [
            {
                "id": int(row[0]),
                "staff_code": str(row[1] or ""),
                "name": str(row[2] or "Employee"),
            }
            for row in staff
        ],
        "items": items,
    }


def assign_ot(store_id: int, schema_name: str, body: dict) -> dict:
    """Assign an OT time window to one employee on a work date."""
    day = _date(body.get("work_date") or date.today().isoformat(), "Work date")
    if day < date.today():
        raise EmployeeError("OT can only be assigned for today or a future date.")
    staff_id = int(body.get("staff_id") or 0)
    if staff_id <= 0:
        raise EmployeeError("Choose an employee for OT.")
    start_m = _clock(body.get("start_time"), "OT start")
    end_m = _clock(body.get("end_time"), "OT end")
    if start_m is None or end_m is None:
        raise EmployeeError("Enter OT start and end times.")
    if end_m <= start_m:
        raise EmployeeError("OT end must be after OT start on the same day.")
    minutes = end_m - start_m
    if minutes < 15:
        raise EmployeeError("OT must be at least 15 minutes.")
    if minutes > 12 * 60:
        raise EmployeeError("OT cannot be longer than 12 hours.")
    pay_mode = str(body.get("pay_mode") or "hourly").strip().lower()
    if pay_mode not in {"hourly", "fixed"}:
        raise EmployeeError("Choose hourly based OT or total OT salary.")
    hourly_rate = _money(body.get("hourly_rate") or body.get("ot_rate") or 0)
    fixed_amount = _money(body.get("fixed_amount") or body.get("total_amount") or 0)
    if pay_mode == "hourly":
        if hourly_rate <= 0:
            raise EmployeeError("Enter the OT hourly rate for this assignment.")
        fixed_amount = Decimal("0.00")
    else:
        if fixed_amount <= 0:
            raise EmployeeError("Enter the total OT salary for this assignment.")
        hourly_rate = Decimal("0.00")
    note = str(body.get("note") or "").strip()
    amount = _ot_pay_amount(minutes, pay_mode, hourly_rate, fixed_amount)
    conn, schema = _open(store_id, schema_name)
    try:
        _ensure_ot_table(conn, schema)
        active = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id
                FROM {{}}.staff AS s
                WHERE s.id = %s AND {_ACTIVE}
                """
            ).format(sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not active:
            raise EmployeeError("That employee is not available for OT.")
        overlap = conn.execute(
            sql.SQL(
                """
                SELECT id
                FROM {}.emp_ot_assignments
                WHERE staff_id = %s
                  AND work_date = %s
                  AND start_time < %s::time
                  AND end_time > %s::time
                LIMIT 1
                """
            ).format(sql.Identifier(schema)),
            (staff_id, day, _sql_time(end_m), _sql_time(start_m)),
        ).fetchone()
        # Overnight OT: simple same-day overlap check is enough for common 4-5 / 5-10 cases.
        if end_m > start_m and overlap:
            raise EmployeeError("This employee already has overlapping OT on that day.")
        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_ot_assignments
                    (staff_id, work_date, start_time, end_time, pay_mode, hourly_rate, fixed_amount, note)
                VALUES (%s, %s, %s::time, %s::time, %s, %s, %s, %s)
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (staff_id, day, _sql_time(start_m), _sql_time(end_m), pay_mode, hourly_rate, fixed_amount, note),
        ).fetchone()
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {
        "ok": True,
        "id": int(row[0]) if row else 0,
        "work_date": day.isoformat(),
        "label": f"{_ampm(start_m)} – {_ampm(end_m)}",
        "minutes": minutes,
        "pay_mode": pay_mode,
        "hourly_rate": float(hourly_rate),
        "fixed_amount": float(fixed_amount),
        "amount": float(amount),
    }


def remove_ot(store_id: int, schema_name: str, assignment_id: int) -> dict:
    if assignment_id <= 0:
        raise EmployeeError("Choose an OT assignment to remove.")
    conn, schema = _open(store_id, schema_name)
    try:
        _ensure_ot_table(conn, schema)
        deleted = conn.execute(
            sql.SQL("DELETE FROM {}.emp_ot_assignments WHERE id = %s RETURNING id").format(sql.Identifier(schema)),
            (assignment_id,),
        ).fetchone()
        if not deleted:
            raise EmployeeError("That OT assignment was not found.")
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "id": assignment_id}


_PERMISSION_READY: set[str] = set()
_PERMISSION_KINDS = {"late", "early", "window"}


def _ensure_permission_table(conn=None, schema: str = "") -> None:
    if not schema:
        return
    if schema in _PERMISSION_READY:
        return
    ddl = connect("billing")
    try:
        ddl.autocommit = True
        ddl.execute(
            sql.SQL(
                """
                CREATE TABLE IF NOT EXISTS {}.emp_day_permissions (
                    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                    staff_id BIGINT NOT NULL,
                    work_date DATE NOT NULL,
                    kind VARCHAR(20) NOT NULL,
                    start_time TIME NOT NULL,
                    end_time TIME NOT NULL,
                    minutes INTEGER NOT NULL DEFAULT 0,
                    shift_id BIGINT,
                    note TEXT NOT NULL DEFAULT '',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT emp_day_permissions_staff_fkey
                        FOREIGN KEY (staff_id) REFERENCES {}.staff (id) ON DELETE CASCADE,
                    CONSTRAINT emp_day_permissions_kind_check
                        CHECK (kind IN ('late', 'early', 'window'))
                )
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema))
        )
        ddl.execute(
            sql.SQL(
                "CREATE INDEX IF NOT EXISTS emp_day_permissions_day_idx ON {}.emp_day_permissions (work_date, staff_id)"
            ).format(sql.Identifier(schema))
        )
        _PERMISSION_READY.add(schema)
    finally:
        ddl.close()


def _permission_kind_label(kind: str) -> str:
    if kind == "late":
        return "Late arrival"
    if kind == "early":
        return "Early leave"
    return "Mid-shift"


def _today_schedule(conn, schema: str, staff_id: int, work_date: date):
    return conn.execute(
        sql.SQL(
            """
            SELECT sc.shift_id, sc.is_weekly_off,
                   COALESCE(sc.start_override, sh.start_time),
                   COALESCE(sc.end_override, sh.end_time),
                   COALESCE(NULLIF(btrim(sh.name), ''), 'Shift'),
                   COALESCE(sh.code, ''),
                   COALESCE(sh.crosses_midnight, FALSE)
            FROM {}.emp_schedules AS sc
            LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
            WHERE sc.staff_id = %s AND sc.work_date = %s
            LIMIT 1
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, work_date),
    ).fetchone()


def _bump_attendance_permission_hours(conn, schema: str, staff_id: int, work_date: date, delta_hours: Decimal) -> None:
    if delta_hours == 0:
        return
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.staff_attendance (staff_id, work_date, status, permission_hours, updated_at)
            VALUES (%s, %s, 'Pending', %s, now())
            ON CONFLICT (staff_id, work_date) DO UPDATE
            SET permission_hours = GREATEST(0, COALESCE({}.staff_attendance.permission_hours, 0) + %s),
                updated_at = now()
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, work_date, delta_hours, delta_hours),
    )


def permission_board(store_id: int, schema_name: str = "", work_date: str = "") -> dict:
    """Today permission requests plus each employee's scheduled shift for that date."""
    day = _date(work_date or date.today().isoformat(), "Work date")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.autocommit = True
        _ensure_permission_table(conn, schema)

        def run(statement: str, params: tuple = ()):
            count = statement.count("{}")
            query = sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count)))
            return conn.execute(query, params).fetchall()

        try:
            staff = run(
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3, s.id
                """
            )
            schedules = run(
                """
                SELECT sc.staff_id, sc.shift_id, sc.is_weekly_off,
                       COALESCE(sc.start_override, sh.start_time),
                       COALESCE(sc.end_override, sh.end_time),
                       COALESCE(NULLIF(btrim(sh.name), ''), 'Shift'),
                       COALESCE(sh.code, '')
                FROM {}.emp_schedules AS sc
                LEFT JOIN {}.emp_shifts AS sh ON sh.id = sc.shift_id
                WHERE sc.work_date = %s
                """,
                (day,),
            )
            slots = run(
                f"""
                SELECT p.id, p.staff_id, {_NAME}, COALESCE(s.staff_code, ''),
                       p.kind, p.start_time, p.end_time, p.minutes, p.shift_id, COALESCE(p.note, ''),
                       COALESCE(NULLIF(btrim(sh.name), ''), '')
                FROM {{}}.emp_day_permissions AS p
                JOIN {{}}.staff AS s ON s.id = p.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                LEFT JOIN {{}}.emp_shifts AS sh ON sh.id = p.shift_id
                WHERE p.work_date = %s
                ORDER BY p.start_time, 3, p.id
                """,
                (day,),
            )
        except psycopg.Error as exc:
            if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
                return {
                    "ready": False,
                    "message": SETUP_MESSAGE,
                    "work_date": day.isoformat(),
                    "work_label": day.strftime("%d %b %Y"),
                    "employees": [],
                    "schedules": {},
                    "items": [],
                }
            raise
    finally:
        conn.close()

    schedule_map: dict[str, dict] = {}
    for row in schedules:
        staff_id = int(row[0])
        start_m = _from_time(row[3])
        end_m = _from_time(row[4])
        weekly_off = bool(row[2])
        shift_id = int(row[1]) if row[1] else 0
        label = ""
        if not weekly_off and start_m is not None and end_m is not None:
            label = f"{row[5]} · {_ampm(start_m)} – {_ampm(end_m)}"
        schedule_map[str(staff_id)] = {
            "staff_id": staff_id,
            "shift_id": shift_id,
            "is_weekly_off": weekly_off,
            "shift_name": str(row[5] or "Shift"),
            "shift_code": str(row[6] or ""),
            "start_time": "" if start_m is None else _ampm(start_m),
            "end_time": "" if end_m is None else _ampm(end_m),
            "label": "Weekly off" if weekly_off else label,
            "ready": (not weekly_off) and shift_id > 0 and start_m is not None and end_m is not None and end_m > start_m,
        }

    items = []
    for row in slots:
        start_m = _from_time(row[5]) or 0
        end_m = _from_time(row[6]) or 0
        kind = str(row[4] or "window").strip().lower()
        items.append({
            "id": int(row[0]),
            "staff_id": int(row[1]),
            "name": str(row[2] or "Employee"),
            "staff_code": str(row[3] or ""),
            "kind": kind,
            "kind_label": _permission_kind_label(kind),
            "start_time": _ampm(start_m),
            "end_time": _ampm(end_m),
            "minutes": int(row[7] or 0),
            "shift_id": int(row[8] or 0),
            "shift_name": str(row[10] or ""),
            "label": f"{_ampm(start_m)} – {_ampm(end_m)}",
            "note": str(row[9] or ""),
        })

    return {
        "ready": True,
        "message": "",
        "work_date": day.isoformat(),
        "work_label": day.strftime("%d %b %Y"),
        "employees": [
            {
                "id": int(row[0]),
                "staff_code": str(row[1] or ""),
                "name": str(row[2] or "Employee"),
            }
            for row in staff
        ],
        "schedules": schedule_map,
        "items": items,
    }


def assign_permission(store_id: int, schema_name: str, body: dict) -> dict:
    """Grant a same-day permission against the employee's scheduled shift."""
    today = date.today()
    day = _date(body.get("work_date") or today.isoformat(), "Work date")
    if day != today:
        raise EmployeeError("Permission requests are only for today.")
    staff_id = int(body.get("staff_id") or 0)
    if staff_id <= 0:
        raise EmployeeError("Choose an employee for permission.")
    kind = str(body.get("kind") or "").strip().lower()
    if kind not in _PERMISSION_KINDS:
        raise EmployeeError("Choose late arrival, early leave, or mid-shift permission.")
    note = str(body.get("note") or "").strip()
    conn, schema = _open(store_id, schema_name)
    try:
        _ensure_permission_table(conn, schema)
        active = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id
                FROM {{}}.staff AS s
                WHERE s.id = %s AND {_ACTIVE}
                """
            ).format(sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not active:
            raise EmployeeError("That employee is not available for permission.")
        schedule = _today_schedule(conn, schema, staff_id, day)
        if not schedule:
            raise EmployeeError("This employee has no shift scheduled for today.")
        if schedule[1]:
            raise EmployeeError("This employee is on weekly off today.")
        shift_id = int(schedule[0]) if schedule[0] else 0
        if shift_id <= 0:
            raise EmployeeError("This employee has no shift scheduled for today.")
        shift_start = _from_time(schedule[2])
        shift_end = _from_time(schedule[3])
        if shift_start is None or shift_end is None:
            raise EmployeeError("Today's shift times are missing.")
        if bool(schedule[6]) or shift_end <= shift_start:
            raise EmployeeError("Overnight shifts are not supported for permission requests yet.")
        shift_name = str(schedule[4] or "Shift")

        if kind == "late":
            arrive = _clock(body.get("arrive_time") or body.get("start_time"), "Arrive at")
            if arrive is None:
                raise EmployeeError("Enter the arrival time.")
            if arrive <= shift_start:
                raise EmployeeError("Arrival must be after the shift start.")
            if arrive >= shift_end:
                raise EmployeeError("Arrival must be before the shift end.")
            start_m, end_m = shift_start, arrive
            minutes = end_m - start_m
        elif kind == "early":
            leave = _clock(body.get("leave_time") or body.get("end_time"), "Leave at")
            if leave is None:
                raise EmployeeError("Enter the leave time.")
            if leave <= shift_start:
                raise EmployeeError("Leave time must be after the shift start.")
            if leave >= shift_end:
                raise EmployeeError("Leave time must be before the shift end.")
            start_m, end_m = leave, shift_end
            minutes = end_m - start_m
        else:
            start_m = _clock(body.get("start_time"), "Permission from")
            end_m = _clock(body.get("end_time"), "Permission to")
            if start_m is None or end_m is None:
                raise EmployeeError("Enter the permission from and to times.")
            if start_m <= shift_start or end_m >= shift_end:
                raise EmployeeError("Permission window must stay inside today's shift.")
            if end_m <= start_m:
                raise EmployeeError("Permission end must be after permission start.")
            minutes = end_m - start_m

        if minutes < 5:
            raise EmployeeError("Permission must be at least 5 minutes.")
        if minutes > 8 * 60:
            raise EmployeeError("Permission cannot be longer than 8 hours.")

        overlap = conn.execute(
            sql.SQL(
                """
                SELECT id
                FROM {}.emp_day_permissions
                WHERE staff_id = %s
                  AND work_date = %s
                  AND start_time < %s::time
                  AND end_time > %s::time
                LIMIT 1
                """
            ).format(sql.Identifier(schema)),
            (staff_id, day, _sql_time(end_m), _sql_time(start_m)),
        ).fetchone()
        if overlap:
            raise EmployeeError("This employee already has an overlapping permission today.")

        row = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_day_permissions
                    (staff_id, work_date, kind, start_time, end_time, minutes, shift_id, note)
                VALUES (%s, %s, %s, %s::time, %s::time, %s, %s, %s)
                RETURNING id
                """
            ).format(sql.Identifier(schema)),
            (staff_id, day, kind, _sql_time(start_m), _sql_time(end_m), minutes, shift_id, note),
        ).fetchone()
        hours = (Decimal(minutes) / Decimal(60)).quantize(Decimal("0.01"))
        try:
            _bump_attendance_permission_hours(conn, schema, staff_id, day, hours)
        except psycopg.Error:
            # Older stores may lack staff_attendance; permission row still stands.
            pass
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {
        "ok": True,
        "id": int(row[0]) if row else 0,
        "work_date": day.isoformat(),
        "kind": kind,
        "kind_label": _permission_kind_label(kind),
        "label": f"{_ampm(start_m)} – {_ampm(end_m)}",
        "minutes": minutes,
        "shift_name": shift_name,
    }


def remove_permission(store_id: int, schema_name: str, permission_id: int) -> dict:
    if permission_id <= 0:
        raise EmployeeError("Choose a permission to remove.")
    conn, schema = _open(store_id, schema_name)
    try:
        _ensure_permission_table(conn, schema)
        deleted = conn.execute(
            sql.SQL(
                """
                DELETE FROM {}.emp_day_permissions
                WHERE id = %s
                RETURNING id, staff_id, work_date, minutes
                """
            ).format(sql.Identifier(schema)),
            (permission_id,),
        ).fetchone()
        if not deleted:
            raise EmployeeError("That permission was not found.")
        hours = (Decimal(int(deleted[3] or 0)) / Decimal(60)).quantize(Decimal("0.01"))
        try:
            _bump_attendance_permission_hours(conn, schema, int(deleted[1]), deleted[2], -hours)
        except psycopg.Error:
            pass
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "id": permission_id}


def leave_board(store_id: int, schema_name: str = "") -> dict:
    loaded = _ready(
        store_id,
        schema_name,
        [
            ("SELECT id, name, COALESCE(code, ''), days_per_year, is_paid, is_active FROM {}.emp_leave_types ORDER BY name", ()),
            (
                f"""
                SELECT r.id, r.staff_id, {_NAME}, COALESCE(s.staff_code, ''), t.name, r.start_date, r.end_date,
                       r.days, r.reason, r.status, r.created_at
                FROM {{}}.emp_leave_requests AS r
                JOIN {{}}.staff AS s ON s.id = r.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_leave_types AS t ON t.id = r.leave_type_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY r.created_at DESC
                LIMIT 100
                """,
                (),
            ),
            (
                f"""
                SELECT b.staff_id, {_NAME}, t.name, b.year, b.allocated, b.used
                FROM {{}}.emp_leave_balances AS b
                JOIN {{}}.staff AS s ON s.id = b.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_leave_types AS t ON t.id = b.leave_type_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY 2, b.year DESC
                """,
                (),
            ),
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3
                """,
                (),
            ),
        ],
    )
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "types": [], "requests": [], "balances": [], "employees": []}
    types, requests, balances, employees = loaded
    pending = sum(1 for row in requests if row[9] == "pending")
    return {
        "ready": True,
        "message": "",
        "pending": pending,
        "types": [
            {"id": int(row[0]), "name": str(row[1]), "code": str(row[2] or ""), "days_per_year": float(row[3] or 0), "is_paid": bool(row[4]), "is_active": bool(row[5])}
            for row in types
        ],
        "requests": [
            {
                "id": int(row[0]),
                "staff_id": int(row[1]),
                "name": str(row[2] or "Employee"),
                "staff_code": str(row[3] or ""),
                "leave_type": str(row[4] or ""),
                "start_date": row[5].isoformat(),
                "end_date": row[6].isoformat(),
                "days": float(row[7] or 0),
                "reason": str(row[8] or ""),
                "status": str(row[9] or ""),
            }
            for row in requests
        ],
        "balances": [
            {
                "staff_id": int(row[0]),
                "name": str(row[1] or "Employee"),
                "leave_type": str(row[2] or ""),
                "year": int(row[3]),
                "allocated": float(row[4] or 0),
                "used": float(row[5] or 0),
                "remaining": float(row[4] or 0) - float(row[5] or 0),
            }
            for row in balances
        ],
        "employees": [{"id": int(row[0]), "staff_code": str(row[1] or ""), "name": str(row[2] or "Employee")} for row in employees],
    }


def save_leave_type(store_id: int, schema_name: str, body: dict) -> dict:
    name = str(body.get("name") or "").strip()
    if not name:
        raise EmployeeError("Enter a leave name.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_leave_types (name, code, days_per_year, is_paid, is_active)
                VALUES (%s, %s, %s, %s, TRUE)
                """
            ).format(sql.Identifier(schema)),
            (name[:80], str(body.get("code") or "").strip().upper()[:20], body.get("days_per_year") or 0, bool(body.get("is_paid", True))),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") == "23505":
            raise EmployeeError("That leave name is already used.") from exc
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def save_leave_request(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    start = _date(body.get("start_date"), "Start date")
    end = _date(body.get("end_date"), "End date")
    if start < date.today():
        raise EmployeeError("The from date cannot be in the past.")
    if end < start:
        raise EmployeeError("The to date cannot be before the from date.")
    if not staff_id:
        raise EmployeeError("Choose an employee.")
    days = (end - start).days + 1
    conn, schema = _open(store_id, schema_name)
    try:
        leave_type = conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_leave_types (name, code, days_per_year, is_paid, is_active)
                VALUES ('Leave', '', 0, TRUE, TRUE)
                ON CONFLICT (name) DO UPDATE SET is_active = TRUE
                RETURNING id
                """
            ).format(sql.Identifier(schema))
        ).fetchone()
        leave_type_id = int(leave_type[0])
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_leave_requests (staff_id, leave_type_id, start_date, end_date, days, reason, status)
                VALUES (%s, %s, %s, %s, %s, %s, 'pending')
                """
            ).format(sql.Identifier(schema)),
            (staff_id, leave_type_id, start, end, days, ""),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def decide_leave(store_id: int, schema_name: str, request_id: int, body: dict) -> dict:
    status = str(body.get("status") or "").strip().lower()
    if status not in {"approved", "rejected", "cancelled"}:
        raise EmployeeError("Decision must be approved, rejected, or cancelled.")
    conn, schema = _open(store_id, schema_name)
    try:
        row = conn.execute(
            sql.SQL(
                """
                SELECT staff_id, leave_type_id, start_date, end_date, days, status
                FROM {}.emp_leave_requests WHERE id = %s
                """
            ).format(sql.Identifier(schema)),
            (request_id,),
        ).fetchone()
        if not row:
            raise EmployeeError("Leave request not found.")
        current = str(row[5])
        if current == "pending" and status in {"approved", "rejected"}:
            pass
        elif current == "approved" and status == "cancelled":
            pass
        else:
            raise EmployeeError("That status change is not allowed.")
        if status == "approved":
            overlap = conn.execute(
                sql.SQL(
                    """
                    SELECT 1 FROM {}.emp_leave_requests
                    WHERE staff_id = %s AND status = 'approved' AND id <> %s
                      AND start_date <= %s AND end_date >= %s
                    """
                ).format(sql.Identifier(schema)),
                (row[0], request_id, row[3], row[2]),
            ).fetchone()
            if overlap:
                raise EmployeeError("This employee already has approved leave in that period.")
        conn.execute(
            sql.SQL("UPDATE {}.emp_leave_requests SET status = %s, reviewed_at = now() WHERE id = %s").format(sql.Identifier(schema)),
            (status, request_id),
        )
        year = row[2].year
        days = row[4]
        if status == "approved":
            _balance(conn, schema, int(row[0]), int(row[1]), year, days, "debit", request_id, "Approved leave")
        elif status == "cancelled" and current == "approved":
            _balance(conn, schema, int(row[0]), int(row[1]), year, -days, "reversal", request_id, "Cancelled approved leave")
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "status": status}


def _balance(conn, schema: str, staff_id: int, leave_type_id: int, year: int, delta, kind: str, request_id: int, note: str) -> None:
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_leave_balances (staff_id, leave_type_id, year, allocated, used)
            VALUES (%s, %s, %s, 0, 0)
            ON CONFLICT (staff_id, leave_type_id, year) DO NOTHING
            """
        ).format(sql.Identifier(schema)),
        (staff_id, leave_type_id, year),
    )
    conn.execute(
        sql.SQL(
            """
            UPDATE {}.emp_leave_balances
            SET used = GREATEST(0, used + %s)
            WHERE staff_id = %s AND leave_type_id = %s AND year = %s
            """
        ).format(sql.Identifier(schema)),
        (delta, staff_id, leave_type_id, year),
    )
    conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_leave_transactions (staff_id, leave_type_id, request_id, year, kind, days, note)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """
        ).format(sql.Identifier(schema)),
        (staff_id, leave_type_id, request_id, year, kind, abs(delta), note),
    )


def holiday_board(store_id: int, schema_name: str = "") -> dict:
    loaded = _ready(
        store_id,
        schema_name,
        [
            (
                """
                SELECT id, name, holiday_date, kind, is_paid, COALESCE(notes, ''), is_active
                FROM {}.emp_holidays
                ORDER BY holiday_date DESC
                """,
                (),
            ),
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}, COALESCE(s.weekly_off, '')
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE}
                ORDER BY 3
                """,
                (),
            ),
            (
                """
                SELECT e.staff_id, e.work_date, e.is_off, e.reason
                FROM {}.emp_weekly_off_exceptions AS e
                WHERE e.work_date >= CURRENT_DATE - 30
                ORDER BY e.work_date
                """,
                (),
            ),
        ],
    )
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "holidays": [], "patterns": [], "exceptions": []}
    holidays, patterns, exceptions = loaded
    return {
        "ready": True,
        "message": "",
        "holidays": [
            {"id": int(row[0]), "name": str(row[1]), "holiday_date": row[2].isoformat(), "kind": str(row[3]), "is_paid": bool(row[4]), "notes": str(row[5] or ""), "is_active": bool(row[6])}
            for row in holidays
        ],
        "patterns": [
            {"id": int(row[0]), "staff_code": str(row[1] or ""), "name": str(row[2] or "Employee"), "weekly_off": str(row[3] or "")}
            for row in patterns
        ],
        "exceptions": [
            {"staff_id": int(row[0]), "work_date": row[1].isoformat(), "is_off": bool(row[2]), "reason": str(row[3] or "")}
            for row in exceptions
        ],
    }


def save_holiday(store_id: int, schema_name: str, body: dict) -> dict:
    name = str(body.get("name") or "").strip()
    kind = str(body.get("kind") or "public").strip().lower()
    if kind not in {"public", "festival", "branch"}:
        raise EmployeeError("Category must be public, festival, or branch.")
    if not name:
        raise EmployeeError("Enter a holiday name.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_holidays (name, holiday_date, kind, is_paid, notes, is_active)
                VALUES (%s, %s, %s, %s, %s, TRUE)
                """
            ).format(sql.Identifier(schema)),
            (name[:120], _date(body.get("holiday_date"), "Holiday date"), kind, bool(body.get("is_paid", True)), str(body.get("notes") or "").strip()),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def deactivate_holiday(store_id: int, schema_name: str, holiday_id: int) -> dict:
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(sql.SQL("UPDATE {}.emp_holidays SET is_active = FALSE WHERE id = %s").format(sql.Identifier(schema)), (holiday_id,))
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def save_weekly_off(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    if not staff_id:
        raise EmployeeError("Choose an employee.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL("UPDATE {}.staff SET weekly_off = %s WHERE id = %s").format(sql.Identifier(schema)),
            (str(body.get("weekly_off") or "").strip()[:40], staff_id),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def save_weekly_exception(store_id: int, schema_name: str, body: dict) -> dict:
    staff_id = int(body.get("staff_id") or 0)
    work_date = _date(body.get("work_date"), "Date")
    reason = str(body.get("reason") or "").strip()
    if not staff_id:
        raise EmployeeError("Choose an employee.")
    if not reason:
        raise EmployeeError("Enter a reason for this weekly-off change.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_weekly_off_exceptions (staff_id, work_date, is_off, reason)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (staff_id, work_date) DO UPDATE SET is_off = EXCLUDED.is_off, reason = EXCLUDED.reason
                """
            ).format(sql.Identifier(schema)),
            (staff_id, work_date, bool(body.get("is_off", True)), reason),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def _private(role: str, message: str = "Payroll and salary details are visible to managers only.") -> None:
    if not can_view_private(role):
        raise EmployeeError(message)


def staff_month_income(store_id: int, schema_name: str, role: str, staff_id: int, month: str = "") -> dict:
    """One employee’s salary + OT for a month. Managers see amounts; others get zeros with hidden=True."""
    today = date.today()
    raw = (month or "").strip()
    if raw:
        try:
            start = date(int(raw[:4]), int(raw[5:7]), 1)
        except ValueError as exc:
            raise EmployeeError("Month should look like YYYY-MM.") from exc
    else:
        start = today.replace(day=1)
    if start.month == 12:
        end = date(start.year + 1, 1, 1) - timedelta(days=1)
    else:
        end = date(start.year, start.month + 1, 1) - timedelta(days=1)
    hidden = not can_view_private(role)
    empty = {
        "month": f"{start.year:04d}-{start.month:02d}",
        "month_label": start.strftime("%B %Y"),
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "salary_hidden": hidden,
        "salary": 0.0,
        "ot_pay": 0.0,
        "total_income": 0.0,
        "deductions": 0.0,
        "net": 0.0,
        "has_structure": False,
    }
    if hidden:
        return empty
    conn, schema = _open(store_id, schema_name)
    try:
        conn.autocommit = True
        _ensure_ot_table(conn, schema)
        settings = _settings_for(conn, schema)
        day_rate = _number_setting(settings.get("unpaid_leave_day_rate"))
        ot_rate = _number_setting(settings.get("overtime_hourly_rate"))
        person = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id, {_NAME}, ss.pay_basis, ss.basic, COALESCE(ss.allowances, 0)
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_salary_structures AS ss ON ss.staff_id = s.id AND ss.is_active
                WHERE s.id = %s AND {_ACTIVE}
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema), sql.Identifier(schema)),
            (staff_id,),
        ).fetchone()
        if not person:
            return empty
        amounts = _person_pay(conn, schema, person, start, end, day_rate, ot_rate)
        return {
            "month": f"{start.year:04d}-{start.month:02d}",
            "month_label": start.strftime("%B %Y"),
            "period_start": start.isoformat(),
            "period_end": end.isoformat(),
            "salary_hidden": False,
            "salary": float(amounts["salary"]),
            "ot_pay": float(amounts["ot_pay"]),
            "total_income": float(amounts["gross"]),
            "deductions": float(amounts["deductions"]),
            "net": float(amounts["net"]),
            "has_structure": True,
        }
    except psycopg.Error as exc:
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            return empty
        raise EmployeeError("Could not load month income.") from exc
    finally:
        conn.close()


def payroll_board(store_id: int, schema_name: str, role: str, period_start: str = "", period_end: str = "") -> dict:
    _private(role)
    today = date.today()
    start = _date(period_start, "Period start") if str(period_start or "").strip() else today.replace(day=1)
    if str(period_end or "").strip():
        end = _date(period_end, "Period end")
    else:
        if start.month == 12:
            end = date(start.year + 1, 1, 1) - timedelta(days=1)
        else:
            end = date(start.year, start.month + 1, 1) - timedelta(days=1)
    if end < start:
        raise EmployeeError("The period end is before the start.")
    loaded = _ready(
        store_id,
        schema_name,
        [
            (
                """
                SELECT id, period_start, period_end, status, COALESCE(note, '')
                FROM {}.emp_payroll_runs
                ORDER BY period_start DESC
                LIMIT 20
                """,
                (),
            ),
            (
                f"""
                SELECT p.id, p.payroll_run_id, {_NAME}, p.gross, p.deductions, p.net, p.status, COALESCE(p.explanation, '')
                FROM {{}}.emp_payslips AS p
                JOIN {{}}.staff AS s ON s.id = p.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY p.id DESC
                LIMIT 100
                """,
                (),
            ),
            (
                """
                SELECT payslip_id, lower(COALESCE(name, '')), COALESCE(amount, 0)
                FROM {}.emp_payslip_lines
                WHERE kind = 'earning'
                """,
                (),
            ),
        ],
    )
    if loaded is None:
        return {
            "ready": False,
            "message": SETUP_MESSAGE,
            "period_start": start.isoformat(),
            "period_end": end.isoformat(),
            "runs": [],
            "slips": [],
            "employees": [],
        }
    runs, slips, lines = loaded
    salary_by_slip: dict[int, float] = {}
    ot_by_slip: dict[int, float] = {}
    for payslip_id, name, amount in lines:
        slip_id = int(payslip_id)
        value = float(amount or 0)
        if "overtime" in name or name == "ot":
            ot_by_slip[slip_id] = ot_by_slip.get(slip_id, 0) + value
        else:
            salary_by_slip[slip_id] = salary_by_slip.get(slip_id, 0) + value
    employees: list[dict] = []
    conn, schema = _open(store_id, schema_name)
    try:
        conn.autocommit = True
        _ensure_ot_table(conn, schema)
        settings = _settings_for(conn, schema)
        day_rate = _number_setting(settings.get("unpaid_leave_day_rate"))
        ot_rate = _number_setting(settings.get("overtime_hourly_rate"))
        people = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id, {_NAME}, ss.pay_basis, ss.basic, COALESCE(ss.allowances, 0)
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_salary_structures AS ss ON ss.staff_id = s.id AND ss.is_active
                WHERE {_ACTIVE}
                ORDER BY 2
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema), sql.Identifier(schema)),
            (),
        ).fetchall()
        for person in people:
            amounts = _person_pay(conn, schema, person, start, end, day_rate, ot_rate)
            employees.append(
                {
                    "staff_id": int(person[0]),
                    "name": str(person[1] or "Employee"),
                    "salary": float(amounts["salary"]),
                    "ot_pay": float(amounts["ot_pay"]),
                    "total_income": float(amounts["gross"]),
                    "deductions": float(amounts["deductions"]),
                    "net": float(amounts["net"]),
                }
            )
    except psycopg.Error as exc:
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            employees = []
        else:
            raise
    finally:
        conn.close()
    return {
        "ready": True,
        "message": "",
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "runs": [
            {"id": int(row[0]), "period_start": row[1].isoformat(), "period_end": row[2].isoformat(), "status": str(row[3]), "note": str(row[4] or "")}
            for row in runs
        ],
        "slips": [
            {
                "id": int(row[0]),
                "payroll_run_id": int(row[1]) if row[1] else None,
                "name": str(row[2] or "Employee"),
                "salary": round(salary_by_slip.get(int(row[0]), max(float(row[3] or 0) - ot_by_slip.get(int(row[0]), 0), 0)), 2),
                "ot_pay": round(ot_by_slip.get(int(row[0]), 0), 2),
                "gross": float(row[3] or 0),
                "deductions": float(row[4] or 0),
                "net": float(row[5] or 0),
                "status": str(row[6] or ""),
                "explanation": str(row[7] or ""),
            }
            for row in slips
        ],
        "employees": employees,
    }


def create_payroll(store_id: int, schema_name: str, role: str, body: dict) -> dict:
    _private(role)
    start = _date(body.get("period_start"), "Period start")
    end = _date(body.get("period_end"), "Period end")
    if end < start:
        raise EmployeeError("The period end is before the start.")
    conn, schema = _open(store_id, schema_name)
    try:
        existing = conn.execute(
            sql.SQL(
                """
                SELECT id FROM {}.emp_payroll_runs
                WHERE period_start = %s AND period_end = %s AND status <> 'paid'
                """
            ).format(sql.Identifier(schema)),
            (start, end),
        ).fetchone()
        if existing:
            raise EmployeeError("A draft or approved run already exists for this period.")
        settings = _settings_for(conn, schema)
        day_rate = _number_setting(settings.get("unpaid_leave_day_rate"))
        ot_rate = _number_setting(settings.get("overtime_hourly_rate"))
        _ensure_ot_table(conn, schema)
        run = conn.execute(
            sql.SQL(
                "INSERT INTO {}.emp_payroll_runs (period_start, period_end, status) VALUES (%s, %s, 'draft') RETURNING id"
            ).format(sql.Identifier(schema)),
            (start, end),
        ).fetchone()
        people = conn.execute(
            sql.SQL(
                f"""
                SELECT s.id, {_NAME}, ss.pay_basis, ss.basic, COALESCE(ss.allowances, 0)
                FROM {{}}.staff AS s
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_salary_structures AS ss ON ss.staff_id = s.id AND ss.is_active
                WHERE {_ACTIVE}
                """
            ).format(sql.Identifier(schema), sql.Identifier(schema), sql.Identifier(schema)),
            (),
        ).fetchall()
        for person in people:
            _write_slip(conn, schema, int(run[0]), person, start, end, day_rate, ot_rate)
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def _ot_window_minutes(start_time, end_time) -> int:
    start_m = _from_time(start_time) or 0
    end_m = _from_time(end_time) or 0
    if end_m > start_m:
        return end_m - start_m
    if end_m == start_m:
        return 0
    return 1440 - start_m + end_m


def _scheduled_ot_pay(conn, schema: str, staff_id: int, start: date, end: date, fallback_rate) -> tuple[int, Decimal]:
    """Minutes and pay from OT Scheduling assignments (hourly or fixed total)."""
    try:
        _ensure_ot_table(conn, schema)
        rows = conn.execute(
            sql.SQL(
                """
                SELECT start_time, end_time,
                       COALESCE(pay_mode, 'hourly'), COALESCE(hourly_rate, 0), COALESCE(fixed_amount, 0)
                FROM {}.emp_ot_assignments
                WHERE staff_id = %s AND work_date >= %s AND work_date <= %s
                """
            ).format(sql.Identifier(schema)),
            (staff_id, start, end),
        ).fetchall()
    except psycopg.Error:
        return 0, Decimal("0.00")
    total_minutes = 0
    total_pay = Decimal("0.00")
    for row in rows:
        minutes = _ot_window_minutes(row[0], row[1])
        if minutes <= 0 and str(row[2] or "").strip().lower() != "fixed":
            continue
        if minutes > 0:
            total_minutes += minutes
        total_pay += _ot_pay_amount(minutes, str(row[2] or "hourly"), row[3], row[4], fallback_rate)
    return total_minutes, _money(total_pay)


def _person_pay(conn, schema: str, person, start: date, end: date, day_rate, ot_rate) -> dict:
    """Salary + OT money for one employee in a period."""
    staff_id = int(person[0])
    basis = str(person[2] or "monthly")
    basic = _money(person[3])
    allowances = _money(person[4])
    attendance = conn.execute(
        sql.SQL(
            """
            SELECT status, net_minutes, overtime_minutes
            FROM {}.emp_attendance
            WHERE staff_id = %s AND work_date >= %s AND work_date <= %s
            """
        ).format(sql.Identifier(schema)),
        (staff_id, start, end),
    ).fetchall()
    present_days = sum(1 for row in attendance if row[0] in {"present", "late"})
    net_minutes = sum(int(row[1] or 0) for row in attendance)
    punch_ot_minutes = sum(int(row[2] or 0) for row in attendance)
    scheduled_ot_minutes, scheduled_ot_pay = _scheduled_ot_pay(conn, schema, staff_id, start, end, ot_rate)
    unpaid_days = conn.execute(
        sql.SQL(
            """
            SELECT COALESCE(SUM(r.days), 0)
            FROM {}.emp_leave_requests AS r
            JOIN {}.emp_leave_types AS t ON t.id = r.leave_type_id
            WHERE r.staff_id = %s AND r.status = 'approved' AND t.is_paid = FALSE
              AND r.end_date >= %s AND r.start_date <= %s
            """
        ).format(sql.Identifier(schema), sql.Identifier(schema)),
        (staff_id, start, end),
    ).fetchone()
    notes = []
    if basis == "daily":
        base_pay = basic * present_days
        notes.append(f"Daily rate {basic} × {present_days} present or late days.")
    elif basis == "hourly":
        base_pay = basic * (Decimal(net_minutes) / Decimal(60))
        notes.append(f"Hourly rate {basic} × {_hours(net_minutes)} net hours.")
    elif basis == "per_shift":
        base_pay = basic * present_days
        notes.append(f"Per-shift rate {basic} × {present_days} attended days.")
    else:
        base_pay = basic + allowances
        notes.append(f"Monthly amount {basic} plus allowances {allowances} for this period. No day divisor was applied.")
    base_pay = _money(base_pay)
    deductions = Decimal("0.00")
    unpaid = Decimal(str(unpaid_days[0] or 0))
    if unpaid and day_rate is not None:
        deductions += _money(day_rate) * unpaid
        notes.append(f"Unpaid leave {unpaid} days × configured day rate {day_rate}.")
    elif unpaid:
        notes.append(f"Unpaid leave {unpaid} days was not deducted. Set a day rate in Settings if it should be.")
    ot_pay = Decimal("0.00")
    if scheduled_ot_minutes or scheduled_ot_pay > 0:
        ot_pay = scheduled_ot_pay
        if ot_pay > 0:
            notes.append(
                f"Total salary {base_pay} + OT {ot_pay}"
                + (f" ({_hours(scheduled_ot_minutes)})" if scheduled_ot_minutes else "")
                + f" = {_money(base_pay + ot_pay)}."
            )
        else:
            notes.append(
                f"Scheduled OT {_hours(scheduled_ot_minutes)} has no rates. "
                "Enter OT payroll rate when assigning OT."
            )
    elif punch_ot_minutes and ot_rate is not None:
        ot_pay = _money(_money(ot_rate) * (Decimal(punch_ot_minutes) / Decimal(60)))
        notes.append(f"Total salary {base_pay} + OT {ot_pay} = {_money(base_pay + ot_pay)}.")
    elif punch_ot_minutes:
        notes.append(
            f"Attendance overtime {_hours(punch_ot_minutes)} is recorded and not priced. "
            "Assign OT with a payroll rate, or set a fallback rate on Payroll."
        )
    if scheduled_ot_minutes and punch_ot_minutes:
        notes.append(f"Attendance OT {_hours(punch_ot_minutes)} was not double-counted.")
    if ot_pay <= 0:
        notes.append(f"Total salary {base_pay}. No OT pay in this period.")
    gross = _money(base_pay + ot_pay)
    deductions = _money(deductions)
    net = _money(gross - deductions)
    return {
        "salary": base_pay,
        "ot_pay": ot_pay,
        "gross": gross,
        "deductions": deductions,
        "net": net,
        "notes": notes,
    }


def _write_slip(conn, schema: str, run_id: int, person, start: date, end: date, day_rate, ot_rate) -> None:
    amounts = _person_pay(conn, schema, person, start, end, day_rate, ot_rate)
    base_pay = amounts["salary"]
    ot_pay = amounts["ot_pay"]
    gross = amounts["gross"]
    deductions = amounts["deductions"]
    net = amounts["net"]
    slip = conn.execute(
        sql.SQL(
            """
            INSERT INTO {}.emp_payslips
                (staff_id, period_start, period_end, gross, deductions, net, status, payroll_run_id, explanation)
            VALUES (%s, %s, %s, %s, %s, %s, 'draft', %s, %s)
            RETURNING id
            """
        ).format(sql.Identifier(schema)),
        (int(person[0]), start, end, gross, deductions, net, run_id, " ".join(amounts["notes"])),
    ).fetchone()
    conn.execute(
        sql.SQL("INSERT INTO {}.emp_payslip_lines (payslip_id, name, kind, amount) VALUES (%s, %s, 'earning', %s)").format(sql.Identifier(schema)),
        (slip[0], "Salary", base_pay),
    )
    if ot_pay:
        conn.execute(
            sql.SQL("INSERT INTO {}.emp_payslip_lines (payslip_id, name, kind, amount) VALUES (%s, %s, 'earning', %s)").format(sql.Identifier(schema)),
            (slip[0], "Overtime", ot_pay),
        )
    if deductions:
        conn.execute(
            sql.SQL("INSERT INTO {}.emp_payslip_lines (payslip_id, name, kind, amount) VALUES (%s, %s, 'deduction', %s)").format(sql.Identifier(schema)),
            (slip[0], "Deductions", deductions),
        )


def set_payroll_status(store_id: int, schema_name: str, role: str, run_id: int, body: dict) -> dict:
    _private(role)
    status = str(body.get("status") or "").strip().lower()
    conn, schema = _open(store_id, schema_name)
    try:
        row = conn.execute(
            sql.SQL("SELECT status FROM {}.emp_payroll_runs WHERE id = %s").format(sql.Identifier(schema)),
            (run_id,),
        ).fetchone()
        if not row:
            raise EmployeeError("Payroll run not found.")
        current = str(row[0])
        if current == "draft" and status == "approved":
            pass
        elif current == "approved" and status == "paid":
            pass
        elif current == "draft" and status == "discarded":
            conn.execute(sql.SQL("DELETE FROM {}.emp_payslips WHERE payroll_run_id = %s").format(sql.Identifier(schema)), (run_id,))
            conn.execute(sql.SQL("DELETE FROM {}.emp_payroll_runs WHERE id = %s").format(sql.Identifier(schema)), (run_id,))
            conn.commit()
            return {"ok": True, "status": "discarded"}
        else:
            raise EmployeeError("That payroll change is not allowed. Paid runs stay locked.")
        conn.execute(sql.SQL("UPDATE {}.emp_payroll_runs SET status = %s WHERE id = %s").format(sql.Identifier(schema)), (status, run_id))
        conn.execute(sql.SQL("UPDATE {}.emp_payslips SET status = %s WHERE payroll_run_id = %s").format(sql.Identifier(schema)), (status, run_id))
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "status": status}


def documents_board(store_id: int, schema_name: str, role: str) -> dict:
    _private(role, "Documents and training records are visible to managers only.")
    loaded = _ready(
        store_id,
        schema_name,
        [
            (
                f"""
                SELECT d.id, {_NAME}, COALESCE(s.staff_code, ''), d.doc_type, d.title, d.file_name,
                       d.issue_date, d.expiry_date, d.record_status
                FROM {{}}.emp_documents AS d
                JOIN {{}}.staff AS s ON s.id = d.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY d.uploaded_at DESC
                """,
                (),
            ),
            (
                f"""
                SELECT s.id, COALESCE(s.staff_code, ''), {_NAME}
                FROM {{}}.staff AS s LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE {_ACTIVE} ORDER BY 3
                """,
                (),
            ),
        ],
    )
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "items": [], "employees": []}
    items, employees = loaded
    today = date.today()
    return {
        "ready": True,
        "message": "",
        "items": [
            {
                "id": int(row[0]),
                "name": str(row[1] or "Employee"),
                "staff_code": str(row[2] or ""),
                "doc_type": str(row[3] or ""),
                "title": str(row[4] or ""),
                "file_name": str(row[5] or ""),
                "issue_date": "" if row[6] is None else row[6].isoformat(),
                "expiry_date": "" if row[7] is None else row[7].isoformat(),
                "status": "expired" if row[7] and row[7] < today else ("due" if row[7] and row[7] <= today + timedelta(days=30) else str(row[8] or "active")),
            }
            for row in items
        ],
        "employees": [{"id": int(row[0]), "staff_code": str(row[1] or ""), "name": str(row[2] or "Employee")} for row in employees],
    }


def save_document(store_id: int, schema_name: str, role: str, body: dict) -> dict:
    _private(role, "Documents and training records are visible to managers only.")
    staff_id = int(body.get("staff_id") or 0)
    title = str(body.get("title") or "").strip()
    doc_type = str(body.get("doc_type") or "other").strip().lower()
    if doc_type not in {"id_proof", "agreement", "certificate", "training", "other"}:
        raise EmployeeError("Choose a document or training type.")
    if not staff_id or not title:
        raise EmployeeError("Choose an employee and enter a title.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_documents
                    (staff_id, doc_type, title, file_name, issue_date, expiry_date, record_status)
                VALUES (%s, %s, %s, %s, %s, %s, 'active')
                """
            ).format(sql.Identifier(schema)),
            (
                staff_id,
                doc_type,
                title[:160],
                str(body.get("file_name") or "").strip(),
                _date(body.get("issue_date"), "Issue date") if body.get("issue_date") else None,
                _date(body.get("expiry_date"), "Expiry date") if body.get("expiry_date") else None,
            ),
        )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def reports_board(store_id: int, schema_name: str, role: str, report: str, start: str, end: str) -> dict:
    private = can_view_private(role)
    if report == "payroll" and not private:
        raise EmployeeError("Payroll reports are visible to managers only.")
    start_date = _date(start or (date.today() - timedelta(days=6)).isoformat(), "From")
    end_date = _date(end or date.today().isoformat(), "To")
    if report == "headcount":
        loaded = _ready(
            store_id,
            schema_name,
            [(
                """
                SELECT COALESCE(d.name, 'Unassigned'), COUNT(*)
                FROM {}.staff AS s
                LEFT JOIN {}.emp_departments AS d ON d.id = s.department_id
                WHERE lower(coalesce(s.status, 'active')) = 'active'
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                GROUP BY 1
                ORDER BY 2 DESC
                """,
                (),
            )],
        )
        if loaded is None:
            return {"ready": False, "message": SETUP_MESSAGE, "columns": [], "rows": []}
        return {"ready": True, "message": "", "columns": ["Department", "Active employees"], "rows": [[str(row[0]), str(row[1])] for row in loaded[0]]}
    if report == "leave":
        loaded = _ready(
            store_id,
            schema_name,
            [(
                f"""
                SELECT {_NAME}, t.name, r.start_date, r.end_date, r.days, r.status
                FROM {{}}.emp_leave_requests AS r
                JOIN {{}}.staff AS s ON s.id = r.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                JOIN {{}}.emp_leave_types AS t ON t.id = r.leave_type_id
                WHERE r.end_date >= %s AND r.start_date <= %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY r.start_date
                """,
                (start_date, end_date),
            )],
        )
    elif report == "coverage":
        loaded = _ready(
            store_id,
            schema_name,
            [(
                """
                SELECT work_date, COUNT(*) FILTER (WHERE NOT is_weekly_off AND shift_id IS NOT NULL),
                       COUNT(*) FILTER (WHERE is_weekly_off)
                FROM {}.emp_schedules
                WHERE work_date >= %s AND work_date <= %s
                GROUP BY work_date
                ORDER BY work_date
                """,
                (start_date, end_date),
            )],
        )
        if loaded is None:
            return {"ready": False, "message": SETUP_MESSAGE, "columns": [], "rows": []}
        return {
            "ready": True,
            "message": "",
            "columns": ["Date", "Assigned shifts", "Weekly offs"],
            "rows": [[row[0].isoformat(), str(row[1]), str(row[2])] for row in loaded[0]],
        }
    elif report == "payroll":
        loaded = _ready(
            store_id,
            schema_name,
            [(
                f"""
                SELECT {_NAME}, p.period_start, p.period_end, p.gross, p.deductions, p.net, p.status
                FROM {{}}.emp_payslips AS p
                JOIN {{}}.staff AS s ON s.id = p.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE p.period_end >= %s AND p.period_start <= %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY p.period_start, 1
                """,
                (start_date, end_date),
            )],
        )
        if loaded is None:
            return {"ready": False, "message": SETUP_MESSAGE, "columns": [], "rows": []}
        return {
            "ready": True,
            "message": "",
            "columns": ["Employee", "From", "To", "Gross", "Deductions", "Net", "Status"],
            "rows": [[str(row[0]), row[1].isoformat(), row[2].isoformat(), str(row[3]), str(row[4]), str(row[5]), str(row[6])] for row in loaded[0]],
        }
    else:
        loaded = _ready(
            store_id,
            schema_name,
            [(
                f"""
                SELECT {_NAME}, a.work_date, a.status, a.net_minutes, a.late_minutes, a.overtime_minutes
                FROM {{}}.emp_attendance AS a
                JOIN {{}}.staff AS s ON s.id = a.staff_id
                LEFT JOIN {{}}.users AS u ON u.id = s.employee_id
                WHERE a.work_date >= %s AND a.work_date <= %s
                  AND lower(btrim(coalesce(s.designation, ''))) <> 'admin'
                ORDER BY a.work_date, 1
                """,
                (start_date, end_date),
            )],
        )
    if loaded is None:
        return {"ready": False, "message": SETUP_MESSAGE, "columns": [], "rows": []}
    if report == "leave":
        return {
            "ready": True,
            "message": "",
            "columns": ["Employee", "Type", "From", "To", "Days", "Status"],
            "rows": [[str(row[0]), str(row[1]), row[2].isoformat(), row[3].isoformat(), str(row[4]), str(row[5])] for row in loaded[0]],
        }
    return {
        "ready": True,
        "message": "",
        "columns": ["Employee", "Date", "Status", "Net", "Late min", "Overtime min"],
        "rows": [[str(row[0]), row[1].isoformat(), str(row[2]), _hours(int(row[3] or 0)), str(row[4]), str(row[5])] for row in loaded[0]],
    }


def _default_access(name: str = "") -> dict[str, bool]:
    label = (name or "").strip().lower()
    manager = any(token in label for token in ("manager", "admin", "owner"))
    return {
        "view_salary": manager,
        "edit_salary": manager,
        "approve_attendance": manager,
        "approve_overtime": manager,
        "approve_leave": manager,
        "generate_payroll": manager,
        "mark_salary_paid": manager,
        "view_employees": True,
    }


def _parse_access(raw) -> dict[str, bool]:
    import json

    base = {key: False for key in _ROLE_ACCESS_KEYS}
    base["view_employees"] = True
    try:
        data = json.loads(raw or "{}")
    except Exception:
        return base
    if not isinstance(data, dict):
        return base
    for key in _ROLE_ACCESS_KEYS:
        if key in data:
            base[key] = bool(data[key])
    return base


def _role_row(row) -> dict:
    return {
        "id": int(row[0]),
        "designation_id": None if row[1] is None else int(row[1]),
        "name": str(row[2] or ""),
        "description": str(row[3] or ""),
        "pay_basis": str(row[4] or "monthly"),
        "basic_salary": float(row[5] or 0),
        "ot_min_minutes": int(row[6] or 0),
        "ot_hourly_rate": float(row[7] or 0),
        "ot_multiplier": float(row[8] or 1),
        "ot_approval_required": bool(row[9]),
        "ot_max_hours_month": float(row[10] or 0),
        "late_grace_minutes": int(row[11] or 0),
        "late_mark_minutes": int(row[12] or 0),
        "late_review_minutes": int(row[13] or 0),
        "permission_hours_month": float(row[14] or 0),
        "permission_paid": bool(row[15]),
        "paid_leaves_year": int(row[16] or 0),
        "casual_leaves_year": int(row[17] or 0),
        "sick_leaves_year": int(row[18] or 0),
        "is_default": bool(row[19]),
        "access": _parse_access(row[20]),
        "is_active": bool(row[21]),
    }


_ROLE_SELECT = """
    SELECT id, designation_id, name, COALESCE(description, ''), pay_basis, basic_salary,
           ot_min_minutes, ot_hourly_rate, ot_multiplier, ot_approval_required, ot_max_hours_month,
           late_grace_minutes, late_mark_minutes, late_review_minutes,
           permission_hours_month, permission_paid,
           paid_leaves_year, casual_leaves_year, sick_leaves_year,
           is_default, COALESCE(access_permissions, '{}'), is_active
    FROM {}.emp_role_policies
"""


def settings_board(store_id: int, schema_name: str) -> dict:
    loaded = _ready(
        store_id,
        schema_name,
        [
            ("SELECT id, name FROM {}.emp_departments WHERE is_active ORDER BY name", ()),
            ("SELECT id, name, department_id FROM {}.emp_designations WHERE is_active ORDER BY name", ()),
            ("SELECT setting_key, setting_value FROM {}.emp_settings WHERE setting_key = ANY(%s)", (list(_SETTINGS),)),
        ],
    )
    if loaded is None:
        return {
            "ready": False,
            "message": SETUP_MESSAGE,
            "departments": [],
            "designations": [],
            "roles": [],
            "settings": {},
        }
    departments, designations, settings = loaded
    roles: list = []
    role_rows = _ready(store_id, schema_name, [(_ROLE_SELECT + " WHERE is_active ORDER BY name", ())])
    if role_rows is not None:
        roles = [_role_row(row) for row in role_rows[0]]
    values = {key: "" for key in _SETTINGS}
    values.update(_setting_map(settings))
    if not values["timezone"]:
        values["timezone"] = "Asia/Kolkata"
    if not values.get("late_grace_minutes"):
        values["late_grace_minutes"] = "10"
    if not values.get("late_mark_minutes"):
        values["late_mark_minutes"] = "30"
    if not values.get("late_review_minutes"):
        values["late_review_minutes"] = "30"
    if not values.get("permission_hours_month"):
        values["permission_hours_month"] = "2"
    return {
        "ready": True,
        "message": "",
        "departments": [{"id": int(row[0]), "name": str(row[1])} for row in departments],
        "designations": [{"id": int(row[0]), "name": str(row[1]), "department_id": None if row[2] is None else int(row[2])} for row in designations],
        "roles": roles,
        "settings": values,
    }


def save_role_policy(store_id: int, schema_name: str, role: str, body: dict) -> dict:
    _private(role, "Role policies are visible to managers only.")
    import json

    name = str(body.get("name") or "").strip()
    if not name:
        raise EmployeeError("Enter a role name.")
    if len(name) > 80:
        raise EmployeeError("Role name is too long.")
    description = str(body.get("description") or "").strip()
    pay_basis = str(body.get("pay_basis") or "monthly").strip().lower()
    if pay_basis not in _PAY_BASIS:
        raise EmployeeError("Choose monthly, daily, hourly, or per shift pay.")
    policy_id = int(body.get("id") or 0)

    def num(key: str, default: float = 0) -> Decimal:
        raw = body.get(key)
        if raw is None or str(raw).strip() == "":
            return _money(default)
        try:
            return _money(raw)
        except Exception as exc:
            raise EmployeeError(f"Enter a valid number for {key.replace('_', ' ')}.") from exc

    def whole(key: str, default: int = 0) -> int:
        try:
            return max(0, int(float(body.get(key) if body.get(key) not in (None, "") else default)))
        except Exception as exc:
            raise EmployeeError(f"Enter a valid whole number for {key.replace('_', ' ')}.") from exc

    access = _default_access(name)
    incoming = body.get("access") if isinstance(body.get("access"), dict) else {}
    for key in _ROLE_ACCESS_KEYS:
        if key in incoming:
            access[key] = bool(incoming[key])
    values = (
        name[:80],
        description[:500],
        pay_basis,
        num("basic_salary"),
        whole("ot_min_minutes", 60),
        num("ot_hourly_rate"),
        max(_money("0.01"), num("ot_multiplier", 1)),
        bool(body.get("ot_approval_required", True)),
        num("ot_max_hours_month"),
        whole("late_grace_minutes", 10),
        whole("late_mark_minutes", 30),
        whole("late_review_minutes", 30),
        num("permission_hours_month", 2),
        bool(body.get("permission_paid", False)),
        whole("paid_leaves_year", 12),
        whole("casual_leaves_year", 6),
        whole("sick_leaves_year", 6),
        bool(body.get("is_default", True)),
        json.dumps(access),
    )
    conn, schema = _open(store_id, schema_name)
    try:
        designation = conn.execute(
            sql.SQL("SELECT id FROM {}.emp_designations WHERE lower(btrim(name)) = lower(%s) LIMIT 1").format(sql.Identifier(schema)),
            (name,),
        ).fetchone()
        if designation:
            designation_id = int(designation[0])
            conn.execute(
                sql.SQL("UPDATE {}.emp_designations SET is_active = TRUE WHERE id = %s").format(sql.Identifier(schema)),
                (designation_id,),
            )
        else:
            designation_id = int(
                conn.execute(
                    sql.SQL("INSERT INTO {}.emp_designations (name) VALUES (%s) RETURNING id").format(sql.Identifier(schema)),
                    (name[:80],),
                ).fetchone()[0]
            )
        if policy_id:
            updated = conn.execute(
                sql.SQL(
                    """
                    UPDATE {}.emp_role_policies SET
                        designation_id = %s, name = %s, description = %s, pay_basis = %s, basic_salary = %s,
                        ot_min_minutes = %s, ot_hourly_rate = %s, ot_multiplier = %s, ot_approval_required = %s,
                        ot_max_hours_month = %s, late_grace_minutes = %s, late_mark_minutes = %s, late_review_minutes = %s,
                        permission_hours_month = %s, permission_paid = %s, paid_leaves_year = %s,
                        casual_leaves_year = %s, sick_leaves_year = %s, is_default = %s, access_permissions = %s,
                        updated_at = now(), is_active = TRUE
                    WHERE id = %s
                    RETURNING id
                    """
                ).format(sql.Identifier(schema)),
                (designation_id, *values, policy_id),
            ).fetchone()
            if not updated:
                raise EmployeeError("That role was not found.")
            saved_id = int(updated[0])
        else:
            saved_id = int(
                conn.execute(
                    sql.SQL(
                        """
                        INSERT INTO {}.emp_role_policies (
                            designation_id, name, description, pay_basis, basic_salary,
                            ot_min_minutes, ot_hourly_rate, ot_multiplier, ot_approval_required, ot_max_hours_month,
                            late_grace_minutes, late_mark_minutes, late_review_minutes,
                            permission_hours_month, permission_paid, paid_leaves_year, casual_leaves_year, sick_leaves_year,
                            is_default, access_permissions
                        ) VALUES (
                            %s, %s, %s, %s, %s,
                            %s, %s, %s, %s, %s,
                            %s, %s, %s,
                            %s, %s, %s, %s, %s,
                            %s, %s
                        )
                        RETURNING id
                        """
                    ).format(sql.Identifier(schema)),
                    (designation_id, *values),
                ).fetchone()[0]
            )
        conn.commit()
    except EmployeeError:
        conn.rollback()
        raise
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") == "23505":
            raise EmployeeError("A role with that name already exists.") from exc
        if getattr(exc, "sqlstate", "") in {"42P01", "42703"}:
            raise EmployeeError(SETUP_MESSAGE) from exc
        _db(exc)
    finally:
        conn.close()
    return {"ok": True, "id": saved_id}


def save_department(store_id: int, schema_name: str, body: dict) -> dict:
    name = str(body.get("name") or "").strip()
    if not name:
        raise EmployeeError("Enter a department name.")
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(sql.SQL("INSERT INTO {}.emp_departments (name) VALUES (%s)").format(sql.Identifier(schema)), (name[:80],))
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        if getattr(exc, "sqlstate", "") == "23505":
            raise EmployeeError("That department already exists.") from exc
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def save_designation(store_id: int, schema_name: str, body: dict) -> dict:
    name = str(body.get("name") or "").strip()
    if not name:
        raise EmployeeError("Enter a designation name.")
    department_id = int(body["department_id"]) if body.get("department_id") else None
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL("INSERT INTO {}.emp_designations (name, department_id) VALUES (%s, %s)").format(sql.Identifier(schema)),
            (name[:80], department_id),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}


def save_setting(store_id: int, schema_name: str, body: dict) -> dict:
    key = str(body.get("key") or "").strip()
    if key not in _SETTINGS:
        raise EmployeeError("That setting is not available.")
    value = str(body.get("value") or "").strip()
    if key == "timezone":
        try:
            ZoneInfo(value or "Asia/Kolkata")
        except Exception as exc:
            raise EmployeeError("Enter a timezone such as Asia/Kolkata.") from exc
    conn, schema = _open(store_id, schema_name)
    try:
        conn.execute(
            sql.SQL(
                """
                INSERT INTO {}.emp_settings (setting_key, setting_value, updated_at)
                VALUES (%s, %s, now())
                ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = now()
                """
            ).format(sql.Identifier(schema)),
            (key, value),
        )
        conn.commit()
    except psycopg.Error as exc:
        conn.rollback()
        _db(exc)
    finally:
        conn.close()
    return {"ok": True}
