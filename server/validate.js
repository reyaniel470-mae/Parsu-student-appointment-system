export const ACTIVE_BOOKING_STATUSES = ["pending", "approved", "serving", "completed"];
export const TRANSITIONS = {
  pending: ["approved", "rejected", "cancelled"],
  approved: ["serving", "cancelled", "no_show"],
  serving: ["completed"],
  completed: [],
  rejected: [],
  cancelled: [],
  no_show: [],
};

export function isPositiveId(value) {
  return /^\d+$/.test(String(value ?? "")) && Number(value) > 0;
}

export function validateRegistration(input = {}) {
  const errors = [];
  const studentNo = String(input.student_no ?? "")
    .trim()
    .toUpperCase();
  const fullName = String(input.full_name ?? "").trim();
  const email = String(input.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(input.password ?? "");
  if (!/^[A-Z0-9-]{4,24}$/.test(studentNo)) errors.push("Enter a valid student number");
  if (fullName.length < 2 || fullName.length > 140) errors.push("Enter your full name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180)
    errors.push("Enter a valid email address");
  if (password.length < 8 || password.length > 128)
    errors.push("Password must contain 8–128 characters");
  return { errors, value: { studentNo, fullName, email, password } };
}

export function validateAppointment(input = {}) {
  const errors = [];
  const officeId = Number(input.office_id);
  const serviceId = Number(input.service_id);
  const scheduleId = Number(input.schedule_id);
  const purpose = String(input.purpose ?? "").trim();
  if (!Number.isInteger(officeId) || officeId < 1) errors.push("Choose an office");
  if (!Number.isInteger(serviceId) || serviceId < 1) errors.push("Choose a service");
  if (!Number.isInteger(scheduleId) || scheduleId < 1) errors.push("Choose an available schedule");
  if (purpose.length < 10 || purpose.length > 1200)
    errors.push("Purpose must be 10–1200 characters");
  return { errors, value: { officeId, serviceId, scheduleId, purpose } };
}

export function validateReview(input = {}) {
  const status = String(input.status ?? "");
  const reason = String(input.reason ?? "").trim();
  const errors = [];
  if (!["approved", "rejected"].includes(status))
    errors.push("Review must approve or reject the appointment");
  if (status === "rejected" && reason.length < 10)
    errors.push("Decline reason must be at least 10 characters");
  if (reason.length > 1200) errors.push("Reason must be 1200 characters or fewer");
  return { errors, value: { status, reason } };
}

export function validateFeedback(input = {}) {
  const rating = Number(input.rating);
  const comment = String(input.comment ?? "").trim();
  const errors = [];
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    errors.push("Rating must be from 1 to 5 stars");
  if (comment.length > 1200) errors.push("Comment must be 1200 characters or fewer");
  return { errors, value: { rating, comment } };
}

export function normalizeDays(value) {
  const days = Number(value);
  return [7, 30, 90].includes(days) ? days : null;
}
