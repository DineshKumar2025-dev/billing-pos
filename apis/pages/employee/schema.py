"""Create employee-management tables.

New stores get these tables from sql/create_store_schema.sql.
POST /employees/ensure-schema remains for a store created before that.
Dashboard routes do not call this.
"""

from __future__ import annotations

import psycopg
from psycopg import sql

from db import connect
from pages.employee.query import EmployeeError, _valid_schema

EMPLOYEE_TABLES = (
    "emp_departments",
    "emp_designations",
    "emp_shifts",
    "emp_shift_breaks",
    "emp_schedules",
    "emp_shift_swaps",
    "emp_attendance",
    "emp_attendance_breaks",
    "emp_leave_types",
    "emp_leave_balances",
    "emp_leave_requests",
    "emp_holidays",
    "emp_salary_structures",
    "emp_salary_components",
    "emp_advances",
    "emp_payslips",
    "emp_payslip_lines",
    "emp_documents",
    "emp_settings",
    "emp_status_history",
    "emp_shift_history",
    "emp_shift_versions",
    "emp_shift_departments",
    "emp_shift_designations",
    "emp_shift_events",
    "emp_roster_changes",
    "emp_attendance_punches",
    "emp_attendance_corrections",
    "emp_leave_transactions",
    "emp_weekly_off_exceptions",
    "emp_ot_assignments",
    "emp_day_permissions",
    "emp_payroll_runs",
    "emp_role_policies",
)

STAFF_COLUMNS = (
    "full_name",
    "phone",
    "date_of_birth",
    "gender",
    "address",
    "department_id",
    "designation_id",
    "shift_preference",
    "default_shift_id",
    "photo_path",
    "email",
    "emergency_name",
    "emergency_phone",
    "employment_type",
    "reporting_manager_id",
    "weekly_off",
    "shift_effective_from",
    "exit_date",
    "staff_code",
)

_TABLES = (
    """
    CREATE TABLE IF NOT EXISTS {}.emp_departments (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_departments_name_key UNIQUE (name)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_designations (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        department_id BIGINT,
        name VARCHAR(80) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_designations_department_fkey
            FOREIGN KEY (department_id) REFERENCES {}.emp_departments (id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_role_policies (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        designation_id BIGINT,
        name VARCHAR(80) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        pay_basis VARCHAR(20) NOT NULL DEFAULT 'monthly',
        basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0,
        ot_min_minutes INTEGER NOT NULL DEFAULT 60,
        ot_hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
        ot_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1,
        ot_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
        ot_max_hours_month NUMERIC(8,2) NOT NULL DEFAULT 0,
        late_grace_minutes INTEGER NOT NULL DEFAULT 10,
        late_mark_minutes INTEGER NOT NULL DEFAULT 30,
        late_review_minutes INTEGER NOT NULL DEFAULT 30,
        permission_hours_month NUMERIC(8,2) NOT NULL DEFAULT 2,
        permission_paid BOOLEAN NOT NULL DEFAULT FALSE,
        paid_leaves_year INTEGER NOT NULL DEFAULT 12,
        casual_leaves_year INTEGER NOT NULL DEFAULT 6,
        sick_leaves_year INTEGER NOT NULL DEFAULT 6,
        is_default BOOLEAN NOT NULL DEFAULT TRUE,
        access_permissions TEXT NOT NULL DEFAULT '{}',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_role_policies_name_key UNIQUE (name),
        CONSTRAINT emp_role_policies_pay_basis_check
            CHECK (pay_basis IN ('monthly', 'daily', 'hourly', 'per_shift')),
        CONSTRAINT emp_role_policies_designation_fkey
            FOREIGN KEY (designation_id) REFERENCES {}.emp_designations (id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shifts (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        break_minutes INTEGER NOT NULL DEFAULT 0,
        grace_in_minutes INTEGER NOT NULL DEFAULT 0,
        grace_out_minutes INTEGER NOT NULL DEFAULT 0,
        crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        notes TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_shifts_name_key UNIQUE (name)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_breaks (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        shift_id BIGINT NOT NULL,
        label VARCHAR(40) NOT NULL DEFAULT 'Break',
        break_start TIME NOT NULL,
        break_end TIME NOT NULL,
        CONSTRAINT emp_shift_breaks_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_schedules (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        shift_id BIGINT,
        branch_id BIGINT,
        is_weekly_off BOOLEAN NOT NULL DEFAULT FALSE,
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_schedules_staff_date_key UNIQUE (staff_id, work_date),
        CONSTRAINT emp_schedules_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_schedules_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE SET NULL,
        CONSTRAINT emp_schedules_branch_fkey
            FOREIGN KEY (branch_id) REFERENCES {}.branches (id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_swaps (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        schedule_id BIGINT NOT NULL,
        from_staff_id BIGINT NOT NULL,
        to_staff_id BIGINT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_shift_swaps_status_check
            CHECK (status IN ('pending', 'approved', 'rejected')),
        CONSTRAINT emp_shift_swaps_schedule_fkey
            FOREIGN KEY (schedule_id) REFERENCES {}.emp_schedules (id),
        CONSTRAINT emp_shift_swaps_from_fkey
            FOREIGN KEY (from_staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_shift_swaps_to_fkey
            FOREIGN KEY (to_staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_attendance (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        check_in TIMESTAMPTZ,
        check_out TIMESTAMPTZ,
        status VARCHAR(20) NOT NULL DEFAULT 'present',
        late_minutes INTEGER NOT NULL DEFAULT 0,
        early_minutes INTEGER NOT NULL DEFAULT 0,
        overtime_minutes INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_attendance_staff_date_key UNIQUE (staff_id, work_date),
        CONSTRAINT emp_attendance_status_check
            CHECK (status IN ('present', 'absent', 'leave', 'late')),
        CONSTRAINT emp_attendance_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_attendance_breaks (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        attendance_id BIGINT NOT NULL,
        break_start TIMESTAMPTZ NOT NULL,
        break_end TIMESTAMPTZ,
        CONSTRAINT emp_attendance_breaks_attendance_fkey
            FOREIGN KEY (attendance_id) REFERENCES {}.emp_attendance (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_leave_types (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        days_per_year NUMERIC(6,2) NOT NULL DEFAULT 0,
        is_paid BOOLEAN NOT NULL DEFAULT TRUE,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        CONSTRAINT emp_leave_types_name_key UNIQUE (name)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_leave_balances (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        leave_type_id BIGINT NOT NULL,
        year INTEGER NOT NULL,
        allocated NUMERIC(6,2) NOT NULL DEFAULT 0,
        used NUMERIC(6,2) NOT NULL DEFAULT 0,
        CONSTRAINT emp_leave_balances_key UNIQUE (staff_id, leave_type_id, year),
        CONSTRAINT emp_leave_balances_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_leave_balances_type_fkey
            FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_leave_requests (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        leave_type_id BIGINT NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        days NUMERIC(6,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        reason TEXT NOT NULL DEFAULT '',
        reviewed_by BIGINT,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_leave_requests_status_check
            CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
        CONSTRAINT emp_leave_requests_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_leave_requests_type_fkey
            FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id),
        CONSTRAINT emp_leave_requests_reviewer_fkey
            FOREIGN KEY (reviewed_by) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_holidays (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        holiday_date DATE NOT NULL,
        kind VARCHAR(20) NOT NULL DEFAULT 'public',
        branch_id BIGINT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        CONSTRAINT emp_holidays_kind_check
            CHECK (kind IN ('public', 'festival', 'branch')),
        CONSTRAINT emp_holidays_branch_fkey
            FOREIGN KEY (branch_id) REFERENCES {}.branches (id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_salary_structures (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
        basic NUMERIC(12,2) NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        note TEXT NOT NULL DEFAULT '',
        CONSTRAINT emp_salary_structures_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_salary_components (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        structure_id BIGINT NOT NULL,
        name VARCHAR(80) NOT NULL,
        kind VARCHAR(20) NOT NULL,
        amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        is_percent BOOLEAN NOT NULL DEFAULT FALSE,
        CONSTRAINT emp_salary_components_kind_check
            CHECK (kind IN ('earning', 'deduction')),
        CONSTRAINT emp_salary_components_structure_fkey
            FOREIGN KEY (structure_id) REFERENCES {}.emp_salary_structures (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_advances (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        balance NUMERIC(12,2) NOT NULL DEFAULT 0,
        issued_on DATE NOT NULL DEFAULT CURRENT_DATE,
        note TEXT NOT NULL DEFAULT '',
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        CONSTRAINT emp_advances_status_check CHECK (status IN ('open', 'closed')),
        CONSTRAINT emp_advances_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_payslips (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        gross NUMERIC(12,2) NOT NULL DEFAULT 0,
        deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
        advance_recovery NUMERIC(12,2) NOT NULL DEFAULT 0,
        net NUMERIC(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_payslips_status_check CHECK (status IN ('draft', 'paid')),
        CONSTRAINT emp_payslips_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_payslip_lines (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        payslip_id BIGINT NOT NULL,
        name VARCHAR(80) NOT NULL,
        kind VARCHAR(20) NOT NULL,
        amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        CONSTRAINT emp_payslip_lines_kind_check
            CHECK (kind IN ('earning', 'deduction')),
        CONSTRAINT emp_payslip_lines_payslip_fkey
            FOREIGN KEY (payslip_id) REFERENCES {}.emp_payslips (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_documents (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        doc_type VARCHAR(40) NOT NULL,
        title VARCHAR(160) NOT NULL,
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        stored_path TEXT NOT NULL DEFAULT '',
        uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_documents_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_status_history (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        status VARCHAR(20) NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_status_history_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_history (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        shift_preference VARCHAR(20) NOT NULL DEFAULT 'flexible',
        default_shift_id BIGINT,
        weekly_off VARCHAR(40) NOT NULL DEFAULT '',
        effective_from DATE,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_shift_history_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_settings (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        setting_key VARCHAR(80) NOT NULL,
        setting_value TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_settings_key UNIQUE (setting_key)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_versions (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        shift_id BIGINT NOT NULL,
        version_no INTEGER NOT NULL,
        effective_from DATE NOT NULL,
        effective_to DATE,
        name VARCHAR(80) NOT NULL,
        code VARCHAR(20) NOT NULL DEFAULT '',
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
        unpaid_break_minutes INTEGER NOT NULL DEFAULT 0,
        paid_break_minutes INTEGER NOT NULL DEFAULT 0,
        grace_in_minutes INTEGER NOT NULL DEFAULT 0,
        early_in_minutes INTEGER NOT NULL DEFAULT 0,
        late_out_minutes INTEGER NOT NULL DEFAULT 0,
        min_working_minutes INTEGER NOT NULL DEFAULT 0,
        half_day_minutes INTEGER,
        overtime_eligible BOOLEAN NOT NULL DEFAULT FALSE,
        overtime_after_minutes INTEGER NOT NULL DEFAULT 0,
        auto_absent BOOLEAN,
        breaks JSONB NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_shift_versions_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE RESTRICT,
        CONSTRAINT emp_shift_versions_shift_no_key UNIQUE (shift_id, version_no)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_departments (
        shift_id BIGINT NOT NULL,
        department_id BIGINT NOT NULL,
        PRIMARY KEY (shift_id, department_id),
        CONSTRAINT emp_shift_departments_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE,
        CONSTRAINT emp_shift_departments_department_fkey
            FOREIGN KEY (department_id) REFERENCES {}.emp_departments (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_designations (
        shift_id BIGINT NOT NULL,
        designation_id BIGINT NOT NULL,
        PRIMARY KEY (shift_id, designation_id),
        CONSTRAINT emp_shift_designations_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE CASCADE,
        CONSTRAINT emp_shift_designations_designation_fkey
            FOREIGN KEY (designation_id) REFERENCES {}.emp_designations (id) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_shift_events (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        shift_id BIGINT NOT NULL,
        event VARCHAR(40) NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_shift_events_shift_fkey
            FOREIGN KEY (shift_id) REFERENCES {}.emp_shifts (id) ON DELETE RESTRICT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_roster_changes (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        schedule_id BIGINT,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        old_value TEXT NOT NULL DEFAULT '',
        new_value TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_roster_changes_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_roster_changes_schedule_fkey
            FOREIGN KEY (schedule_id) REFERENCES {}.emp_schedules (id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_attendance_punches (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        event_type VARCHAR(20) NOT NULL,
        punched_at TIMESTAMPTZ NOT NULL,
        source VARCHAR(40) NOT NULL DEFAULT 'manager',
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_attendance_punches_type_check
            CHECK (event_type IN ('in', 'out', 'break_start', 'break_end')),
        CONSTRAINT emp_attendance_punches_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_attendance_corrections (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        field_name VARCHAR(40) NOT NULL,
        old_value TEXT NOT NULL DEFAULT '',
        new_value TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_attendance_corrections_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_leave_transactions (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        leave_type_id BIGINT NOT NULL,
        request_id BIGINT,
        year INTEGER NOT NULL,
        kind VARCHAR(20) NOT NULL,
        days NUMERIC(6,2) NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_leave_transactions_kind_check
            CHECK (kind IN ('credit', 'debit', 'reversal')),
        CONSTRAINT emp_leave_transactions_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id),
        CONSTRAINT emp_leave_transactions_type_fkey
            FOREIGN KEY (leave_type_id) REFERENCES {}.emp_leave_types (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_weekly_off_exceptions (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        staff_id BIGINT NOT NULL,
        work_date DATE NOT NULL,
        is_off BOOLEAN NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        CONSTRAINT emp_weekly_off_exceptions_key UNIQUE (staff_id, work_date),
        CONSTRAINT emp_weekly_off_exceptions_staff_fkey
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id)
    )
    """,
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
            FOREIGN KEY (staff_id) REFERENCES {}.staff (id) ON DELETE CASCADE,
        CONSTRAINT emp_ot_assignments_pay_mode_check
            CHECK (pay_mode IN ('hourly', 'fixed'))
    )
    """,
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
    """,
    """
    CREATE TABLE IF NOT EXISTS {}.emp_payroll_runs (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT emp_payroll_runs_status_check
            CHECK (status IN ('draft', 'approved', 'paid'))
    )
    """,
)

_INDEXES = (
    "CREATE INDEX IF NOT EXISTS emp_schedules_work_date_idx ON {}.emp_schedules (work_date)",
    "CREATE INDEX IF NOT EXISTS emp_attendance_work_date_idx ON {}.emp_attendance (work_date)",
    "CREATE INDEX IF NOT EXISTS emp_leave_requests_dates_idx ON {}.emp_leave_requests (start_date, end_date)",
    "CREATE INDEX IF NOT EXISTS emp_ot_assignments_day_idx ON {}.emp_ot_assignments (work_date, staff_id)",
    "CREATE INDEX IF NOT EXISTS emp_day_permissions_day_idx ON {}.emp_day_permissions (work_date, staff_id)",
    "CREATE UNIQUE INDEX IF NOT EXISTS emp_salary_one_active_idx ON {}.emp_salary_structures (staff_id) WHERE is_active",
)

_LATE_INDEXES = (
    "CREATE UNIQUE INDEX IF NOT EXISTS staff_code_key ON {}.staff (staff_code) WHERE staff_code IS NOT NULL AND staff_code <> ''",
    "CREATE UNIQUE INDEX IF NOT EXISTS emp_shifts_code_key ON {}.emp_shifts (upper(code)) WHERE code <> ''",
    "CREATE INDEX IF NOT EXISTS emp_shift_events_shift_idx ON {}.emp_shift_events (shift_id, changed_at)",
    "CREATE INDEX IF NOT EXISTS emp_attendance_punches_day_idx ON {}.emp_attendance_punches (staff_id, work_date)",
    "CREATE INDEX IF NOT EXISTS emp_leave_tx_staff_idx ON {}.emp_leave_transactions (staff_id, year)",
)

_STAFF_COLUMNS = (
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS full_name TEXT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS phone VARCHAR(20)",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS date_of_birth DATE",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS gender VARCHAR(20)",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS address TEXT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS department_id BIGINT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS designation_id BIGINT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS shift_preference VARCHAR(20) NOT NULL DEFAULT 'flexible'",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS default_shift_id BIGINT",
    "ALTER TABLE {}.staff ALTER COLUMN status TYPE VARCHAR(20)",
    "ALTER TABLE {}.staff ALTER COLUMN designation TYPE VARCHAR(80)",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS photo_path TEXT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS email TEXT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS emergency_name TEXT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS emergency_phone VARCHAR(20)",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS employment_type VARCHAR(20)",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS reporting_manager_id BIGINT",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS weekly_off VARCHAR(40) NOT NULL DEFAULT ''",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS shift_effective_from DATE",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS exit_date DATE",
    "ALTER TABLE {}.staff ADD COLUMN IF NOT EXISTS staff_code VARCHAR(20)",
    "ALTER TABLE {}.emp_salary_structures ADD COLUMN IF NOT EXISTS pay_basis VARCHAR(20) NOT NULL DEFAULT 'monthly'",
    "ALTER TABLE {}.emp_salary_structures ADD COLUMN IF NOT EXISTS allowances NUMERIC(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS code VARCHAR(20) NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS color VARCHAR(20) NOT NULL DEFAULT '#1d4ed8'",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS early_in_minutes INTEGER NOT NULL DEFAULT 30",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS late_out_minutes INTEGER NOT NULL DEFAULT 60",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS min_working_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS half_day_minutes INTEGER",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS overtime_eligible BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS overtime_after_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS auto_absent BOOLEAN",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS allow_swaps BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS require_swap_approval BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS min_rest_minutes INTEGER",
    "ALTER TABLE {}.emp_shifts ADD COLUMN IF NOT EXISTS current_version_id BIGINT",
    "ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE {}.emp_shift_breaks ADD COLUMN IF NOT EXISTS is_flexible BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE {}.emp_shift_breaks ALTER COLUMN break_start DROP NOT NULL",
    "ALTER TABLE {}.emp_shift_breaks ALTER COLUMN break_end DROP NOT NULL",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS shift_version_id BIGINT",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'draft'",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS start_override TIME",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS end_override TIME",
    "ALTER TABLE {}.emp_schedules ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ",
    "ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS shift_version_id BIGINT",
    "ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS scheduled_shift_id BIGINT",
    "ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS net_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS break_minutes INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_attendance ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE {}.emp_attendance_breaks ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE",
    "ALTER TABLE {}.emp_leave_types ADD COLUMN IF NOT EXISTS code VARCHAR(20) NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_holidays ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT TRUE",
    "ALTER TABLE {}.emp_holidays ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS issue_date DATE",
    "ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS expiry_date DATE",
    "ALTER TABLE {}.emp_documents ADD COLUMN IF NOT EXISTS record_status VARCHAR(20) NOT NULL DEFAULT 'active'",
    "ALTER TABLE {}.emp_payslips ADD COLUMN IF NOT EXISTS payroll_run_id BIGINT",
    "ALTER TABLE {}.emp_payslips ADD COLUMN IF NOT EXISTS explanation TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE {}.emp_advances ADD COLUMN IF NOT EXISTS installment NUMERIC(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0",
    "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS pay_mode VARCHAR(20) NOT NULL DEFAULT 'hourly'",
    "ALTER TABLE {}.emp_ot_assignments ADD COLUMN IF NOT EXISTS fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0",
)


def _exec(conn, schema: str, statement: str) -> None:
    count = statement.count("{}")
    conn.execute(sql.SQL(statement).format(*(sql.Identifier(schema) for _ in range(count))))


def _has_constraint(conn, schema: str, table: str, name: str) -> bool:
    row = conn.execute(
        """
        SELECT 1
        FROM pg_constraint AS c
        JOIN pg_class AS t ON t.oid = c.conrelid
        JOIN pg_namespace AS n ON n.oid = t.relnamespace
        WHERE n.nspname = %s AND t.relname = %s AND c.conname = %s
        """,
        (schema, table, name),
    ).fetchone()
    return row is not None


def _replace_check(conn, schema: str, table: str, name: str, expression: str) -> None:
    conn.execute(
        sql.SQL("ALTER TABLE {}.{} DROP CONSTRAINT IF EXISTS {}").format(
            sql.Identifier(schema),
            sql.Identifier(table),
            sql.Identifier(name),
        )
    )
    conn.execute(
        sql.SQL(f"ALTER TABLE {{}}.{{}} ADD CONSTRAINT {{}} CHECK ({expression})").format(
            sql.Identifier(schema),
            sql.Identifier(table),
            sql.Identifier(name),
        )
    )


def _add_fk(conn, schema: str, table: str, constraint: str, column: str, ref_table: str, on_delete: str) -> None:
    if _has_constraint(conn, schema, table, constraint):
        return
    conn.execute(
        sql.SQL(
            "ALTER TABLE {}.{} ADD CONSTRAINT {} FOREIGN KEY ({}) REFERENCES {}.{} (id) " + on_delete
        ).format(
            sql.Identifier(schema),
            sql.Identifier(table),
            sql.Identifier(constraint),
            sql.Identifier(column),
            sql.Identifier(schema),
            sql.Identifier(ref_table),
        )
    )


def _apply(conn, schema: str) -> None:
    try:
        for statement in _TABLES:
            _exec(conn, schema, statement)
        for statement in _INDEXES:
            _exec(conn, schema, statement)
        for statement in _STAFF_COLUMNS:
            _exec(conn, schema, statement)
        for statement in _LATE_INDEXES:
            _exec(conn, schema, statement)
    except psycopg.errors.UndefinedTable as exc:
        raise EmployeeError("The staff table is not in this store yet.") from exc
    if not _has_constraint(conn, schema, "staff", "staff_shift_preference_check"):
        _exec(
            conn,
            schema,
            """
            ALTER TABLE {}.staff
            ADD CONSTRAINT staff_shift_preference_check
            CHECK (shift_preference IN ('fixed', 'rotational', 'flexible'))
            """,
        )
    _add_fk(conn, schema, "staff", "staff_department_fkey", "department_id", "emp_departments", "ON DELETE SET NULL")
    _add_fk(conn, schema, "staff", "staff_designation_fkey", "designation_id", "emp_designations", "ON DELETE SET NULL")
    _add_fk(conn, schema, "staff", "staff_default_shift_fkey", "default_shift_id", "emp_shifts", "ON DELETE SET NULL")
    _add_fk(conn, schema, "staff", "staff_manager_fkey", "reporting_manager_id", "staff", "ON DELETE SET NULL")
    _add_fk(conn, schema, "emp_shifts", "emp_shifts_current_version_fkey", "current_version_id", "emp_shift_versions", "ON DELETE SET NULL")
    _add_fk(conn, schema, "emp_schedules", "emp_schedules_version_fkey", "shift_version_id", "emp_shift_versions", "ON DELETE SET NULL")
    _add_fk(conn, schema, "emp_attendance", "emp_attendance_version_fkey", "shift_version_id", "emp_shift_versions", "ON DELETE SET NULL")
    _replace_check(conn, schema, "emp_attendance", "emp_attendance_status_check", "status IN ('present', 'absent', 'leave', 'late', 'half_day', 'incomplete', 'on_break')")
    _replace_check(conn, schema, "emp_payslips", "emp_payslips_status_check", "status IN ('draft', 'approved', 'paid')")
    _replace_check(conn, schema, "emp_schedules", "emp_schedules_status_check", "status IN ('draft', 'published')")


def _present(conn, schema: str) -> dict:
    tables = conn.execute(
        """
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = %s AND table_name = ANY(%s)
        ORDER BY table_name
        """,
        (schema, list(EMPLOYEE_TABLES)),
    ).fetchall()
    columns = conn.execute(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = %s AND table_name = 'staff' AND column_name = ANY(%s)
        ORDER BY column_name
        """,
        (schema, list(STAFF_COLUMNS)),
    ).fetchall()
    return {
        "schema_name": schema,
        "tables": [row[0] for row in tables],
        "staff_columns": [row[0] for row in columns],
    }


def ensure_employee_schema(schema_name: str) -> dict:
    schema = (schema_name or "").strip()
    if not _valid_schema(schema):
        raise EmployeeError("Enter the store schema name. Every branch in that store uses this schema.")

    conn = connect("billing")
    try:
        row = conn.execute(
            "SELECT 1 FROM superadmin.store WHERE schema_name = %s",
            (schema,),
        ).fetchone()
        if not row:
            raise EmployeeError("No store uses that schema.")
        _apply(conn, schema)
        conn.commit()
        report = _present(conn, schema)
    except EmployeeError:
        conn.rollback()
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
    report["ensured"] = True
    return report
