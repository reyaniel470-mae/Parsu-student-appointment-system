import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Eye, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { api, post, put } from "../api.js";
import { paginateRows, sortAppointmentRows } from "./appointment-table.js";

const STATUSES = [
  "pending",
  "approved",
  "serving",
  "completed",
  "rejected",
  "cancelled",
  "no_show",
];
const emptyForm = {
  student_id: "",
  office_id: "",
  service_id: "",
  schedule_id: "",
  purpose: "",
  status: "pending",
};

const dateLabel = (value) =>
  value
    ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString("en-PH", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Date to be set";
const timeLabel = (value) =>
  value
    ? new Date(`2000-01-01T${String(value).slice(0, 5)}:00`).toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
const statusLabel = (value) => String(value || "").replaceAll("_", " ");

function Status({ value }) {
  return <span className={`status-pill status-${value}`}>{statusLabel(value)}</span>;
}

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey;
  const SortIcon = sort.direction === "asc" ? ChevronUp : ChevronDown;

  return (
    <th aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
      <button
        className="table-sort"
        type="button"
        onClick={() => onSort(sortKey)}
        title={`Sort by ${label}`}
      >
        {label}
        {active && <SortIcon size={12} aria-hidden="true" />}
      </button>
    </th>
  );
}

export default function AppointmentCrud({ onError, onRefresh }) {
  const [items, setItems] = useState(null);
  const [students, setStudents] = useState([]);
  const [offices, setOffices] = useState([]);
  const [services, setServices] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState({ key: "schedule", direction: "desc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formMode, setFormMode] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  async function load() {
    try {
      const [records, studentRows, officeRows] = await Promise.all([
        api("/appointments"),
        api("/students"),
        api("/offices"),
      ]);
      setItems(records);
      setStudents(studentRows);
      setOffices(officeRows);
      setError("");
    } catch (failure) {
      setError(failure.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!form.office_id) {
      setServices([]);
      return;
    }
    api(`/services?office_id=${form.office_id}`)
      .then(setServices)
      .catch((failure) => setFieldErrors({ lookup: failure.message }));
  }, [form.office_id]);

  useEffect(() => {
    if (!form.service_id) {
      setSchedules([]);
      return;
    }
    let active = true;
    async function loadSchedules() {
      try {
        const available = await api(`/schedules?service_id=${form.service_id}`);
        if (!active) return;
        if (
          form.schedule_id &&
          !available.some((schedule) => String(schedule.schedule_id) === String(form.schedule_id))
        ) {
          try {
            const current = await api(`/schedules/${form.schedule_id}`);
            if (active && Number(current.service_id) === Number(form.service_id))
              setSchedules([...available, current]);
            else if (active) setSchedules(available);
          } catch {
            if (active) setSchedules(available);
          }
        } else {
          setSchedules(available);
        }
      } catch (failure) {
        if (active) setFieldErrors({ lookup: failure.message });
      }
    }
    loadSchedules();
    return () => {
      active = false;
    };
  }, [form.service_id, form.schedule_id]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (items || []).filter((item) => {
      const matchesFilter = filter === "all" || item.status === filter;
      const matchesSearch =
        !term ||
        [
          item.student_name,
          item.student_no,
          item.office_name,
          item.service_name,
          item.purpose,
          item.queue_number,
        ].some((value) =>
          String(value || "")
            .toLowerCase()
            .includes(term),
        );
      return matchesFilter && matchesSearch;
    });
  }, [items, filter, search]);

  const sorted = useMemo(() => sortAppointmentRows(filtered, sort), [filtered, sort]);
  const pagination = useMemo(() => paginateRows(sorted, page, pageSize), [sorted, page, pageSize]);
  const {
    items: pageItems,
    page: visiblePage,
    pageCount,
    start: pageStart,
    end: pageEnd,
  } = pagination;

  function changeSort(key) {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
    setPage(1);
  }

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    if (name === "office_id")
      setForm((current) => ({ ...current, office_id: value, service_id: "", schedule_id: "" }));
    if (name === "service_id")
      setForm((current) => ({ ...current, service_id: value, schedule_id: "" }));
  }

  function openCreate() {
    setForm(emptyForm);
    setFieldErrors({});
    setFormMode("create");
  }

  function openEdit(item) {
    setForm({
      appointment_id: item.appointment_id,
      student_id: String(item.student_id),
      office_id: String(item.office_id),
      service_id: String(item.service_id),
      schedule_id: String(item.schedule_id),
      purpose: item.purpose || "",
      status: item.status,
    });
    setFieldErrors({});
    setFormMode("edit");
  }

  function validate() {
    const next = {};
    if (!form.student_id) next.student_id = "Choose a student.";
    if (!form.office_id) next.office_id = "Choose an office.";
    if (!form.service_id) next.service_id = "Choose a service.";
    if (!form.schedule_id) next.schedule_id = "Choose a schedule.";
    if (form.purpose.trim().length < 10) next.purpose = "Purpose must be at least 10 characters.";
    if (form.purpose.trim().length > 1200)
      next.purpose = "Purpose must be 1,200 characters or fewer.";
    if (!STATUSES.includes(form.status)) next.status = "Choose a valid status.";
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function save(event) {
    event.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      const payload = {
        ...form,
        student_id: Number(form.student_id),
        office_id: Number(form.office_id),
        service_id: Number(form.service_id),
        schedule_id: Number(form.schedule_id),
        purpose: form.purpose.trim(),
      };
      if (formMode === "edit") await put(`/appointments/${form.appointment_id}`, payload);
      else await post("/appointments", payload);
      setFormMode(null);
      await load();
      onRefresh();
    } catch (failure) {
      setFieldErrors({ form: failure.message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/appointments/${deleteTarget.appointment_id}`, { method: "DELETE" });
      setDeleteTarget(null);
      await load();
      onRefresh();
    } catch (failure) {
      onError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !items)
    return (
      <div className="empty-state">
        <strong>We couldn’t load appointments</strong>
        <p>{error}</p>
        <button className="button button-secondary" onClick={load}>
          Try again
        </button>
      </div>
    );
  if (!items)
    return (
      <div className="empty-state">
        <strong>Loading appointment records</strong>
      </div>
    );

  return (
    <>
      <section className="card crud-card">
        <div className="crud-header">
          <div>
            <h2 className="card-title">Appointment records</h2>
            <p className="card-subtitle">
              Manage requests through the Express API and Supabase database.
            </p>
          </div>
          <button className="button button-primary" onClick={openCreate}>
            <Plus size={15} /> Add appointment
          </button>
        </div>
        <div className="toolbar crud-toolbar">
          <label className="search-field">
            <Search size={15} />
            <span className="visually-hidden">Search appointments</span>
            <input
              aria-label="Search appointments"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search student, service, office…"
            />
          </label>
          <label className="crud-filter">
            Status
            <select
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
          </label>
          <span className="toolbar-total">
            {filtered.length} {filtered.length === 1 ? "appointment" : "appointments"}
          </span>
        </div>
        {filtered.length ? (
          <>
            <div className="table-scroll">
              <table className="data-table crud-table">
                <thead>
                  <tr>
                    <SortHeader label="Student" sortKey="student" sort={sort} onSort={changeSort} />
                    <SortHeader
                      label="Office / service"
                      sortKey="office"
                      sort={sort}
                      onSort={changeSort}
                    />
                    <SortHeader
                      label="Schedule"
                      sortKey="schedule"
                      sort={sort}
                      onSort={changeSort}
                    />
                    <SortHeader label="Status" sortKey="status" sort={sort} onSort={changeSort} />
                    <SortHeader label="Purpose" sortKey="purpose" sort={sort} onSort={changeSort} />
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item) => (
                    <tr key={item.appointment_id}>
                      <td>
                        <strong>{item.student_name}</strong>
                        <small>{item.student_no}</small>
                      </td>
                      <td>
                        <strong>
                          {item.office_code} · {item.office_name}
                        </strong>
                        <small>{item.service_name}</small>
                      </td>
                      <td>
                        <strong>{dateLabel(item.schedule_date)}</strong>
                        <small>
                          {timeLabel(item.start_time)}–{timeLabel(item.end_time)}
                        </small>
                      </td>
                      <td>
                        <Status value={item.status} />
                        {item.queue_number && <small>{item.queue_number}</small>}
                      </td>
                      <td className="purpose-cell">{item.purpose}</td>
                      <td>
                        <div className="crud-actions">
                          <button
                            className="icon-button"
                            aria-label={`View appointment ${item.appointment_id}`}
                            title="View"
                            onClick={() => setSelected(item)}
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            className="icon-button"
                            aria-label={`Edit appointment ${item.appointment_id}`}
                            title="Edit"
                            onClick={() => {
                              setForm({
                                ...emptyForm,
                                appointment_id: item.appointment_id,
                                student_id: String(item.student_id),
                                office_id: String(item.office_id),
                                service_id: String(item.service_id),
                                schedule_id: String(item.schedule_id),
                                purpose: item.purpose || "",
                                status: item.status,
                              });
                              setFieldErrors({});
                              setFormMode("edit");
                            }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            className="icon-button danger-icon"
                            aria-label={`Delete appointment ${item.appointment_id}`}
                            title="Delete"
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-pagination" aria-label="Appointment list pagination">
              <label className="table-page-size" htmlFor="appointment-page-size">
                Rows per page
                <select
                  id="appointment-page-size"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                >
                  {[10, 25, 50].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              <span className="table-page-range" aria-live="polite">
                Showing {pageStart}–{pageEnd} of {sorted.length}
              </span>
              <div className="table-page-controls">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={visiblePage <= 1}
                  onClick={() => setPage(visiblePage - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {visiblePage} of {pageCount}
                </span>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={visiblePage >= pageCount}
                  onClick={() => setPage(visiblePage + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="crud-empty">
            <strong>No appointments found</strong>
            <p>Try another search or status filter.</p>
          </div>
        )}
      </section>

      {selected && (
        <div className="modal-backdrop">
          <section
            className="modal detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="appointment-detail-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="appointment-detail-title">Appointment details</h2>
                <p className="card-subtitle">Record #{selected.appointment_id}</p>
              </div>
              <button aria-label="Close details" onClick={() => setSelected(null)}>
                <X size={19} />
              </button>
            </div>
            <div className="detail-grid">
              <div>
                <span>Student</span>
                <strong>{selected.student_name}</strong>
                <small>{selected.student_no}</small>
              </div>
              <div>
                <span>Office</span>
                <strong>{selected.office_name}</strong>
                <small>{selected.location || selected.office_code}</small>
              </div>
              <div>
                <span>Service</span>
                <strong>{selected.service_name}</strong>
                <small>{selected.service_code}</small>
              </div>
              <div>
                <span>Schedule</span>
                <strong>{dateLabel(selected.schedule_date)}</strong>
                <small>
                  {timeLabel(selected.start_time)}–{timeLabel(selected.end_time)}
                </small>
              </div>
              <div>
                <span>Status</span>
                <Status value={selected.status} />
              </div>
              <div>
                <span>Queue number</span>
                <strong>{selected.queue_number || "Not assigned"}</strong>
              </div>
              <div className="detail-wide">
                <span>Purpose</span>
                <p>{selected.purpose}</p>
              </div>
              {selected.rejection_reason && (
                <div className="detail-wide">
                  <span>Rejection reason</span>
                  <p>{selected.rejection_reason}</p>
                </div>
              )}
            </div>
            <div className="form-actions">
              <button className="button button-quiet" onClick={() => setSelected(null)}>
                Close
              </button>
              <button
                className="button button-primary"
                onClick={() => {
                  setSelected(null);
                  openEdit(selected);
                }}
              >
                Edit appointment
              </button>
            </div>
          </section>
        </div>
      )}

      {formMode && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="appointment-form-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="appointment-form-title">
                  {formMode === "edit" ? "Edit appointment" : "Add appointment"}
                </h2>
                <p className="card-subtitle">
                  All fields are validated in the browser and on the server.
                </p>
              </div>
              <button aria-label="Close form" onClick={() => setFormMode(null)}>
                <X size={19} />
              </button>
            </div>
            <form onSubmit={save} className="crud-form">
              <label className="field">
                Student
                <select
                  className="field-control"
                  value={form.student_id}
                  onChange={(event) => updateField("student_id", event.target.value)}
                >
                  <option value="">Choose a student</option>
                  {students.map((student) => (
                    <option key={student.account_id} value={student.account_id}>
                      {student.full_name} · {student.student_no}
                    </option>
                  ))}
                </select>
                {fieldErrors.student_id && (
                  <small className="field-error">{fieldErrors.student_id}</small>
                )}
              </label>
              <div className="field-row">
                <label className="field">
                  Office
                  <select
                    className="field-control"
                    value={form.office_id}
                    onChange={(event) => updateField("office_id", event.target.value)}
                  >
                    <option value="">Choose office</option>
                    {offices.map((office) => (
                      <option key={office.office_id} value={office.office_id}>
                        {office.office_code} · {office.office_name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.office_id && (
                    <small className="field-error">{fieldErrors.office_id}</small>
                  )}
                </label>
                <label className="field">
                  Service
                  <select
                    className="field-control"
                    value={form.service_id}
                    onChange={(event) => updateField("service_id", event.target.value)}
                    disabled={!services.length}
                  >
                    <option value="">Choose service</option>
                    {services.map((service) => (
                      <option key={service.service_id} value={service.service_id}>
                        {service.service_name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.service_id && (
                    <small className="field-error">{fieldErrors.service_id}</small>
                  )}
                </label>
              </div>
              <label className="field">
                Schedule
                <select
                  className="field-control"
                  value={form.schedule_id}
                  onChange={(event) => updateField("schedule_id", event.target.value)}
                  disabled={!schedules.length}
                >
                  <option value="">Choose open schedule</option>
                  {schedules.map((schedule) => (
                    <option key={schedule.schedule_id} value={schedule.schedule_id}>
                      {dateLabel(schedule.schedule_date)} · {timeLabel(schedule.start_time)} (
                      {schedule.remaining} spaces)
                    </option>
                  ))}
                </select>
                {fieldErrors.schedule_id && (
                  <small className="field-error">{fieldErrors.schedule_id}</small>
                )}
              </label>
              <label className="field">
                Status
                <select
                  className="field-control"
                  value={form.status}
                  onChange={(event) => updateField("status", event.target.value)}
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
                {fieldErrors.status && <small className="field-error">{fieldErrors.status}</small>}
              </label>
              <label className="field">
                Purpose
                <textarea
                  className="field-control"
                  value={form.purpose}
                  onChange={(event) => updateField("purpose", event.target.value)}
                  minLength={10}
                  maxLength={1200}
                  placeholder="Explain what the student needs help with."
                />
                {fieldErrors.purpose && (
                  <small className="field-error">{fieldErrors.purpose}</small>
                )}
                <small className="field-note">
                  10–1,200 characters · {form.purpose.trim().length} entered
                </small>
              </label>
              {fieldErrors.form && <div className="form-error">{fieldErrors.form}</div>}
              {fieldErrors.lookup && <div className="form-error">{fieldErrors.lookup}</div>}
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setFormMode(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="button button-primary" disabled={busy}>
                  {busy ? "Saving…" : "Save appointment"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop">
          <section
            className="modal confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <div className="modal-head">
              <div>
                <h2 id="delete-title">Delete appointment?</h2>
                <p className="card-subtitle">
                  This permanently removes appointment #{deleteTarget.appointment_id} and its
                  related feedback and notifications.
                </p>
              </div>
              <button aria-label="Close delete confirmation" onClick={() => setDeleteTarget(null)}>
                <X size={19} />
              </button>
            </div>
            <div className="delete-summary">
              <strong>{deleteTarget.student_name}</strong>
              <span>
                {deleteTarget.service_name} · {dateLabel(deleteTarget.schedule_date)}
              </span>
            </div>
            <div className="form-actions">
              <button className="button button-quiet" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="button button-danger" disabled={busy} onClick={remove}>
                {busy ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
