import "dotenv/config";
import express from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { fileURLToPath } from "node:url";
import { pingDatabase, pool } from "./db.js";
import { buildAppointmentEmail, isEmailConfigured, sendEmail } from "./email.js";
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
import { canAccessOffice, staffOfficeFilter } from "./authorization.js";
import { validateOfficePayload, validateServicePayload } from "./admin-validation.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
const port = Number(process.env.PORT || 3000);
const allowedClientOrigin = process.env.CLIENT_URL?.replace(/\/+$/, "");
const phDate = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const phTime = () =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Manila",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
const publicAccount = (account) => ({
  account_id: account.account_id,
  role: account.role,
  full_name: account.full_name,
  email: account.email,
  student_no: account.student_no,
  staff_no: account.staff_no,
  office_id: account.office_id,
  is_active: Boolean(account.is_active),
});
const httpError = (status, message) => Object.assign(new Error(message), { status });
const tokenDigest = (token) => crypto.createHash("sha256").update(token).digest("hex");
const isStaff = (user) => user?.role === "staff" || user?.role === "admin";
const paramId = (value) => (isPositiveId(value) ? Number(value) : null);

async function transaction(work) {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    const result = await work(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}

async function requireAuth(req, res, next) {
  const token = req.get("authorization")?.match(/^Bearer\s+([\w-]+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: "Sign in to continue." });
  try {
    const { rows: rows } = await pool.query(
      `SELECT a.* FROM sessions s JOIN accounts a ON a.account_id = s.account_id
       WHERE s.token_hash = $1 AND s.expires_at > CURRENT_TIMESTAMP AND a.is_active=TRUE LIMIT 1`,
      [tokenDigest(token)],
    );
    if (!rows.length)
      return res
        .status(401)
        .json({ error: "Your session is invalid or your account is inactive. Sign in again." });
    req.user = rows[0];
    req.sessionTokenHash = tokenDigest(token);
    return next();
  } catch (error) {
    return next(error);
  }
}

function requireRoles(...roles) {
  return (req, res, next) => {
    const allowed =
      roles.includes(req.user?.role) || (req.user?.role === "admin" && roles.includes("staff"));
    if (!allowed)
      return res.status(403).json({ error: "This action is not allowed for your role." });
    return next();
  };
}

function requireOfficeAccess(req, res, officeId) {
  if (isStaff(req.user) && !canAccessOffice(req.user, officeId)) {
    res.status(403).json({ error: "You may access only your assigned office." });
    return false;
  }
  return true;
}

async function notify(connection, accountId, appointmentId, type, title, message) {
  await connection.query(
    `INSERT INTO notifications (account_id, appointment_id, notification_type, title, message)
     VALUES ($1, $2, $3, $4, $5)`,
    [accountId, appointmentId || null, type, title, message],
  );
}

async function emailAppointmentStudent(appointmentId, event, reason = "") {
  if (!isEmailConfigured()) {
    console.warn(
      `Email alert for appointment ${appointmentId} was not sent: configure RESEND_API_KEY and EMAIL_FROM.`,
    );
    return;
  }

  try {
    const { rows: rows } = await pool.query(
      `SELECT st.email, st.full_name, a.appointment_id, a.queue_number,
              sv.service_name, o.office_name, sc.schedule_date, sc.start_time
       FROM appointments a
       JOIN accounts st ON st.account_id = a.student_id
       JOIN services sv ON sv.service_id = a.service_id
       JOIN offices o ON o.office_id = a.office_id
       JOIN schedules sc ON sc.schedule_id = a.schedule_id
       WHERE a.appointment_id = $1 LIMIT 1`,
      [appointmentId],
    );
    if (!rows.length) throw new Error("Appointment details were not found.");

    const row = rows[0];
    const { subject, text } = buildAppointmentEmail(event, {
      studentName: row.full_name,
      appointmentId: row.appointment_id,
      officeName: row.office_name,
      serviceName: row.service_name,
      scheduleDate: String(row.schedule_date).slice(0, 10),
      startTime: String(row.start_time).slice(0, 5),
      queueNumber: row.queue_number,
      reason,
    });
    await sendEmail({ to: row.email, subject, text });
  } catch (error) {
    console.error(`Could not send ${event} email for appointment ${appointmentId}:`, error.message);
  }
}

async function notifyOfficeStaff(connection, officeId, appointmentId) {
  const { rows: accounts } = await connection.query(
    `SELECT account_id FROM accounts WHERE is_active=TRUE AND
     (role = 'admin' OR (role = 'staff' AND office_id = $1))`,
    [officeId],
  );
  for (const account of accounts) {
    await notify(
      connection,
      account.account_id,
      appointmentId,
      "new_request",
      "New appointment request",
      "A student submitted an appointment request for your office.",
    );
  }
}

const appointmentSelect = `
  SELECT a.appointment_id, a.student_id, st.full_name AS student_name, st.student_no,
         a.service_id, sv.service_name, sv.service_code, a.office_id, o.office_name, o.office_code,
         a.schedule_id, sc.schedule_date, sc.start_time, sc.end_time, a.purpose, a.status,
         a.queue_number, a.queue_date, a.rejection_reason, a.reviewed_by, rv.full_name AS reviewer_name,
         a.reviewed_at, a.called_by, a.called_at, a.completed_by, a.completed_at, a.created_at,
         f.rating AS feedback_rating, f.comment AS feedback_comment
  FROM appointments a
  JOIN accounts st ON st.account_id = a.student_id
  JOIN services sv ON sv.service_id = a.service_id
  JOIN offices o ON o.office_id = a.office_id
  JOIN schedules sc ON sc.schedule_id = a.schedule_id
  LEFT JOIN accounts rv ON rv.account_id = a.reviewed_by
  LEFT JOIN feedback f ON f.appointment_id = a.appointment_id`;

app.disable("x-powered-by");
app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && origin === allowedClientOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedClientOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    if (!origin || origin !== allowedClientOrigin)
      return res.status(403).json({ error: "Origin is not allowed." });
    return res.sendStatus(204);
  }
  return next();
});
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  return next();
});

app.get("/api/health", async (_req, res) => {
  try {
    await pingDatabase();
    res.json({ ok: true, database: "ready", time: new Date().toISOString() });
  } catch {
    res.status(503).json({ ok: false, database: "unavailable", time: new Date().toISOString() });
  }
});

app.post("/api/auth/register", async (req, res) => {
  const { errors, value } = validateRegistration(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(". ") });
  try {
    const passwordHash = await bcrypt.hash(value.password, 12);
    const result = await pool.query(
      `INSERT INTO accounts (role, full_name, email, student_no, password_hash)
       VALUES ('student', $1, $2, $3, $4) RETURNING account_id`,
      [value.fullName, value.email, value.studentNo, passwordHash],
    );
    const { rows: rows } = await pool.query("SELECT * FROM accounts WHERE account_id = $1", [
      result.rows[0].account_id,
    ]);
    const account = publicAccount(rows[0]);
    const token = crypto.randomBytes(32).toString("base64url");
    await pool.query(
      "INSERT INTO sessions (account_id, token_hash, expires_at) VALUES ($1, $2, (CURRENT_TIMESTAMP + INTERVAL '12 hours'))",
      [account.account_id, tokenDigest(token)],
    );
    res.status(201).json({ token, user: account });
  } catch (error) {
    if (error.code === "23505")
      return res.status(409).json({ error: "That student number or email is already registered." });
    throw error;
  }
});

app.post("/api/auth/login", async (req, res) => {
  const role = req.body?.role;
  const identifier = String(req.body?.identifier ?? req.body?.id ?? "")
    .trim()
    .toUpperCase();
  const password = String(req.body?.password ?? "");
  if (!["student", "staff"].includes(role) || !identifier || !password)
    return res.status(400).json({ error: "Choose a sign-in role and enter your ID and password." });
  const selector =
    role === "student"
      ? "student_no = $1 AND role = 'student'"
      : "staff_no = $1 AND role IN ('staff','admin')";
  const { rows: rows } = await pool.query(
    `SELECT * FROM accounts WHERE ${selector} AND is_active=TRUE LIMIT 1`,
    [identifier],
  );
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash)))
    return res
      .status(401)
      .json({ error: "The ID or password is incorrect, or the account is inactive." });
  const account = publicAccount(rows[0]);
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query(
    "INSERT INTO sessions (account_id, token_hash, expires_at) VALUES ($1, $2, (CURRENT_TIMESTAMP + INTERVAL '12 hours'))",
    [account.account_id, tokenDigest(token)],
  );
  res.json({ token, user: account });
});

app.get("/api/auth/me", requireAuth, (req, res) => res.json(publicAccount(req.user)));
app.post("/api/auth/logout", requireAuth, async (req, res) => {
  await pool.query("DELETE FROM sessions WHERE token_hash = $1", [req.sessionTokenHash]);
  res.status(204).end();
});

app.get("/api/offices", requireAuth, async (_req, res) => {
  const staffOfficeId = staffOfficeFilter(_req.user);
  const where = staffOfficeId === null ? "" : "AND o.office_id = $2";
  const params = staffOfficeId === null ? [] : [staffOfficeId];
  const { rows: rows } = await pool.query(
    `SELECT o.office_id, o.office_code, o.office_name, o.location, o.description, o.is_active,
       (SELECT MIN(sc.schedule_date) FROM schedules sc JOIN services s ON s.service_id = sc.service_id
        WHERE s.office_id = o.office_id AND s.is_active=TRUE AND sc.status = 'open' AND sc.schedule_date >= $1
          AND sc.capacity > (SELECT COUNT(*) FROM appointments a WHERE a.schedule_id = sc.schedule_id AND a.status IN ('pending','approved','serving','completed'))) AS next_available,
       (SELECT COUNT(*) FROM services s WHERE s.office_id = o.office_id AND s.is_active=TRUE) AS service_count,
       (SELECT ROUND(AVG(f.rating), 1) FROM feedback f JOIN appointments a ON a.appointment_id = f.appointment_id WHERE a.office_id = o.office_id) AS average_rating
     FROM offices o WHERE o.is_active=TRUE ${where} ORDER BY o.office_name`,
    [phDate(), ...params],
  );
  res.json(rows);
});

app.get("/api/services", requireAuth, async (req, res) => {
  const officeId = req.query.office_id && paramId(req.query.office_id);
  if (req.query.office_id && !officeId) return res.status(400).json({ error: "Invalid office." });
  if (officeId && !requireOfficeAccess(req, res, officeId)) return;
  const staffOfficeId = staffOfficeFilter(req.user);
  const effectiveOfficeId = officeId || staffOfficeId;
  const where =
    effectiveOfficeId !== null && effectiveOfficeId !== undefined ? "AND o.office_id = $1" : "";
  const params =
    effectiveOfficeId !== null && effectiveOfficeId !== undefined ? [effectiveOfficeId] : [];
  const { rows: rows } = await pool.query(
    `SELECT sv.service_id, sv.service_code, sv.service_name, sv.description, sv.audience,
       sv.office_id, o.office_code, o.office_name,
       (SELECT ROUND(AVG(f.rating),1) FROM feedback f JOIN appointments a ON a.appointment_id=f.appointment_id WHERE a.service_id=sv.service_id) AS average_rating
     FROM services sv JOIN offices o ON o.office_id=sv.office_id
     WHERE sv.is_active=TRUE AND o.is_active=TRUE ${where} ORDER BY o.office_name, sv.service_name`,
    params,
  );
  res.json(rows);
});

app.get("/api/students", requireAuth, requireRoles("staff"), async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT account_id, full_name, student_no, program, year_level
     FROM accounts
     WHERE role = 'student' AND is_active = TRUE
     ORDER BY full_name`,
  );
  res.json(rows);
});

app.get("/api/schedules", requireAuth, async (req, res) => {
  const serviceId = paramId(req.query.service_id);
  if (!serviceId) return res.status(400).json({ error: "Choose a valid service." });
  const staffOfficeId = staffOfficeFilter(req.user);
  const officeFilter = staffOfficeId === null ? "" : "AND sv.office_id = $3";
  const params =
    staffOfficeId === null ? [serviceId, phDate()] : [serviceId, phDate(), staffOfficeId];
  const { rows: rows } = await pool.query(
    `SELECT sc.schedule_id, sc.service_id, sv.office_id, sc.schedule_date, sc.start_time, sc.end_time,
       sc.capacity, sc.status,
       GREATEST(sc.capacity - (SELECT COUNT(*) FROM appointments a WHERE a.schedule_id=sc.schedule_id AND a.status IN ('pending','approved','serving','completed')),0) AS remaining
     FROM schedules sc JOIN services sv ON sv.service_id=sc.service_id JOIN offices o ON o.office_id=sv.office_id
     WHERE sc.service_id=$1 AND sc.status='open' AND sv.is_active=TRUE AND o.is_active=TRUE AND sc.schedule_date>=$2 ${officeFilter}
     AND GREATEST(sc.capacity - (SELECT COUNT(*) FROM appointments a WHERE a.schedule_id=sc.schedule_id AND a.status IN ('pending','approved','serving','completed')),0) > 0 ORDER BY sc.schedule_date, sc.start_time`,
    params,
  );
  res.json(rows);
});

app.get("/api/schedules/:id", requireAuth, async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid schedule ID." });
  const { rows } = await pool.query(
    `SELECT sc.schedule_id, sc.service_id, sv.office_id, sc.schedule_date, sc.start_time, sc.end_time,
            sc.capacity, sc.status,
            GREATEST(sc.capacity - (SELECT COUNT(*) FROM appointments a WHERE a.schedule_id = sc.schedule_id AND a.status IN ('pending','approved','serving','completed')), 0) AS remaining
     FROM schedules sc
     JOIN services sv ON sv.service_id = sc.service_id
     WHERE sc.schedule_id = $1
     LIMIT 1`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ error: "Schedule not found." });
  res.json(rows[0]);
});

app.get("/api/appointments", requireAuth, async (req, res) => {
  const where = [];
  const params = [];
  if (req.user.role === "student") {
    where.push(`a.student_id = $${params.length + 1}`);
    params.push(req.user.account_id);
  }
  const staffOfficeId = staffOfficeFilter(req.user);
  if (staffOfficeId !== null) {
    where.push(`a.office_id = $${params.length + 1}`);
    params.push(staffOfficeId);
  }
  if (req.query.status && Object.hasOwn(TRANSITIONS, String(req.query.status))) {
    where.push(`a.status = $${params.length + 1}`);
    params.push(String(req.query.status));
  }
  if (req.query.office_id) {
    const officeId = paramId(req.query.office_id);
    if (!officeId) return res.status(400).json({ error: "Invalid office." });
    if (!requireOfficeAccess(req, res, officeId)) return;
    where.push(`a.office_id = $${params.length + 1}`);
    params.push(officeId);
  }
  if (req.query.search && isStaff(req.user)) {
    const term = `%${String(req.query.search).trim().slice(0, 100)}%`;
    const n = params.length + 1;
    where.push(
      `(st.full_name ILIKE $${n} OR st.student_no ILIKE $${n + 1} OR sv.service_name ILIKE $${n + 2} OR o.office_name ILIKE $${n + 3} OR a.queue_number ILIKE $${n + 4})`,
    );
    params.push(term, term, term, term, term);
  }
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const { rows: rows } = await pool.query(
    `${appointmentSelect} ${sqlWhere} ORDER BY sc.schedule_date DESC, sc.start_time, a.created_at DESC LIMIT 500`,
    params,
  );
  res.json(rows);
});

app.get("/api/appointments/:id", requireAuth, async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  const { rows: rows } = await pool.query(
    `${appointmentSelect} WHERE a.appointment_id = $1 LIMIT 1`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ error: "Appointment not found." });
  if (req.user.role === "student" && Number(rows[0].student_id) !== Number(req.user.account_id))
    return res.status(403).json({ error: "You may view only your own appointment." });
  if (!requireOfficeAccess(req, res, rows[0].office_id)) return;
  res.json(rows[0]);
});

app.post("/api/appointments", requireAuth, requireRoles("student", "staff"), async (req, res) => {
  const { errors, value } = validateAppointment(req.body);
  const studentId =
    req.user.role === "student" ? req.user.account_id : paramId(req.body?.student_id);
  if (!studentId) errors.push("Choose a valid student");
  if (isStaff(req.user) && !canAccessOffice(req.user, value.officeId))
    errors.push("You may access only your assigned office");
  if (errors.length) return res.status(400).json({ error: errors.join(". ") });
  const appointmentId = await transaction(async (connection) => {
    const { rows: schedules } = await connection.query(
      `SELECT sc.schedule_id, sc.service_id, sc.schedule_date, sc.start_time, sc.end_time, sc.capacity, sc.status,
              sv.office_id, sv.is_active AS service_active, o.office_code, o.is_active AS office_active
       FROM schedules sc JOIN services sv ON sv.service_id=sc.service_id JOIN offices o ON o.office_id=sv.office_id
       WHERE sc.schedule_id=$1 FOR UPDATE`,
      [value.scheduleId],
    );
    const schedule = schedules[0];
    if (
      !schedule ||
      Number(schedule.service_id) !== value.serviceId ||
      Number(schedule.office_id) !== value.officeId ||
      !schedule.service_active ||
      !schedule.office_active
    )
      throw httpError(404, "That service schedule is unavailable.");
    if (schedule.status !== "open") throw httpError(409, "That schedule is closed.");
    const date = String(schedule.schedule_date).slice(0, 10);
    if (
      date < phDate() ||
      (date === phDate() && String(schedule.start_time).slice(0, 5) <= phTime())
    )
      throw httpError(409, "Past appointment times cannot be booked.");
    const { rows: duplicate } = await connection.query(
      "SELECT appointment_id FROM appointments WHERE student_id=$1 AND schedule_id=$2 AND status IN ('pending','approved','serving') LIMIT 1",
      [studentId, value.scheduleId],
    );
    if (duplicate.length)
      throw httpError(409, "You already have an active request for this time slot.");
    const {
      rows: [{ booked }],
    } = await connection.query(
      "SELECT COUNT(*) AS booked FROM appointments WHERE schedule_id=$1 AND status IN ('pending','approved','serving','completed')",
      [value.scheduleId],
    );
    if (Number(booked) >= Number(schedule.capacity))
      throw httpError(409, "This schedule is full. Choose another available time.");
    const insert = await connection.query(
      `INSERT INTO appointments (student_id, service_id, schedule_id, office_id, purpose, status)
       VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING appointment_id`,
      [studentId, value.serviceId, value.scheduleId, value.officeId, value.purpose],
    );
    await notify(
      connection,
      studentId,
      insert.rows[0].appointment_id,
      "booking_submitted",
      "Request submitted",
      "Your appointment request is waiting for office review.",
    );
    await notifyOfficeStaff(connection, value.officeId, insert.rows[0].appointment_id);
    return insert.rows[0].appointment_id;
  });
  await emailAppointmentStudent(appointmentId, "booking_submitted");
  const { rows: created } = await pool.query(
    `${appointmentSelect} WHERE a.appointment_id = $1 LIMIT 1`,
    [appointmentId],
  );
  res.status(201).json(created[0]);
});

app.put("/api/appointments/:id", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  const { errors, value } = validateAppointment(req.body);
  const status = String(req.body?.status ?? "").trim();
  const studentId = paramId(req.body?.student_id);
  if (!studentId) errors.push("Choose a valid student");
  if (!Object.hasOwn(TRANSITIONS, status)) errors.push("Choose a valid appointment status");
  if (errors.length)
    return res.status(400).json({ error: "Please fix the highlighted fields.", errors });

  const updated = await transaction(async (connection) => {
    const { rows: currentRows } = await connection.query(
      `SELECT a.appointment_id, a.office_id, a.student_id, a.status AS current_status,
              sc.service_id AS scheduled_service_id, sv.office_id AS service_office_id
       FROM appointments a
       JOIN schedules sc ON sc.schedule_id = a.schedule_id
       JOIN services sv ON sv.service_id = sc.service_id
       WHERE a.appointment_id = $1 FOR UPDATE`,
      [id],
    );
    const current = currentRows[0];
    if (!current) throw httpError(404, "Appointment not found.");
    if (isStaff(req.user) && !canAccessOffice(req.user, current.office_id))
      throw httpError(403, "You may access only your assigned office.");
    if (
      Number(current.service_office_id) !== value.officeId ||
      Number(current.scheduled_service_id) !== value.serviceId
    ) {
      throw httpError(400, "The selected office, service, and schedule do not match.");
    }
    const { rows: studentRows } = await connection.query(
      "SELECT account_id FROM accounts WHERE account_id = $1 AND role = 'student' AND is_active = TRUE LIMIT 1",
      [studentId],
    );
    if (!studentRows.length) throw httpError(400, "Choose an active student.");
    const { rows: scheduleRows } = await connection.query(
      `SELECT schedule_id FROM schedules
       WHERE schedule_id = $1 AND service_id = $2 LIMIT 1`,
      [value.scheduleId, value.serviceId],
    );
    if (!scheduleRows.length)
      throw httpError(400, "Choose an open schedule for the selected service.");
    await connection.query(
      `UPDATE appointments
       SET student_id = $1, service_id = $2, schedule_id = $3, office_id = $4,
           purpose = $5, status = $6, updated_at = CURRENT_TIMESTAMP
       WHERE appointment_id = $7`,
      [studentId, value.serviceId, value.scheduleId, value.officeId, value.purpose, status, id],
    );
    const { rows } = await connection.query(
      `${appointmentSelect} WHERE a.appointment_id = $1 LIMIT 1`,
      [id],
    );
    return rows[0];
  });
  res.json(updated);
});

app.delete("/api/appointments/:id", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  await transaction(async (connection) => {
    const { rows } = await connection.query(
      "SELECT appointment_id, office_id FROM appointments WHERE appointment_id = $1 FOR UPDATE",
      [id],
    );
    if (!rows.length) throw httpError(404, "Appointment not found.");
    if (isStaff(req.user) && !canAccessOffice(req.user, rows[0].office_id))
      throw httpError(403, "You may access only your assigned office.");
    await connection.query("DELETE FROM feedback WHERE appointment_id = $1", [id]);
    await connection.query("DELETE FROM notifications WHERE appointment_id = $1", [id]);
    await connection.query("DELETE FROM appointments WHERE appointment_id = $1", [id]);
  });
  res.status(204).end();
});

app.post("/api/appointments/:id/cancel", requireAuth, requireRoles("student"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  await transaction(async (connection) => {
    const {
      rows: [appointment],
    } = await connection.query(
      "SELECT appointment_id, student_id, office_id, status FROM appointments WHERE appointment_id=$1 FOR UPDATE",
      [id],
    );
    if (!appointment || Number(appointment.student_id) !== Number(req.user.account_id))
      throw httpError(404, "Appointment not found.");
    if (!["pending", "approved"].includes(appointment.status))
      throw httpError(409, "Only pending or approved appointments can be cancelled.");
    await connection.query("UPDATE appointments SET status='cancelled' WHERE appointment_id=$1", [
      id,
    ]);
    await notify(
      connection,
      req.user.account_id,
      id,
      "cancelled",
      "Appointment cancelled",
      "Your appointment was cancelled and the schedule slot has been released.",
    );
  });
  res.json({ ok: true, status: "cancelled" });
});

app.post("/api/appointments/:id/review", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  const { errors, value } = validateReview(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(". ") });
  const result = await transaction(async (connection) => {
    const {
      rows: [appointment],
    } = await connection.query(
      `SELECT a.appointment_id,a.status,a.student_id,a.office_id,o.office_code,sc.schedule_date
       FROM appointments a JOIN offices o ON o.office_id=a.office_id JOIN schedules sc ON sc.schedule_id=a.schedule_id
       WHERE a.appointment_id=$1 FOR UPDATE`,
      [id],
    );
    if (!appointment) throw httpError(404, "Appointment not found.");
    if (!canAccessOffice(req.user, appointment.office_id))
      throw httpError(403, "You may access only your assigned office.");
    if (appointment.status !== "pending")
      throw httpError(
        409,
        "Only a pending appointment can be reviewed; it may already have been handled.",
      );
    if (value.status === "approved") {
      const queueDate = String(appointment.schedule_date).slice(0, 10);
      if (queueDate < phDate()) throw httpError(409, "Past appointments cannot be approved.");
      await connection.query(
        "INSERT INTO queue_counters (office_id, queue_date, last_number) VALUES ($1, $2, 0) ON CONFLICT (office_id, queue_date) DO NOTHING",
        [appointment.office_id, queueDate],
      );
      const {
        rows: [counter],
      } = await connection.query(
        "SELECT last_number FROM queue_counters WHERE office_id=$1 AND queue_date=$2 FOR UPDATE",
        [appointment.office_id, queueDate],
      );
      const nextNumber = Number(counter.last_number) + 1;
      await connection.query(
        "UPDATE queue_counters SET last_number=$1 WHERE office_id=$2 AND queue_date=$3",
        [nextNumber, appointment.office_id, queueDate],
      );
      const queueNumber = `${appointment.office_code}-${String(nextNumber).padStart(3, "0")}`;
      await connection.query(
        `UPDATE appointments SET status='approved', queue_number=$1, queue_date=$2, reviewed_by=$3, reviewed_at=CURRENT_TIMESTAMP
         WHERE appointment_id=$4`,
        [queueNumber, queueDate, req.user.account_id, id],
      );
      await notify(
        connection,
        appointment.student_id,
        id,
        "approved",
        "Appointment approved",
        `Your request is approved. Your queue number is ${queueNumber}.`,
      );
      return { status: "approved", queue_number: queueNumber };
    }
    await connection.query(
      `UPDATE appointments SET status='rejected', rejection_reason=$1, reviewed_by=$2, reviewed_at=CURRENT_TIMESTAMP
       WHERE appointment_id=$3`,
      [value.reason, req.user.account_id, id],
    );
    await notify(
      connection,
      appointment.student_id,
      id,
      "declined",
      "Appointment not approved",
      `Reason: ${value.reason}`,
    );
    return { status: "rejected" };
  });
  await emailAppointmentStudent(
    id,
    result.status === "approved" ? "approved" : "declined",
    value.reason,
  );
  res.json(result);
});

async function startServing(connection, appointment, staffId) {
  const visitDate = String(appointment.queue_date || appointment.schedule_date).slice(0, 10);
  if (visitDate !== phDate())
    throw httpError(409, "Only appointments scheduled for today can be called to the counter.");
  await connection.query("SELECT office_id FROM offices WHERE office_id=$1 FOR UPDATE", [
    appointment.office_id,
  ]);
  const {
    rows: [serving],
  } = await connection.query(
    "SELECT appointment_id FROM appointments WHERE office_id=$1 AND queue_date=$2 AND status='serving' LIMIT 1 FOR UPDATE",
    [appointment.office_id, appointment.queue_date || appointment.schedule_date],
  );
  if (serving)
    throw httpError(
      409,
      "There is already a number being served at this office. Complete it before calling another.",
    );
  if (appointment.status !== "approved")
    throw httpError(409, "Only an approved appointment can be called to the counter.");
  await connection.query(
    "UPDATE appointments SET status='serving', called_by=$1, called_at=CURRENT_TIMESTAMP WHERE appointment_id=$2",
    [staffId, appointment.appointment_id],
  );
  await notify(
    connection,
    appointment.student_id,
    appointment.appointment_id,
    "called",
    "Please proceed to the counter",
    `Your number ${appointment.queue_number} is now being served.`,
  );
}

app.post("/api/queue/:officeId/call-next", requireAuth, requireRoles("staff"), async (req, res) => {
  const officeId = paramId(req.params.officeId);
  if (!officeId) return res.status(400).json({ error: "Invalid office." });
  if (!requireOfficeAccess(req, res, officeId)) return;
  const result = await transaction(async (connection) => {
    const queueDate = phDate();
    const {
      rows: [serving],
    } = await connection.query(
      "SELECT appointment_id FROM appointments WHERE office_id=$1 AND queue_date=$2 AND status='serving' LIMIT 1 FOR UPDATE",
      [officeId, queueDate],
    );
    if (serving)
      throw httpError(409, "A student is already being served. Complete the current visit first.");
    const { rows: rows } = await connection.query(
      `${appointmentSelect} WHERE a.office_id=$1 AND a.queue_date=$2 AND a.status='approved'
       ORDER BY CAST(split_part(a.queue_number,'-',2) AS INTEGER), a.appointment_id LIMIT 1 FOR UPDATE`,
      [officeId, queueDate],
    );
    if (!rows.length) throw httpError(404, "There are no approved numbers waiting today.");
    const item = rows[0];
    item.queue_date = queueDate;
    await startServing(connection, item, req.user.account_id);
    return {
      appointment_id: item.appointment_id,
      queue_number: item.queue_number,
      student_name: item.student_name,
    };
  });
  await emailAppointmentStudent(result.appointment_id, "called");
  res.json(result);
});

app.post("/api/appointments/:id/call", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  await transaction(async (connection) => {
    const {
      rows: [appointment],
    } = await connection.query(
      "SELECT a.*,sc.schedule_date FROM appointments a JOIN schedules sc ON sc.schedule_id=a.schedule_id WHERE a.appointment_id=$1 FOR UPDATE",
      [id],
    );
    if (!appointment) throw httpError(404, "Appointment not found.");
    if (!canAccessOffice(req.user, appointment.office_id))
      throw httpError(403, "You may access only your assigned office.");
    await startServing(connection, appointment, req.user.account_id);
  });
  await emailAppointmentStudent(id, "called");
  res.json({ ok: true, status: "serving" });
});

app.post("/api/appointments/:id/complete", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  await transaction(async (connection) => {
    const {
      rows: [appointment],
    } = await connection.query(
      "SELECT appointment_id,student_id,office_id,status FROM appointments WHERE appointment_id=$1 FOR UPDATE",
      [id],
    );
    if (!appointment) throw httpError(404, "Appointment not found.");
    if (!canAccessOffice(req.user, appointment.office_id))
      throw httpError(403, "You may access only your assigned office.");
    if (appointment.status !== "serving")
      throw httpError(409, "Only a serving visit can be completed.");
    await connection.query(
      "UPDATE appointments SET status='completed',completed_by=$1,completed_at=CURRENT_TIMESTAMP WHERE appointment_id=$2",
      [req.user.account_id, id],
    );
    await notify(
      connection,
      appointment.student_id,
      id,
      "completed",
      "Visit completed",
      "Your visit is complete. Share feedback about your service experience.",
    );
  });
  await emailAppointmentStudent(id, "completed");
  res.json({ ok: true, status: "completed" });
});

app.post("/api/appointments/:id/no-show", requireAuth, requireRoles("staff"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid appointment ID." });
  await transaction(async (connection) => {
    const {
      rows: [appointment],
    } = await connection.query(
      "SELECT appointment_id,student_id,office_id,status FROM appointments WHERE appointment_id=$1 FOR UPDATE",
      [id],
    );
    if (!appointment) throw httpError(404, "Appointment not found.");
    if (!canAccessOffice(req.user, appointment.office_id))
      throw httpError(403, "You may access only your assigned office.");
    if (appointment.status !== "approved")
      throw httpError(409, "Only a waiting approved appointment can be marked no-show.");
    await connection.query("UPDATE appointments SET status='no_show' WHERE appointment_id=$1", [
      id,
    ]);
    await notify(
      connection,
      appointment.student_id,
      id,
      "no_show",
      "Appointment marked no-show",
      "The office marked this visit as a no-show. The schedule slot is released.",
    );
  });
  res.json({ ok: true, status: "no_show" });
});

app.get("/api/queue", requireAuth, async (req, res) => {
  const officeId = paramId(req.query.office_id);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date ?? ""))
    ? String(req.query.date)
    : phDate();
  if (!officeId) return res.status(400).json({ error: "Choose a valid office." });
  if (!requireOfficeAccess(req, res, officeId)) return;
  const {
    rows: [office],
  } = await pool.query(
    "SELECT office_id,office_code,office_name FROM offices WHERE office_id=$1 AND is_active=TRUE",
    [officeId],
  );
  if (!office) return res.status(404).json({ error: "Office not found." });
  const { rows: rows } = await pool.query(
    `SELECT a.appointment_id,a.student_id,a.queue_number,a.status,a.schedule_id,sv.service_name,
            sc.start_time,sc.end_time,st.full_name AS student_name
     FROM appointments a JOIN services sv ON sv.service_id=a.service_id
     JOIN schedules sc ON sc.schedule_id=a.schedule_id JOIN accounts st ON st.account_id=a.student_id
     WHERE a.office_id=$1 AND a.queue_date=$2 AND a.status IN ('approved','serving')
     ORDER BY CASE a.status WHEN 'serving' THEN 0 ELSE 1 END, CAST(split_part(a.queue_number,'-',2) AS INTEGER)`,
    [officeId, day],
  );
  const { rows: doneRows } = await pool.query(
    "SELECT COUNT(*) AS completed_today FROM appointments WHERE office_id=$1 AND queue_date=$2 AND status='completed'",
    [officeId, day],
  );
  const {
    rows: [average],
  } = await pool.query(
    "SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (completed_at-called_at))/60),10) AS avg_minutes FROM appointments WHERE office_id=$1 AND status='completed' AND called_at IS NOT NULL AND completed_at IS NOT NULL AND queue_date>=($2::date - INTERVAL '90 days')",
    [officeId, day],
  );
  const waiting = rows.filter((row) => row.status === "approved");
  const serving = rows.find((row) => row.status === "serving") || null;
  const visible = (row) => ({
    appointment_id:
      req.user.role === "student" && Number(row.student_id) !== Number(req.user.account_id)
        ? undefined
        : row.appointment_id,
    queue_number: row.queue_number,
    status: row.status,
    service_name: row.service_name,
    start_time: row.start_time,
    end_time: row.end_time,
    is_mine: req.user.role === "student" && Number(row.student_id) === Number(req.user.account_id),
    student_name: isStaff(req.user) ? row.student_name : undefined,
  });
  let myStanding = null;
  if (req.user.role === "student") {
    const mine = rows.find((row) => Number(row.student_id) === Number(req.user.account_id));
    if (mine) {
      const actualAhead =
        mine.status === "serving"
          ? 0
          : waiting.filter(
              (row) =>
                Number(row.appointment_id) !== Number(mine.appointment_id) &&
                Number(String(row.queue_number).split("-").at(-1)) <
                  Number(String(mine.queue_number).split("-").at(-1)),
            ).length;
      myStanding = {
        queue_number: mine.queue_number,
        status: mine.status,
        students_ahead: Math.max(0, actualAhead),
        estimated_wait_minutes:
          Math.max(0, actualAhead) * Math.max(1, Math.round(Number(average.avg_minutes))),
        service_name: mine.service_name,
      };
    }
  }
  res.json({
    office,
    date: day,
    now_serving: serving ? visible(serving) : null,
    waiting: waiting.map(visible),
    completed_today: Number(doneRows[0].completed_today),
    average_handling_minutes: Math.max(1, Math.round(Number(average.avg_minutes))),
    my_standing: myStanding,
    updated_at: new Date().toISOString(),
  });
});

app.get("/api/notifications", requireAuth, async (req, res) => {
  const { rows: rows } = await pool.query(
    `SELECT notification_id,appointment_id,notification_type,title,message,is_read,created_at
     FROM notifications WHERE account_id=$1 ORDER BY created_at DESC LIMIT 100`,
    [req.user.account_id],
  );
  res.json(rows);
});
app.patch("/api/notifications/:id/read", requireAuth, async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid notification." });
  const result = await pool.query(
    "UPDATE notifications SET is_read=TRUE WHERE notification_id=$1 AND account_id=$2",
    [id, req.user.account_id],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Notification not found." });
  res.json({ ok: true });
});
app.post("/api/notifications/read-all", requireAuth, async (req, res) => {
  await pool.query("UPDATE notifications SET is_read=TRUE WHERE account_id=$1 AND is_read=FALSE", [
    req.user.account_id,
  ]);
  res.json({ ok: true });
});

app.get("/api/feedback", requireAuth, async (req, res) => {
  const studentOnly = req.user.role === "student";
  const staffOfficeId = staffOfficeFilter(req.user);
  const scope = studentOnly
    ? "WHERE f.student_id=$1"
    : staffOfficeId !== null
      ? "WHERE ap.office_id=$1"
      : "";
  const params = studentOnly
    ? [req.user.account_id]
    : staffOfficeId !== null
      ? [staffOfficeId]
      : [];
  const { rows: rows } = await pool.query(
    `SELECT f.feedback_id,f.appointment_id,f.student_id,${studentOnly ? "NULL" : "a.full_name"} AS student_name,
            f.rating,f.comment,f.created_at,sv.service_name,o.office_name
     FROM feedback f JOIN appointments ap ON ap.appointment_id=f.appointment_id
     JOIN accounts a ON a.account_id=f.student_id JOIN services sv ON sv.service_id=ap.service_id
     JOIN offices o ON o.office_id=ap.office_id ${scope}
     ORDER BY f.created_at DESC LIMIT 500`,
    params,
  );
  res.json(rows);
});
app.post("/api/feedback", requireAuth, requireRoles("student"), async (req, res) => {
  const appointmentId = paramId(req.body?.appointment_id);
  const { errors, value } = validateFeedback(req.body);
  if (!appointmentId || errors.length)
    return res.status(400).json({
      error: [...(!appointmentId ? ["Choose a valid appointment."] : []), ...errors].join(". "),
    });
  try {
    await transaction(async (connection) => {
      const {
        rows: [appointment],
      } = await connection.query(
        "SELECT appointment_id,student_id,status FROM appointments WHERE appointment_id=$1 FOR UPDATE",
        [appointmentId],
      );
      if (!appointment || Number(appointment.student_id) !== Number(req.user.account_id))
        throw httpError(404, "Completed appointment not found.");
      if (appointment.status !== "completed")
        throw httpError(409, "Feedback is available only after a completed visit.");
      await connection.query(
        "INSERT INTO feedback (appointment_id,student_id,rating,comment) VALUES ($1,$2,$3,$4)",
        [appointmentId, req.user.account_id, value.rating, value.comment || null],
      );
    });
    res.status(201).json({ ok: true });
  } catch (error) {
    if (error.code === "23505")
      return res
        .status(409)
        .json({ error: "Feedback has already been submitted for this appointment." });
    throw error;
  }
});

function reportStartDate(days) {
  const [year, month, day] = phDate().split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - days + 1)).toISOString().slice(0, 10);
}
async function getReport(days, officeId = null) {
  const from = reportStartDate(days);
  const to = phDate();
  const base = `FROM appointments a JOIN schedules sc ON sc.schedule_id=a.schedule_id JOIN services sv ON sv.service_id=a.service_id JOIN offices o ON o.office_id=a.office_id`;
  const officeWhere = officeId ? "AND o.office_id=$3" : "";
  const officeParams = officeId ? [officeId] : [];
  const { rows: byOffice } = await pool.query(
    `SELECT o.office_id,o.office_code,o.office_name,COUNT(*) AS total,COUNT(*) FILTER (WHERE a.status='completed') AS completed,COUNT(*) FILTER (WHERE a.status='no_show') AS no_show ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} GROUP BY o.office_id ORDER BY o.office_name`,
    [from, to, ...officeParams],
  );
  const { rows: statusMix } = await pool.query(
    `SELECT a.status,COUNT(*) AS total ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} GROUP BY a.status ORDER BY a.status`,
    [from, to, ...officeParams],
  );
  const { rows: dailyVolume } = await pool.query(
    `SELECT sc.schedule_date AS day,COUNT(*) AS total,COUNT(*) FILTER (WHERE a.status='completed') AS completed ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} GROUP BY sc.schedule_date ORDER BY sc.schedule_date`,
    [from, to, ...officeParams],
  );
  const { rows: peakHours } = await pool.query(
    `SELECT EXTRACT(HOUR FROM sc.start_time) AS hour,COUNT(*) AS total ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} GROUP BY EXTRACT(HOUR FROM sc.start_time) ORDER BY total DESC,hour`,
    [from, to, ...officeParams],
  );
  const { rows: handling } = await pool.query(
    `SELECT ROUND(AVG(EXTRACT(EPOCH FROM (a.completed_at-a.called_at))/60),1) AS average_handling_minutes ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} AND a.status='completed' AND a.called_at IS NOT NULL AND a.completed_at IS NOT NULL`,
    [from, to, ...officeParams],
  );
  const { rows: ratings } = await pool.query(
    `SELECT sv.service_id,sv.service_name,o.office_name,ROUND(r.average_rating,2) AS average_rating,COALESCE(r.rating_count,0) AS rating_count
     FROM services sv JOIN offices o ON o.office_id=sv.office_id
     LEFT JOIN (
       SELECT a.service_id,AVG(f.rating) AS average_rating,COUNT(*) AS rating_count
       FROM appointments a JOIN schedules sc ON sc.schedule_id=a.schedule_id
       JOIN feedback f ON f.appointment_id=a.appointment_id
       WHERE a.status='completed' AND sc.schedule_date BETWEEN $1 AND $2
       ${officeId ? "AND a.office_id=$3" : ""}
       GROUP BY a.service_id
     ) r ON r.service_id=sv.service_id
     ${officeId ? "WHERE sv.office_id=$4" : ""}
     ORDER BY r.average_rating DESC,sv.service_name`,
    officeId ? [from, to, officeId, officeId] : [from, to],
  );
  const {
    rows: [totals],
  } = await pool.query(
    `SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE a.status='completed') AS completed,COUNT(*) FILTER (WHERE a.status='no_show') AS no_show ${base} WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere}`,
    [from, to, ...officeParams],
  );
  const { rows: appointments } = await pool.query(
    `SELECT a.appointment_id,a.queue_number,a.status,a.purpose,sc.schedule_date,sc.start_time,
            o.office_name,o.office_code,sv.service_name,st.full_name AS student_name,st.student_no,
            a.created_at,a.called_at,a.completed_at,a.rejection_reason
     ${base} JOIN accounts st ON st.account_id=a.student_id
     WHERE sc.schedule_date BETWEEN $1 AND $2 ${officeWhere} ORDER BY sc.schedule_date DESC,sc.start_time,a.appointment_id`,
    [from, to, ...officeParams],
  );
  const total = Number(totals.total || 0);
  return {
    range_days: days,
    from,
    to,
    totals: {
      total,
      completed: Number(totals.completed || 0),
      no_show: Number(totals.no_show || 0),
      completion_rate: total ? Math.round((Number(totals.completed || 0) * 1000) / total) / 10 : 0,
      no_show_rate: total ? Math.round((Number(totals.no_show || 0) * 1000) / total) / 10 : 0,
      average_handling_minutes:
        handling[0]?.average_handling_minutes == null
          ? 0
          : Number(handling[0].average_handling_minutes),
    },
    by_office: byOffice,
    status_mix: statusMix,
    daily_volume: dailyVolume,
    peak_hours: peakHours,
    ratings_by_service: ratings,
    appointments,
  };
}
app.get("/api/reports", requireAuth, requireRoles("staff"), async (req, res) => {
  const days = normalizeDays(req.query.days ?? "30");
  if (!days) return res.status(400).json({ error: "Choose a 7, 30 or 90 day reporting range." });
  res.json(await getReport(days, staffOfficeFilter(req.user)));
});
app.get("/api/reports/export.csv", requireAuth, requireRoles("staff"), async (req, res) => {
  const days = normalizeDays(req.query.days ?? "30");
  if (!days) return res.status(400).json({ error: "Choose a 7, 30 or 90 day reporting range." });
  const report = await getReport(days, staffOfficeFilter(req.user));
  const columns = [
    "appointment_id",
    "student_no",
    "student_name",
    "office_code",
    "office_name",
    "service_name",
    "schedule_date",
    "start_time",
    "status",
    "queue_number",
    "purpose",
    "created_at",
    "called_at",
    "completed_at",
    "rejection_reason",
  ];
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const lines = [
    columns.map(cell).join(","),
    ...report.appointments.map((row) => columns.map((column) => cell(row[column])).join(",")),
  ];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="parsu-appointments-${days}d.csv"`);
  res.send(`\uFEFF${lines.join("\r\n")}`);
});

app.get("/api/admin/accounts", requireAuth, requireRoles("admin"), async (_req, res) => {
  const { rows: rows } = await pool.query(
    `SELECT a.account_id,a.role,a.full_name,a.email,a.student_no,a.staff_no,a.office_id,a.is_active,a.created_at,o.office_name
     FROM accounts a LEFT JOIN offices o ON o.office_id=a.office_id ORDER BY a.role,a.full_name`,
  );
  res.json(rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) })));
});
app.post("/api/admin/accounts", requireAuth, requireRoles("admin"), async (req, res) => {
  const body = req.body || {};
  const staffNo = String(body.staff_no ?? "")
    .trim()
    .toUpperCase();
  const fullName = String(body.full_name ?? "").trim();
  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(body.initial_password ?? "");
  const officeId = body.office_id ? paramId(body.office_id) : null;
  if (
    !/^[A-Z0-9-]{3,24}$/.test(staffNo) ||
    fullName.length < 2 ||
    fullName.length > 140 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 8 ||
    password.length > 128 ||
    !officeId
  )
    return res.status(400).json({
      error:
        "Enter a valid staff number, full name, email, initial password (8–128 characters), and assigned office.",
    });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      "INSERT INTO accounts (role,full_name,email,staff_no,office_id,password_hash) VALUES ('staff',$1,$2,$3,$4,$5) RETURNING account_id",
      [fullName, email, staffNo, officeId, passwordHash],
    );
    res.status(201).json({
      account_id: result.rows[0].account_id,
      role: "staff",
      staff_no: staffNo,
      full_name: fullName,
      email,
      office_id: officeId,
      is_active: true,
    });
  } catch (error) {
    if (error.code === "23505")
      return res.status(409).json({ error: "That staff number or email already exists." });
    throw error;
  }
});
app.put("/api/admin/accounts/:id", requireAuth, requireRoles("admin"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid account." });
  const {
    rows: [account],
  } = await pool.query("SELECT account_id,role,office_id FROM accounts WHERE account_id=$1", [id]);
  if (!account) return res.status(404).json({ error: "Account not found." });
  const active = req.body?.is_active;
  if (typeof active !== "boolean")
    return res.status(400).json({ error: "Choose whether the account is active." });
  let role = account.role;
  if (req.body.role !== undefined) {
    if (!(["staff", "admin"].includes(req.body.role) && ["staff", "admin"].includes(account.role)))
      return res.status(400).json({
        error: "Only staff/admin accounts may change between staff roles; student roles are fixed.",
      });
    role = req.body.role;
  }
  let officeId = account.office_id;
  if (req.body.office_id !== undefined) {
    if (role === "admin") {
      officeId = req.body.office_id ? paramId(req.body.office_id) : null;
    } else {
      officeId = paramId(req.body.office_id);
      if (!officeId)
        return res.status(400).json({ error: "Choose an assigned office for this staff account." });
    }
  }
  if (role === "staff" && !officeId)
    return res.status(400).json({ error: "Choose an assigned office for this staff account." });
  if (role === "admin") officeId = null;
  await pool.query("UPDATE accounts SET role=$1,office_id=$2,is_active=$3 WHERE account_id=$4", [
    role,
    officeId,
    active,
    id,
  ]);
  if (!active) await pool.query("DELETE FROM sessions WHERE account_id=$1", [id]);
  res.json({ ok: true, role, is_active: active });
});

app.get("/api/admin/offices", requireAuth, requireRoles("admin"), async (_req, res) => {
  const { rows: rows } = await pool.query("SELECT * FROM offices ORDER BY office_name");
  res.json(rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) })));
});
app.post("/api/admin/offices", requireAuth, requireRoles("admin"), async (req, res) => {
  const { errors, value } = validateOfficePayload(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const result = await pool.query(
    "INSERT INTO offices (office_code,office_name,location,description,is_active) VALUES ($1,$2,$3,$4,$5) RETURNING office_id",
    [value.officeCode, value.officeName, value.location, value.description, value.isActive],
  );
  res.status(201).json({ office_id: result.rows[0].office_id });
});
app.put("/api/admin/offices/:id", requireAuth, requireRoles("admin"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid office." });
  const { errors, value } = validateOfficePayload(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const result = await pool.query(
    "UPDATE offices SET office_code=$1,office_name=$2,location=$3,description=$4,is_active=$5 WHERE office_id=$6",
    [value.officeCode, value.officeName, value.location, value.description, value.isActive, id],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Office not found." });
  res.json({ ok: true });
});
app.post(
  "/api/admin/offices/:id/deactivate",
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const id = paramId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid office." });
    const r = await pool.query("UPDATE offices SET is_active=FALSE WHERE office_id=$1", [id]);
    if (!r.rowCount) return res.status(404).json({ error: "Office not found." });
    res.json({ ok: true });
  },
);

app.get("/api/admin/services", requireAuth, requireRoles("admin"), async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT s.*,o.office_code,o.office_name FROM services s JOIN offices o ON o.office_id=s.office_id ORDER BY o.office_name,s.service_name",
  );
  res.json(rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })));
});
app.post("/api/admin/services", requireAuth, requireRoles("admin"), async (req, res) => {
  const { errors, value } = validateServicePayload(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const result = await pool.query(
    "INSERT INTO services (office_id,service_code,service_name,description,audience,is_active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING service_id",
    [
      value.officeId,
      value.serviceCode,
      value.serviceName,
      value.description,
      value.audience,
      value.isActive,
    ],
  );
  res.status(201).json({ service_id: result.rows[0].service_id });
});
app.put("/api/admin/services/:id", requireAuth, requireRoles("admin"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid service." });
  const { errors, value } = validateServicePayload(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(" ") });
  const result = await pool.query(
    "UPDATE services SET office_id=$1,service_code=$2,service_name=$3,description=$4,audience=$5,is_active=$6 WHERE service_id=$7",
    [
      value.officeId,
      value.serviceCode,
      value.serviceName,
      value.description,
      value.audience,
      value.isActive,
      id,
    ],
  );
  if (!result.rowCount) return res.status(404).json({ error: "Service not found." });
  res.json({ ok: true });
});
app.post(
  "/api/admin/services/:id/deactivate",
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const id = paramId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid service." });
    const r = await pool.query("UPDATE services SET is_active=FALSE WHERE service_id=$1", [id]);
    if (!r.rowCount) return res.status(404).json({ error: "Service not found." });
    res.json({ ok: true });
  },
);

app.get("/api/admin/schedules", requireAuth, requireRoles("admin"), async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT sc.*,sv.service_name,sv.office_id,o.office_name FROM schedules sc JOIN services sv ON sv.service_id=sc.service_id JOIN offices o ON o.office_id=sv.office_id ORDER BY sc.schedule_date DESC,sc.start_time LIMIT 1000",
  );
  res.json(rows);
});
app.post("/api/admin/schedules", requireAuth, requireRoles("admin"), async (req, res) => {
  const b = req.body || {};
  const serviceId = paramId(b.service_id);
  const date = String(b.schedule_date || "");
  const start = String(b.start_time || "");
  const end = String(b.end_time || "");
  const capacity = Number(b.capacity);
  if (
    !serviceId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^\d{2}:\d{2}$/.test(start) ||
    !/^\d{2}:\d{2}$/.test(end) ||
    start >= end ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    !["open", "closed"].includes(b.status || "open")
  )
    return res.status(400).json({
      error: "Enter a valid service, date, start/end time, capacity, and open/closed status.",
    });
  const r = await pool.query(
    "INSERT INTO schedules (service_id,schedule_date,start_time,end_time,capacity,status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING schedule_id",
    [serviceId, date, start, end, capacity, b.status || "open"],
  );
  res.status(201).json({ schedule_id: r.rows[0].schedule_id });
});
app.put("/api/admin/schedules/:id", requireAuth, requireRoles("admin"), async (req, res) => {
  const id = paramId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid schedule." });
  const b = req.body || {};
  const serviceId = paramId(b.service_id);
  const capacity = Number(b.capacity);
  if (
    !serviceId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(String(b.schedule_date || "")) ||
    !/^\d{2}:\d{2}$/.test(String(b.start_time || "")) ||
    !/^\d{2}:\d{2}$/.test(String(b.end_time || "")) ||
    b.start_time >= b.end_time ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    !["open", "closed"].includes(b.status)
  )
    return res.status(400).json({ error: "Enter valid schedule fields." });
  const r = await pool.query(
    "UPDATE schedules SET service_id=$1,schedule_date=$2,start_time=$3,end_time=$4,capacity=$5,status=$6 WHERE schedule_id=$7",
    [serviceId, b.schedule_date, b.start_time, b.end_time, capacity, b.status, id],
  );
  if (!r.rowCount) return res.status(404).json({ error: "Schedule not found." });
  res.json({ ok: true });
});
app.post(
  "/api/admin/schedules/:id/deactivate",
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const id = paramId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid schedule." });
    const r = await pool.query("UPDATE schedules SET status='closed' WHERE schedule_id=$1", [id]);
    if (!r.rowCount) return res.status(404).json({ error: "Schedule not found." });
    res.json({ ok: true });
  },
);

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = Number(error.status) || (error.code === "23505" ? 409 : 500);
  res.status(status).json({
    error: status === 500 ? "The request could not be completed. Please try again." : error.message,
  });
});

async function start() {
  let listenServer = app;
  if (process.env.NODE_ENV === "production") {
    const dist = path.join(root, "client", "dist");
    if (fs.existsSync(dist)) {
      app.use(express.static(dist, { index: false }));
      app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
    }
  } else {
    const { createServer: createViteServer } = await import("vite");
    listenServer = createHttpServer(app);
    const vite = await createViteServer({
      configFile: path.join(root, "client", "vite.config.js"),
      server: { middlewareMode: true, hmr: { server: listenServer } },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }
  listenServer.listen(port, "0.0.0.0", () => console.log(`ParSU app listening on ${port}`));
  try {
    await pingDatabase();
    console.log("PostgreSQL connection ready.");
  } catch (error) {
    console.error(
      "PostgreSQL is unavailable; API requests will fail until DATABASE_URL is configured and migrations are applied.",
      error.message,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error("Could not start ParSU application:", error);
    process.exitCode = 1;
  });
}

export default app;
