import "dotenv/config";
import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required. Set it to the Supabase PostgreSQL connection string.");
}

const pool = new Pool({
  connectionString,
  ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
  max: 2,
});

const SLOT_TIMES = [
  ["09:00", "09:30"],
  ["10:30", "11:00"],
  ["13:00", "13:30"],
  ["14:30", "15:00"],
];

const PURPOSES = [
  "I need assistance with my enrollment records for this term.",
  "I would like to clarify the documents required for my request.",
  "I am following up on a university service matter.",
  "I would appreciate guidance about the next steps for this service.",
  "Please help me check the status and requirements for my visit.",
];

const FEEDBACK_COMMENTS = [
  "The visit was helpful; clearer next-step notes would be useful.",
  "Staff were helpful and explained the process clearly.",
  "The appointment was organized and the visit was efficient.",
  "Thank you for the courteous assistance.",
  "Clear instructions made the process easy to follow.",
];

function todayInManila() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function shiftDate(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function isWeekday(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day >= 1 && day <= 5;
}

function timeKey(value) {
  return String(value).slice(0, 5);
}

function dateTimeManila(date, time) {
  return `${date}T${time}:00+08:00`;
}

function queueNumber(officeCode, number) {
  return `${officeCode}-${String(number).padStart(3, "0")}`;
}

async function seed() {
  const client = await pool.connect();
  const today = todayInManila();
  const fromDate = shiftDate(today, -42);
  const toDate = shiftDate(today, 10);
  let scheduledSlots = 0;
  let attemptedAppointments = 0;

  try {
    await client.query("BEGIN");

    const { rows: officeRows } = await client.query(
      `SELECT office_id, office_code
       FROM offices
       WHERE office_code = ANY($1::text[])
       ORDER BY office_id`,
      [["REG", "ADM", "GCS", "OSAS", "CLN"]],
    );
    const offices = new Map(officeRows.map((row) => [row.office_code, row]));
    if (offices.size !== 5) {
      throw new Error("Expected five seeded offices. Run database/supabase_schema.sql first.");
    }

    const { rows: serviceRows } = await client.query(
      `SELECT service_id, office_id, service_code
       FROM services
       WHERE service_code = ANY($1::text[])
       ORDER BY service_id`,
      [["REG-ENR", "REG-TRN", "ADM-CLR", "GCS-CNS", "OSA-ORG", "CLN-MED", "CLN-HLT"]],
    );
    if (serviceRows.length !== 7) {
      throw new Error("Expected seven seeded services. Run database/supabase_schema.sql first.");
    }

    const { rows: accountRows } = await client.query(
      `SELECT account_id, student_no, staff_no, role
       FROM accounts
       WHERE student_no = ANY($1::text[])
          OR staff_no = ANY($2::text[])
       ORDER BY account_id`,
      [
        ["2023-0001", "2023-0002", "2024-0003", "2024-0004", "2022-0005"],
        ["ST002", "ST003", "AD001"],
      ],
    );
    const students = accountRows.filter((row) => row.role === "student");
    const staff = accountRows.filter((row) => ["ST002", "ST003"].includes(row.staff_no));
    const admin = accountRows.find((row) => row.staff_no === "AD001");
    if (students.length < 5 || staff.length < 2 || !admin) {
      throw new Error(
        "Expected the seeded student, staff, and admin accounts. Run database/supabase_schema.sql first.",
      );
    }

    // Create four open slots for each active service on weekdays from 42 days
    // ago through 10 days ahead. The unique key makes reruns safe.
    for (let offset = -42; offset <= 10; offset += 1) {
      const date = shiftDate(today, offset);
      if (!isWeekday(date)) continue;
      for (const service of serviceRows) {
        for (const [startTime, endTime] of SLOT_TIMES) {
          await client.query(
            `INSERT INTO schedules
               (service_id, schedule_date, start_time, end_time, capacity, status)
             VALUES ($1, $2::date, $3::time, $4::time, $5, $6)
             ON CONFLICT (service_id, schedule_date, start_time) DO NOTHING`,
            [service.service_id, date, startTime, endTime, 10, "open"],
          );
          scheduledSlots += 1;
        }
      }
    }

    const { rows: scheduleRows } = await client.query(
      `SELECT schedule_id, service_id, schedule_date::text AS schedule_date,
              start_time::text AS start_time
       FROM schedules
       WHERE schedule_date BETWEEN $1::date AND $2::date`,
      [fromDate, toDate],
    );
    const schedules = new Map(
      scheduleRows.map((row) => [
        `${row.service_id}|${row.schedule_date}|${timeKey(row.start_time)}`,
        row,
      ]),
    );
    const serviceByIndex = (index) => serviceRows[index % serviceRows.length];
    const queueCounts = new Map();
    let sequence = 0;

    // Realistic historical rows with mixed completed, no-show, rejected, and
    // cancelled outcomes; deterministic seed_key values make reruns idempotent.
    for (let offset = -42; offset < 0; offset += 1) {
      const date = shiftDate(today, offset);
      if (!isWeekday(date)) continue;
      const appointmentsToday = 2 + (Math.abs(offset) % 3);

      for (let index = 0; index < appointmentsToday; index += 1) {
        const service = serviceByIndex(sequence * 3 + index);
        const [startTime] = SLOT_TIMES[(sequence + index) % SLOT_TIMES.length];
        const schedule = schedules.get(`${service.service_id}|${date}|${startTime}`);
        if (!schedule) continue;

        const student = students[(sequence + index * 2) % students.length];
        const reviewer = staff[(sequence + index) % staff.length];
        const statusRoll = sequence % 20;
        const status =
          statusRoll < 14 || statusRoll === 19
            ? "completed"
            : statusRoll < 16
              ? "no_show"
              : statusRoll < 18
                ? "rejected"
                : "cancelled";
        const office = [...offices.values()].find((item) => item.office_id === service.office_id);
        const counterKey = `${service.office_id}|${date}`;
        const getsQueueNumber = ["completed", "no_show"].includes(status);
        const nextQueue = (queueCounts.get(counterKey) || 0) + 1;
        const ticket = getsQueueNumber ? queueNumber(office.office_code, nextQueue) : null;
        if (getsQueueNumber) queueCounts.set(counterKey, nextQueue);

        const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
        const calledAtTime = `${String(Math.floor(startMinutes / 60)).padStart(2, "0")}:${String(startMinutes % 60).padStart(2, "0")}`;
        const completedMinutes = startMinutes + 18 + (sequence % 27);
        const completedAtTime = `${String(Math.floor(completedMinutes / 60)).padStart(2, "0")}:${String(completedMinutes % 60).padStart(2, "0")}`;
        const seedKey = `hist-${date}-${String(sequence).padStart(4, "0")}`;
        const hasQueue = ticket !== null;

        await client.query(
          `INSERT INTO appointments
             (seed_key, student_id, service_id, schedule_id, office_id, purpose,
              status, queue_number, queue_date, rejection_reason,
              reviewed_by, reviewed_at, called_by, called_at, completed_by, completed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10,
                   $11, $12::timestamptz, $13, $14::timestamptz, $15, $16::timestamptz)
           ON CONFLICT (seed_key) DO NOTHING`,
          [
            seedKey,
            student.account_id,
            service.service_id,
            schedule.schedule_id,
            service.office_id,
            PURPOSES[(sequence + index) % PURPOSES.length],
            status,
            ticket,
            hasQueue ? date : null,
            status === "rejected"
              ? "Please bring the supporting document listed in the service requirements."
              : null,
            reviewer.account_id,
            dateTimeManila(date, "08:15"),
            hasQueue ? reviewer.account_id : null,
            hasQueue ? dateTimeManila(date, calledAtTime) : null,
            status === "completed" ? reviewer.account_id : null,
            status === "completed" ? dateTimeManila(date, completedAtTime) : null,
          ],
        );
        attemptedAppointments += 1;
        sequence += 1;
      }
    }

    // Add a small set of upcoming pending/approved appointments as well.
    for (let offset = 1; offset <= 7; offset += 1) {
      const date = shiftDate(today, offset);
      if (!isWeekday(date)) continue;
      const service = serviceByIndex(offset - 1);
      const schedule = schedules.get(`${service.service_id}|${date}|09:00`);
      if (!schedule) continue;
      const student = students[(offset - 1) % students.length];
      const status = offset % 3 === 0 ? "approved" : "pending";
      const office = [...offices.values()].find((item) => item.office_id === service.office_id);
      const counterKey = `${service.office_id}|${date}`;
      const nextQueue = (queueCounts.get(counterKey) || 0) + 1;
      const ticket = status === "approved" ? queueNumber(office.office_code, nextQueue) : null;
      if (ticket) queueCounts.set(counterKey, nextQueue);
      const reviewer = staff[(offset - 1) % staff.length];

      await client.query(
        `INSERT INTO appointments
           (seed_key, student_id, service_id, schedule_id, office_id, purpose,
            status, queue_number, queue_date, reviewed_by, reviewed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11::timestamptz)
         ON CONFLICT (seed_key) DO NOTHING`,
        [
          `upcoming-${date}-${service.service_code}`,
          student.account_id,
          service.service_id,
          schedule.schedule_id,
          service.office_id,
          PURPOSES[offset % PURPOSES.length],
          status,
          ticket,
          ticket ? date : null,
          ticket ? reviewer.account_id : null,
          ticket ? dateTimeManila(date, "08:30") : null,
        ],
      );
      attemptedAppointments += 1;
    }

    for (const [key, lastNumber] of queueCounts) {
      const [officeId, queueDate] = key.split("|");
      await client.query(
        `INSERT INTO queue_counters (office_id, queue_date, last_number)
         VALUES ($1, $2::date, $3)
         ON CONFLICT (office_id, queue_date)
         DO UPDATE SET last_number = GREATEST(queue_counters.last_number, EXCLUDED.last_number)`,
        [Number(officeId), queueDate, lastNumber],
      );
    }

    await client.query(
      `INSERT INTO feedback (appointment_id, student_id, rating, comment)
       SELECT a.appointment_id, a.student_id,
              CASE (a.appointment_id % 5)::integer
                WHEN 0 THEN 3 WHEN 1 THEN 4 WHEN 2 THEN 5 WHEN 3 THEN 5 ELSE 4
              END,
              CASE (a.appointment_id % 5)::integer
                WHEN 0 THEN $1::varchar(1200) WHEN 1 THEN $2::varchar(1200)
                WHEN 2 THEN $3::varchar(1200) WHEN 3 THEN $4::varchar(1200)
                ELSE $5::varchar(1200)
              END
       FROM appointments AS a
       WHERE a.seed_key LIKE 'hist-%'
         AND a.status = 'completed'
         AND MOD(a.appointment_id, 4) <> 0
       ON CONFLICT (appointment_id) DO NOTHING`,
      FEEDBACK_COMMENTS,
    );

    const { rows: latestAppointments } = await client.query(
      `SELECT appointment_id, student_id, status
       FROM appointments
       WHERE seed_key LIKE 'hist-%'
       ORDER BY appointment_id DESC
       LIMIT $1`,
      [18],
    );
    for (const appointment of latestAppointments) {
      const isCompleted = appointment.status === "completed";
      const type = appointment.status;
      const title = isCompleted
        ? "Visit completed"
        : appointment.status === "no_show"
          ? "Appointment marked no-show"
          : "Appointment update";
      const message = isCompleted
        ? "Your visit is complete. You can leave feedback in your appointments."
        : `Your appointment is marked ${appointment.status.replace("_", " ")}.`;

      await client.query(
        `INSERT INTO notifications
           (account_id, appointment_id, notification_type, title, message)
         SELECT $1::integer, $2::bigint, $3::varchar(32), $4::varchar(160), $5::varchar(800)
         WHERE NOT EXISTS (
           SELECT 1 FROM notifications
           WHERE account_id = $1::integer
             AND appointment_id = $2::bigint
             AND notification_type = $3::varchar(32)
         )
         ON CONFLICT DO NOTHING`,
        [appointment.student_id, appointment.appointment_id, type, title, message],
      );
    }

    await client.query(
      `INSERT INTO notifications (account_id, notification_type, title, message)
       SELECT $1::integer, 'system', 'Demo environment ready',
              'Fictional ParSU sample data is loaded for demonstration.'
       WHERE (SELECT COUNT(*) FROM notifications WHERE account_id = $1::integer) < $2::bigint
       ON CONFLICT DO NOTHING`,
      [admin.account_id, 2],
    );

    const { rows: totals } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE seed_key LIKE 'hist-%')::integer AS historical_appointments,
              COUNT(*) FILTER (WHERE seed_key LIKE 'upcoming-%')::integer AS upcoming_appointments,
              (SELECT COUNT(*)::integer FROM feedback) AS feedback_rows,
              (SELECT COUNT(*)::integer FROM notifications) AS notification_rows
       FROM appointments`,
    );
    if (totals[0].historical_appointments < 15) {
      throw new Error(
        `Seed generated only ${totals[0].historical_appointments} historical appointments; at least 15 are required.`,
      );
    }

    await client.query("COMMIT");
    console.info("PostgreSQL seed complete", {
      scheduledSlots,
      appointmentsAttempted: attemptedAppointments,
      ...totals[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error("PostgreSQL seed failed:", error.message);
  process.exitCode = 1;
});
