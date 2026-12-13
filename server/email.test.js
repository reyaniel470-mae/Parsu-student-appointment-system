import test from "node:test";
import assert from "node:assert/strict";
import { buildAppointmentEmail, isEmailConfigured, sendEmail } from "./email.js";

const appointment = {
  studentName: "Ari Santos",
  appointmentId: 42,
  officeName: "Registrar",
  serviceName: "Enrollment Certification",
  scheduleDate: "2026-12-03",
  startTime: "09:00",
  queueNumber: "REG-014",
};

test("appointment email contains the event and appointment details", () => {
  const email = buildAppointmentEmail("approved", appointment);
  assert.equal(email.subject, "ParSU Queue: Appointment approved");
  assert.match(email.text, /REG-014/);
  assert.match(email.text, /2026-12-03/);
  assert.match(email.text, /Enrollment Certification/);
});

test("decline email includes the reason and unknown events are rejected", () => {
  const email = buildAppointmentEmail("declined", {
    ...appointment,
    reason: "Missing student ID.",
  });
  assert.match(email.text, /Reason: Missing student ID\./);
  assert.throws(
    () => buildAppointmentEmail("unknown", appointment),
    /Unsupported appointment email event/,
  );
});

test("email configuration requires both Resend settings", () => {
  assert.equal(
    isEmailConfigured({ RESEND_API_KEY: "key", EMAIL_FROM: "ParSU <alerts@example.com>" }),
    true,
  );
  assert.equal(isEmailConfigured({ RESEND_API_KEY: "key" }), false);
});

test("sendEmail posts a plain-text message to Resend", async () => {
  let request;
  await sendEmail(
    { to: "student@example.edu", subject: "Hello", text: "Details" },
    {
      apiKey: "test-key",
      from: "ParSU <alerts@example.com>",
      fetchImpl: async (url, options) => {
        request = { url, options };
        return { ok: true };
      },
    },
  );
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(request.options.body), {
    from: "ParSU <alerts@example.com>",
    to: ["student@example.edu"],
    subject: "Hello",
    text: "Details",
  });
});

test("sendEmail reports missing configuration and provider errors", async () => {
  await assert.rejects(
    sendEmail(
      { to: "student@example.edu", subject: "Hello", text: "Details" },
      {
        apiKey: "",
        from: "",
      },
    ),
    /Set RESEND_API_KEY and EMAIL_FROM/,
  );

  await assert.rejects(
    sendEmail(
      { to: "student@example.edu", subject: "Hello", text: "Details" },
      {
        apiKey: "test-key",
        from: "ParSU <alerts@example.com>",
        fetchImpl: async () => ({ ok: false, status: 422, text: async () => "Invalid sender" }),
      },
    ),
    /Resend rejected the email \(422\): Invalid sender/,
  );
});
