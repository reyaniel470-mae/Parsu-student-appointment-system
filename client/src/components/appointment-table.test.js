import test from "node:test";
import assert from "node:assert/strict";
import { paginateRows, sortAppointmentRows } from "./appointment-table.js";

const rows = [
  {
    appointment_id: 1,
    student_name: "Mikaela Santos",
    office_name: "Registrar",
    service_name: "Records",
    schedule_date: "2026-12-15",
    start_time: "09:00",
    status: "pending",
    purpose: "Enrollment certificate",
  },
  {
    appointment_id: 2,
    student_name: "Amara Villanueva",
    office_name: "Student Affairs",
    service_name: "Organizations",
    schedule_date: "2026-12-14",
    start_time: "10:30",
    status: "approved",
    purpose: "Organization support",
  },
];

test("appointment rows sort by selected columns in either direction without mutating input", () => {
  const ascending = sortAppointmentRows(rows, { key: "student", direction: "asc" });
  const descending = sortAppointmentRows(rows, { key: "student", direction: "desc" });

  assert.deepEqual(
    ascending.map((item) => item.appointment_id),
    [2, 1],
  );
  assert.deepEqual(
    descending.map((item) => item.appointment_id),
    [1, 2],
  );
  assert.deepEqual(
    rows.map((item) => item.appointment_id),
    [1, 2],
  );
});

test("appointment pagination reports the selected range and clamps stale page numbers", () => {
  const firstPage = paginateRows(rows, 1, 1);
  const lastPage = paginateRows(rows, 8, 1);
  const emptyPage = paginateRows([], 1, 10);

  assert.deepEqual(firstPage, { items: [rows[0]], page: 1, pageCount: 2, start: 1, end: 1 });
  assert.deepEqual(lastPage, { items: [rows[1]], page: 2, pageCount: 2, start: 2, end: 2 });
  assert.deepEqual(emptyPage, { items: [], page: 1, pageCount: 1, start: 0, end: 0 });
});
