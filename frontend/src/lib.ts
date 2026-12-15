import { useLocale, useTranslations } from "next-intl";
export type Row = {
  id: string;
  status: string;
  name: string;
  officer: string;
  village: string;
  created: string;
  deadline: string;
  days: number;
  urgent: boolean;
  reason: string;
  actions: string[];
};
export type Summary = {
  stats: Record<string, number>;
  counts: Record<string, number>;
  queue: Row[];
  recent: { action: string; app: string; created: string }[];
  stages: string[];
  reminders?: Row[];
  staff: string[];
  villages: string[];
};
export type Person = {
  language?: "en" | "mr";
  reminders?: boolean;
  preference_version?: number;
  name: string;
  role: string;
  email: string;
  id: number;
};
export type Strings = Record<string, string>;
export type Inspection = {
  answers: Strings;
  observations: string;
  report: string;
  visited: string;
  location?: number[];
};
export type Doc = {
  id: string;
  kind: string;
  fields: Strings;
  state: string;
  filename?: string | null;
};
export type Detail = Row & {
  officer_intake?: boolean;
  progress?: {
    id: string;
    current: boolean;
    complete: boolean;
    labels: Partial<Record<string, string>>;
  }[];
  version: number;
  config: {
    source: string;
    docs: string[];
    questions: string[];
    clear: Strings;
  };
  targets: string[];
  staff: Person[];
  owner: string;
  documents?: Doc[];
  checks?: {
    id: string;
    result: string;
    explanation: string;
    evidence: unknown;
  }[];
  history: {
    id: number;
    actor_name: string;
    created: string;
    action: string;
    previous: string;
    status: string;
    remarks: string;
    details: unknown;
  }[];
  inspection?: Inspection;
  photos: { id: string }[];
  invoice?: Strings;
  pre?: Strings;
  calculation?: Strings;
  issues?: string[];
  rule: string;
  district: string;
  taluka: string;
};
export type Finding = {
  text: string;
  facts: { key: string; value: string; evidence: string }[];
  model: string;
  warnings: string[];
  missing: string[];
  conflicts: string[];
  sources: string[];
};
export class AccountError extends Error {
  constructor(
    status: string,
    readonly reason?: string,
  ) {
    super(status);
  }
}
let refreshing: Promise<Response> | undefined;
let inFlight = 0;
const activityListeners = new Set<() => void>();
function notifyActivity() {
  for (const listener of activityListeners) listener();
}
export function subscribeApiActivity(listener: () => void) {
  activityListeners.add(listener);
  return () => {
    activityListeners.delete(listener);
  };
}
export function getApiActivity() {
  return inFlight;
}
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  retry = true,
): Promise<T> {
      inFlight++;
      notifyActivity();
      try {
        const file = body instanceof FormData;
        const r = await fetch("/api/v1/" + path, {
          method,
          headers: file
            ? { "x-ks": "1" }
            : { "x-ks": "1", "Content-Type": "application/json" },
          body: file ? body : JSON.stringify(body),
        });
        if (r.status === 401 && retry && !path.startsWith("auth/login")) {
          refreshing ??= fetch("/api/v1/auth/refresh", {
            method: "POST",
            headers: { "x-ks": "1" },
          }).finally(() => {
            refreshing = undefined;
          });
          if ((await refreshing).ok) return api<T>(path, body, method, false);
          if (path !== "auth/me") location.reload();
        }
        if (path === "auth/login" && r.status === 403) {
          const { detail } = await r.json();
          if (detail?.status) throw new AccountError(detail.status, detail.reason);
        }
        if (path.startsWith("admin/users/") && r.status === 409) {
          const { detail } = await r.json();
          throw Error(detail === "openInspections" ? "openInspections" : "stale");
        }
        if (
          !r.ok &&
          (path === "auth/signup" ||
            path === "auth/login" ||
            (path === "admin/users" && method === "POST"))
        ) {
          const field = r.status === 422 ? (await r.json()).field : undefined;
          throw Error(
            r.status === 401
              ? "invalid"
              : r.status === 409
                ? "signupConflict"
                : r.status === 429
                  ? "authLimit"
                  : field === "email"
                    ? "emailInvalid"
                    : field === "name"
                      ? "nameInvalid"
                      : field === "password"
                        ? "passwordHelp"
                        : "authUnavailable",
          );
        }
        if (r.status === 422 && path.endsWith("/confirm-verification")) {
          const { detail } = await r.json();
          if (detail === "verificationIncomplete") throw Error(detail);
        }
        if (!r.ok)
          throw Error(
            r.status === 409 ? "stale" : r.status === 503 ? "offline" : "error",
          );
        return r.json();
      } finally {
        inFlight--;
        notifyActivity();
      }
    }
export function useLabels() {
      const t = useTranslations(),
        locale = useLocale();
      const label = (key: string) => (t.has(key) ? t(key) : key);
      const num = (v: number) => v.toLocaleString(locale + "-IN");
      const date = (v: string) =>
        v
          ? new Date(v).toLocaleString(locale + "-IN", {
            timeZone: "Asia/Kolkata",
            dateStyle: "medium",
            timeStyle: v.includes("T") ? "short" : undefined,
          })
          : "—";
      return { label, num, date, locale };
    }
    export function go(view: string, extra: Strings = {}) {
      location.search = new URLSearchParams({ view, ...extra }).toString();
    }
