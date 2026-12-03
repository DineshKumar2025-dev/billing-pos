"""Attendance reads and writes are allowed only for today's date."""

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from pages.employee.operations import (
    _parse_at,
    _require_today,
    attendance_day,
    correct_attendance,
    lock_attendance,
    mark_absent,
    punch_attendance,
)
from pages.employee.query import EmployeeError


ZONE = ZoneInfo("Asia/Kolkata")


def expect_today_only(action):
    try:
        action()
    except EmployeeError as exc:
        if "today" not in str(exc).lower():
            raise AssertionError(f"Expected a today-only message, got: {exc}") from exc
        return
    raise AssertionError("A date other than today was accepted.")


def test_today_is_accepted():
    assert _require_today(date.today()) == date.today()


def test_past_and_future_are_rejected():
    past = (date.today() - timedelta(days=1)).isoformat()
    future = (date.today() + timedelta(days=1)).isoformat()
    body = {"staff_id": 1, "event_type": "in", "reason": "Test", "locked": True}
    for day in (past, future):
        expect_today_only(lambda day=day: _require_today(date.fromisoformat(day)))
        expect_today_only(lambda day=day: attendance_day(1, "cmr", day))
        expect_today_only(lambda day=day: punch_attendance(1, "cmr", {**body, "work_date": day}))
        expect_today_only(lambda day=day: correct_attendance(1, "cmr", {**body, "work_date": day, "check_in": "09:00"}))
        expect_today_only(lambda day=day: mark_absent(1, "cmr", {**body, "work_date": day}))
        expect_today_only(lambda day=day: lock_attendance(1, "cmr", {**body, "work_date": day}))


def test_clock_time_stays_on_work_date():
    today = date.today()
    punched = _parse_at("09:15 AM", today, ZONE)
    assert punched.date() == today
    assert punched.hour == 9
    assert punched.minute == 15


def test_full_timestamp_on_another_day_is_rejected():
    today = date.today()
    past = today - timedelta(days=1)
    future = today + timedelta(days=1)
    expect_today_only(lambda: _parse_at(f"{past.isoformat()}T09:15", today, ZONE))
    expect_today_only(lambda: _parse_at(f"{future.isoformat()}T09:15", today, ZONE))


def test_full_timestamp_on_today_is_accepted():
    today = date.today()
    punched = _parse_at(f"{today.isoformat()}T14:30", today, ZONE)
    assert punched == datetime(today.year, today.month, today.day, 14, 30, tzinfo=ZONE)


def test_blank_view_uses_today_shape():
    assert _require_today(date.fromisoformat(date.today().isoformat())) == date.today()


if __name__ == "__main__":
    test_today_is_accepted()
    test_past_and_future_are_rejected()
    test_clock_time_stays_on_work_date()
    test_full_timestamp_on_another_day_is_rejected()
    test_full_timestamp_on_today_is_accepted()
    test_blank_view_uses_today_shape()
    print("attendance today checks passed")
