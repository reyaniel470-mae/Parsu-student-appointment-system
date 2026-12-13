import { useEffect, useState } from "react";
import { api, clearSession, getToken, saveSession } from "./api.js";
import LoginPage from "./components/LoginPage.jsx";
import AppShell from "./components/AppShell.jsx";

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    if (!getToken()) {
      setChecking(false);
      return;
    }
    api("/auth/me")
      .then(setUser)
      .catch((error) => {
        clearSession();
        setAuthError(error.message);
      })
      .finally(() => setChecking(false));
  }, []);

  function signedIn(session) {
    saveSession(session.token);
    setUser(session.user);
    setAuthError("");
  }

  async function signOut() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // The token is removed locally even when the server is unavailable.
    }
    clearSession();
    setUser(null);
  }

  if (checking)
    return (
      <div className="screen-loader">
        <span className="spinner" />
        Checking your session
      </div>
    );
  if (!user) return <LoginPage onSignIn={signedIn} initialError={authError} />;
  return <AppShell user={user} onSignOut={signOut} />;
}
