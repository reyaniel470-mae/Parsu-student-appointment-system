const appointmentEmailCopy = {
  booking_submitted: {
    subject: "Appointment request received",
    status: "Your appointment request has been submitted and is waiting for office review.",
  },
  approved: {
    subject: "Appointment approved",
    status: "Your appointment request has been approved.",
  },
  declined: {
    subject: "Appointment not approved",
    status: "Your appointment request was not approved.",
  },
  called: {
    subject: "Please proceed to the counter",
    status: "Your queue number is now being served. Please proceed to the office counter.",
  },
  completed: {
    subject: "Visit completed",
    status: "Your visit is complete. You can share feedback in ParSU Queue.",
  },
};

export function isEmailConfigured(env = process.env) {
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}

export function buildAppointmentEmail(event, appointment) {
  const copy = appointmentEmailCopy[event];
  if (!copy) throw new Error(`Unsupported appointment email event: ${event}`);

  const lines = [
    `Hello ${appointment.studentName},`,
    "",
    copy.status,
    "",
    `Appointment: #${appointment.appointmentId}`,
    `Office: ${appointment.officeName}`,
    `Service: ${appointment.serviceName}`,
    `Date: ${appointment.scheduleDate}`,
    `Time: ${appointment.startTime}`,
  ];

  if (appointment.queueNumber) lines.push(`Queue number: ${appointment.queueNumber}`);
  if (event === "declined" && appointment.reason) lines.push(`Reason: ${appointment.reason}`);
  lines.push("", "This is an automated message from ParSU Queue.");

  return {
    subject: `ParSU Queue: ${copy.subject}`,
    text: lines.join("\n"),
  };
}

export async function sendEmail(
  { to, subject, text },
  {
    apiKey = process.env.RESEND_API_KEY,
    from = process.env.EMAIL_FROM,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  if (!apiKey || !from) {
    throw new Error("Email is not configured. Set RESEND_API_KEY and EMAIL_FROM.");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Email sending requires a Fetch API implementation.");
  }

  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`Resend rejected the email (${response.status}): ${details}`);
  }
}
