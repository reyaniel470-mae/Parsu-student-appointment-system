import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  ClipboardList,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  MapPin,
  RefreshCw,
  Search,
  Star,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, downloadCsv, post, put } from "../api.js";
import AppointmentCrud from "../components/AppointmentCrud.jsx";

const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const displayDate = (value, options = { weekday: "short", month: "short", day: "numeric" }) =>
  value
    ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString("en-PH", options)
    : "Date to be set";
const displayTime = (value) =>
  value
    ? new Date(`2000-01-01T${String(value).slice(0, 5)}:00`).toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
const statusLabel = (value) => String(value || "").replaceAll("_", " ");
const formatTimeAgo = (value) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : `${Math.round(hours / 24)} days ago`;
};

function Loading({ text = "Loading records" }) {
  return (
    <div className="empty-state">
      <span>
        <RefreshCw size={17} />
      </span>
      <strong>{text}</strong>
    </div>
  );
}
function ErrorState({ error, retry }) {
  return (
    <div className="empty-state">
      <span>
        <X size={17} />
      </span>
      <strong>We couldn’t load this view</strong>
      <p>{error}</p>
      <button className="button button-secondary" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
function Empty({ icon: Icon = CalendarDays, title, detail, action, onAction }) {
  return (
    <div className="empty-state">
      <span>
        <Icon size={18} />
      </span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action && (
        <button className="button button-secondary" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}
function StatCard({ icon: Icon, label, value, detail, tone = "blue" }) {
  return (
    <div className="card stat-card">
      <span className={`stat-icon ${tone}`}>
        <Icon size={18} />
      </span>
      <span className="stat-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </span>
    </div>
  );
}
function StatusPill({ status }) {
  return <span className={`status-pill status-${status}`}>{statusLabel(status)}</span>;
}

export default function Pages(props) {
  const { page, user, refreshKey, onRefresh, onNavigate, onError, notifications, onNoticeRead } =
    props;
  if (page === "home")
    return <Dashboard user={user} refreshKey={refreshKey} onNavigate={onNavigate} />;
  if (page === "book") return <BookingPage onRefresh={onRefresh} onError={onError} />;
  if (page === "offices") return <OfficeDirectory onNavigate={onNavigate} />;
  if (page === "queue")
    return (
      <QueuePage user={user} refreshKey={refreshKey} onError={onError} onRefresh={onRefresh} />
    );
  if (page === "appointments")
    return user.role === "student" ? (
      <AppointmentsPage
        user={user}
        refreshKey={refreshKey}
        onError={onError}
        onRefresh={onRefresh}
        onNavigate={onNavigate}
      />
    ) : (
      <AppointmentCrud onError={onError} onRefresh={onRefresh} />
    );
  if (page === "notifications")
    return (
      <NotificationsPage
        items={notifications}
        onNoticeRead={onNoticeRead}
        onMarkAllRead={props.onMarkAllRead}
      />
    );
  if (page === "feedback") return <FeedbackPage refreshKey={refreshKey} />;
  if (page === "reports") return <ReportsPage refreshKey={refreshKey} onError={onError} />;
  if (page === "manage") return <AdminManagement refreshKey={refreshKey} onError={onError} />;
  if (page === "accounts") return <AdminAccounts refreshKey={refreshKey} onError={onError} />;
  return (
    <Empty
      title="Choose a workspace page"
      detail="Use the navigation to open a service workspace."
    />
  );
}

function Dashboard({ user, refreshKey, onNavigate }) {
  const [appointments, setAppointments] = useState(null);
  const [offices, setOffices] = useState([]);
  const [queue, setQueue] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    Promise.all([
      api("/appointments"),
      api("/offices"),
      user.role === "staff" || user.role === "admin" ? api("/feedback") : Promise.resolve([]),
    ])
      .then(async ([records, officeRecords, ratings]) => {
        if (!active) return;
        setAppointments(records);
        setOffices(officeRecords);
        setFeedback(ratings);
        if (user.role === "student") {
          const upcoming = records
            .filter(
              (item) =>
                ["pending", "approved", "serving"].includes(item.status) &&
                item.schedule_date >= TODAY,
            )
            .sort((a, b) =>
              `${a.schedule_date} ${a.start_time}`.localeCompare(
                `${b.schedule_date} ${b.start_time}`,
              ),
            )[0];
          if (upcoming?.office_id && ["approved", "serving"].includes(upcoming.status)) {
            const board = await api(
              `/queue?office_id=${upcoming.office_id}&date=${upcoming.queue_date || upcoming.schedule_date}`,
            );
            if (active) setQueue(board);
          }
        }
      })
      .catch((failure) => active && setError(failure.message));
    return () => {
      active = false;
    };
  }, [user, refreshKey]);
  if (error) return <ErrorState error={error} retry={() => setError("")} />;
  if (!appointments) return <Loading />;
  if (user.role === "student") {
    const upcoming = appointments
      .filter(
        (item) =>
          ["pending", "approved", "serving"].includes(item.status) && item.schedule_date >= TODAY,
      )
      .sort((a, b) =>
        `${a.schedule_date} ${a.start_time}`.localeCompare(`${b.schedule_date} ${b.start_time}`),
      )[0];
    const completed = appointments.filter((item) => item.status === "completed").length;
    const awaiting = appointments.filter((item) => item.status === "pending").length;
    const availableOfficeCount = offices.length;
    return (
      <>
        <div className="student-welcome">
          <div>
            <span className="eyebrow">YOUR PARSU SERVICE DESK</span>
            <h2>Good day, {user.full_name.split(" ")[0]}.</h2>
            <p>Your next campus service, queue number and updates — all in one place.</p>
          </div>
          <div className="welcome-mark">
            <span>PARA SA BAYAN</span>
            <strong>
              Ready when
              <br />
              you are.
            </strong>
          </div>
        </div>
        <div className="stat-grid">
          <StatCard
            icon={CalendarClock}
            label="Upcoming requests"
            value={
              appointments.filter(
                (item) =>
                  ["pending", "approved", "serving"].includes(item.status) &&
                  item.schedule_date >= TODAY,
              ).length
            }
            detail="Active or awaiting review"
            tone="blue"
          />
          <StatCard
            icon={Clock3}
            label="Awaiting review"
            value={awaiting}
            detail="Requests with the office"
            tone="amber"
          />
          <StatCard
            icon={CheckCircle2}
            label="Completed visits"
            value={completed}
            detail="Your recent service history"
            tone="green"
          />
          <StatCard
            icon={Building2}
            label="Service offices"
            value={availableOfficeCount}
            detail="University-wide directory"
            tone="gold"
          />
        </div>
        <div className="page-grid two-column">
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h3 className="card-title">Your next appointment</h3>
                <p className="card-subtitle">Track the request and keep your place in line.</p>
              </div>
              <button className="text-link" onClick={() => onNavigate("appointments")}>
                View all <ChevronRight size={14} />
              </button>
            </div>
            {upcoming ? (
              <div className="appointment-card">
                <div className="appointment-card-content">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      alignItems: "center",
                    }}
                  >
                    <span className="eyebrow">
                      {upcoming.office_code} · {upcoming.service_name}
                    </span>
                    <StatusPill status={upcoming.status} />
                  </div>
                  <div className="queue-code">
                    {upcoming.queue_number ||
                      (upcoming.status === "pending" ? "REQUESTED" : "— — —")}
                  </div>
                  <div className="appointment-meta">
                    <span>
                      <CalendarDays size={13} />
                      {displayDate(upcoming.schedule_date)}
                    </span>
                    <span className="meta-dot">·</span>
                    <span>
                      <Clock3 size={13} />
                      {displayTime(upcoming.start_time)}
                    </span>
                  </div>
                  {upcoming.status === "approved" && (
                    <div className="queue-standing">
                      <div>
                        <strong>{queue?.my_standing?.students_ahead ?? "—"}</strong>
                        <small>students ahead</small>
                      </div>
                      <div>
                        <strong>
                          {queue?.my_standing?.estimated_wait_minutes
                            ? `${queue.my_standing.estimated_wait_minutes} min`
                            : "—"}
                        </strong>
                        <small>estimated wait</small>
                      </div>
                      <div>
                        <strong>{queue?.now_serving?.queue_number || "—"}</strong>
                        <small>now serving</small>
                      </div>
                    </div>
                  )}
                  <button
                    className="text-link"
                    onClick={() =>
                      onNavigate(upcoming.status === "pending" ? "appointments" : "queue")
                    }
                  >
                    {upcoming.status === "pending" ? "Check request" : "Open live queue"}
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            ) : (
              <Empty
                icon={CalendarDays}
                title="No upcoming appointment"
                detail="Choose a university service and request a time that works for you."
                action="Book an appointment"
                onAction={() => onNavigate("book")}
              />
            )}
          </section>
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h3 className="card-title">Recent notifications</h3>
                <p className="card-subtitle">Updates about your requests and visits.</p>
              </div>
              <button className="text-link" onClick={() => onNavigate("notifications")}>
                See all <ChevronRight size={14} />
              </button>
            </div>
            <NotificationsPreview />
          </section>
        </div>
        <section className="card card-pad" style={{ marginTop: 17 }}>
          <div className="card-head">
            <div>
              <h3 className="card-title">Quick actions</h3>
              <p className="card-subtitle">Find the right campus service or check today’s lines.</p>
            </div>
          </div>
          <div className="quick-actions">
            <button onClick={() => onNavigate("book")}>
              <span className="quick-icon navy">
                <CalendarDays size={18} />
              </span>
              <span>
                <strong>Book a service</strong>
                <small>Choose office, service and time</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
            <button onClick={() => onNavigate("offices")}>
              <span className="quick-icon blue">
                <Building2 size={18} />
              </span>
              <span>
                <strong>Browse offices</strong>
                <small>See service information and hours</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
            <button onClick={() => onNavigate("queue")}>
              <span className="quick-icon gold">
                <Activity size={18} />
              </span>
              <span>
                <strong>View live queue</strong>
                <small>Follow numbers called to the counter</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          </div>
        </section>
      </>
    );
  }
  const pending = appointments.filter((item) => item.status === "pending");
  const waiting = appointments.filter((item) => ["approved", "serving"].includes(item.status));
  const todayCompleted = appointments.filter(
    (item) => item.status === "completed" && item.schedule_date === TODAY,
  ).length;
  const average = feedback.length
    ? (feedback.reduce((sum, item) => sum + Number(item.rating), 0) / feedback.length).toFixed(1)
    : "—";
  return (
    <>
      <div className="staff-welcome">
        <div>
          <span className="eyebrow">OFFICE SERVICE DESK</span>
          <h2>Let’s keep the line moving.</h2>
          <p>Review appointment requests, call the next number and follow today’s visit flow.</p>
        </div>
        <button className="button button-primary" onClick={() => onNavigate("appointments")}>
          <ClipboardList size={16} /> Open appointments
        </button>
      </div>
      <div className="stat-grid">
        <StatCard
          icon={CalendarClock}
          label="Needs review"
          value={pending.length}
          detail="Pending appointment requests"
          tone="amber"
        />
        <StatCard
          icon={Users}
          label="In the queue"
          value={waiting.length}
          detail="Approved and serving"
          tone="blue"
        />
        <StatCard
          icon={CheckCircle2}
          label="Completed today"
          value={todayCompleted}
          detail="Across all offices"
          tone="green"
        />
        <StatCard
          icon={Star}
          label="Average rating"
          value={average}
          detail={`${feedback.length} student ratings`}
          tone="gold"
        />
      </div>
      <div className="page-grid two-column">
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">Requests that need review</h3>
              <p className="card-subtitle">Confirm or decline requests with a clear reason.</p>
            </div>
            <button className="text-link" onClick={() => onNavigate("appointments")}>
              Review all <ChevronRight size={14} />
            </button>
          </div>
          <RecentStaffRequests items={pending.slice(0, 5)} onNavigate={onNavigate} />
        </section>
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">Service overview</h3>
              <p className="card-subtitle">Quick links for the staff workspace.</p>
            </div>
          </div>
          <div className="staff-links">
            <button onClick={() => onNavigate("queue")}>
              <span className="list-mark">
                <Activity size={16} />
              </span>
              <span className="list-copy">
                <strong>Open live queue board</strong>
                <small>See each office’s waiting numbers</small>
              </span>
              <ChevronRight size={15} />
            </button>
            <button onClick={() => onNavigate("feedback")}>
              <span className="list-mark">
                <Star size={16} />
              </span>
              <span className="list-copy">
                <strong>Student feedback</strong>
                <small>
                  {feedback.length} responses · average {average}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
            <button onClick={() => onNavigate("reports")}>
              <span className="list-mark">
                <FileText size={16} />
              </span>
              <span className="list-copy">
                <strong>Service reports</strong>
                <small>Volume, completion, handling and ratings</small>
              </span>
              <ChevronRight size={15} />
            </button>
          </div>
        </section>
      </div>
    </>
  );
}

function NotificationsPreview() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    api("/notifications")
      .then(setItems)
      .catch(() => setItems([]));
  }, []);
  const recent = items.slice(0, 4);
  if (!recent.length)
    return (
      <Empty icon={Check} title="Nothing new" detail="Appointment updates will appear here." />
    );
  return (
    <div className="inline-list">
      {recent.map((item) => (
        <div className="list-row" key={item.notification_id}>
          <span className="list-mark">
            <CalendarClock size={15} />
          </span>
          <span className="list-copy">
            <strong>{item.title}</strong>
            <small>{item.message}</small>
          </span>
          <span className="list-time">{formatTimeAgo(item.created_at)}</span>
        </div>
      ))}
    </div>
  );
}
function RecentStaffRequests({ items, onNavigate }) {
  if (!items.length)
    return (
      <Empty
        icon={CheckCircle2}
        title="No requests waiting"
        detail="New student requests for your offices will appear here."
      />
    );
  return (
    <div className="inline-list">
      {items.map((item) => (
        <div className="list-row" key={item.appointment_id}>
          <span className="list-mark">
            <CalendarDays size={15} />
          </span>
          <span className="list-copy">
            <strong>
              {item.student_name} <small>· {item.student_no}</small>
            </strong>
            <small>
              {item.office_code} · {item.service_name} · {displayDate(item.schedule_date)}
            </small>
          </span>
          <button className="small-action" onClick={() => onNavigate("appointments")}>
            Review <ChevronRight size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

function OfficeDirectory({ onNavigate }) {
  const [offices, setOffices] = useState(null);
  const [services, setServices] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api("/offices"), api("/services")])
      .then(([a, b]) => {
        setOffices(a);
        setServices(b);
      })
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <ErrorState error={error} retry={() => setError("")} />;
  if (!offices) return <Loading text="Loading service offices" />;
  return (
    <>
      <div className="directory-intro">
        <p>
          Explore the services available across campus. Ratings reflect student feedback on
          completed visits.
        </p>
        <button className="button button-primary" onClick={() => onNavigate("book")}>
          <CalendarDays size={15} /> Book a service
        </button>
      </div>
      <div className="office-grid">
        {offices.map((office) => (
          <article className="card office-card" key={office.office_id}>
            <span className="office-code">{office.office_code}</span>
            <h3>{office.office_name}</h3>
            <span className="office-location">
              <MapPin size={13} />
              {office.location}
            </span>
            <p className="office-description">{office.description}</p>
            <div className="service-tags">
              {services
                .filter((service) => Number(service.office_id) === Number(office.office_id))
                .map((service) => (
                  <span key={service.service_id}>{service.service_name}</span>
                ))}
            </div>
            <div className="office-card-foot">
              <span>
                <Star className="star-color" size={13} />
                {office.average_rating ? Number(office.average_rating).toFixed(1) : "New"} ·{" "}
                {
                  services.filter(
                    (service) => Number(service.office_id) === Number(office.office_id),
                  ).length
                }{" "}
                services
              </span>
              <span>
                {office.next_available
                  ? `Next ${displayDate(office.next_available, { month: "short", day: "numeric" })}`
                  : "No upcoming slots"}
              </span>
            </div>
            <button className="office-book-link" onClick={() => onNavigate("book")}>
              Book here <ArrowRight size={13} />
            </button>
          </article>
        ))}
      </div>
    </>
  );
}

function BookingPage({ onRefresh, onError }) {
  const [offices, setOffices] = useState([]);
  const [services, setServices] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [officeId, setOfficeId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [scheduleId, setScheduleId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    api("/offices")
      .then((data) => {
        setOffices(data);
        if (data[0]) setOfficeId(String(data[0].office_id));
      })
      .catch((e) => onError(e.message))
      .finally(() => setLoading(false));
  }, [onError]);
  useEffect(() => {
    if (!officeId) {
      setServices([]);
      return;
    }
    api(`/services?office_id=${officeId}`)
      .then((data) => {
        setServices(data);
        setServiceId("");
        setSchedules([]);
        setScheduleId("");
      })
      .catch((e) => onError(e.message));
  }, [officeId, onError]);
  useEffect(() => {
    if (!serviceId) {
      setSchedules([]);
      return;
    }
    api(`/schedules?service_id=${serviceId}`)
      .then((data) => {
        setSchedules(data);
        setScheduleId("");
      })
      .catch((e) => onError(e.message));
  }, [serviceId, onError]);
  const chosenService = services.find((item) => String(item.service_id) === serviceId);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await post("/appointments", {
        office_id: Number(officeId),
        service_id: Number(serviceId),
        schedule_id: Number(scheduleId),
        purpose,
      });
      setMessage("Your appointment request was submitted to the office for review.");
      setPurpose("");
      setScheduleId("");
      onRefresh();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <Loading text="Loading booking options" />;
  return (
    <div className="page-grid two-column booking-layout">
      <div>
        <section className="card form-card">
          <h2>Request an appointment</h2>
          <p>
            Choose a university office and service, then select an open time. The office will review
            your request before a queue number is issued.
          </p>
          <form onSubmit={submit}>
            <div className="form-grid">
              <label className="field">
                1. Office
                <select
                  className="field-control"
                  value={officeId}
                  onChange={(event) => setOfficeId(event.target.value)}
                  required
                >
                  <option value="">Choose an office</option>
                  {offices.map((office) => (
                    <option value={office.office_id} key={office.office_id}>
                      {office.office_code} · {office.office_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                2. Service
                <select
                  className="field-control"
                  value={serviceId}
                  onChange={(event) => setServiceId(event.target.value)}
                  required
                  disabled={!services.length}
                >
                  <option value="">Choose a service</option>
                  {services.map((service) => (
                    <option value={service.service_id} key={service.service_id}>
                      {service.service_name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field full">
                3. Available schedule
                <span className="field-note">Only open slots with capacity are shown.</span>
                {schedules.length ? (
                  <div className="schedule-options">
                    {schedules.map((schedule) => (
                      <label
                        className={`schedule-option ${scheduleId === String(schedule.schedule_id) ? "selected" : ""}`}
                        key={schedule.schedule_id}
                      >
                        <input
                          type="radio"
                          name="schedule"
                          required
                          value={schedule.schedule_id}
                          checked={scheduleId === String(schedule.schedule_id)}
                          onChange={() => setScheduleId(String(schedule.schedule_id))}
                        />
                        <span>
                          <strong>
                            {displayDate(schedule.schedule_date)} ·{" "}
                            {displayTime(schedule.start_time)}
                          </strong>
                          <small>
                            {schedule.remaining} of {schedule.capacity} spots available · until{" "}
                            {displayTime(schedule.end_time)}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="slot-empty">
                    {serviceId
                      ? "No open schedules are available for this service right now."
                      : "Select an office and service to see available times."}
                  </div>
                )}
              </div>
              <label className="field full">
                4. Purpose of visit
                <textarea
                  className="field-control"
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  placeholder="Briefly tell the office what you need help with."
                  minLength={10}
                  maxLength={1200}
                  required
                />
                <span className="field-note">
                  10–1,200 characters · {purpose.trim().length} entered
                </span>
              </label>
            </div>
            {message && (
              <div
                className={message.startsWith("Your appointment") ? "success-note" : "form-error"}
                role="status"
              >
                {message}
              </div>
            )}
            <div className="form-actions">
              <button
                className="button button-primary"
                type="submit"
                disabled={busy || !scheduleId || purpose.trim().length < 10}
              >
                {busy ? (
                  "Submitting…"
                ) : (
                  <>
                    Submit appointment request <ArrowRight size={15} />
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      </div>
      <aside className="booking-aside">
        <section className="card card-pad">
          <span className="aside-icon">
            <CalendarClock size={18} />
          </span>
          <h3 className="card-title">What happens next?</h3>
          <div className="steps-list">
            <div>
              <span>1</span>
              <div>
                <strong>Office review</strong>
                <small>Staff check your request and schedule.</small>
              </div>
            </div>
            <div>
              <span>2</span>
              <div>
                <strong>Your queue number</strong>
                <small>After approval, a unique office number appears here.</small>
              </div>
            </div>
            <div>
              <span>3</span>
              <div>
                <strong>Follow the live queue</strong>
                <small>We’ll notify you when it is your turn.</small>
              </div>
            </div>
          </div>
        </section>
        <section className="card card-pad selected-service-card">
          <span className="eyebrow">SELECTED SERVICE</span>
          <h3>{chosenService?.service_name || "Choose a service"}</h3>
          <p>
            {chosenService?.description ||
              "Details and audience will appear after you choose a service."}
          </p>
          {chosenService && <span className="audience-label">For: {chosenService.audience}</span>}
        </section>
      </aside>
    </div>
  );
}

function QueuePage({ user, refreshKey, onRefresh, onError }) {
  const [offices, setOffices] = useState([]);
  const [officeId, setOfficeId] = useState("");
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [manual, setManual] = useState(0);
  const [error, setError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  useEffect(() => {
    api("/offices")
      .then((data) => {
        setOffices(data);
        const selected =
          user.office_id && data.some((o) => Number(o.office_id) === Number(user.office_id))
            ? String(user.office_id)
            : String(data[0]?.office_id || "");
        setOfficeId((current) => current || selected);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [user.office_id]);
  useEffect(() => {
    if (!officeId) return;
    let active = true;
    async function load() {
      try {
        const result = await api(`/queue?office_id=${officeId}`);
        if (active) {
          setBoard(result);
          setError("");
        }
      } catch (e) {
        if (active) setError(e.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    const timer = window.setInterval(load, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [officeId, manual, refreshKey]);
  async function callNext() {
    setActionBusy(true);
    try {
      await post(`/queue/${officeId}/call-next`, {});
      setManual((x) => x + 1);
      onRefresh();
    } catch (e) {
      onError(e.message);
    } finally {
      setActionBusy(false);
    }
  }
  const selected = offices.find((o) => String(o.office_id) === officeId);
  if (loading && !board) return <Loading text="Connecting to the live queue" />;
  if (error && !board) return <ErrorState error={error} retry={() => setManual((x) => x + 1)} />;
  return (
    <>
      <div className="office-select-row">
        <label htmlFor="queue-office" className="visually-hidden">
          Choose office queue
        </label>
        <select id="queue-office" value={officeId} onChange={(e) => setOfficeId(e.target.value)}>
          {offices.map((office) => (
            <option key={office.office_id} value={office.office_id}>
              {office.office_code} · {office.office_name}
            </option>
          ))}
        </select>
        <button className="button button-secondary" onClick={() => setManual((x) => x + 1)}>
          <RefreshCw size={14} /> Refresh
        </button>
        {(user.role === "staff" || user.role === "admin") && (
          <button
            className="button button-primary"
            onClick={callNext}
            disabled={actionBusy || !board?.waiting?.length}
          >
            <Users size={14} />
            {actionBusy ? "Calling…" : "Call next number"}
          </button>
        )}
        <span className="updated-text">
          Updated {board?.updated_at ? new Date(board.updated_at).toLocaleTimeString() : "—"} ·
          refreshes every 10 seconds
        </span>
      </div>
      <div className="stat-grid">
        <StatCard
          icon={Users}
          label="Waiting"
          value={board?.waiting?.length || 0}
          detail="Approved queue numbers"
          tone="blue"
        />
        <StatCard
          icon={CheckCircle2}
          label="Completed today"
          value={board?.completed_today || 0}
          detail="Visits finished"
          tone="green"
        />
        <StatCard
          icon={Clock3}
          label="Typical service time"
          value={`${board?.average_handling_minutes || 10} min`}
          detail="Based on recent visits"
          tone="gold"
        />
        <StatCard
          icon={Building2}
          label="Office code"
          value={selected?.office_code || "—"}
          detail="Numbers reset by visit date"
          tone="amber"
        />
      </div>
      <div className="queue-panels">
        <section className="card queue-current">
          <div className="queue-current-label">
            <span>NOW SERVING</span>
            <span>LIVE BOARD</span>
          </div>
          <div className="queue-current-number">{board?.now_serving?.queue_number || "— — —"}</div>
          <div className="queue-current-service">
            {board?.now_serving
              ? `${board.now_serving.service_name}${board.now_serving.student_name ? ` · ${board.now_serving.student_name}` : ""}`
              : "No number is being served at the moment."}
          </div>
        </section>
        <section className="card queue-board">
          <div className="queue-board-head">
            <strong>Waiting list</strong>
            <small>
              {displayDate(board?.date, { weekday: "long", month: "short", day: "numeric" })}
            </small>
          </div>
          {board?.waiting?.length ? (
            board.waiting.map((item, index) => (
              <div
                className={`queue-row ${item.is_mine ? "mine" : ""}`}
                key={item.appointment_id || item.queue_number}
              >
                <span className="queue-row-number">{item.queue_number}</span>
                <span className="queue-row-copy">
                  <strong>
                    {item.is_mine
                      ? "Your place in line"
                      : user.role === "staff" || user.role === "admin"
                        ? item.student_name
                        : "Student appointment"}
                  </strong>
                  <small>
                    {item.service_name} · {displayTime(item.start_time)}
                  </small>
                </span>
                {item.is_mine && <span className="status-pill status-approved">YOU</span>}
                <span className="queue-minutes">
                  ~{index * Number(board?.average_handling_minutes || 10)} min
                </span>
              </div>
            ))
          ) : (
            <Empty
              icon={CheckCircle2}
              title="No one waiting"
              detail="Approved queue numbers will appear here."
            />
          )}
        </section>
      </div>
    </>
  );
}

function AppointmentsPage({ user, refreshKey, onError, onRefresh, onNavigate }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(user.role === "student" ? "all" : "needs");
  const [search, setSearch] = useState("");
  const [decline, setDecline] = useState(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [feedbackTarget, setFeedbackTarget] = useState(null);
  const load = useCallback(async () => {
    try {
      const data = await api("/appointments");
      setItems(data);
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  const staff = user.role !== "student";
  const filtered = useMemo(() => {
    if (!items) return [];
    const lower = search.trim().toLowerCase();
    return items.filter((item) => {
      let okay = true;
      if (staff) {
        if (filter === "needs") okay = item.status === "pending";
        if (filter === "queue") okay = ["approved", "serving"].includes(item.status);
        if (filter === "today") okay = item.schedule_date === TODAY;
        if (filter === "completed") okay = item.status === "completed";
      }
      if (lower)
        okay =
          okay &&
          [
            item.student_name,
            item.student_no,
            item.office_name,
            item.service_name,
            item.queue_number,
            item.purpose,
          ].some((value) =>
            String(value || "")
              .toLowerCase()
              .includes(lower),
          );
      return okay;
    });
  }, [items, filter, search, staff]);
  async function review(item, status, declineReason = "") {
    if (
      status === "approved" &&
      !window.confirm(
        `Approve this request? A queue number will be issued for ${item.schedule_date}.`,
      )
    )
      return;
    setBusyId(item.appointment_id);
    try {
      await post(`/appointments/${item.appointment_id}/review`, { status, reason: declineReason });
      setDecline(null);
      setReason("");
      await load();
      onRefresh();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusyId(null);
    }
  }
  async function doAction(id, action) {
    setBusyId(id);
    try {
      await post(`/appointments/${id}/${action}`, {});
      await load();
      onRefresh();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusyId(null);
    }
  }
  async function cancel(item) {
    if (!window.confirm("Cancel this appointment request? The schedule slot will be released."))
      return;
    setBusyId(item.appointment_id);
    try {
      await post(`/appointments/${item.appointment_id}/cancel`, {});
      await load();
      onRefresh();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusyId(null);
    }
  }
  if (error && !items) return <ErrorState error={error} retry={load} />;
  if (!items) return <Loading text="Loading appointment records" />;
  const filters = [
    ["needs", "Needs review"],
    ["queue", "In queue"],
    ["today", "Today"],
    ["completed", "Completed"],
    ["all", "All"],
  ];
  return (
    <>
      <section className="card">
        <div className="toolbar">
          {staff && (
            <div className="segment-control">
              {filters.map(([key, label]) => (
                <button
                  key={key}
                  className={filter === key ? "active" : ""}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <label className="search-field">
            <Search size={15} />
            <input
              aria-label="Search appointments"
              placeholder={staff ? "Search student, service, number…" : "Search your appointments…"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <span className="toolbar-total">
            {filtered.length} {filtered.length === 1 ? "appointment" : "appointments"}
          </span>
        </div>
        {filtered.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{staff ? "Student" : "Visit"}</th>
                  <th>Office / service</th>
                  <th>Date & time</th>
                  <th>Queue</th>
                  <th>Status</th>
                  <th>Purpose / details</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.appointment_id}>
                    <td>
                      <strong>{staff ? item.student_name : "Your appointment"}</strong>
                      <small>{staff ? item.student_no : `Request ${item.appointment_id}`}</small>
                    </td>
                    <td>
                      <strong>
                        {item.office_code} · {item.office_name}
                      </strong>
                      <small>{item.service_name}</small>
                    </td>
                    <td>
                      <strong>{displayDate(item.schedule_date)}</strong>
                      <small>
                        {displayTime(item.start_time)}–{displayTime(item.end_time)}
                      </small>
                    </td>
                    <td>
                      <strong className="queue-table-number">{item.queue_number || "—"}</strong>
                    </td>
                    <td>
                      <StatusPill status={item.status} />
                      {item.status === "rejected" && item.rejection_reason && (
                        <small className="reason-cell">{item.rejection_reason}</small>
                      )}
                    </td>
                    <td className="purpose-cell">{item.purpose}</td>
                    <td>
                      <div className="table-actions">
                        {staff && item.status === "pending" && (
                          <>
                            <button
                              className="small-action approve"
                              disabled={busyId === item.appointment_id}
                              onClick={() => review(item, "approved")}
                            >
                              <Check size={12} /> Approve
                            </button>
                            <button
                              className="small-action decline"
                              disabled={busyId === item.appointment_id}
                              onClick={() => {
                                setDecline(item);
                                setReason("");
                              }}
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {staff && item.status === "approved" && (
                          <>
                            <button
                              className="small-action"
                              disabled={busyId === item.appointment_id}
                              onClick={() => doAction(item.appointment_id, "call")}
                            >
                              <Activity size={12} /> Call
                            </button>
                            <button
                              className="small-action decline"
                              disabled={busyId === item.appointment_id}
                              onClick={() => doAction(item.appointment_id, "no-show")}
                            >
                              No-show
                            </button>
                          </>
                        )}
                        {staff && item.status === "serving" && (
                          <button
                            className="small-action approve"
                            disabled={busyId === item.appointment_id}
                            onClick={() => doAction(item.appointment_id, "complete")}
                          >
                            <CheckCircle2 size={12} /> Complete
                          </button>
                        )}
                        {!staff && ["pending", "approved"].includes(item.status) && (
                          <button
                            className="small-action decline"
                            disabled={busyId === item.appointment_id}
                            onClick={() => cancel(item)}
                          >
                            Cancel
                          </button>
                        )}
                        {!staff && item.status === "completed" && !item.feedback_rating && (
                          <button className="small-action" onClick={() => setFeedbackTarget(item)}>
                            Leave feedback
                          </button>
                        )}
                        {!staff && item.feedback_rating && (
                          <span className="rating-inline">
                            <Star size={12} className="star-color" /> {item.feedback_rating}/5
                          </span>
                        )}
                        {staff && item.status === "completed" && item.feedback_rating && (
                          <span className="rating-inline">
                            <Star size={12} className="star-color" /> {item.feedback_rating}/5
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            icon={ClipboardList}
            title="No appointments found"
            detail={
              staff
                ? "There are no appointments for this filter yet."
                : "Your appointment requests and history will show here."
            }
            action={!staff ? "Book an appointment" : undefined}
            onAction={() => onNavigate("book")}
          />
        )}
      </section>
      <p className="table-footnote">
        Appointment IDs are used for reference. Only office staff can see other students’ names and
        request details.
      </p>
      {decline && (
        <div className="modal-backdrop" role="presentation">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="decline-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="decline-title">Decline appointment</h2>
                <p className="card-subtitle">Provide a clear reason for {decline.student_name}.</p>
              </div>
              <button aria-label="Close" onClick={() => setDecline(null)}>
                <X size={19} />
              </button>
            </div>
            <label className="field">
              Reason for declining
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1200}
                placeholder="Explain what needs to change or which requirement is missing."
              />
              <span className="field-note">
                At least 10 characters · {reason.trim().length} entered
              </span>
            </label>
            <div className="form-actions">
              <button className="button button-quiet" onClick={() => setDecline(null)}>
                Keep request pending
              </button>
              <button
                className="button button-danger"
                disabled={reason.trim().length < 10 || busyId === decline.appointment_id}
                onClick={() => review(decline, "rejected", reason)}
              >
                Decline request
              </button>
            </div>
          </section>
        </div>
      )}
      {feedbackTarget && (
        <FeedbackModal
          appointment={feedbackTarget}
          onClose={() => setFeedbackTarget(null)}
          onSaved={async () => {
            setFeedbackTarget(null);
            await load();
            onRefresh();
          }}
          onError={onError}
        />
      )}
    </>
  );
}

function FeedbackModal({ appointment, onClose, onSaved, onError }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await post("/feedback", { appointment_id: appointment.appointment_id, rating, comment });
      await onSaved();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
        <div className="modal-head">
          <div>
            <h2 id="feedback-title">How was your visit?</h2>
            <p className="card-subtitle">
              {appointment.office_name} · {appointment.service_name}
            </p>
          </div>
          <button aria-label="Close" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <form className="feedback-form" onSubmit={submit}>
          <span className="field">
            Your rating
            <div className="rating-stars" role="radiogroup" aria-label="Rate this service">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={`${value} star${value > 1 ? "s" : ""}`}
                  className={rating >= value ? "selected" : ""}
                  onClick={() => setRating(value)}
                >
                  <Star size={25} fill={rating >= value ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
          </span>
          <label className="field">
            Optional comment
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={1200}
              placeholder="What went well? What could be improved?"
            />
          </label>
          <div className="form-actions">
            <button className="button button-quiet" type="button" onClick={onClose}>
              Not now
            </button>
            <button className="button button-primary" disabled={busy || !rating}>
              {busy ? "Submitting…" : "Submit feedback"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function NotificationsPage({ items, onNoticeRead, onMarkAllRead }) {
  async function markAll() {
    await onMarkAllRead();
  }
  return (
    <section className="card card-pad">
      <div className="card-head">
        <div>
          <h3 className="card-title">Your updates</h3>
          <p className="card-subtitle">Appointment decisions, queue calls and completed visits.</p>
        </div>
        <button
          className="button button-secondary"
          onClick={markAll}
          disabled={items.every((item) => item.is_read)}
        >
          Mark all as read
        </button>
      </div>
      {items.length ? (
        <div className="notification-list">
          {items.map((item) => (
            <article
              className={`notification-row ${item.is_read ? "read" : "unread"}`}
              key={item.notification_id}
            >
              <span className={`notice-icon notice-${item.notification_type}`}>
                <CalendarClock size={16} />
              </span>
              <div className="notice-copy">
                <div>
                  <strong>{item.title}</strong>
                  {!item.is_read && <span className="unread-label">NEW</span>}
                </div>
                <p>{item.message}</p>
                <time>
                  {new Date(item.created_at).toLocaleString("en-PH", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  · {formatTimeAgo(item.created_at)}
                </time>
              </div>
              {!item.is_read && (
                <button className="text-link" onClick={() => onNoticeRead(item.notification_id)}>
                  Mark read
                </button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <Empty
          icon={CheckCircle2}
          title="You’re all caught up"
          detail="Appointment and queue notifications will appear here."
        />
      )}
    </section>
  );
}

function FeedbackPage({ refreshKey }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/feedback")
      .then(setItems)
      .catch((e) => setError(e.message));
  }, [refreshKey]);
  if (error) return <ErrorState error={error} retry={() => setError("")} />;
  if (!items) return <Loading text="Loading student feedback" />;
  const avg = items.length
    ? items.reduce((sum, item) => sum + Number(item.rating), 0) / items.length
    : 0;
  const distribution = [5, 4, 3, 2, 1].map((rating) => ({
    rating,
    count: items.filter((item) => Number(item.rating) === rating).length,
  }));
  const services = Array.from(
    items
      .reduce((map, item) => {
        const key = item.service_name;
        const current = map.get(key) || { service_name: key, total: 0, count: 0 };
        current.total += Number(item.rating);
        current.count += 1;
        map.set(key, current);
        return map;
      }, new Map())
      .values(),
  )
    .map((item) => ({ ...item, average: item.total / item.count }))
    .sort((a, b) => b.average - a.average);
  return (
    <>
      <div className="page-grid two-column">
        <section className="card rating-summary">
          <div className="rating-big">
            <strong>{avg.toFixed(1)}</strong>
            <div className="rating-stars static-stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} size={12} className={avg >= n ? "star-color" : ""} />
              ))}
            </div>
            <small>{items.length} feedback entries</small>
          </div>
          <div className="rating-bars">
            {distribution.map((row) => (
              <div className="rating-bar-row" key={row.rating}>
                <span>{row.rating}</span>
                <div className="rating-bar-track">
                  <span
                    style={{ width: `${items.length ? (row.count / items.length) * 100 : 0}%` }}
                  />
                </div>
                <span>{row.count}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h3 className="card-title">Highest-rated services</h3>
              <p className="card-subtitle">Average star score by service.</p>
            </div>
          </div>
          {services.length ? (
            services.slice(0, 5).map((service, index) => (
              <div className="rank-row" key={service.service_name}>
                <span className="rank-number">0{index + 1}</span>
                <span className="list-copy">
                  <strong>{service.service_name}</strong>
                  <small>{service.count} ratings</small>
                </span>
                <span className="rank-score">
                  <Star size={13} className="star-color" /> {service.average.toFixed(1)}
                </span>
              </div>
            ))
          ) : (
            <p className="empty-inline">
              Feedback will appear after students rate completed visits.
            </p>
          )}
        </section>
      </div>
      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h3 className="card-title">Recent student comments</h3>
            <p className="card-subtitle">
              Comments are fictional sample records for demonstration.
            </p>
          </div>
        </div>
        {items.length ? (
          <div className="feedback-grid">
            {items.slice(0, 18).map((item) => (
              <article className="feedback-card" key={item.feedback_id}>
                <div className="feedback-card-top">
                  <div className="rating-stars static-stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} size={11} className={item.rating >= n ? "star-color" : ""} />
                    ))}
                  </div>
                  <time>
                    {displayDate(item.created_at, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </time>
                </div>
                <p>“{item.comment || "No written comment."}”</p>
                <strong>{item.student_name || "Student"}</strong>
                <small>
                  {item.service_name} · {item.office_name}
                </small>
              </article>
            ))}
          </div>
        ) : (
          <Empty
            icon={Star}
            title="No feedback yet"
            detail="Feedback is collected after a completed visit."
          />
        )}
      </section>
    </>
  );
}

function ReportsPage({ refreshKey, onError }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    api(`/reports?days=${days}`)
      .then((report) => {
        if (active) {
          setData(report);
          setError("");
        }
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [days, refreshKey]);
  async function exportCsv() {
    try {
      await downloadCsv(days);
    } catch (e) {
      onError(e.message);
    }
  }
  if (error) return <ErrorState error={error} retry={() => setDays((x) => x)} />;
  if (loading || !data) return <Loading text="Preparing service report" />;
  const COLORS = ["#142b4a", "#3975b8", "#c18b2e", "#29734f", "#ab3e3e", "#8793a1", "#7957a5"];
  const byStatus = data.status_mix.map((item) => ({
    name: statusLabel(item.status),
    value: Number(item.total),
  }));
  return (
    <>
      <div className="report-toolbar">
        <div className="range-pills" role="group" aria-label="Report date range">
          {[7, 30, 90].map((range) => (
            <button
              className={days === range ? "active" : ""}
              key={range}
              onClick={() => setDays(range)}
            >
              {range} days
            </button>
          ))}
        </div>
        <span className="report-period">
          {displayDate(data.from, { month: "short", day: "numeric" })} —{" "}
          {displayDate(data.to, { month: "short", day: "numeric", year: "numeric" })}
        </span>
        <button className="button button-secondary" onClick={exportCsv}>
          <ArrowDownToLine size={14} /> Export CSV
        </button>
      </div>
      <div className="report-summary">
        <div className="card report-total">
          <span>Total appointments</span>
          <strong>{data.totals.total}</strong>
        </div>
        <div className="card report-total">
          <span>Completion rate</span>
          <strong>{data.totals.completion_rate}%</strong>
        </div>
        <div className="card report-total">
          <span>No-show rate</span>
          <strong>{data.totals.no_show_rate}%</strong>
        </div>
        <div className="card report-total">
          <span>Avg. handling time</span>
          <strong>{data.totals.average_handling_minutes} min</strong>
        </div>
      </div>
      <div className="page-grid equal-columns" style={{ marginTop: 15 }}>
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Daily appointment volume</h3>
              <p className="card-subtitle">Scheduled visits by service date.</p>
            </div>
          </div>
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.daily_volume}>
                <CartesianGrid stroke="#edf0f4" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="day"
                  tickFormatter={(value) => displayDate(value, { month: "short", day: "numeric" })}
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  labelFormatter={(value) =>
                    displayDate(value, { month: "short", day: "numeric", year: "numeric" })
                  }
                />
                <Line
                  type="monotone"
                  dataKey="total"
                  name="Appointments"
                  stroke="#142b4a"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="completed"
                  name="Completed"
                  stroke="#58a178"
                  strokeWidth={2}
                  dot={false}
                />
                <Legend wrapperStyle={{ fontSize: 9 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Appointment status mix</h3>
              <p className="card-subtitle">Request outcomes for selected dates.</p>
            </div>
          </div>
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={byStatus}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={2}
                >
                  {byStatus.map((item, index) => (
                    <Cell key={item.name} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 9 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Volume by office</h3>
              <p className="card-subtitle">Appointment records grouped by office.</p>
            </div>
          </div>
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_office} margin={{ left: 0, right: 8, bottom: 3 }}>
                <CartesianGrid stroke="#edf0f4" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="office_code"
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip />
                <Bar dataKey="total" name="Appointments" fill="#3975b8" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card chart-card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Peak service hours</h3>
              <p className="card-subtitle">Most-requested appointment start times.</p>
            </div>
          </div>
          <div className="chart-frame">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[...data.peak_hours].sort((a, b) => a.hour - b.hour)}>
                <CartesianGrid stroke="#edf0f4" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="hour"
                  tickFormatter={(hour) => `${String(hour).padStart(2, "0")}:00`}
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 9, fill: "#738094" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip labelFormatter={(hour) => `${String(hour).padStart(2, "0")}:00`} />
                <Bar dataKey="total" name="Visits" fill="#c18b2e" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
      <section className="card card-pad" style={{ marginTop: 15 }}>
        <div className="card-head">
          <div>
            <h3 className="card-title">Ratings by service</h3>
            <p className="card-subtitle">Average student rating and number of feedback entries.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>Office</th>
                <th>Average rating</th>
                <th>Feedback count</th>
              </tr>
            </thead>
            <tbody>
              {data.ratings_by_service.map((service) => (
                <tr key={service.service_id}>
                  <td>
                    <strong>{service.service_name}</strong>
                  </td>
                  <td>{service.office_name}</td>
                  <td>
                    <span className="rating-inline">
                      <Star size={13} className="star-color" />
                      {service.average_rating ? Number(service.average_rating).toFixed(2) : "—"}
                    </span>
                  </td>
                  <td>{service.rating_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function AdminManagement({ refreshKey, onError }) {
  const [tab, setTab] = useState("offices");
  const [offices, setOffices] = useState([]);
  const [services, setServices] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [officeForm, setOfficeForm] = useState({
    office_code: "",
    office_name: "",
    location: "",
    description: "",
    is_active: true,
  });
  const [serviceForm, setServiceForm] = useState({
    office_id: "",
    service_code: "",
    service_name: "",
    description: "",
    audience: "All students",
    is_active: true,
  });
  const [scheduleForm, setScheduleForm] = useState({
    service_id: "",
    schedule_date: "",
    start_time: "09:00",
    end_time: "09:30",
    capacity: 10,
    status: "open",
  });
  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([
        api("/admin/offices"),
        api("/admin/services"),
        api("/admin/schedules"),
      ]);
      setOffices(a);
      setServices(b);
      setSchedules(c);
    } catch (e) {
      onError(e.message);
    }
  }, [onError]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  function resetForm() {
    setEditing(null);
    setOfficeForm({
      office_code: "",
      office_name: "",
      location: "",
      description: "",
      is_active: true,
    });
    setServiceForm({
      office_id: "",
      service_code: "",
      service_name: "",
      description: "",
      audience: "All students",
      is_active: true,
    });
    setScheduleForm({
      service_id: "",
      schedule_date: "",
      start_time: "09:00",
      end_time: "09:30",
      capacity: 10,
      status: "open",
    });
    setMessage("");
  }
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (tab === "offices") {
        if (editing) await put(`/admin/offices/${editing}`, officeForm);
        else await post("/admin/offices", officeForm);
      } else if (tab === "services") {
        if (editing) await put(`/admin/services/${editing}`, serviceForm);
        else await post("/admin/services", serviceForm);
      } else {
        if (editing) await put(`/admin/schedules/${editing}`, scheduleForm);
        else await post("/admin/schedules", scheduleForm);
      }
      resetForm();
      await load();
      setMessage("Changes saved.");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  function editOffice(item) {
    setEditing(item.office_id);
    setOfficeForm({
      office_code: item.office_code,
      office_name: item.office_name,
      location: item.location,
      description: item.description,
      is_active: Boolean(item.is_active),
    });
    setMessage("");
  }
  function editService(item) {
    setEditing(item.service_id);
    setServiceForm({
      office_id: String(item.office_id),
      service_code: item.service_code,
      service_name: item.service_name,
      description: item.description,
      audience: item.audience,
      is_active: Boolean(item.is_active),
    });
    setMessage("");
  }
  function editSchedule(item) {
    setEditing(item.schedule_id);
    setScheduleForm({
      service_id: String(item.service_id),
      schedule_date: String(item.schedule_date).slice(0, 10),
      start_time: String(item.start_time).slice(0, 5),
      end_time: String(item.end_time).slice(0, 5),
      capacity: item.capacity,
      status: item.status,
    });
    setMessage("");
  }
  const tabs = [
    ["offices", "Offices"],
    ["services", "Services"],
    ["schedules", "Schedules"],
  ];
  return (
    <>
      <div className="admin-intro">
        <p>
          Maintain office, service and schedule information. Records are deactivated or closed
          rather than deleted so appointment history stays intact.
        </p>
      </div>
      <div className="admin-tabs">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? "active" : ""}
            onClick={() => {
              setTab(key);
              resetForm();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="admin-layout">
        <section className="card admin-form-card">
          <h3>
            {editing ? "Edit" : "Add"} {tab.slice(0, -1)}
          </h3>
          <p>Changes apply to the service directory and booking options.</p>
          <form onSubmit={save} className="admin-form">
            {tab === "offices" ? (
              <>
                <label className="field">
                  Office code
                  <input
                    className="field-control"
                    required
                    maxLength={10}
                    value={officeForm.office_code}
                    onChange={(e) => setOfficeForm({ ...officeForm, office_code: e.target.value })}
                    placeholder="REG"
                  />
                </label>
                <label className="field">
                  Office name
                  <input
                    className="field-control"
                    required
                    value={officeForm.office_name}
                    onChange={(e) => setOfficeForm({ ...officeForm, office_name: e.target.value })}
                  />
                </label>
                <label className="field">
                  Location
                  <input
                    className="field-control"
                    required
                    value={officeForm.location}
                    onChange={(e) => setOfficeForm({ ...officeForm, location: e.target.value })}
                  />
                </label>
                <label className="field">
                  Description
                  <textarea
                    className="field-control"
                    required
                    value={officeForm.description}
                    onChange={(e) => setOfficeForm({ ...officeForm, description: e.target.value })}
                  />
                </label>
                {editing && (
                  <label className="switch-control">
                    <input
                      type="checkbox"
                      checked={officeForm.is_active}
                      onChange={(e) =>
                        setOfficeForm({ ...officeForm, is_active: e.target.checked })
                      }
                    />{" "}
                    Active
                  </label>
                )}
              </>
            ) : tab === "services" ? (
              <>
                <label className="field">
                  Office
                  <select
                    className="field-control"
                    required
                    value={serviceForm.office_id}
                    onChange={(e) => setServiceForm({ ...serviceForm, office_id: e.target.value })}
                  >
                    <option value="">Choose office</option>
                    {offices.map((o) => (
                      <option key={o.office_id} value={o.office_id}>
                        {o.office_code} · {o.office_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Service code
                  <input
                    className="field-control"
                    required
                    value={serviceForm.service_code}
                    onChange={(e) =>
                      setServiceForm({ ...serviceForm, service_code: e.target.value })
                    }
                    placeholder="REG-ENR"
                  />
                </label>
                <label className="field">
                  Service name
                  <input
                    className="field-control"
                    required
                    value={serviceForm.service_name}
                    onChange={(e) =>
                      setServiceForm({ ...serviceForm, service_name: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Audience
                  <input
                    className="field-control"
                    value={serviceForm.audience}
                    onChange={(e) => setServiceForm({ ...serviceForm, audience: e.target.value })}
                  />
                </label>
                <label className="field">
                  Description
                  <textarea
                    className="field-control"
                    required
                    value={serviceForm.description}
                    onChange={(e) =>
                      setServiceForm({ ...serviceForm, description: e.target.value })
                    }
                  />
                </label>
                {editing && (
                  <label className="switch-control">
                    <input
                      type="checkbox"
                      checked={serviceForm.is_active}
                      onChange={(e) =>
                        setServiceForm({ ...serviceForm, is_active: e.target.checked })
                      }
                    />{" "}
                    Active
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="field">
                  Service
                  <select
                    className="field-control"
                    required
                    value={scheduleForm.service_id}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, service_id: e.target.value })
                    }
                  >
                    <option value="">Choose service</option>
                    {services.map((s) => (
                      <option key={s.service_id} value={s.service_id}>
                        {s.office_code} · {s.service_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Date
                  <input
                    className="field-control"
                    type="date"
                    required
                    value={scheduleForm.schedule_date}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, schedule_date: e.target.value })
                    }
                  />
                </label>
                <div className="field-row">
                  <label className="field">
                    Start
                    <input
                      className="field-control"
                      type="time"
                      required
                      value={scheduleForm.start_time}
                      onChange={(e) =>
                        setScheduleForm({ ...scheduleForm, start_time: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    End
                    <input
                      className="field-control"
                      type="time"
                      required
                      value={scheduleForm.end_time}
                      onChange={(e) =>
                        setScheduleForm({ ...scheduleForm, end_time: e.target.value })
                      }
                    />
                  </label>
                </div>
                <label className="field">
                  Capacity
                  <input
                    className="field-control"
                    type="number"
                    min="1"
                    required
                    value={scheduleForm.capacity}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, capacity: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="field">
                  Status
                  <select
                    className="field-control"
                    value={scheduleForm.status}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, status: e.target.value })}
                  >
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                </label>
              </>
            )}
            {message && (
              <div className={message === "Changes saved." ? "success-note" : "form-error"}>
                {message}
              </div>
            )}
            <div className="form-actions">
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Saving…" : editing ? "Save changes" : "Create"}
              </button>
              {editing && (
                <button type="button" className="button button-quiet" onClick={resetForm}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>
        <section className="card admin-list-card">
          <div className="card-head">
            <div>
              <h3 className="card-title">{tab[0].toUpperCase() + tab.slice(1)} list</h3>
              <p className="card-subtitle">
                {tab === "offices"
                  ? `${offices.length} offices`
                  : tab === "services"
                    ? `${services.length} services`
                    : `${schedules.length} schedules`}
              </p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {tab === "offices" ? (
                    <>
                      <th>Office</th>
                      <th>Location</th>
                      <th>Status</th>
                      <th></th>
                    </>
                  ) : tab === "services" ? (
                    <>
                      <th>Service</th>
                      <th>Office</th>
                      <th>Status</th>
                      <th></th>
                    </>
                  ) : (
                    <>
                      <th>Service / office</th>
                      <th>Date & time</th>
                      <th>Slots</th>
                      <th>Status</th>
                      <th></th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {(tab === "offices" ? offices : tab === "services" ? services : schedules).map(
                  (item) => (
                    <tr key={item.office_id || item.service_id || item.schedule_id}>
                      {tab === "offices" ? (
                        <>
                          <td>
                            <strong>
                              {item.office_code} · {item.office_name}
                            </strong>
                          </td>
                          <td>{item.location}</td>
                          <td>
                            <StatusPill status={item.is_active ? "completed" : "cancelled"} />
                          </td>
                          <td>
                            <button className="inline-edit" onClick={() => editOffice(item)}>
                              Edit
                            </button>
                          </td>
                        </>
                      ) : tab === "services" ? (
                        <>
                          <td>
                            <strong>
                              {item.service_code} · {item.service_name}
                            </strong>
                          </td>
                          <td>{item.office_name}</td>
                          <td>
                            <StatusPill status={item.is_active ? "completed" : "cancelled"} />
                          </td>
                          <td>
                            <button className="inline-edit" onClick={() => editService(item)}>
                              Edit
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            <strong>{item.service_name}</strong>
                            <small>{item.office_name}</small>
                          </td>
                          <td>
                            <strong>{displayDate(item.schedule_date)}</strong>
                            <small>
                              {displayTime(item.start_time)}–{displayTime(item.end_time)}
                            </small>
                          </td>
                          <td>{item.capacity}</td>
                          <td>
                            <StatusPill
                              status={item.status === "open" ? "approved" : "cancelled"}
                            />
                          </td>
                          <td>
                            <button className="inline-edit" onClick={() => editSchedule(item)}>
                              Edit
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}

function AdminAccounts({ refreshKey, onError }) {
  const [accounts, setAccounts] = useState(null);
  const [offices, setOffices] = useState([]);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({
    staff_no: "",
    full_name: "",
    email: "",
    office_id: "",
    initial_password: "",
  });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api("/admin/accounts"), api("/admin/offices")]);
      setAccounts(a);
      setOffices(b);
    } catch (e) {
      onError(e.message);
    }
  }, [onError]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  async function createStaff(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await post("/admin/accounts", form);
      setForm({ staff_no: "", full_name: "", email: "", office_id: "", initial_password: "" });
      setMessage("Staff account created.");
      await load();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function updateAccount(account, payload) {
    try {
      await put(`/admin/accounts/${account.account_id}`, payload);
      await load();
    } catch (e) {
      onError(e.message);
    }
  }
  if (!accounts) return <Loading text="Loading accounts" />;
  return (
    <>
      <section className="card card-pad">
        <div className="card-head">
          <div>
            <h3 className="card-title">Create staff account</h3>
            <p className="card-subtitle">
              New staff accounts use the initial password provided here.
            </p>
          </div>
        </div>
        <form className="admin-account-form" onSubmit={createStaff}>
          <label className="field">
            Staff number
            <input
              className="field-control"
              required
              value={form.staff_no}
              onChange={(e) => setForm({ ...form, staff_no: e.target.value })}
              placeholder="ST004"
            />
          </label>
          <label className="field">
            Full name
            <input
              className="field-control"
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            />
          </label>
          <label className="field">
            Email
            <input
              className="field-control"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <label className="field">
            Office
            <select
              className="field-control"
              value={form.office_id}
              onChange={(e) => setForm({ ...form, office_id: e.target.value })}
            >
              <option value="">Choose assigned office</option>
              {offices.map((office) => (
                <option key={office.office_id} value={office.office_id}>
                  {office.office_name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Initial password
            <input
              className="field-control"
              type="password"
              minLength="8"
              required
              value={form.initial_password}
              onChange={(e) => setForm({ ...form, initial_password: e.target.value })}
            />
          </label>
          <button className="button button-primary" disabled={busy}>
            {busy ? "Creating…" : "Create staff account"}
          </button>
        </form>
        {message && (
          <div className={message === "Staff account created." ? "success-note" : "form-error"}>
            {message}
          </div>
        )}
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <div className="toolbar">
          <strong>Accounts</strong>
          <span className="toolbar-total">{accounts.length} total · student roles are fixed</span>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>University ID</th>
                <th>Office</th>
                <th>Role</th>
                <th>Active</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr key={account.account_id}>
                  <td>
                    <strong>{account.full_name}</strong>
                    <small>{account.email}</small>
                  </td>
                  <td>{account.student_no || account.staff_no}</td>
                  <td>{account.office_name || "—"}</td>
                  <td>
                    {["staff", "admin"].includes(account.role) ? (
                      <select
                        className="role-select"
                        aria-label={`Change role for ${account.full_name}`}
                        value={account.role}
                        onChange={(e) =>
                          updateAccount(account, {
                            role: e.target.value,
                            is_active: Boolean(account.is_active),
                          })
                        }
                      >
                        <option value="staff">Staff</option>
                        <option value="admin">Administrator</option>
                      </select>
                    ) : (
                      <span className="role-readonly">Student</span>
                    )}
                  </td>
                  <td>
                    <label className="switch-control">
                      <input
                        type="checkbox"
                        checked={Boolean(account.is_active)}
                        onChange={(e) =>
                          updateAccount(account, {
                            role: account.role,
                            is_active: e.target.checked,
                          })
                        }
                      />{" "}
                      {account.is_active ? "Active" : "Inactive"}
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
