import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  FileBarChart2,
  HeartPulse,
  Home,
  LogOut,
  Menu,
  MessageSquareText,
  Settings2,
  Shield,
  X,
} from "lucide-react";
import { api, patch, post } from "../api.js";
import Pages from "../pages/Pages.jsx";

const studentItems = [
  ["home", "Home", Home],
  ["book", "Book a visit", CalendarDays],
  ["offices", "Offices & services", Building2],
  ["queue", "Live queue", Activity],
  ["appointments", "My appointments", ClipboardList],
  ["notifications", "Notifications", Bell],
];
const staffItems = [
  ["home", "Overview", Home],
  ["appointments", "Appointments", ClipboardList],
  ["queue", "Live queue", Activity],
  ["offices", "Office directory", Building2],
  ["feedback", "Feedback", MessageSquareText],
  ["reports", "Reports", FileBarChart2],
];

export default function AppShell({ user, onSignOut }) {
  const [page, setPage] = useState("home");
  const [drawer, setDrawer] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const isAdmin = user.role === "admin";
  const nav = useMemo(
    () =>
      user.role === "student"
        ? studentItems
        : [
            ...staffItems,
            ...(isAdmin
              ? [
                  ["manage", "Manage offices", Settings2],
                  ["accounts", "Accounts", Shield],
                ]
              : []),
          ],
    [user.role, isAdmin],
  );
  const unread = notifications.filter((item) => !item.is_read).length;

  async function loadNotices() {
    try {
      setNotifications(await api("/notifications"));
    } catch (failure) {
      setError(failure.message);
    }
  }
  useEffect(() => {
    loadNotices();
    const timer = window.setInterval(loadNotices, 30000);
    return () => window.clearInterval(timer);
  }, []);

  async function markRead(id) {
    try {
      await patch(`/notifications/${id}/read`, {});
      await loadNotices();
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function markAllRead() {
    try {
      await post("/notifications/read-all", {});
      await loadNotices();
    } catch (failure) {
      setError(failure.message);
    }
  }

  function openPage(nextPage) {
    setPage(nextPage);
    setDrawer(false);
    setNoticeOpen(false);
    setError("");
  }

  const pageTitle =
    nav.find((item) => item[0] === page)?.[1] || (page === "schedules" ? "Schedules" : "Workspace");
  return (
    <div className="app-frame">
      {drawer && (
        <button
          className="drawer-scrim"
          aria-label="Close navigation menu"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className={`sidebar ${drawer ? "open" : ""}`}>
        <div className="sidebar-brand">
          <img src="/parsu-logo.png" alt="" />
          <div>
            <strong>
              ParSU <span>Queue</span>
            </strong>
            <small>STUDENT SERVICES</small>
          </div>
          <button className="drawer-close" aria-label="Close menu" onClick={() => setDrawer(false)}>
            <X size={20} />
          </button>
        </div>
        <div className="role-chip">
          <span className={`role-dot ${user.role}`} />
          {user.role === "admin"
            ? "ADMINISTRATOR"
            : user.role === "staff"
              ? "OFFICE STAFF"
              : "STUDENT PORTAL"}
        </div>
        <nav className="main-nav" aria-label="Main navigation">
          <span className="nav-caption">WORKSPACE</span>
          {nav.map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => openPage(key)}
              className={`nav-link ${page === key ? "selected" : ""}`}
              aria-current={page === key ? "page" : undefined}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {key === "notifications" && unread > 0 && <span className="nav-count">{unread}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-icon">
              <HeartPulse size={17} />
            </span>
            <strong>Need help?</strong>
            <p>Visit the Student Affairs office for assistance.</p>
            <button onClick={() => openPage("offices")}>
              Browse offices <span>→</span>
            </button>
          </div>
          <button className="profile-row" onClick={onSignOut}>
            <span className="profile-avatar">
              {user.full_name
                ?.split(" ")
                .map((part) => part[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </span>
            <span className="profile-info">
              <strong>{user.full_name}</strong>
              <small>{user.student_no || user.staff_no}</small>
            </span>
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu"
              aria-label="Open navigation menu"
              onClick={() => setDrawer(true)}
            >
              <Menu size={21} />
            </button>
            <div className="breadcrumbs">
              <span>ParSU Queue</span>
              <span className="crumb-sep">/</span>
              <strong>{pageTitle}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <span className="topbar-date">
              {new Intl.DateTimeFormat("en-PH", {
                weekday: "short",
                month: "short",
                day: "numeric",
              }).format(new Date())}
            </span>
            <div className="notification-wrap">
              <button
                className={`icon-button bell-button ${noticeOpen ? "active" : ""}`}
                aria-label={`${unread} unread notifications`}
                aria-expanded={noticeOpen}
                onClick={() => {
                  setNoticeOpen(!noticeOpen);
                  if (!noticeOpen) loadNotices();
                }}
              >
                <Bell size={18} />
                {unread > 0 && <span className="bell-badge">{unread > 9 ? "9+" : unread}</span>}
              </button>
              {noticeOpen && (
                <div className="bell-dropdown">
                  <div className="bell-head">
                    <div>
                      <strong>Notifications</strong>
                      <small>{unread} unread</small>
                    </div>
                    <button onClick={markAllRead}>Mark all read</button>
                  </div>
                  <div className="bell-list">
                    {notifications.slice(0, 7).map((item) => (
                      <button
                        className={`bell-item ${item.is_read ? "read" : ""}`}
                        key={item.notification_id}
                        onClick={() => {
                          if (!item.is_read) markRead(item.notification_id);
                          openPage("notifications");
                        }}
                      >
                        <span className="bell-item-dot" />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.message}</small>
                          <time>{new Date(item.created_at).toLocaleString()}</time>
                        </span>
                      </button>
                    ))}
                    {notifications.length === 0 && (
                      <p className="empty-note">You’re all caught up.</p>
                    )}
                  </div>
                  <button className="bell-foot" onClick={() => openPage("notifications")}>
                    View all notifications
                  </button>
                </div>
              )}
            </div>
            <div className="topbar-divider" />
            <div className="user-mini">
              <span className="profile-avatar mini">
                {user.full_name
                  ?.split(" ")
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </span>
              <span>
                <strong>{user.full_name}</strong>
                <small>
                  {isAdmin ? "Administrator" : user.role === "staff" ? "Service staff" : "Student"}
                </small>
              </span>
            </div>
          </div>
        </header>
        <main className="content-wrap">
          <div className="content-heading">
            <div>
              <span className="eyebrow">
                {isAdmin
                  ? "ADMINISTRATION"
                  : user.role === "staff"
                    ? "SERVICE DESK"
                    : "STUDENT PORTAL"}
              </span>
              <h1>{pageTitle}</h1>
            </div>
            {page === "home" && user.role === "student" && (
              <button className="button button-primary" onClick={() => openPage("book")}>
                <CalendarDays size={16} /> Book appointment
              </button>
            )}
          </div>
          {error && (
            <div className="page-alert" role="alert">
              {error}
              <button onClick={() => setError("")}>Dismiss</button>
            </div>
          )}
          <Pages
            page={page}
            user={user}
            refreshKey={refreshKey}
            onRefresh={() => setRefreshKey((key) => key + 1)}
            onNavigate={openPage}
            onError={setError}
            notifications={notifications}
            onNoticeRead={markRead}
            onMarkAllRead={markAllRead}
          />
        </main>
        <footer className="page-footer">
          <span>Partido State University</span>
          <span>·</span>
          <span>Student Appointment & Queue System</span>
        </footer>
      </div>
    </div>
  );
}
