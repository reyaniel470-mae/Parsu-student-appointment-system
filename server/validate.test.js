import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_BOOKING_STATUSES,
  TRANSITIONS,
  isPositiveId,
  normalizeDays,
  validateAppointment,
  validateFeedback,
  validateRegistration,
  validateReview,
} from "./validate.js";

test("student registration does not require program or year level", () => {
  const result = validateRegistration({
    student_no: "2023-0001",
    full_name: "Ari Santos",
    email: "ari@example.edu",
    password: "parsu2026",
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.studentNo, "2023-0001");
  assert.equal("program" in result.value, false);
  assert.equal("yearLevel" in result.value, false);
  assert.ok(validateRegistration({}).errors.length);
});

test("appointment purpose and foreign keys are validated", () => {
  assert.equal(
    validateAppointment({
      office_id: 1,
      service_id: 2,
      schedule_id: 3,
      purpose: "Request a transcript copy",
    }).errors.length,
    0,
  );
  assert.ok(
    validateAppointment({ office_id: 1, service_id: 2, schedule_id: 3, purpose: "hi" }).errors
      .length,
  );
});

test("decline reasons shorter than ten characters are refused", () => {
  assert.ok(validateReview({ status: "rejected", reason: "Not now" }).errors.length);
  assert.equal(
    validateReview({ status: "rejected", reason: "Please attach your current student ID." }).errors
      .length,
    0,
  );
});

test("feedback rating is restricted to one through five stars", () => {
  assert.equal(validateFeedback({ rating: 5, comment: "Helpful service" }).errors.length, 0);
  assert.ok(validateFeedback({ rating: 6 }).errors.length);
});

test("lifecycle edges and range selections are explicit", () => {
  assert.deepEqual(TRANSITIONS.pending, ["approved", "rejected", "cancelled"]);
  assert.deepEqual(TRANSITIONS.serving, ["completed"]);
  assert.deepEqual(TRANSITIONS.completed, []);
  assert.deepEqual(ACTIVE_BOOKING_STATUSES, ["pending", "approved", "serving", "completed"]);
  assert.equal(normalizeDays("30"), 30);
  assert.equal(normalizeDays("14"), null);
  assert.equal(isPositiveId("42"), true);
  assert.equal(isPositiveId("1 OR 1=1"), false);
});
