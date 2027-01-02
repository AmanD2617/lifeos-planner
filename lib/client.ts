import { z } from "zod";
import { cutoff, endpoint, type Plan, type Snapshot } from "./contract";
import { maxBodyBytes, planSchema } from "./server/validation";

const date = z.iso.date();
const legacy = z.object({
  lifeosVersion: z.literal(1).optional(),
  jobs: z.array(z.looseObject({ applied: z.union([date, z.literal("")]) })),
  days: z.record(date, z.unknown()),
});

export function readBackup(text: string): Plan {
  const raw = JSON.parse(text);
  const { jobs, days, lifeosVersion } = legacy.parse(raw);
  return planSchema.parse({
    ...(raw.schedule !== undefined ? { schedule: raw.schedule } : {}),
    ...(raw.trash !== undefined ? { trash: raw.trash } : {}),
    ...(raw.cleanup !== undefined ? { cleanup: raw.cleanup === "auto" ? "ask" : raw.cleanup } : {}),
    ...(raw.readings !== undefined ? { readings: raw.readings } : {}),
    jobs: jobs
      .filter(job => !job.applied || job.applied >= cutoff)
      .map(job => ({ channel: "Unknown", ...job })),
    days: lifeosVersion === 1 ? days : Object.fromEntries(Object.entries(days).filter(([day]) => day >= cutoff)),
  });
}

export function serializeBackup(plan: Plan) {
  return JSON.stringify({ ...plan, lifeosVersion: 1 });
}

export function downloadBackup(plan: Plan) {
  const url = URL.createObjectURL(new Blob([serializeBackup(plan)], {
    type: "application/json",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lifeos-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseRetryAfter(
  headerValue: string | null | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (headerValue == null) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Math.min(300, Math.max(1, seconds));
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return undefined;
  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) return undefined;
  const deltaSec = Math.ceil((targetMs - nowMs) / 1000);
  return Math.min(300, Math.max(1, deltaSec));
}

export type ApiErrorOptions = { code?: string; retryAfterSec?: number };

export class ApiError extends Error {
  readonly code?: string;
  readonly retryAfterSec?: number;

  constructor(readonly status: number, options?: ApiErrorOptions) {
    super("Plan request failed");
    this.code = options?.code;
    this.retryAfterSec = options?.retryAfterSec;
  }
}

type RequestPlan = (write?: Snapshot) => Promise<Snapshot>;

export function planRequest(
  token: () => Promise<string>,
  signal: AbortSignal,
  onTemplate?: (legacy: boolean) => void,
): RequestPlan {
  return async write => {
    const body = write && JSON.stringify(write);
    if (body && new Blob([body]).size > maxBodyBytes) throw new ApiError(413);
    const response = await fetch(endpoint, {
      method: write ? "PUT" : "GET",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: {
        Authorization: `Bearer ${await token()}`,
        "Content-Type": "application/json",
        ...(write && { "x-lifeos-schedule": "1" }),
      },
      body,
    });
    if (!response.ok) {
      const retryAfterSec = parseRetryAfter(response.headers?.get?.("Retry-After"));
      let code: string | undefined;
      try {
        const payload = await response.json();
        if (payload && typeof payload === "object" && typeof payload.code === "string" && /^[a-z0-9_]{1,64}$/.test(payload.code)) {
          code = payload.code;
        }
      } catch {
        // Non-JSON error bodies still map cleanly to status and Retry-After.
      }
      throw new ApiError(response.status, { code, retryAfterSec });
    }
    const result = await response.json();
    const revision = z.number().int().nonnegative().parse(result.revision);
    if (write) return { revision, data: write.data };
    const data = planSchema.parse(result.data);
    // Template selection belongs to the verified account, never the imported plan.
    if (!signal.aborted) onTemplate?.(result.legacy === true);
    return { revision, data };
  };
}

export type View = {
  data?: Plan;
  status: string;
  conflict?: boolean;
  importing?: boolean;
  unsaved?: boolean;
};

const saved = "Saved";
const pending = "Saving…";

// One request at a time. A write acknowledges only the immutable plan it sent.
// A newer edit made while the request was in flight stays queued.
export class PlanSync {
  private base?: Snapshot;
  private draft?: Plan;
  private busy = false;
  private stopped = false;
  private conflict = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private request: RequestPlan,
    private publish: (view: View) => void,
    private denied: (status: number, code?: string) => void,
    private isHidden: () => boolean = () => typeof document !== "undefined" && document.hidden,
  ) {}

  get unsaved() {
    return !!this.draft;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private show(status: string, importing = false) {
    if (!this.stopped) this.publish({
      data: this.draft ?? this.base?.data,
      status,
      importing,
      conflict: this.conflict,
      unsaved: this.unsaved,
    });
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (this.stopped || this.conflict) return;
    if (!this.unsaved && this.base && ms >= 10000 && this.isHidden()) return;
    this.timer = setTimeout(() => void this.sync(), ms);
  }

  change = (data: Plan, expectedBase?: Plan) => {
    if (this.stopped) return;
    const current = this.draft ?? this.base?.data;
    // A poll may have completed before React delivered the new plan to an
    // open form. Never stamp an edit based on the old render with its revision.
    if ((expectedBase && expectedBase !== current) || (current?.schedule && !data.schedule)) {
      this.draft ??= data;
      this.conflict = true;
      this.show("Cloud plan changed");
      return;
    }
    this.draft = data;
    this.show(this.conflict ? "Unsaved changes" : pending);
    if (!this.busy) this.schedule(350);
  };

  private handleError(error: unknown, importing: boolean) {
    if (this.stopped) return;
    const status = error instanceof ApiError ? error.status : 0;
    if (status === 401 || status === 403) {
      this.stop();
      this.denied(status, error instanceof ApiError ? error.code : undefined);
    } else if (status === 409) {
      this.conflict = true;
      this.show("Cloud plan changed");
    } else if (this.conflict) {
      this.show("Reload failed. Check your connection and reload again.");
    } else if (status === 429) {
      const retryAfterSec = error instanceof ApiError ? error.retryAfterSec : undefined;
      const delayMs = retryAfterSec ? retryAfterSec * 1000 : 5000;
      const waitText = retryAfterSec ? `in ${retryAfterSec}s` : "shortly";
      this.show(
        this.unsaved
          ? `Rate limited. Retrying ${waitText}…`
          : `Too many requests. Retrying ${waitText}…`,
      );
      this.schedule(delayMs);
    } else if (status === 400 || status === 413) {
      this.show(importing ? "Backup rejected" : "Not saved. Check entry sizes.");
      if (importing) this.schedule(10000);
    } else {
      this.show(importing ? "Import unconfirmed. Checking cloud…" :
        this.unsaved ? "Unsaved. Retrying…" : "Reconnecting…");
      this.schedule(5000);
    }
  }

  sync = async () => {
    if (this.stopped || this.busy || this.conflict) return;
    if (!this.unsaved && this.base && this.isHidden()) return;
    clearTimeout(this.timer);
    this.busy = true;
    try {
      const sent = this.draft;
      const result = await this.request(sent && this.base
        ? { revision: this.base.revision, data: sent }
        : undefined);
      if (this.stopped) return;
      if (!sent && this.draft && this.base?.revision !== result.revision) {
        // A poll raced a local edit. Keep both versions intact.
        throw new ApiError(409);
      }
      if (sent || this.base?.revision !== result.revision) this.base = result;
      if (this.draft === sent) this.draft = undefined;
      this.show(this.unsaved ? pending : saved);
      this.schedule(this.unsaved ? 0 : 10000);
    } catch (error) {
      this.handleError(error, false);
    } finally {
      this.busy = false;
    }
  };

  reload = async () => {
    if (this.busy || this.stopped || !this.conflict) return;
    this.busy = true;
    try {
      const old = this.draft;
      const result = await this.request();
      if (old !== this.draft || this.stopped) return;
      this.base = result;
      this.draft = undefined;
      this.conflict = false;
      this.show(saved);
      this.schedule(10000);
    } catch (error) {
      this.handleError(error, false);
    } finally {
      this.busy = false;
    }
  };

  applyRestore = async (data: Plan, expectedBase: Plan): Promise<boolean> => {
    if (
      this.stopped ||
      !this.base ||
      this.conflict ||
      this.busy ||
      this.unsaved ||
      this.base.data !== expectedBase
    ) {
      return false;
    }
    this.busy = true;
    clearTimeout(this.timer);
    this.show("Restoring backup…", true);
    try {
      this.base = await this.request({ revision: this.base.revision, data });
      if (this.stopped) return false;
      this.show("Backup restored");
      this.schedule(10000);
      return true;
    } catch (error) {
      this.handleError(error, true);
      return false;
    } finally {
      this.busy = false;
    }
  };

  restore = async (file: File) => {
    if (this.stopped || !this.base || this.conflict) return;
    if (this.busy || this.unsaved) {
      this.show("Wait for sync, then try again.");
      return;
    }
    this.busy = true;
    clearTimeout(this.timer);
    this.show("Checking backup…", true);
    try {
      let data: Plan;
      try {
        if (file.size > 2 * maxBodyBytes) throw new Error("Oversize");
        data = readBackup(await file.text());
      } catch {
        this.show("Invalid backup. Nothing changed.");
        this.schedule(10000);
        return;
      }
      if (this.stopped) return;
      const detail = `${data.jobs.length} jobs, ${Object.keys(data.days).length} days and ${data.schedule?.length ?? 0} schedule versions`;
      if (this.unsaved || !window.confirm(
        `Replace your plan on all devices with ${detail}? Jobs and legacy daily notes before ${cutoff} are excluded.`,
      )) {
        this.show(this.unsaved ? pending : saved);
        this.schedule(this.unsaved ? 0 : 10000);
        return;
      }
      this.show("Importing…", true);
      this.base = await this.request({ revision: this.base.revision, data });
      this.show("Backup restored");
      this.schedule(10000);
    } catch (error) {
      this.handleError(error, true);
    } finally {
      this.busy = false;
    }
  };
}
