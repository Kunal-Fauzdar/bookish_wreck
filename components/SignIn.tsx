"use client";

import { useState, type FormEvent } from "react";
import { getSupabase } from "@/lib/supabase";

type Mode = "signin" | "register";

export default function SignIn() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const sb = getSupabase();
    try {
      if (mode === "signin") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice("A letter of admission is on its way. Confirm your address from your inbox, then sign in.");
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function magicLink() {
    if (!email) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await getSupabase().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) setError(error.message);
    else setNotice("A sealed link has been dispatched to your inbox. Follow it to enter the Reading Room.");
  }

  return (
    <div className="parchment-card ticket">
      <div className="ticket-crest" aria-hidden="true">❦</div>
      <h2>{mode === "signin" ? "Present your Reader’s Ticket" : "Apply for a Reader’s Ticket"}</h2>
      <p className="ticket-sub">Your volumes and bookmarks are kept privately under your name.</p>

      <form onSubmit={submit} className="ticket-form">
        <label>
          <span>Email</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <span>Password</span>
          <input
            type="password"
            required
            minLength={6}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-notice" role="status">{notice}</p>}

        <button type="submit" className="btn btn-brass btn-wide" disabled={busy}>
          {busy ? "One moment…" : mode === "signin" ? "Enter the Reading Room" : "Register"}
        </button>
        {mode === "signin" && (
          <button type="button" className="btn btn-ghost-dark btn-wide" onClick={magicLink} disabled={busy}>
            Email me a sign-in link instead
          </button>
        )}
      </form>

      <p className="ticket-switch">
        {mode === "signin" ? "New to the library? " : "Already hold a ticket? "}
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            setMode(mode === "signin" ? "register" : "signin");
            setError(null);
            setNotice(null);
          }}
        >
          {mode === "signin" ? "Apply for a ticket" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
