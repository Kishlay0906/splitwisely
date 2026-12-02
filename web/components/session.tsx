"use client";
import { useState } from "react";
import { api, message, type Group, type Member } from "@/lib/api";
import { ErrorNote } from "./common";
import { Button } from "./ui/button";
export type Session = { mode: "demo" | "live"; user: Member; groups: Group[] };
export function Brand() {
  return (
    <span className="brand">
      <img src="/icon.svg" width="35" height="35" alt="" />
      Splitwisely<span className="brand-period">.</span>
    </span>
  );
}
export function Login({
  mode,
  success,
  initialError = "",
}: {
  mode: string;
  success: () => Promise<void>;
  initialError?: string;
}) {
  const [signup, setSignup] = useState(false);
  const [err, setErr] = useState(initialError);
  const [busy, setBusy] = useState(false);
  async function submit(path: string, data: unknown) {
    setBusy(true);
    setErr("");
    try {
      await api("/auth/" + path, "POST", data);
      await success();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-photo" />
      <div className="auth-card">
        <Brand />
        <h1>{signup ? "Create your account" : "Your shared expenses"}</h1>
        <form
          className="form-content"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void submit(signup ? "signup" : "login", Object.fromEntries(f));
          }}
        >
          {signup && (
            <label>
              Name
              <input required name="name" autoComplete="name" />
            </label>
          )}
          <label>
            Email
            <input type="email" name="email" required autoComplete="username" />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              required
              minLength={signup ? 10 : 1}
              autoComplete={signup ? "new-password" : "current-password"}
            />
          </label>
          <Button type="submit" disabled={busy}>
            {signup ? "Create account" : "Sign in"}
          </Button>
        </form>
        <button className="text-action" onClick={() => setSignup(!signup)}>
          {signup ? "Use an existing account" : "Create an account"}
        </button>
        {mode === "demo" && (
          <div className="demo-sign">
            <h4>Open a demo account</h4>
            <div className="chips">
              {["Rohan", "Priya", "Kabir", "Ananya"].map((name) => (
                <button
                  className="chip"
                  key={name}
                  disabled={busy}
                  onClick={() => void submit("demo", { name })}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
        <ErrorNote text={err} />
      </div>
    </main>
  );
}
