"use client";

import { useEffect, useState } from "react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { ArrowRight, LockKeyhole } from "lucide-react";
import Dashboard from "@/components/Dashboard";
import { Landscape, Mark } from "@/components/Landscape";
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

function Entry({ message, action, label, recover }: {
  message?: string;
  action?: () => void;
  label?: string;
  recover?: () => void;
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
        <section className="flex flex-col justify-center gap-5 p-7 sm:p-12">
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
              className="mt-2 flex min-h-12 w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] shadow-xs transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              {label} <ArrowRight size={17} aria-hidden />
            </button>
          )}
          <p className="text-sm text-[var(--text-muted)]" role="status">{message}</p>
        </section>
      </div>
    </main>
  );
}

function Workspace({ session }: { session: Session }) {
  const id = session.user.id;
  const [state, setState] = useState<{ view: View; sync: PlanSync }>();
  const [legacy, setLegacy] = useState(false);
  const [denied, setDenied] = useState<number>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const request = planRequest(async () => {
      const { data } = await supabase().auth.getSession();
      if (!data.session) throw new ApiError(401);
      if (data.session.user.id !== id) throw new ApiError(403);
      return data.session.access_token;
    }, controller.signal, setLegacy);
    const sync: PlanSync = new PlanSync(request, view => setState({ view, sync }), setDenied);
    const protect = (event: BeforeUnloadEvent) => {
      if (sync.unsaved) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const refresh = () => { void sync.sync(); };
    window.addEventListener("beforeunload", protect);
    window.addEventListener("online", refresh);
    void sync.sync();
    return () => {
      controller.abort();
      sync.stop();
      window.removeEventListener("beforeunload", protect);
      window.removeEventListener("online", refresh);
    };
  }, [id]);

  async function signOut() {
    if (state?.sync.unsaved && !window.confirm("Discard unsaved edits and sign out?")) return;
    try {
      const result = await supabase().auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    }
  }

  if (denied) {
    const draft = denied === 401 && state?.sync.unsaved ? state.view.data : undefined;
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
        message={error || (denied === 403
          ? "This account cannot open the planner. Sign in again with a verified Google account."
          : "Your session expired. Sign out and reconnect.")}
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
    <>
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
          change={sync.change}
          signOut={signOut}
          download={download}
          restore={sync.restore}
          email={session.user.email ?? ""}
          status={error || view.status}
          conflict={!!view.conflict}
          unsaved={!!view.unsaved}
          commitRestore={sync.applyRestore}
        />
      </div>
    </>
  );
}

export default function Page() {
  const [session, setSession] = useState<Session | null>();
  const [message, setMessage] = useState("");
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    if (!url || !key) return;
    try {
      const { data } = supabase().auth.onAuthStateChange((_, current) => {
        setSession(current);
        setRedirecting(false);
        if (current) setMessage("");
        else if (new URLSearchParams(location.search).has("error")) {
          setMessage("Sign-in was cancelled or failed. Try again.");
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

  if (!url || !key) return <Entry message="Configure Supabase to enable Google sign-in." />;
  if (session) return <Workspace key={session.user.id} session={session} />;
  if (session === undefined) return <Entry message={message || "Checking your session…"} />;
  return (
    <Entry
      action={redirecting ? undefined : signIn}
      label="Continue with Google"
      message={redirecting ? "Opening Google…" : message || "Sign in with Google to open your private planner."}
    />
  );
}
