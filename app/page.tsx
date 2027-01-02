"use client";

import { type FormEvent, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { CaptureAuthContext } from "@/components/Connections";
import Dashboard from "@/components/Dashboard";
import { ScheduleSession } from "@/components/ScheduleEditor";
import { Landscape, Mark } from "@/components/Landscape";
import { Modal } from "@/components/ui/dialog";
import { ApiError, downloadBackup, planRequest, PlanSync, type View } from "@/lib/client";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
let browserClient: SupabaseClient | undefined;

function supabase() {
  if (!url || !key) throw new Error("Missing auth configuration");
  return browserClient ??= createClient(url, key, {
    auth: {
      flowType: "pkce",
      storageKey: "lifeos-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function EmailAuthSection({ disabled, onMessage }: {
  disabled: boolean;
  onMessage: (message: string) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isSignup = mode === "signup";
  const controlsDisabled = disabled || busy;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (isSignup ? password.length < 8 : password.length === 0) {
      setError(isSignup ? "Password must be at least 8 characters." : "Enter your password.");
      return;
    }
    setError("");
    onMessage("");
    setBusy(true);
    try {
      if (isSignup) {
        const { data, error: signUpError } = await supabase().auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: window.location.origin + "/" },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          onMessage("Check your inbox to verify your email before signing in.");
          setPassword("");
        }
      } else {
        const { error: signInError } = await supabase().auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) throw signInError;
      }
    } catch {
      setError(
        isSignup
          ? "Unable to create account. Check your details and try again."
          : "Invalid email or password, or your email is not verified yet.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function forgotPassword() {
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError("Enter your email address above to receive a reset link.");
      return;
    }
    setError("");
    onMessage("");
    setBusy(true);
    try {
      const { error: resetError } = await supabase().auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin + "/",
      });
      if (resetError) throw resetError;
      onMessage("If an account exists for that email, a password reset link has been sent.");
    } catch {
      setError("Unable to send reset link. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1 grid min-w-0 gap-3.5">
      <div className="flex items-center gap-3 text-xs font-medium text-[var(--text-muted)]">
        <span className="h-px flex-1 bg-[var(--border-subtle)]" aria-hidden />
        <span>or continue with email</span>
        <span className="h-px flex-1 bg-[var(--border-subtle)]" aria-hidden />
      </div>

      <div
        role="tablist"
        aria-label="Email authentication mode"
        className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!isSignup}
          disabled={controlsDisabled}
          onClick={() => {
            setMode("signin");
            setError("");
            onMessage("");
          }}
          className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
            !isSignup
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isSignup}
          disabled={controlsDisabled}
          onClick={() => {
            setMode("signup");
            setError("");
            onMessage("");
          }}
          className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition-colors ${
            isSignup
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Create account
        </button>
      </div>

      <form onSubmit={submit} noValidate className="grid min-w-0 gap-3">
        <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--text-primary)]">
          Email
          <input
            type="email"
            autoComplete="email"
            inputMode="email"
            disabled={controlsDisabled}
            className="field"
            placeholder="you@example.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
            required
          />
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--text-primary)]">
          Password
          <input
            type="password"
            autoComplete={isSignup ? "new-password" : "current-password"}
            disabled={controlsDisabled}
            className="field"
            placeholder={isSignup ? "At least 8 characters" : "Enter your password"}
            value={password}
            onChange={event => setPassword(event.target.value)}
            minLength={isSignup ? 8 : undefined}
            required
          />
        </label>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={controlsDisabled}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60"
        >
          {busy
            ? (isSignup ? "Creating account…" : "Signing in…")
            : (isSignup ? "Create account" : "Sign in with email")}
        </button>

        {!isSignup && (
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={forgotPassword}
            className="justify-self-start text-xs font-medium text-[var(--accent)] underline-offset-4 hover:underline disabled:opacity-60"
          >
            Forgot password?
          </button>
        )}
      </form>
    </div>
  );
}

function Entry({ message, action, label, recover, children }: {
  message?: string;
  action?: () => void;
  label?: string;
  recover?: () => void;
  children?: ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--bg-canvas)] p-4 sm:p-10">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-modal)] md:grid-cols-[1.15fr_1fr]">
        <div className="relative isolate min-h-60 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] md:min-h-[32rem] md:border-r md:border-b-0">
          <Landscape />
          <div className="relative flex h-full flex-col justify-between gap-12 p-7 text-[var(--text-primary)] sm:p-12">
            <div className="flex items-center gap-3 text-2xl font-bold"><Mark />LifeOS</div>
            <div>
              <h1 className="max-w-[13ch] text-4xl leading-[1.08] font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl">
                One day <br />at a time<span className="text-[var(--accent)]">.</span>
              </h1>
              <p className="mt-4 max-w-[30ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                A calm, private workspace for daily focus, weekly review, and job applications.
              </p>
            </div>
          </div>
        </div>
        <section className="flex min-w-0 flex-col justify-center gap-4 p-6 sm:p-10 md:p-12">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-widest text-[var(--accent)] uppercase">
            <LockKeyhole size={15} aria-hidden /> Private workspace
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {recover ? "Save your draft" : "Welcome back"}
          </h2>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {recover
              ? "Your session expired before your edits were saved. Download a private copy of your plan before signing out. You can restore it from Settings after signing in again."
              : "Plan your week, track practice and follow up on applications across your devices."}
          </p>
          {recover && (
            <button
              type="button"
              onClick={recover}
              className="min-h-12 cursor-pointer rounded-xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 text-sm font-semibold text-[var(--warning-text)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              Download draft
            </button>
          )}
          {action && (
            <button
              type="button"
              onClick={action}
              className="mt-1 flex min-h-12 w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-xs transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              {label} <ArrowRight size={17} aria-hidden />
            </button>
          )}
          {children}
          <p className="text-sm text-[var(--text-muted)]" role="status">{message}</p>
        </section>
      </div>
    </main>
  );
}

type AuthConfig = { emailAuth: boolean; multiUser: boolean };
type DeniedState = { status: number; code?: string };

const DEFAULT_AUTH_CONFIG: AuthConfig = { emailAuth: false, multiUser: false };
const OAUTH_ERROR_KEYS = ["error", "error_code", "error_description"] as const;

function readAndClearOAuthError(): string {
  if (typeof window === "undefined") return "";
  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(rawHash);

  const hasSearchError = OAUTH_ERROR_KEYS.some(k => searchParams.has(k));
  const hasHashError = OAUTH_ERROR_KEYS.some(k => hashParams.has(k));
  if (!hasSearchError && !hasHashError) return "";

  const errorCode = (
    searchParams.get("error") ??
    hashParams.get("error") ??
    searchParams.get("error_code") ??
    hashParams.get("error_code") ??
    ""
  ).toLowerCase();

  if (hasSearchError) {
    for (const k of OAUTH_ERROR_KEYS) searchParams.delete(k);
  }
  if (hasHashError) {
    for (const k of OAUTH_ERROR_KEYS) hashParams.delete(k);
  }
  const nextSearch = searchParams.toString();
  const nextHash = hashParams.toString();
  const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${nextHash ? `#${nextHash}` : ""}`;
  window.history.replaceState(null, "", cleanUrl);

  if (errorCode === "access_denied" || errorCode === "user_cancelled") {
    return "Sign-in was cancelled. Try again when you are ready.";
  }
  return "Sign-in failed. Please try again.";
}

function deniedMessage(denied: DeniedState): string {
  if (denied.status === 403) {
    switch (denied.code) {
      case "single_user_only":
        return "This planner is currently restricted to its owner account. Ask the administrator to enable multi-user access.";
      case "provider_disabled":
        return "Email and password sign-in is disabled on this deployment. Sign in with Google instead.";
      case "origin_denied":
        return "Requests from this address are not permitted. Open LifeOS from its configured canonical URL.";
      default:
        return "This account cannot open the planner. Sign in again with a verified Google or enabled email account.";
    }
  }
  return "Your session expired. Sign out and reconnect.";
}

function Workspace({ session, recoverRef, signedOut }: {
  session: Session;
  recoverRef: RefObject<(() => boolean) | null>;
  signedOut: () => void;
}) {
  const id = session.user.id;
  const [state, setState] = useState<{ view: View; sync: PlanSync }>();
  const [legacy, setLegacy] = useState(false);
  const [denied, setDenied] = useState<DeniedState>();
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [error, setError] = useState("");

  const getAccessToken = useCallback(async () => {
    const { data } = await supabase().auth.getSession();
    if (!data.session) throw new ApiError(401);
    if (data.session.user.id !== id) throw new ApiError(403);
    return data.session.access_token;
  }, [id]);

  // Supabase can announce session loss while a save is still in flight,
  // before its HTTP 401. Keep only this workspace's in-memory draft available.
  const activeSync = state?.sync;
  useEffect(() => {
    recoverRef.current = () => {
      if (!activeSync?.unsaved && !scheduleDirty) return false;
      activeSync?.stop();
      setDenied({ status: 401 });
      return true;
    };
    return () => { recoverRef.current = null; };
  }, [recoverRef, activeSync, scheduleDirty]);

  useEffect(() => {
    const controller = new AbortController();
    const request = planRequest(async () => {
      const { data } = await supabase().auth.getSession();
      if (!data.session) throw new ApiError(401);
      if (data.session.user.id !== id) throw new ApiError(403);
      return data.session.access_token;
    }, controller.signal, setLegacy);
    const sync: PlanSync = new PlanSync(
      request,
      view => setState({ view, sync }),
      (status, code) => setDenied({ status, code }),
    );
    const protect = (event: BeforeUnloadEvent) => {
      if (sync.unsaved) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const refresh = () => { void sync.sync(); };
    const onVisibility = () => {
      if (!document.hidden) void sync.sync();
    };
    window.addEventListener("beforeunload", protect);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    void sync.sync();
    return () => {
      controller.abort();
      sync.stop();
      window.removeEventListener("beforeunload", protect);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [id]);

  async function signOut() {
    if ((state?.sync.unsaved || scheduleDirty) && !window.confirm("Discard unsaved edits and sign out?")) return;
    try {
      const result = await supabase().auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
      signedOut();
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    }
  }

  if (denied && !(denied.status === 401 && scheduleDirty)) {
    const draft = denied.status === 401 && state?.sync.unsaved ? state.view.data : undefined;
    if (draft) {
      return (
        <Entry
          action={signOut}
          label="Sign out"
          recover={() => downloadBackup(draft)}
          message={error || "Restoring a backup from Settings replaces your cloud plan. Review any changes from other devices first."}
        />
      );
    }
    return (
      <Entry
        action={signOut}
        label="Sign out"
        message={error || deniedMessage(denied)}
      />
    );
  }

  const plan = state?.view.data;
  if (!state || !plan) {
    return (
      <Entry
        action={signOut}
        label="Sign out"
        message={error || state?.view.status || "Opening your plan…"}
      />
    );
  }

  const { sync, view } = state;
  const download = () => downloadBackup(plan);
  return (
    <ScheduleSession.Provider value={{ expired: denied?.status === 401, setDirty: setScheduleDirty }}>
      <CaptureAuthContext.Provider value={getAccessToken}>
        {view.conflict && (
          <div
            role="alert"
            className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-[var(--warning-border)] bg-[var(--warning-bg)] p-4 text-sm text-[var(--warning-text)]"
          >
            The cloud plan changed. Save a copy of this version before reloading.
            <button className="font-bold underline" onClick={download}>Download copy</button>
            <button
              className="font-bold underline"
              onClick={() => {
                if (window.confirm("Discard local changes and load the latest cloud plan?")) void sync.reload();
              }}
            >
              Reload cloud plan
            </button>
          </div>
        )}
        <div inert={view.importing}>
          <Dashboard
            legacy={legacy}
            plan={plan}
            change={next => sync.change(next, plan)}
            signOut={signOut}
            download={download}
            restore={sync.restore}
            email={session.user.email ?? ""}
            authProvider={typeof session.user.app_metadata?.provider === "string" ? session.user.app_metadata.provider : undefined}
            status={error || view.status}
            conflict={!!view.conflict}
            unsaved={!!view.unsaved}
            commitRestore={async (incoming, base) => {
              if (base.schedule?.length && !window.confirm(
                incoming.schedule?.length
                  ? "Replace your recurring schedule and its history with the backup?"
                  : "This backup has no recurring schedule. Remove your current schedule and its history?",
              )) return false;
              return sync.applyRestore(incoming, base);
            }}
          />
        </div>
      </CaptureAuthContext.Provider>
    </ScheduleSession.Provider>
  );
}

function PasswordRecoveryModal({ close }: { close: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  function closeAndClear() {
    setPassword("");
    setConfirm("");
    setError("");
    close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { error: updateError } = await supabase().auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch {
      setError("Unable to update password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Reset password" close={closeAndClear}>
      {done ? (
        <div className="grid gap-4">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Your password has been updated.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={closeAndClear}
              className="flex min-h-10 cursor-pointer items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-xs transition-colors hover:bg-[var(--accent-hover)]"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid min-w-0 gap-3.5">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Choose a new password for your LifeOS account.
          </p>
          <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--text-primary)]">
            New password
            <input
              type="password"
              autoComplete="new-password"
              disabled={busy}
              className="field"
              placeholder="At least 8 characters"
              value={password}
              onChange={event => setPassword(event.target.value)}
              minLength={8}
              required
            />
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--text-primary)]">
            Confirm password
            <input
              type="password"
              autoComplete="new-password"
              disabled={busy}
              className="field"
              placeholder="Re-enter your new password"
              value={confirm}
              onChange={event => setConfirm(event.target.value)}
              minLength={8}
              required
            />
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]"
            >
              {error}
            </p>
          )}

          <div className="mt-1 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={closeAndClear}
              className="flex min-h-10 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex min-h-10 cursor-pointer items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {busy ? "Updating password…" : "Update password"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Page() {
  const [session, setSession] = useState<Session | null>();
  const recover = useRef<(() => boolean) | null>(null);
  const [message, setMessage] = useState("");
  const [redirecting, setRedirecting] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [authConfig, setAuthConfig] = useState<AuthConfig>(DEFAULT_AUTH_CONFIG);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/config", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const payload = await response.json();
        if (controller.signal.aborted || !payload || typeof payload !== "object") return;
        setAuthConfig({
          emailAuth: payload.emailAuth === true,
          multiUser: payload.multiUser === true,
        });
      })
      .catch(() => {
        // Safely default to Google-only single-user UI if config cannot be loaded.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const initialError = readAndClearOAuthError();
    if (initialError) queueMicrotask(() => setMessage(initialError));
    if (!url || !key) return;
    try {
      const { data } = supabase().auth.onAuthStateChange((event, current) => {
        if (current || !recover.current?.()) setSession(current);
        setRedirecting(false);
        if (event === "PASSWORD_RECOVERY") {
          setPasswordRecovery(true);
        } else if (event === "SIGNED_OUT") {
          setPasswordRecovery(false);
        }
        if (current) setMessage("");
        else {
          const oauthError = readAndClearOAuthError();
          if (oauthError) setMessage(oauthError);
        }
      });
      return () => data.subscription.unsubscribe();
    } catch {
      queueMicrotask(() => setMessage("Check the Supabase project URL and publishable key."));
    }
  }, []);

  async function signIn() {
    setRedirecting(true);
    try {
      const { error } = await supabase().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin + "/" },
      });
      if (error) throw error;
    } catch {
      setRedirecting(false);
      setMessage("Unable to start Google sign-in. Check your connection and try again.");
    }
  }

  let content: ReactNode;
  if (!url || !key) content = <Entry message="Configure Supabase to enable Google sign-in." />;
  else if (session) content = (
    <Workspace
      key={session.user.id}
      session={session}
      recoverRef={recover}
      signedOut={() => setSession(previous => previous?.user.id === session.user.id ? null : previous)}
    />
  );
  else if (session === undefined) content = <Entry message={message || "Checking your session…"} />;
  else {
    content = (
      <Entry
        action={redirecting ? undefined : signIn}
        label="Continue with Google"
        message={redirecting
          ? "Opening Google…"
          : message || (authConfig.emailAuth
            ? "Sign in with Google or email to open your private planner."
            : "Sign in with Google to open your private planner.")}
      >
        {authConfig.emailAuth && <EmailAuthSection disabled={redirecting} onMessage={setMessage} />}
      </Entry>
    );
  }

  return (
    <>
      {passwordRecovery && (
        <PasswordRecoveryModal close={() => setPasswordRecovery(false)} />
      )}
      {content}
    </>
  );
}
