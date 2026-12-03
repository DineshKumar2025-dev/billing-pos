import logging

import psycopg
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from pages.employee.directory import (
    attendance_calendar,
    attendance_day_summary,
    deactivate_employee,
    export_directory,
    get_employee,
    list_directory,
    options,
    save_employee,
    set_login_access,
    summary,
    update_default_shift,
    update_statuses,
)
from pages.employee.dashboard import (
    attendance_today,
    birthdays,
    departments,
    headcount,
    leave_today,
    recent_activity,
    upcoming_shifts,
    week_attendance,
)
from pages.employee.query import EmployeeError
from pages.employee.operations import (
    assign_ot,
    assign_permission,
    assign_roster,
    attendance_day,
    copy_roster,
    correct_attendance,
    create_payroll,
    deactivate_holiday,
    decide_leave,
    documents_board,
    holiday_board,
    leave_board,
    lock_attendance,
    mark_absent,
    mark_day_attendance,
    ot_board,
    payroll_board,
    fill_roster,
    permission_board,
    publish_roster,
    punch_attendance,
    remove_ot,
    remove_permission,
    reports_board,
    roster_week,
    save_department,
    save_designation,
    save_document,
    save_holiday,
    save_leave_request,
    save_leave_type,
    save_role_policy,
    save_setting,
    save_weekly_exception,
    save_weekly_off,
    set_payroll_status,
    settings_board,
    staff_month_income,
)
from pages.employee.schema import ensure_employee_schema
from pages.employee.shifts import (
    assigned_employees,
    history,
    list_shifts,
    preview,
    save_shift,
    set_active,
    summary as shift_summary,
    get_shift,
)

router = APIRouter(tags=["Employees"])
logger = logging.getLogger(__name__)


class HeadcountResponse(BaseModel):
    ready: bool
    message: str = ""
    total: int = 0


class AttendanceResponse(BaseModel):
    ready: bool
    message: str = ""
    present: int = 0
    absent: int = 0
    absent_names: list[str] = Field(default_factory=list)
    day_off: int = 0
    day_off_names: list[str] = Field(default_factory=list)


class LeaveResponse(BaseModel):
    ready: bool
    message: str = ""
    on_leave: int = 0
    names: list[str] = Field(default_factory=list)


class UpcomingShiftRow(BaseModel):
    employee_name: str
    designation: str = ""
    work_date: str
    shift_name: str
    start_time: str = ""
    end_time: str = ""


class UpcomingShiftsResponse(BaseModel):
    ready: bool
    message: str = ""
    items: list[UpcomingShiftRow] = Field(default_factory=list)


class BirthdayRow(BaseModel):
    employee_name: str
    date_of_birth: str
    next_on: str
    days_until: int


class BirthdaysResponse(BaseModel):
    ready: bool
    message: str = ""
    items: list[BirthdayRow] = Field(default_factory=list)


class WeekDay(BaseModel):
    date: str
    label: str
    present: int = 0
    absent: int = 0
    on_leave: int = 0


class WeekResponse(BaseModel):
    ready: bool
    message: str = ""
    days: list[WeekDay] = Field(default_factory=list)


class DepartmentRow(BaseModel):
    name: str
    count: int = 0


class DepartmentsResponse(BaseModel):
    ready: bool
    message: str = ""
    items: list[DepartmentRow] = Field(default_factory=list)


class ActivityRow(BaseModel):
    kind: str
    text: str
    detail: str = ""
    at: str = ""


class ActivityResponse(BaseModel):
    ready: bool
    message: str = ""
    items: list[ActivityRow] = Field(default_factory=list)


class SchemaResponse(BaseModel):
    schema_name: str
    tables: list[str]
    staff_columns: list[str]
    ensured: bool = True


def _guard(work):
    try:
        return work()
    except EmployeeError as exc:
        logger.warning("Employee request rejected: %s", exc)
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post(
    "/employees/ensure-schema",
    response_model=SchemaResponse,
    summary="Create employee tables and staff columns",
    description=(
        "Pass the store schema name only. Every branch in that store shares the schema, so a branch id is not used. "
        "It creates the employee-management tables, staff profile columns, and shift definition columns. "
        "The dashboard, directory, and shift routes do not create tables."
    ),
)
def employees_ensure_schema(schema_name: str):
    try:
        return ensure_employee_schema(schema_name)
    except EmployeeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except psycopg.Error as exc:
        message = str(exc).splitlines()[0] if str(exc) else "Could not create the employee tables."
        raise HTTPException(status_code=400, detail=message) from exc


@router.get("/employees/dashboard/headcount", response_model=HeadcountResponse, summary="Active employees")
def employees_headcount(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: headcount(store_id, schema_name))


@router.get(
    "/employees/dashboard/attendance",
    response_model=AttendanceResponse,
    summary="Present and absent today",
)
def employees_attendance(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: attendance_today(store_id, schema_name))


@router.get("/employees/dashboard/leave", response_model=LeaveResponse, summary="Approved leave today")
def employees_leave(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: leave_today(store_id, schema_name))


@router.get(
    "/employees/dashboard/upcoming-shifts",
    response_model=UpcomingShiftsResponse,
    summary="Roster for the next 7 days",
)
def employees_upcoming_shifts(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: upcoming_shifts(store_id, schema_name))


@router.get(
    "/employees/dashboard/birthdays",
    response_model=BirthdaysResponse,
    summary="Birthdays in the next 30 days",
)
def employees_birthdays(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: birthdays(store_id, schema_name))


@router.get(
    "/employees/dashboard/week",
    response_model=WeekResponse,
    summary="Present, absent, and on leave for the last 7 days",
)
def employees_week(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: week_attendance(store_id, schema_name))


@router.get(
    "/employees/dashboard/departments",
    response_model=DepartmentsResponse,
    summary="Employee counts by department",
)
def employees_departments(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: departments(store_id, schema_name))


@router.get(
    "/employees/dashboard/activity",
    response_model=ActivityResponse,
    summary="Recent check-ins, leave, and schedule changes",
)
def employees_activity(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: recent_activity(store_id, schema_name))


class EmployeeDocument(BaseModel):
    doc_type: str = "other"
    title: str = ""
    file_name: str = ""
    stored_path: str = ""


class EmployeeBody(BaseModel):
    name: str = ""
    phone: str = ""
    email: str = ""
    date_of_birth: str = ""
    gender: str = ""
    address: str = ""
    emergency_name: str = ""
    emergency_phone: str = ""
    photo_path: str = ""
    staff_code: str = ""
    joining_date: str = ""
    employment_type: str = ""
    department: str = ""
    department_id: int | None = None
    designation: str = ""
    designation_id: int | None = None
    shift_preference: str = "flexible"
    default_shift_id: int | None = None
    weekly_off: str = ""
    shift_effective_from: str = ""
    status: str = "active"
    exit_date: str = ""
    pay_basis: str = ""
    salary_amount: float | None = None
    allowances: float | None = None
    login_email: str = ""
    login_password: str = ""
    login_role: str = ""
    documents: list[EmployeeDocument] = Field(default_factory=list)


def _id_list(raw: str) -> list[int]:
    values = []
    for part in raw.split(","):
        text = part.strip()
        if text.isdigit():
            values.append(int(text))
    return values


def _directory_filters(
    q: str = "",
    department_id: int = 0,
    designation_id: int = 0,
    employment_type: str = "",
    status: str = "",
    shift: str = "",
    joined_from: str = "",
    joined_to: str = "",
    page: int = 1,
    page_size: int = 10,
    ids: str = "",
    designation: str = "",
):
    return {
        "q": q,
        "department_id": department_id or None,
        "designation_id": designation_id or None,
        "designation": designation,
        "employment_type": employment_type,
        "status": status,
        "shift": shift,
        "joined_from": joined_from,
        "joined_to": joined_to,
        "page": page,
        "page_size": page_size,
        "ids": _id_list(ids),
    }


@router.get("/employees/directory/summary", summary="Employee counts")
def employees_summary(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: summary(store_id, schema_name))


@router.get("/employees/directory/options", summary="Departments, designations, shifts, and managers")
def employees_options(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: options(store_id, schema_name))


@router.get("/employees/directory", summary="Employee directory page")
def employees_directory(
    store_id: int = 0,
    schema_name: str = "",
    q: str = "",
    department_id: int = 0,
    designation_id: int = 0,
    employment_type: str = "",
    status: str = "",
    shift: str = "",
    joined_from: str = "",
    joined_to: str = "",
    page: int = 1,
    page_size: int = 10,
    ids: str = "",
    designation: str = "",
):
    filters = _directory_filters(
        q, department_id, designation_id, employment_type, status, shift, joined_from, joined_to, page, page_size, ids, designation
    )
    return _guard(lambda: list_directory(store_id, schema_name, **filters))


@router.get("/employees/directory/export", summary="Export the filtered directory to CSV")
def employees_export(
    store_id: int = 0,
    schema_name: str = "",
    q: str = "",
    department_id: int = 0,
    designation_id: int = 0,
    employment_type: str = "",
    status: str = "",
    shift: str = "",
    joined_from: str = "",
    joined_to: str = "",
    ids: str = "",
    designation: str = "",
):
    filters = _directory_filters(
        q, department_id, designation_id, employment_type, status, shift, joined_from, joined_to, 1, 10, ids, designation
    )
    return _guard(lambda: export_directory(store_id, schema_name, **filters))


class StatusBody(BaseModel):
    ids: list[int] = Field(default_factory=list)
    status: str = ""


@router.post("/employees/directory/status", summary="Update status for the selected employees")
def employees_status(body: StatusBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: update_statuses(store_id, schema_name, body.ids, body.status))


@router.get("/employees/directory/{staff_id}", summary="Employee profile")
def employees_profile(staff_id: int, store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: get_employee(store_id, schema_name, staff_id, role))


@router.get("/employees/directory/{staff_id}/attendance-calendar", summary="Employee attendance calendar month")
def employees_attendance_calendar(
    staff_id: int,
    store_id: int = 0,
    schema_name: str = "",
    role: str = "",
    month: str = "",
):
    def build():
        board = attendance_calendar(store_id, schema_name, staff_id, month)
        board["income"] = staff_month_income(store_id, schema_name, role, staff_id, month or board.get("month", ""))
        return board

    return _guard(build)


@router.get("/employees/attendance/day-summary", summary="Store attendance totals for one work date")
def employees_attendance_day_summary(store_id: int = 0, schema_name: str = "", work_date: str = ""):
    return _guard(lambda: attendance_day_summary(store_id, schema_name, work_date))


@router.post("/employees/directory", summary="Register an employee")
def employees_create(body: EmployeeBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    payload = body.model_dump()
    payload["viewer_role"] = role
    return _guard(lambda: save_employee(store_id, schema_name, payload))


@router.put("/employees/directory/{staff_id}", summary="Update an employee")
def employees_update(staff_id: int, body: EmployeeBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    payload = body.model_dump()
    payload["viewer_role"] = role
    return _guard(lambda: save_employee(store_id, schema_name, payload, staff_id))


class DefaultShiftBody(BaseModel):
    default_shift_id: int | None = None
    shift_preference: str = ""


@router.post("/employees/directory/{staff_id}/default-shift", summary="Update an employee default shift")
def employees_default_shift(staff_id: int, body: DefaultShiftBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    payload = body.model_dump()
    payload["viewer_role"] = role
    return _guard(lambda: update_default_shift(store_id, schema_name, staff_id, payload))


@router.post("/employees/directory/{staff_id}/deactivate", summary="Deactivate an employee and keep history")
def employees_deactivate(staff_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: deactivate_employee(store_id, schema_name, staff_id))


class AccessBody(BaseModel):
    action: str = ""
    email: str = ""
    password: str = ""
    role: str = "Staff"


@router.post("/employees/directory/{staff_id}/access", summary="Create, grant, or revoke POS login")
def employees_access(staff_id: int, body: AccessBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    payload = body.model_dump()
    payload["viewer_role"] = role
    return _guard(lambda: set_login_access(store_id, schema_name, staff_id, payload))


class ShiftBreakBody(BaseModel):
    name: str = ""
    start_time: str = ""
    end_time: str = ""
    duration_minutes: int | str = 0
    is_paid: bool = False
    is_mandatory: bool = True
    is_flexible: bool = False


class ShiftBody(BaseModel):
    name: str = ""
    code: str = ""
    description: str = ""
    color: str = "#1d4ed8"
    is_active: bool = True
    start_time: str = ""
    end_time: str = ""
    ends_next_day: bool = False
    grace_minutes: int | str = 15
    early_checkin_minutes: int | str = 30
    late_checkout_minutes: int | str = 60
    min_working_hours: float | str | None = 0
    half_day_hours: float | str | None = None
    overtime_eligible: bool = False
    overtime_after_hours: float | str | None = 0
    auto_absent: bool | None = None
    allow_swaps: bool = True
    require_swap_approval: bool = True
    min_rest_hours: float | str | None = None
    notes: str = ""
    effective_from: str = ""
    confirm: bool = False
    department_ids: list[int] = Field(default_factory=list)
    designation_ids: list[int] = Field(default_factory=list)
    breaks: list[ShiftBreakBody] = Field(default_factory=list)


@router.get("/employees/shifts/summary", summary="Shift counts, coverage, and changes")
def employees_shift_summary(store_id: int = 0, schema_name: str = "", week: str = ""):
    return _guard(lambda: shift_summary(store_id, schema_name, week))


@router.get("/employees/shifts/preview", summary="Small weekly roster preview")
def employees_shift_preview(store_id: int = 0, schema_name: str = "", week: str = ""):
    return _guard(lambda: preview(store_id, schema_name, week))


@router.get("/employees/shifts", summary="Shift definitions")
def employees_shift_list(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: list_shifts(store_id, schema_name))


@router.get("/employees/shifts/{shift_id}", summary="One shift definition")
def employees_shift_get(shift_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: get_shift(store_id, schema_name, shift_id))


@router.post("/employees/shifts", summary="Create a shift definition")
def employees_shift_create(body: ShiftBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_shift(store_id, schema_name, body.model_dump()))


@router.put("/employees/shifts/{shift_id}", summary="Update a shift definition")
def employees_shift_update(shift_id: int, body: ShiftBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_shift(store_id, schema_name, body.model_dump(), shift_id))


@router.post("/employees/shifts/{shift_id}/deactivate", summary="Deactivate a shift and keep its history")
def employees_shift_deactivate(shift_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: set_active(store_id, schema_name, shift_id, False))


@router.post("/employees/shifts/{shift_id}/activate", summary="Activate a shift")
def employees_shift_activate(shift_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: set_active(store_id, schema_name, shift_id, True))


@router.get("/employees/shifts/{shift_id}/employees", summary="Employees using a shift")
def employees_shift_people(shift_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: assigned_employees(store_id, schema_name, shift_id))


@router.get("/employees/shifts/{shift_id}/history", summary="Shift versions and changes")
def employees_shift_history(shift_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: history(store_id, schema_name, shift_id))


class RosterAssignBody(BaseModel):
    staff_id: int = 0
    work_date: str = ""
    shift_id: int | None = None
    weekly_off: bool = False
    clear: bool = False
    note: str = ""
    reason: str = ""
    confirm: bool = False


class WeekBody(BaseModel):
    week: str = ""
    confirm: bool = False


class FillBody(BaseModel):
    week: str = ""
    shift_id: int = 0
    shift_name: str = ""


class OtAssignBody(BaseModel):
    staff_id: int = 0
    work_date: str = ""
    start_time: str = ""
    end_time: str = ""
    pay_mode: str = "hourly"
    hourly_rate: float | str | None = 0
    fixed_amount: float | str | None = 0
    note: str = ""


class PermissionAssignBody(BaseModel):
    staff_id: int = 0
    work_date: str = ""
    kind: str = "window"
    arrive_time: str = ""
    leave_time: str = ""
    start_time: str = ""
    end_time: str = ""
    note: str = ""


class PunchBody(BaseModel):
    staff_id: int = 0
    work_date: str = ""
    event_type: str = ""
    at: str = ""
    note: str = ""
    check_in: str = ""
    check_out: str = ""
    reason: str = ""
    locked: bool = True


class AttendanceMarkRow(BaseModel):
    staff_id: int = 0
    status: str = ""


class MarkDayBody(BaseModel):
    work_date: str = ""
    marks: list[AttendanceMarkRow] = Field(default_factory=list)


class LeaveTypeBody(BaseModel):
    name: str = ""
    code: str = ""
    days_per_year: float = 0
    is_paid: bool = True


class LeaveRequestBody(BaseModel):
    staff_id: int = 0
    leave_type_id: int = 0
    start_date: str = ""
    end_date: str = ""
    days: float | None = None
    reason: str = ""
    status: str = ""


class HolidayBody(BaseModel):
    name: str = ""
    holiday_date: str = ""
    kind: str = "public"
    is_paid: bool = True
    notes: str = ""


class WeeklyOffBody(BaseModel):
    staff_id: int = 0
    weekly_off: str = ""
    work_date: str = ""
    is_off: bool = True
    reason: str = ""


class PayrollBody(BaseModel):
    period_start: str = ""
    period_end: str = ""
    status: str = ""


class DocumentBody(BaseModel):
    staff_id: int = 0
    doc_type: str = "other"
    title: str = ""
    file_name: str = ""
    issue_date: str = ""
    expiry_date: str = ""


class NamedBody(BaseModel):
    name: str = ""
    department_id: int | None = None
    key: str = ""
    value: str = ""


class RolePolicyBody(BaseModel):
    id: int = 0
    name: str = ""
    description: str = ""
    pay_basis: str = "monthly"
    basic_salary: float | str = 0
    ot_min_minutes: int | str = 60
    ot_hourly_rate: float | str = 0
    ot_multiplier: float | str = 1
    ot_approval_required: bool = True
    ot_max_hours_month: float | str = 0
    late_grace_minutes: int | str = 10
    late_mark_minutes: int | str = 30
    late_review_minutes: int | str = 30
    permission_hours_month: float | str = 2
    permission_paid: bool = False
    paid_leaves_year: int | str = 12
    casual_leaves_year: int | str = 6
    sick_leaves_year: int | str = 6
    is_default: bool = True
    access: dict[str, bool] = Field(default_factory=dict)


@router.get("/employees/roster", summary="Weekly roster")
def employees_roster(store_id: int = 0, schema_name: str = "", week: str = ""):
    return _guard(lambda: roster_week(store_id, schema_name, week))


@router.post("/employees/roster/assign", summary="Assign one roster day")
def employees_roster_assign(body: RosterAssignBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: assign_roster(store_id, schema_name, body.model_dump()))


@router.post("/employees/roster/copy", summary="Copy the previous week into this draft")
def employees_roster_copy(body: WeekBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: copy_roster(store_id, schema_name, body.model_dump()))


@router.post("/employees/roster/publish", summary="Publish the weekly roster")
def employees_roster_publish(body: WeekBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: publish_roster(store_id, schema_name, body.model_dump()))


@router.post("/employees/roster/fill", summary="Assign one shift to every working day")
def employees_roster_fill(body: FillBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: fill_roster(store_id, schema_name, body.model_dump()))


@router.get("/employees/ot", summary="OT time windows for one work date")
def employees_ot_board(store_id: int = 0, schema_name: str = "", work_date: str = ""):
    return _guard(lambda: ot_board(store_id, schema_name, work_date))


@router.post("/employees/ot/assign", summary="Assign an OT time window")
def employees_ot_assign(body: OtAssignBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: assign_ot(store_id, schema_name, body.model_dump()))


@router.post("/employees/ot/{assignment_id}/remove", summary="Remove an OT time window")
def employees_ot_remove(assignment_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: remove_ot(store_id, schema_name, assignment_id))


@router.get("/employees/permissions", summary="Today permission requests for one work date")
def employees_permissions_board(store_id: int = 0, schema_name: str = "", work_date: str = ""):
    return _guard(lambda: permission_board(store_id, schema_name, work_date))


@router.post("/employees/permissions/assign", summary="Grant a today permission against the scheduled shift")
def employees_permissions_assign(body: PermissionAssignBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: assign_permission(store_id, schema_name, body.model_dump()))


@router.post("/employees/permissions/{permission_id}/remove", summary="Remove a today permission")
def employees_permissions_remove(permission_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: remove_permission(store_id, schema_name, permission_id))


@router.get("/employees/attendance", summary="Attendance for one work date")
def employees_attendance(store_id: int = 0, schema_name: str = "", work_date: str = ""):
    return _guard(lambda: attendance_day(store_id, schema_name, work_date))


@router.post("/employees/attendance/punch", summary="Record an attendance punch")
def employees_attendance_punch(body: PunchBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: punch_attendance(store_id, schema_name, body.model_dump()))


@router.post("/employees/attendance/correct", summary="Correct check-in or check-out")
def employees_attendance_correct(body: PunchBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: correct_attendance(store_id, schema_name, body.model_dump()))


@router.post("/employees/attendance/absent", summary="Mark an employee absent")
def employees_attendance_absent(body: PunchBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: mark_absent(store_id, schema_name, body.model_dump()))


@router.post("/employees/attendance/mark", summary="Save Present and Absent marks for today")
def employees_attendance_mark(body: MarkDayBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: mark_day_attendance(store_id, schema_name, body.model_dump()))


@router.post("/employees/attendance/lock", summary="Lock or reopen an attendance day")
def employees_attendance_lock(body: PunchBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: lock_attendance(store_id, schema_name, body.model_dump()))


@router.get("/employees/leave", summary="Leave requests, balances, and types")
def employees_leave(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: leave_board(store_id, schema_name))


@router.post("/employees/leave/types", summary="Add a leave type")
def employees_leave_type(body: LeaveTypeBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_leave_type(store_id, schema_name, body.model_dump()))


@router.post("/employees/leave/requests", summary="Add a leave request")
def employees_leave_request(body: LeaveRequestBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_leave_request(store_id, schema_name, body.model_dump()))


@router.post("/employees/leave/requests/{request_id}/decide", summary="Approve, reject, or cancel leave")
def employees_leave_decide(request_id: int, body: LeaveRequestBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: decide_leave(store_id, schema_name, request_id, body.model_dump()))


@router.get("/employees/holidays", summary="Holidays and weekly offs")
def employees_holidays(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: holiday_board(store_id, schema_name))


@router.post("/employees/holidays", summary="Add a holiday")
def employees_holiday_save(body: HolidayBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_holiday(store_id, schema_name, body.model_dump()))


@router.post("/employees/holidays/weekly-off", summary="Save an employee's weekly off")
def employees_weekly_off(body: WeeklyOffBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_weekly_off(store_id, schema_name, body.model_dump()))


@router.post("/employees/holidays/exceptions", summary="Override one weekly-off date")
def employees_weekly_exception(body: WeeklyOffBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_weekly_exception(store_id, schema_name, body.model_dump()))


@router.post("/employees/holidays/{holiday_id}/deactivate", summary="Deactivate a holiday")
def employees_holiday_off(holiday_id: int, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: deactivate_holiday(store_id, schema_name, holiday_id))


@router.get("/employees/payroll", summary="Payroll runs and payslips")
def employees_payroll(
    store_id: int = 0,
    schema_name: str = "",
    role: str = "",
    period_start: str = "",
    period_end: str = "",
):
    return _guard(lambda: payroll_board(store_id, schema_name, role, period_start, period_end))


@router.post("/employees/payroll/runs", summary="Create a draft payroll run")
def employees_payroll_create(body: PayrollBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: create_payroll(store_id, schema_name, role, body.model_dump()))


@router.post("/employees/payroll/runs/{run_id}/status", summary="Approve, pay, or discard a payroll run")
def employees_payroll_status(run_id: int, body: PayrollBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: set_payroll_status(store_id, schema_name, role, run_id, body.model_dump()))


@router.get("/employees/documents", summary="Documents and training records")
def employees_documents(store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: documents_board(store_id, schema_name, role))


@router.post("/employees/documents", summary="Save a document or training record")
def employees_document_save(body: DocumentBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: save_document(store_id, schema_name, role, body.model_dump()))


@router.get("/employees/reports", summary="Employee reports")
def employees_reports(store_id: int = 0, schema_name: str = "", role: str = "", report: str = "attendance", start: str = "", end: str = ""):
    return _guard(lambda: reports_board(store_id, schema_name, role, report, start, end))


@router.get("/employees/settings", summary="Departments, designations, and policies")
def employees_settings(store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: settings_board(store_id, schema_name))


@router.post("/employees/settings/departments", summary="Add a department")
def employees_settings_department(body: NamedBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_department(store_id, schema_name, body.model_dump()))


@router.post("/employees/settings/designations", summary="Add a designation")
def employees_settings_designation(body: NamedBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_designation(store_id, schema_name, body.model_dump()))


@router.post("/employees/settings/values", summary="Save one employee setting")
def employees_settings_value(body: NamedBody, store_id: int = 0, schema_name: str = ""):
    return _guard(lambda: save_setting(store_id, schema_name, body.model_dump()))


@router.post("/employees/settings/roles", summary="Create or update a role policy")
def employees_settings_role(body: RolePolicyBody, store_id: int = 0, schema_name: str = "", role: str = ""):
    return _guard(lambda: save_role_policy(store_id, schema_name, role, body.model_dump()))
