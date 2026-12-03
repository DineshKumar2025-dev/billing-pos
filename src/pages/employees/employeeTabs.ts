export const EMPLOYEE_TABS = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    title: 'Dashboard',
    detail: 'How many people you have, who is working, who is absent or on leave, and what is coming up.',
  },
  {
    id: 'employees',
    label: 'Employees',
    title: 'Employees',
    detail: 'Employee list, add employee, edit profile, employment details, and deactivate. The default shift preference is saved on the employee. The day roster is saved in Scheduling.',
  },
  {
    id: 'shifts',
    label: 'Shifts',
    title: 'Shifts',
    detail: 'Shift timings, OT time windows for a day, and the weekly roster.',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    title: 'Attendance',
    detail: 'Daily attendance, calendar history monitoring, leave requests, and holidays.',
  },
  {
    id: 'payroll',
    label: 'Payroll',
    title: 'Payroll',
    detail: 'Salary, OT for the month, deductions, and payslips. Create the month draft last so total income includes scheduled overtime.',
  },
  // {
  //   id: 'documents',
  //   label: 'Documents',
  //   title: 'Documents',
  //   detail: 'Employee ID proofs, agreements, and certificates.',
  // },
  // {
  //   id: 'reports',
  //   label: 'Reports',
  //   title: 'Reports',
  //   detail: 'Attendance reports, employee reports, and payroll reports.',
  // },
  {
    id: 'settings',
    label: 'Settings',
    title: 'Settings',
    detail: 'Departments, designations, leave policies, attendance rules, and payroll settings.',
  },
] as const;

export type EmployeeTabId = (typeof EMPLOYEE_TABS)[number]['id'];

export type EmployeeFocus = 'roster' | 'ot' | 'attendance' | 'history' | 'leave' | 'holidays';
