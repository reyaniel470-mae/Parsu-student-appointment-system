import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  Users,
} from "lucide-react";
import { post } from "../api.js";

export default function LoginPage({ onSignIn, initialError = "" }) {
  const [role, setRole] = useState("student");
  const [registering, setRegistering] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [fields, setFields] = useState({ student_no: "", full_name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const session = registering
        ? await post("/auth/register", fields)
        : await post("/auth/login", { role, identifier, password });
      onSignIn(session);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story" aria-label="About ParSU Queue">
        <div className="login-brand">
          <img src="/parsu-logo.png" alt="Partido State University seal" />
          <div>
            <span>PARTIDO STATE UNIVERSITY</span>
            <strong>Student Services</strong>
          </div>
        </div>
        <div className="story-copy">
          <span className="eyebrow light">ONE CAMPUS. A CLEARER LINE.</span>
          <h1>
            Your place in line,
            <br />
            <em>at a glance.</em>
          </h1>
          <p>
            Book office visits, keep your queue number close, and spend less time waiting between
            campus services.
          </p>
          <div className="story-points">
            <span>
              <CalendarCheck size={18} /> Request an appointment
            </span>
            <span>
              <Users size={18} /> Follow the live office queue
            </span>
            <span>
              <ShieldCheck size={18} /> Your student records stay private
            </span>
          </div>
        </div>
        <div className="ticket-card" aria-hidden="true">
          <div className="ticket-top">
            <span>SAMPLE QUEUE TICKET</span>
            <span className="live-dot">SAMPLE</span>
          </div>
          <div className="ticket-number">REG-014</div>
          <div className="ticket-bottom">
            <span>UNIVERSITY REGISTRAR</span>
            <span>2 AHEAD</span>
          </div>
          <div className="ticket-dash" />
        </div>
        <div className="story-foot">PARA SA BAYAN · PARSU STUDENT SERVICES</div>
      </section>

      <section className="login-panel">
        <div className="login-panel-top">
          <span className="mobile-brand">
            ParSU <b>Queue</b>
          </span>
          <span className="secure-label">
            <LockKeyhole size={14} /> Secure sign in
          </span>
        </div>
        <div className="auth-card">
          <div className="auth-heading">
            <span className="eyebrow">
              {registering ? "CREATE A STUDENT ACCOUNT" : "PARA SA BAYAN"}
            </span>
            <h2>{registering ? "Join the student queue." : "Sign in to your services."}</h2>
            <p>
              {registering
                ? "Use your university details to get started."
                : "Use your university ID and password to continue."}
            </p>
          </div>
          {!registering && (
            <div className="role-tabs" role="tablist" aria-label="Sign-in role">
              <button
                type="button"
                role="tab"
                aria-selected={role === "student"}
                className={role === "student" ? "active" : ""}
                onClick={() => setRole("student")}
              >
                <BookOpen size={16} /> Student
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === "staff"}
                className={role === "staff" ? "active" : ""}
                onClick={() => setRole("staff")}
              >
                <Users size={16} /> Staff / Admin
              </button>
            </div>
          )}
          <form className="auth-form" onSubmit={submit}>
            {registering ? (
              <>
                <label>
                  Student number
                  <input
                    required
                    maxLength="24"
                    autoComplete="username"
                    placeholder="e.g. 2025-0042"
                    value={fields.student_no}
                    onChange={(event) => setFields({ ...fields, student_no: event.target.value })}
                  />
                </label>
                <label>
                  Full name
                  <input
                    required
                    maxLength="140"
                    autoComplete="name"
                    placeholder="Your complete name"
                    value={fields.full_name}
                    onChange={(event) => setFields({ ...fields, full_name: event.target.value })}
                  />
                </label>
                <label>
                  Email address
                  <input
                    required
                    type="email"
                    maxLength="180"
                    autoComplete="email"
                    placeholder="name@students.parsu.edu.ph"
                    value={fields.email}
                    onChange={(event) => setFields({ ...fields, email: event.target.value })}
                  />
                </label>
                <label>
                  Password
                  <div className="password-input">
                    <input
                      required
                      type={visible ? "text" : "password"}
                      minLength="8"
                      maxLength="128"
                      autoComplete="new-password"
                      value={fields.password}
                      onChange={(event) => setFields({ ...fields, password: event.target.value })}
                    />
                    <button
                      type="button"
                      aria-label={visible ? "Hide password" : "Show password"}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <small>Use at least 8 characters.</small>
                </label>
              </>
            ) : (
              <>
                <label>
                  {role === "student" ? "Student number" : "Staff number"}
                  <input
                    required
                    autoComplete="username"
                    placeholder={role === "student" ? "e.g. 2023-0001" : "e.g. ST002 or AD001"}
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                  />
                </label>
                <label>
                  Password
                  <div className="password-input">
                    <input
                      required
                      type={visible ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={visible ? "Hide password" : "Show password"}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>
              </>
            )}
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>
              {busy ? (
                <span className="spinner small" />
              ) : (
                <>
                  {registering ? "Create student account" : "Sign in securely"}
                  <ArrowRight size={17} />
                </>
              )}
            </button>
          </form>
          <div className="auth-switch">
            {registering ? "Already have a student account?" : "New to ParSU Queue?"}{" "}
            <button
              type="button"
              onClick={() => {
                setRegistering(!registering);
                setError("");
              }}
            >
              {registering ? "Sign in" : "Register as a student"}
            </button>
          </div>
        </div>
        <div className="login-footer">
          Partido State University <span>·</span> Student Appointment & Queue System
        </div>
      </section>
    </main>
  );
}
