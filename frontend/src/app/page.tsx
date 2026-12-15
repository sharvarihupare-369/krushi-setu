"use client";
import { ApiLoader, LoadingIndicator } from "../components/loading-indicator";
import { useState, useEffect, useCallback } from "react";
import { NextIntlClientProvider } from "next-intl";
import {
  QueryClientProvider,
  QueryClient,
  useQuery,
} from "@tanstack/react-query";
import { Notifications } from "../components/feedback";
import { toast } from "react-toastify";
import {
  Directory,
  IntakeForm,
  PreferencesForm,
} from "../components/configuration";
import AdminPanel from "../components/admin-panel";
import type { Area } from "../components/placement";
import AuthForm from "../components/auth-form";

import {
  Sprout,
  Users,
  Inbox,
  LayoutDashboard,
  Files,
  ClipboardCheck,
  MapPin,
  History,
  Settings,
  LogOut,
  Menu,
  ChevronRight,
  Clock,
  AlertTriangle,
  CheckCircle,
  Undo2,
  XCircle,
  CalendarDays,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Cell,
} from "recharts";
import mr from "../../messages/mr.json";
import en from "../../messages/en.json";

import {
  api,
  go,
  useLabels,
  type Row,
  type Person,
  type Summary,
  type Strings,
} from "../lib";
import Workspace from "../workspace";
const nav = {
  home: LayoutDashboard,
  list: Files,
  tasks: ClipboardCheck,
  inspection: MapPin,
  history: History,
  settings: Settings,
};
const icons = [
  Files,
  Clock,
  AlertTriangle,
  CalendarDays,
  MapPin,
  CheckCircle,
  XCircle,
  Undo2,
];
export default function Page() {
  const [locale, set] = useState("mr"),
    [client] = useState(
      () =>
        new QueryClient({
          defaultOptions: {
            queries: { retry: false, refetchOnWindowFocus: false },
          },
        }),
    );
  useEffect(() => set(localStorage.lang === "en" ? "en" : "mr"), []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const changeLanguage = useCallback((next: "mr" | "en") => {
    localStorage.lang = next;
    set(next);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "mr" ? mr : en}
        timeZone="Asia/Kolkata"
      >
        <ApiLoader />
        <Notifications />
        <Portal changeLanguage={changeLanguage} />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
function Brand() {
  const { label: l } = useLabels();
  return (
    <strong className="brand">
      <Sprout size={34} />
      {l("brand")}
    </strong>
  );
}
function Portal({
  changeLanguage,
}: {
  changeLanguage: (next: "mr" | "en") => void;
}) {
  const { label: l, locale, date } = useLabels();
  const [menu, set] = useState(false);
  const config = useQuery({
    queryKey: ["authConfig"],
    queryFn: () => api<{ signup: boolean; locations: Area[] }>("auth/config"),
  });

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<Person>("auth/me"),
  });
  useEffect(() => {
    if (me.data?.language) changeLanguage(me.data.language);
  }, [me.data?.language, changeLanguage]);
  const summary = useQuery({
    queryKey: ["summary"],
    queryFn: () => api<Summary>("dashboard/summary"),
    enabled: !!me.data && me.data.role !== "admin",
  });
  const language = (
    <select
      className="language-select"
      aria-label={l("language")}
      value={locale}
      onChange={(event) =>
        changeLanguage(event.target.value === "en" ? "en" : "mr")
      }
    >
      <option lang="mr" value="mr">
        मराठी
      </option>
      <option lang="en" value="en">
        English
      </option>
    </select>
  );
  if (me.isPending)
    return (
      <main>
        <LoadingIndicator />
      </main>
    );
  if (!me.data)
    return (
      <div className="login">
        <section>
          <Brand />
          <h1>{l("tag")}</h1>
          <Landscape />
          <p>{l("demo")}</p>
        </section>
        <AuthForm
          areas={config.data?.locations ?? []}
          allowSignup={!!config.data?.signup}
          language={language}
        />
      </div>
    );
  const u = me.data,
    s = summary.data,
    p = Object.fromEntries(new URLSearchParams(location.search)),
    admin = u.role === "admin",
    view = admin
      ? p.view === "configuration"
        ? "configuration"
        : "manageUsers"
      : p.view || "home";
  return (
    <div className={"shell " + (menu ? "toggled" : "")}>
      <aside>
        <Brand />
        {Object.entries(
          admin
            ? { manageUsers: Users, configuration: Settings }
            : u.role === "taluka"
              ? { ...nav, newApplication: Files }
              : nav,
        ).map(([k, Icon]) => (
          <button
            key={k}
            aria-current={view === k ? "page" : undefined}
            className={view === k ? "active" : ""}
            onClick={() => go(k)}
          >
            <Icon size={20} />
            {l(k)}
          </button>
        ))}
        <small>{l("demo")}</small>
      </aside>
      <div className="content">
        <header>
          <button aria-label={l("menu")} onClick={() => set(!menu)}>
            <Menu />
          </button>
          <b>
            {l(view)} {!admin && p.id && " / " + p.id}
          </b>
          <div className="grow" />
          {language}
          <strong className="avatar">{u.name[0]}</strong>
          <span>
            {u.name}
            <small>{l(u.role)}</small>
          </span>
          <button
            type="button"
            className="navbar-logout"
            title={l("logout")}
            aria-label={l("logout")}
            onClick={async () => {
              try {
                await api("auth/logout", {});
              } catch {
                toast.error(l("logoutFailed"));
                return;
              }
              sessionStorage.clear();
              go("home");
            }}
          >
            <LogOut size={21} aria-hidden />
          </button>
        </header>
        <main>
          {admin ? (
            view === "configuration" ? (
              <Directory />
            ) : (
              <AdminPanel />
            )
          ) : !s ? (
            summary.isError ? (
              <button onClick={() => summary.refetch()}>{l("retry")}</button>
            ) : (
              <LoadingIndicator />
            )
          ) : view === "newApplication" && u.role === "taluka" ? (
            <IntakeForm />
          ) : p.id ? (
            <Workspace summary={s} user={u} id={p.id} />
          ) : view === "settings" ? (
            <section>
              <h2>{u.name}</h2>
              {u.email}
              <PreferencesForm
                key={u.preference_version}
                user={u}
                onLanguage={changeLanguage}
              />
            </section>
          ) : view === "home" ? (
            <>
              <div className="welcome">
                <div>
                  <small>{date(new Date().toISOString())}</small>
                  <h1>
                    {l("welcome")}, {u.name}
                  </h1>
                  <div>{l("work")}</div>
                  <button
                    className="primary task-link"
                    onClick={() => go("tasks", { sort: "score" })}
                  >
                    <ClipboardCheck size={17} />
                    {l("tasks")}
                    <ChevronRight size={16} />
                  </button>
                </div>
                <Landscape />
              </div>
              {!!s.reminders?.length && (
                <section>
                  <h2>{l("reminders")}</h2>
                  <Rows rows={s.reminders} />
                </section>
              )}
              <div className="metrics">
                {Object.entries(s.stats).map(([k, v], i) => {
                  const Icon = icons[i];
                  return (
                    <button
                      key={k}
                      onClick={() =>
                        go(
                          k === "inspection" ? "inspection" : "list",
                          i >= 5
                            ? { status: k }
                            : k === "urgent"
                              ? { urgent: "1" }
                              : k === "due"
                                ? { due: "1" }
                                : k === "pending"
                                  ? { pending: "1" }
                                  : {},
                        )
                      }
                    >
                      <Icon size={20} />
                      <strong>{v.toLocaleString(locale + "-IN")}</strong>
                      <span>{l(k)}</span>
                    </button>
                  );
                })}
              </div>
              <section>
                <div className="line">
                  <h2>{l("queue")}</h2>
                  <button onClick={() => go("tasks", { sort: "score" })}>
                    {l("all")} →
                  </button>
                </div>
                <small>{l("priorityHelp")}</small>
                {s.queue.length ? (
                  <Rows rows={s.queue.slice(0, 5)} />
                ) : (
                  <Empty message={l("noPriority")} />
                )}
              </section>
              <div className="split">
                <section>
                  <h2>{l("chart")}</h2>
                  {s.stages.some(
                    (k, i) => (i < 8 || i === 10) && s.counts[k] > 0,
                  ) ? (
                    <ResponsiveContainer width="100%" height={290}>
                      <BarChart
                        layout="vertical"
                        data={s.stages
                          .filter((_, i) => i < 8 || i === 10)
                          .map((k) => ({
                            name: l(k),
                            value: s.counts[k] || 0,
                          }))}
                      >
                        <XAxis type="number" allowDecimals={false} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={140}
                          interval={0}
                          tick={{ fontSize: 12 }}
                        />
                        <Bar
                          dataKey="value"
                          radius={4}
                          fill="#397b53"
                          barSize={13}
                        >
                          {s.stages.slice(0, 9).map((k, i) => (
                            <Cell
                              key={k}
                              fill={i === 8 ? "#c98124" : "#397b53"}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Empty message={l("noPending")} />
                  )}
                </section>
                <Recent s={s} />
              </div>
            </>
          ) : (
            <>
              {view === "history" && <Recent s={s} />}
              <Listing s={s} p={p} />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
function Empty({ message }: { message: string }) {
  return (
    <div className="empty-state">
      <Inbox size={26} aria-hidden />
      {message}
    </div>
  );
}
function Recent({ s }: { s: Summary }) {
  const { label: l, date } = useLabels();
  return (
    <section>
      <h2>{l("recent")}</h2>
      {!s.recent.length && <Empty message={l("noActivity")} />}
      {s.recent.map((r, i) => (
        <button
          key={i}
          className="event"
          onClick={() => go("history", { id: r.app })}
        >
          {r.app} · {l(r.action)}
          <small>{date(r.created)}</small>
        </button>
      ))}
    </section>
  );
}
function Listing({ s, p }: { s: Summary; p: Strings }) {
  const { label: l, num } = useLabels();
  const [params, set] = useState(p);
  const update = (key: string, v: string) => {
    const next = { ...params, [key]: v };
    if (key !== "page") delete next.page;
    if (!v) delete next[key];
    set(next);
    history.replaceState(null, "", "?" + new URLSearchParams(next));
  };
  const { data, isError, refetch } = useQuery({
    queryKey: ["list", params],
    queryFn: () =>
      api<{ rows: Row[]; page: number; size: number; total: number }>(
        "applications?" + new URLSearchParams(params),
      ),
  });
  return (
    <section>
      <h1>
        {l(p.view)} · {num(data?.total || 0)}
      </h1>
      <div className="filters">
        <label>
          {l("search")}
          <input
            aria-label={l("search")}
            placeholder={l("search")}
            value={params.q || ""}
            onChange={(e) => update("q", e.target.value)}
          />
        </label>
        {Object.entries({
          status: s.stages,
          village: s.villages,
          officer: s.staff,
          urgent: ["urgent"],
          sort: ["created", "days", "deadline", "score"],
        }).map(([k, values]) => (
          <label key={k}>
            {l(k)}
            <select
              aria-label={l(k)}
              value={params[k] || ""}
              onChange={(e) => update(k, e.target.value)}
            >
              <option value="">{l(k)}</option>
              {values.map((x) => (
                <option key={x} value={x}>
                  {l(x)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {["start", "end"].map((k) => (
          <label key={k}>
            {l(k + "Date")}
            <input
              type="date"
              value={params[k] || ""}
              onChange={(e) => update(k, e.target.value)}
            />
          </label>
        ))}
        <button onClick={() => go(p.view)}>{l("clear")}</button>
      </div>
      {data ? (
        <>
          <Rows rows={data.rows} />
          <div className="line">
            <button
              disabled={data.page === 1}
              onClick={() => update("page", String(data.page - 1))}
            >
              {l("back")}
            </button>
            {num(data.page)}
            <button
              disabled={data.page * 10 >= data.total}
              onClick={() => update("page", String(data.page + 1))}
            >
              {l("next")}
            </button>
          </div>
        </>
      ) : isError ? (
        <button onClick={() => refetch()}>{l("retry")}</button>
      ) : (
        <LoadingIndicator compact />
      )}
    </section>
  );
}
function Rows({ rows }: { rows: Row[] }) {
  const { label: l, num } = useLabels();
  return rows.length ? (
    <table>
      <thead>
        <tr>
          {["name", "village", "status", "score", "officer", "open"].map(
            (k) => (
              <th key={k}>{l(k)}</th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>
              <b>{r.name}</b>
              <small>{r.id}</small>
            </td>
            <td>{r.village}</td>
            <td>
              <span className="badge">{l(r.status)}</span>
            </td>
            <td className={r.urgent ? "warn" : ""}>
              {r.urgent && "! "}
              {num(r.days)} {l("waiting")}
              {r.reason !== "waiting" && <small>{l(r.reason)}</small>}
            </td>
            <td>{r.officer || "—"}</td>
            <td>
              <a
                href={
                  "?view=" +
                  (location.search.includes("history") ? "history" : "list") +
                  "&id=" +
                  r.id
                }
              >
                {l("open")} <ChevronRight size={16} />
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <Empty message={l("empty")} />
  );
}
function Landscape() {
  return (
    <svg className="landscape" viewBox="0 0 420 152" aria-hidden="true">
      <circle cx="295" cy="68" r="39" fill="#edbd68" />
      <path fill="#acc79d" d="M0 124Q80 36 170 88T420 46V152H0" />
      <path fill="#699a6d" d="M0 126Q120 68 250 100T420 86V152H0" />
      <path fill="#306746" d="M0 152Q240 80 420 103V152" />
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          d={"M290 100 Q" + (130 + i * 26) + " 113 " + i * 42 + " 156"}
          stroke="#bad29d"
          fill="none"
          strokeWidth="2"
        />
      ))}
      {[90, 115, 371].map((x) => (
        <g key={x}>
          <path d={"M" + x + " 100v-39"} stroke="#244937" strokeWidth="4" />
          <ellipse
            cx={x}
            cy={x === 90 ? 57 : 70}
            rx="11"
            ry="25"
            fill="#205c3b"
          />
        </g>
      ))}
    </svg>
  );
}
