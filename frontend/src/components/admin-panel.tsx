import { LoadingIndicator } from "./loading-indicator";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { UserPlus, ChevronRight, RefreshCw } from "lucide-react";
import { toast } from "react-toastify";
import { api, useLabels } from "../lib";
import AuthForm from "./auth-form";
import { PlacementFields, type Area } from "./placement";
import { ConfirmationDialog, type Confirmation } from "./feedback";

type Account = {
  id: number;
  name: string;
  email: string;
  employee_id: string | null;
  mobile: string | null;
  role: string | null;
  requested_role: string;
  j: number;
  version: number;
  account_status: "approved" | "pending" | "rejected" | "inactive";
  rejection_reason: string | null;
};
type EventRow = {
  version: number;
  created: string;
  actor: string | null;
  action: string;
  role: string;
  district: string;
  taluka: string;
  reason: string | null;
};
type Operation = "approve" | "reject" | "activate" | "deactivate" | "update";
function locationName(area: Area | EventRow | undefined, role: string) {
  return area
    ? [role !== "district" && area.taluka, area.district]
        .filter(Boolean)
        .join(", ")
    : "—";
}
export default function AdminPanel() {
  const { label: l } = useLabels();
  const [selected, select] = useState<number | "new" | null>(null);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const { data, isError, refetch, isFetching } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => api<{ users: Account[]; locations: Area[] }>("admin/users"),
    refetchOnWindowFocus: true,
  });
  if (!data)
    return isError ? (
      <button onClick={() => refetch()}>{l("retry")}</button>
    ) : (
      <LoadingIndicator />
    );
  const { users, locations } = data;
  const user = users.find((u) => u.id === selected);
  const pending = users.filter((u) => u.account_status === "pending").length;
  const visible = users.filter(
    (u) =>
      (!filter || u.account_status === filter) &&
      [u.name, u.email, u.employee_id]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  function saved() {
    select(null);
    void refetch();
    toast.success(l("saved"));
  }
  if (selected === "new" || user)
    return (
      <section className="account-editor">
        <button onClick={() => select(null)}>← {l("manageUsers")}</button>
        {user ? (
          <Review
            key={user.id + "-" + user.version}
            user={user}
            areas={locations}
            saved={saved}
            refresh={() => void refetch()}
          />
        ) : (
          <AuthForm areas={locations} allowSignup={false} onCreated={saved} />
        )}
      </section>
    );
  return (
    <section className="accounts">
      <div className="line">
        <h1>{l("manageUsers")}</h1>
        <button className="primary" onClick={() => select("new")}>
          <UserPlus size={18} />
          {l("createOfficer")}
        </button>
      </div>
      <div className="account-tools">
        <input
          type="search"
          aria-label={l("userSearch")}
          placeholder={l("userSearch")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label={l("accountStatus")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">{l("allOfficers")}</option>
          {["pending", "approved", "inactive", "rejected"].map((status) => (
            <option key={status} value={status}>
              {l("account_" + status)}
              {status === "pending" ? " (" + pending + ")" : ""}
            </option>
          ))}
        </select>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          aria-label={l("refreshUsers")}
        >
          <RefreshCw size={18} />
        </button>
      </div>
      {isError && <p role="alert">{l("error")}</p>}
      {visible.map((u) => (
        <button key={u.id} className="account-row" onClick={() => select(u.id)}>
          <span>
            {u.name}
            <small>{u.email}</small>
          </span>
          <span>
            {l(u.role || u.requested_role)}
            <small>
              {locationName(
                locations.find((a) => a.id === u.j),
                u.role || u.requested_role,
              )}
            </small>
          </span>
          <span
            className={
              "badge " + (u.account_status === "pending" ? "warn" : "")
            }
          >
            {l("account_" + u.account_status)}
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {!visible.length && <p className="empty-state">{l("empty")}</p>}
    </section>
  );
}
function Review({
  user: u,
  areas,
  saved,
  refresh,
}: {
  user: Account;
  areas: Area[];
  saved: () => void;
  refresh: () => void;
}) {
  const { label: l, date } = useLabels();
  const [value, change] = useState({
    role: u.role || u.requested_role,
    j: u.j,
  });
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [request, confirm] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const path = "admin/users/" + u.id;
  const events = useQuery({
    queryKey: ["account-history", u.id, u.version],
    queryFn: () => api<EventRow[]>(path + "/history"),
  });
  const pending = u.account_status === "pending";
  function ask(action: Operation, trigger: HTMLElement) {
    const assign = action === "approve" || action === "update";
    const detail = assign
      ? [
          l(value.role),
          locationName(
            areas.find((a) => a.id === value.j),
            value.role,
          ),
        ].join(" · ")
      : action === "reject"
        ? reason.trim()
        : l("account_" + u.account_status);
    confirm({
      account: true,
      trigger,
      title: l("accountAction_" + action),
      subject: u.name + " · " + u.email,
      detail,
      destructive: action === "reject" || action === "deactivate",
      accept: async () => {
        setBusy(true);
        try {
          await api(
            path,
            {
              action,
              version: u.version,
              ...(assign ? { role: value.role, jurisdiction: value.j } : {}),
              ...(action === "reject" ? { reason: reason.trim() } : {}),
            },
            "PATCH",
          );
          saved();
        } catch (error) {
          toast.error(
            l(
              error instanceof Error &&
                ["stale", "openInspections"].includes(error.message)
                ? error.message
                : "error",
            ),
          );
          refresh();
        } finally {
          setBusy(false);
        }
      },
    });
  }
  return (
    <>
      <h2>{u.name}</h2>
      <p>{u.email}</p>
      <dl>
        {Object.entries({
          employeeId: u.employee_id,
          mobile: u.mobile,
          accountStatus: l("account_" + u.account_status),
          requestedRole: l(u.requested_role || ""),
        }).map(([key, text]) => (
          <div key={key}>
            <dt>{l(key)}</dt>
            <dd>{text || "—"}</dd>
          </div>
        ))}
      </dl>
      <p>
        {l(u.role || u.requested_role)} ·{" "}
        {locationName(
          areas.find((a) => a.id === u.j),
          u.role || u.requested_role,
        )}
      </p>
      {u.rejection_reason && <p>{u.rejection_reason}</p>}
      {pending && <p className="account-notice">{l("verifyOfficer")}</p>}
      <fieldset disabled={busy}>
        {(pending || u.account_status === "approved") && !rejecting && (
          <PlacementFields areas={areas} value={value} change={change} />
        )}
        {rejecting && (
          <label>
            {l("rejectReason")}
            <textarea
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}
        <div className="account-buttons">
          {rejecting ? (
            <>
              <button
                className="outlineBtn"
                onClick={() => setRejecting(false)}
              >
                {l("cancel")}
              </button>
              <button
                className="primary"
                disabled={!reason.trim()}
                onClick={(e) => ask("reject", e.currentTarget)}
              >
                {l("reject")}
              </button>
            </>
          ) : (
            <>
              {(pending || u.account_status === "approved") && (
                <button
                  className="primary"
                  disabled={
                    !value.j ||
                    (!pending && value.role === u.role && value.j === u.j)
                  }
                  onClick={(e) =>
                    ask(pending ? "approve" : "update", e.currentTarget)
                  }
                >
                  {l(
                    pending ? "accountAction_approve" : "accountAction_update",
                  )}
                </button>
              )}
              {pending && (
                <button
                  className="outlineBtn"
                  onClick={() => setRejecting(true)}
                >
                  {l("reject")}
                </button>
              )}
              {u.account_status === "approved" && (
                <button
                  className="outlineBtn"
                  onClick={(e) => ask("deactivate", e.currentTarget)}
                >
                  {l("accountAction_deactivate")}
                </button>
              )}
              {u.account_status === "inactive" && (
                <button
                  className="primary"
                  onClick={(e) => ask("activate", e.currentTarget)}
                >
                  {l("accountAction_activate")}
                </button>
              )}
            </>
          )}
        </div>
      </fieldset>
      <h3>{l("accountHistory")}</h3>
      {events.isError ? (
        <button onClick={() => events.refetch()}>{l("retry")}</button>
      ) : events.isPending ? (
        <LoadingIndicator compact />
      ) : !events.data.length ? (
        l("noActivity")
      ) : (
        events.data.map((item) => (
          <article key={item.version}>
            <b>
              {l(
                (["registration", "createOfficer"].includes(item.action)
                  ? "accountAction_"
                  : "event_") + item.action,
              )}{" "}
              · {item.actor || u.name}
            </b>
            <small>
              {date(item.created)} · {l(item.role)} ·{" "}
              {locationName(item, item.role)}
            </small>
            {item.reason}
          </article>
        ))
      )}
      <ConfirmationDialog request={request} close={() => confirm(null)} />
    </>
  );
}
