# ParSU Student Appointment and Queue System

## About the project

This is a full-stack web app for managing student appointments at Partido State University (ParSU). Students can book and track appointments. Staff and administrators can manage appointment records.

The main CRUD table is `appointments`. The app uses a React/Vite website, a custom Express API, and a PostgreSQL database hosted on Supabase. The browser sends requests to Express; it does not connect directly to Supabase.

## Live links

- **Live website:** (https://parsuqueue.vercel.app/)
- **Express API:** https://parsu-student-appointment-system-22sj-gs47wyu1s.vercel.app/api/health
- **GitHub repository:** 
- https://github.com/reyaniel470-mae/Parsu-student-appointment-system.git

## Team members

| Member | Role or contribution |
| --- | --- |
| Reyan Niel P. Milante | Database conversion, backend API, React CRUD interface, validation, testing, documentation, and deployment preparation |
| Christian Ian P. Bohayo | Requirements review, testing, documentation review, and final project preparation |

## Main features

- Students can book appointments and view their appointment status, queue details, notifications, and feedback.
- Staff and administrators can list, search, filter, sort, view, add, edit, and delete appointments.
- The appointment forms use read-only lookup data for students, offices, services, and schedules.
- The app checks appointment data in the browser and again in the API.
- The staff appointment list supports sorting and pagination.

## Main table: `appointments`

The `appointments` table stores appointment requests and their status. The form edits the student, service, schedule, office, purpose, and status. Queue numbers and review or completion details are managed by the app.

| Column | PostgreSQL type and rule |
| --- | --- |
| `appointment_id` | `BIGINT`, identity primary key |
| `seed_key` | `VARCHAR(80)`, unique; used by the demo-data seed |
| `student_id` | `INTEGER NOT NULL`, foreign key to `accounts.account_id` |
| `service_id` | `INTEGER NOT NULL`, foreign key to `services.service_id` |
| `schedule_id` | `INTEGER NOT NULL`, foreign key to `schedules.schedule_id` |
| `office_id` | `INTEGER NOT NULL`, foreign key to `offices.office_id` |
| `purpose` | `VARCHAR(1200) NOT NULL` |
| `status` | `VARCHAR(10) NOT NULL`, defaults to `pending`; limited to `pending`, `approved`, `serving`, `completed`, `rejected`, `cancelled`, or `no_show` |
| `queue_number` | `VARCHAR(20)`, assigned by the queue workflow |
| `queue_date` | `DATE`, assigned by the queue workflow |
| `rejection_reason` | `VARCHAR(1200)`, optional |
| `reviewed_by` | `INTEGER`, optional foreign key to `accounts.account_id` |
| `reviewed_at` | `TIMESTAMPTZ`, optional |
| `called_by` | `INTEGER`, optional foreign key to `accounts.account_id` |
| `called_at` | `TIMESTAMPTZ`, optional |
| `completed_by` | `INTEGER`, optional foreign key to `accounts.account_id` |
| `completed_at` | `TIMESTAMPTZ`, optional |
| `created_at` | `TIMESTAMPTZ NOT NULL`, defaults to the current time |
| `updated_at` | `TIMESTAMPTZ NOT NULL`, defaults to the current time; updated by Express |

The table also has a unique constraint for `(office_id, queue_date, queue_number)`.

## API routes

These are the five routes used for full CRUD on appointments:

| Method | Route | Purpose | Successful response |
| --- | --- | --- | --- |
| `GET` | `/api/appointments` | List appointments | `200` with a list |
| `GET` | `/api/appointments/:id` | View one appointment | `200` with a record |
| `POST` | `/api/appointments` | Create an appointment | `201` with the created record |
| `PUT` | `/api/appointments/:id` | Update an appointment | `200` with the updated record |
| `DELETE` | `/api/appointments/:id` | Delete an appointment | `204` with no response body |

The API also has lookup, sign-in, and health-check routes.

## Technology

- **Frontend:** React 19 and Vite
- **Backend:** Node.js and Express
- **Database:** PostgreSQL on Supabase
- **Database driver:** `pg`
- **Authentication:** Express sessions and server-side authorization

The frontend accesses the database through the Express API, not through `supabase-js` or Firebase.

## Database files and changes

- `database/db_project.sql` is the original MySQL database export required for the course.
- `database/supabase_schema.sql` is the PostgreSQL schema used by the app.
- `database/seed-postgres.js` adds demo data to PostgreSQL.

The original MySQL export is retained unchanged for the course. The PostgreSQL schema keeps the project tables and relationships, with these compatibility changes:

- MySQL auto-increment columns were converted to PostgreSQL identity columns.
- Boolean fields use PostgreSQL `BOOLEAN`; fixed-choice fields use `VARCHAR` with `CHECK` constraints.
- MySQL date/time fields were converted to PostgreSQL date/time types.
- Foreign keys, unique constraints, and indexes are defined in the PostgreSQL schema.
- Express updates `updated_at`, because PostgreSQL does not use MySQL's `ON UPDATE` column behavior.
- The seed script creates schedules, appointments, and related demo records for PostgreSQL.

## Deploy to Vercel

The frontend and Express API use separate Vercel projects. Import the same GitHub repository for both projects and use the repository root (`.`) as each project's root directory.

### Deploy the API

1. Create a Vercel project for the repository and select the **Express** framework preset. Vercel uses the root `server.js` entry point.
2. Add these server environment variables:
   - `DATABASE_URL` — the Supabase PostgreSQL connection string.
   - `DATABASE_SSL=true`
   - `DB_POOL_MAX=3`
3. Deploy the project and check that `https://YOUR-API-DOMAIN/api/health` reports that the database is ready.

### Deploy the frontend

1. Create a second Vercel project for the same repository.
2. Set the framework preset to **Other**, the install command to `npm ci`, the build command to `npm run build`, and the output directory to `client/dist`.
3. Add `VITE_API_URL` with the API project's origin, for example `https://YOUR-API-DOMAIN`. Do not add `/api` or a trailing slash.
4. Deploy the project. Then add `CLIENT_URL` to the API project's environment variables using the exact frontend origin, for example `https://YOUR-APP-DOMAIN`, and redeploy the API.

After both projects are deployed, test sign-in and the appointment list, detail, create, update, and delete actions on the live website. Add the real frontend, API, and repository URLs to the Live links section above. Keep `DATABASE_URL` in the API project's environment variables only; never put it in the frontend project.

## Run the project locally

### Requirements

- Node.js 20 or later
- npm
- A Supabase PostgreSQL database and its connection string

### Setup

1. Open the project folder in VS Code and open a terminal at the project root.
2. Install the dependencies:

   ```bash
   npm ci
   ```

3. Copy the environment template. In Windows PowerShell, run:

   ```powershell
   Copy-Item .env.example .env
   ```

   On macOS or Linux, run `cp .env.example .env`.

4. Open `.env` and set `DATABASE_URL` to your private Supabase PostgreSQL connection string. Never commit or share the real `.env` file.
5. In the Supabase SQL Editor, run `database/supabase_schema.sql`.
6. Add the demo data:

   ```bash
   npm run db:seed:postgres
   ```

7. Start the app:

   ```bash
   npm run dev
   ```

8. Open `http://localhost:3000`. The API health check is at `http://localhost:3000/api/health`.

For local development, `client/.env.example` contains the API address used by the frontend. Copy it to `client/.env` only if you need to change that address.

Seeded demo accounts use fictional information. The demo password is `parsu2026`; do not reuse it for a real account.

## Environment variables

The root `.env.example` contains server-side settings. `client/.env.example` contains the frontend API address. Do not put database credentials in any `client/.env` file.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the server and seed script |
| `DATABASE_SSL` | Enables SSL for the database connection |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Optional local PostgreSQL connection settings when `DATABASE_URL` is empty |
| `DB_POOL_MAX` | Maximum number of database connections in the pool |
| `PORT` | Express server port |
| `NODE_ENV` | Runtime environment |
| `CLIENT_URL` | Exact frontend origin allowed to call the API |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional email notification settings |
| `VITE_API_URL` | API origin, normally `http://localhost:3000` locally; do not include `/api` |

## Screenshots

The screenshots below show the appointment list, the add-appointment form, and the student home page in a phone-sized layout.

### Appointment list

![Appointment list at a 360px viewport](docs/Appointment%20list.png)

### Add appointment form

![Add appointment form](docs/Add%20or%20edit%20appointment%20form.png)

### Mobile layout

![Student home page in a mobile layout](docs/Mobile%20layout%20at%20360px%20wide.png)

## Checks

Run these commands from the project root:

```bash
npm test
npm run lint
npm run format:check
npm run build
```

This is a course project using fictional demo records, not an official ParSU service. Do not use real student information without the university's approval and appropriate privacy and security protections.
