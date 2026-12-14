"use client";
import { LoadingIndicator } from "./components/loading-indicator";
import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Sparkles,
  MapPin,
  Clock,
  CalendarDays,
  UserRound,
  ArrowDown,
  Check,
  X,
  LoaderCircle,
} from "lucide-react";
import { toast } from "react-toastify";
import { ConfirmationDialog, type Confirmation } from "./components/feedback";
import { Button } from "./components/ui/button";
import {
  api,
  useLabels,
  type Person,
  type Detail,
  type Strings,
  type Summary,
  type Inspection,
  type Finding,
  type Doc,
} from "./lib";
type Props = { summary: Summary; user: Person; id: string };
export default function Workspace(props: Props) {
  const query = useQuery({
    queryKey: ["case", props.id],
    queryFn: () => api<Detail>("applications/" + props.id),
  });
  const { label: l } = useLabels();
  if (!query.data)
    return query.isError ? (
      <button onClick={() => query.refetch()}>{l("retry")}</button>
    ) : (
      <LoadingIndicator />
    );
  return (
    <Case
      {...props}
      a={query.data}
      refresh={async () => {
        await query.refetch();
      }}
    />
  );
}
function Case({
  a,
  user,
  id,
  summary,
  refresh,
}: Props & { a: Detail; refresh: () => Promise<void> }) {
  const { label: l, date, num, locale } = useLabels();
  const hasActions = a.actions.length > 0;
  const stage = summary.stages.indexOf(a.status),
    field = user.role === "field",
    editing = a.actions.includes("draft");
  const initial = location.search.includes("history")
    ? "history"
    : field
      ? "inspection"
      : stage === 0 || stage === 3
        ? "documents"
        : stage === 1
          ? "verification"
          : stage >= 6
            ? "decision"
            : "overview";
  const [aiOpen, setAiOpen] = useState(false);
  const [tab, select] = useState(initial),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [pending, setPending] = useState<Confirmation | null>(null),
    [remarks, note] = useState(""),
    [target, setTarget] = useState(""),
    [assigned, assign] = useState(""),
    [finding, show] = useState<Finding>(),
    [active, pick] = useState(""),
    [fields, edit] = useState<Strings>({}),
    [state, mark] = useState("pending");
  const [invoiceInput, setInvoiceInput] = useState({
    invoice_number: "",
    invoice_dealer: "",
    invoice_issued: "",
    invoice_amount: "",
  });
  const [draft, setDraft] = useState<Inspection>({
    answers: a.inspection?.answers || {},
    report: a.inspection?.report || "",
    visited: a.inspection?.visited || "",
    observations: a.inspection?.observations || "",
    location: a.inspection?.location,
  });
  const local = "draft-" + user.id + id + "-" + a.version;
  function change(p: Partial<Inspection>) {
    const updated = { ...draft, ...p };
    setDraft(updated);
    show(undefined);
    sessionStorage.setItem(local, JSON.stringify(updated));
  }
  const docs = a.documents || [],
    doc = docs.find((d) => d.id === active);
  const blockedChecks = (a.checks || []).filter(
    (check) => check.result !== "PASS",
  );
  const invoiceDoc = docs.find((d) => d.kind === "invoice");
  const assignmentBlock = a.issues?.length
    ? "invoiceConflict"
    : !invoiceDoc
      ? "invoiceAbsent"
      : invoiceDoc.state !== "verified"
        ? "invoicePending"
        : !assigned
          ? "chooseOfficer"
          : null;
  function choose(d: Doc) {
    pick(d.id);
    edit(d.fields || {});
    mark(d.state);
    show(undefined);
  }
  function focusDocumentSection(sectionId: string) {
    requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      section?.focus({ preventScroll: true });
      section?.scrollIntoView({ block: "start" });
    });
  }
  function openDocumentReview(saved: Doc) {
    if (active !== saved.id) choose(saved);
    select("documents");
    focusDocumentSection("document-review");
  }
  function reviewPendingDocuments() {
    const pending = blockedChecks.find((check) =>
      a.config.docs.includes(check.id),
    );
    const saved = docs.find((item) => item.kind === pending?.id);
    if (saved) openDocumentReview(saved);
    else {
      select("documents");
      focusDocumentSection(
        pending ? "document-row-" + pending.id : "document-list",
      );
    }
  }
  const path = "applications/" + id;
  async function perform(work: () => Promise<void>, save = true) {
    setBusy(true);
    toast.dismiss("case-feedback");
    try {
      await work();
      if (save) {
        await refresh();
        toast.success(
          <span>
            {l("saved")} · {id}
          </span>,
          { role: "status" },
        );
        show(undefined);
      }
    } catch (e) {
      toast.error(
        l(
          e instanceof Error &&
            ["offline", "stale", "verificationIncomplete"].includes(e.message)
            ? e.message
            : "error",
        ),
        { autoClose: 6000 },
      );
    } finally {
      setBusy(false);
    }
  }
  function ask(action: string, detail: string | undefined, accept: () => void) {
    setPending({
      title: l(action),
      subject: id + " · " + a.name,
      detail,
      destructive: action === "reject",
      accept,
      trigger:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
    });
  }
  function act(action: string) {
    const missing =
      ["reject", "return", "pre-sanction"].includes(action) && !remarks.trim()
        ? "remarksRequired"
        : action === "return" && !target
          ? "targetRequired"
          : action === "verify-invoice"
            ? assignmentBlock
            : action === "submit" &&
                (!draft.report.trim() ||
                  !draft.visited ||
                  a.config.questions.some((key) => !draft.answers[key]))
              ? "inspectionRequired"
              : null;
    if (missing) {
      toast.error(l(missing), { toastId: "case-feedback" });
      return;
    }
    if (action === "draft") {
      saveAction(action);
      return;
    }
    const detail = [
      action === "return" ? l(target) : "",
      action === "verify-invoice"
        ? a.staff.find((s) => String(s.id) === assigned)?.name
        : "",
      (action === "recommend" || action === "approve") && a.calculation
        ? l("subsidy") + " · ₹" + num(+a.calculation.subsidy)
        : "",
      action === "submit" ? draft.report : "",
      remarks.trim(),
    ]
      .filter(Boolean)
      .join("\n");
    ask(action, detail, () => saveAction(action));
  }
  function saveAction(action: string) {
    perform(async () => {
      await api(
        (["submit-installation", "resubmit"].includes(action) ? "demo/" : "") +
          path +
          "/" +
          action,
        {
          version: a.version,
          confirm: true,
          remarks,
          target,
          assigned: assigned ? Number(assigned) : null,
          ...(action === "receiveInvoice" ? invoiceInput : {}),
          ...(editing ? { ...draft, visited: draft.visited || null } : {}),
        },
      );
      sessionStorage.removeItem(local);
      note("");
      pick("");
      if (action !== "draft")
        select(
          action === "confirm-verification"
            ? "verification"
            : action === "recommend"
              ? "decision"
              : action === "submit-installation"
                ? "documents"
                : action === "start"
                  ? "inspection"
                  : "overview",
        );
    });
  }
  const feature =
    !field && user.role === "taluka" && tab === "documents" && doc
      ? doc.kind === "invoice"
        ? "invoice-analysis"
        : "document-analysis"
      : editing
        ? "inspection-report"
        : stage === 1
          ? "pre-sanction-summary"
          : stage >= 3
            ? "final-summary"
            : "eligibility-explanation";
  const needsAnswer = editing && Object.keys(draft.answers).length === 0;
  function assist() {
    perform(async () => {
      show(
        await api<Finding>(
          path + "/ai/" + feature + (doc ? "?doc=" + doc.id : ""),
          {
            language: locale,
            version: a.version,
            answers: draft.answers,
            observations: draft.observations,
          },
        ),
      );
    }, false);
  }
  const showData = (obj: object | undefined, keys: string[]) => (
    <dl>
      {keys.map((k) => {
        const v = (obj as Strings)?.[k];
        return v != null ? (
          <div key={k}>
            <dt>{l(k)}</dt>
            <dd>
              {["created", "deadline", "issued", "visited"].includes(k)
                ? date(v)
                : [
                      "cost",
                      "amount",
                      "recommended",
                      "cap",
                      "base",
                      "subsidy",
                    ].includes(k)
                  ? "₹" + num(+v)
                  : typeof v === "number"
                    ? num(v)
                    : l(String(v))}
            </dd>
          </div>
        ) : null;
      })}
    </dl>
  );
  const link = (d: { id: string }) => "/api/v1/documents/" + d.id + "/preview";
  const upload = (kind: string) => (
    <Upload
      kind={kind}
      stored={docs.find((d) => d.kind === kind)}
      disabled={busy || uploading}
      setUploading={setUploading}
      url={
        path +
        (kind === "photo" ? "/inspection/photos" : "/documents") +
        "?kind=" +
        kind +
        "&version=" +
        a.version
      }
      done={async () => {
        pick("");
        show(undefined);
        if (editing)
          sessionStorage.setItem(
            "draft-" + user.id + id + "-" + (a.version + 1),
            JSON.stringify(draft),
          );
        await refresh();
      }}
    />
  );
  const checklist = (
    <>
      {a.checks && (
        <>
          <h3>{l("checks")}</h3>
          {a.checks.map((r) => (
            <div className="line border-b border-gray-100 py-2" key={r.id}>
              <span>
                {l(r.id)} <small>{l(r.explanation)}</small>
                <small>
                  {Array.isArray(r.evidence)
                    ? r.evidence.join(" ≤ ")
                    : l(String(r.evidence ?? "unknown"))}
                </small>
              </span>
              <b className={r.result !== "PASS" ? "warn" : ""}>{l(r.result)}</b>
            </div>
          ))}
          <a href={a.config.source} target="_blank">
            {l("source")} · {a.rule} ↗
          </a>
        </>
      )}
    </>
  );
  const inspection = (
    <>
      <h3>
        {l("inspection")} · {num(Object.keys(draft.answers).length)} /{" "}
        {num(a.config.questions.length)}
      </h3>
      {editing && sessionStorage.getItem(local) && (
        <button
          onClick={() => setDraft(JSON.parse(sessionStorage.getItem(local)!))}
        >
          {l("restore")}
        </button>
      )}
      {a.config.questions.map((q) => (
        <div className="question" key={q}>
          <b>{l(q)}</b>
          {editing ? (
            <div className="flex flex-wrap gap-2">
              {["yes", "no", "unknown"].map((v) => (
                <button
                  key={v}
                  aria-pressed={draft.answers[q] === v}
                  onClick={() =>
                    change({ answers: { ...draft.answers, [q]: v } })
                  }
                >
                  {l(v)}
                </button>
              ))}
            </div>
          ) : (
            <span
              className={draft.answers[q] !== a.config.clear[q] ? "warn" : ""}
            >
              {l(draft.answers[q] || "unknown")}
            </span>
          )}
        </div>
      ))}
      {editing ? (
        <>
          <label>
            {l("visited")}
            <input
              type="date"
              value={draft.visited}
              onChange={(e) => change({ visited: e.target.value })}
            />
          </label>
          <label>
            {l("observations")}
            <textarea
              value={draft.observations}
              onChange={(e) => change({ observations: e.target.value })}
            />
          </label>
          <button
            onClick={() =>
              navigator.geolocation?.getCurrentPosition(
                (p) =>
                  change({ location: [p.coords.latitude, p.coords.longitude] }),
                () => toast.error(l("locationFailed")),
              )
            }
          >
            {l("location")} {draft.location && "✓"}
          </button>
          {upload("photo")}
          <label>
            {l("report")}
            <textarea
              rows={6}
              value={draft.report}
              onChange={(e) => change({ report: e.target.value })}
            />
          </label>
        </>
      ) : (
        showData(a.inspection, ["visited", "observations", "report"])
      )}
      {a.photos.map((d, i) => (
        <a key={d.id} href={link(d)} target="_blank">
          {l("photo")} {i + 1} ↗
        </a>
      ))}
    </>
  );
  const overview = (
    <>
      {showData(a, [
        "farmer",
        "scheme",
        "survey",
        "land",
        "area",
        "crop",
        "category",
        "cost",
        "created",
        "deadline",
        "officer",
        "owner",
        "target",
      ])}
      {a.pre && (
        <>
          <h3>{l("PRE_SANCTION_PENDING")}</h3>
          {showData(a.pre, ["issued", "remarks"])}
        </>
      )}
      {a.invoice && (
        <>
          <h3>{l("invoice")}</h3>
          {showData(a.invoice, [
            "number",
            "issued",
            "amount",
            "area",
            "dealer",
          ])}
          {a.issues?.map((k) => (
            <b className="warn" key={k}>
              {l("inconsistent")} · {l(k)}
            </b>
          ))}
        </>
      )}
    </>
  );
  const readonly =
    !a.actions.length ||
    !doc ||
    (doc.kind === "invoice" ? stage !== 3 : stage !== 0);
  return (
    <>
      <div className="line case-toolbar">
        <button onClick={() => history.back()}>← {l("back")}</button>
        <span className="badge">
          {a.progress?.find((step) => step.current)?.labels[locale] ||
            l(a.status)}
        </span>
        {stage !== 8 && stage !== 9 && (!field || editing) && (
          <Dialog.Root open={aiOpen} onOpenChange={setAiOpen}>
            <Dialog.Trigger className="primary ai-trigger">
              <Sparkles size={18} aria-hidden />
              {l("ai")}
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="ai-shade" />
              <Dialog.Content className="ai-drawer">
                <div className="ai-heading">
                  <Dialog.Title>
                    <Sparkles size={22} aria-hidden />
                    {l("ai")}
                  </Dialog.Title>
                  <Dialog.Close aria-label={l("closeAI")}>
                    <X size={21} />
                  </Dialog.Close>
                </div>
                <div className="ai-body">
                  <b>
                    {id} · {a.name}
                  </b>
                  <small>
                    {l(a.status)}
                    {doc && tab === "documents" && " · " + l(doc.kind)}
                  </small>
                  <Dialog.Description>{l("notice")}</Dialog.Description>
                  {needsAnswer && <p id="report-help">{l("reportHelp")}</p>}
                  <Button
                    variant="default"
                    aria-describedby={needsAnswer ? "report-help" : undefined}
                    disabled={busy || needsAnswer}
                    onClick={assist}
                  >
                    {busy && (
                      <LoaderCircle
                        className="animate-spin"
                        size={18}
                        aria-hidden
                      />
                    )}
                    {l(busy ? "loading" : feature)}
                  </Button>
                  {finding && (
                    <>
                      <p className="ai-answer" aria-live="polite">
                        {finding.text}
                      </p>
                      {finding.facts.map((f) => (
                        <p key={f.key}>
                          {f.key} · {f.value}
                          <small>{f.evidence}</small>
                        </p>
                      ))}
                      {(["missing", "warnings", "conflicts"] as const).map(
                        (k) =>
                          finding[k].length > 0 && (
                            <p className="warn" key={k}>
                              {l(k)} · {finding[k].join(", ")}
                            </p>
                          ),
                      )}
                      {a.actions.length > 0 && (
                        <Button
                          onClick={() => {
                            if (feature.endsWith("analysis"))
                              edit(
                                Object.fromEntries(
                                  finding.facts.map((f) => [f.key, f.value]),
                                ),
                              );
                            else if (editing) change({ report: finding.text });
                            else note(finding.text);
                            setAiOpen(false);
                          }}
                        >
                          {l("use")}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        )}
      </div>
      <div className="case-heading">
        <div>
          <h1>{a.name}</h1>
          <div className="case-location">
            <b>{id}</b>
            <MapPin size={15} aria-hidden />
            {[a.village, a.taluka, a.district].filter(Boolean).join(", ")}
          </div>
        </div>
        {a.actions.length > 0 && (
          <a className="jump-actions" href="#case-actions">
            {l("reviewActions")} <ArrowDown size={16} />
          </a>
        )}
      </div>
      <div className="case-facts">
        <span>
          <Clock size={16} />
          {num(a.days)} {l("waiting")}
        </span>
        {a.reason && a.reason !== "waiting" && (
          <span className="warn">{l(a.reason)}</span>
        )}
        <span>
          <UserRound size={16} />
          {[l(a.owner || a.status), a.officer].filter(Boolean).join(" · ")}
        </span>
        <span>
          <CalendarDays size={16} />
          {l("created")} · {date(a.created)}
        </span>
        {a.deadline && (
          <span>
            <CalendarDays size={16} />
            {l("deadline")} · {date(a.deadline)}
          </span>
        )}
      </div>
      <ol className="steps" aria-label={l("progressLabel")}>
        {(
          a.progress ??
          summary.stages.slice(0, 9).map((id, i) => ({
            id,
            current: i === stage,
            complete: stage > i && stage < 9,
            labels: {} as Partial<Record<string, string>>,
          }))
        ).map((step, i) => (
          <li
            key={step.id}
            className={step.complete ? "complete" : undefined}
            aria-current={step.current ? "step" : undefined}
          >
            <span>{step.complete ? <Check size={15} /> : num(i + 1)}</span>
            {step.labels[locale] || l(step.id)}
          </li>
        ))}
      </ol>
      <div
        className={
          hasActions ? "workspace workspace-with-actions" : "workspace"
        }
      >
        <section>
          <nav>
            {(field
              ? ["overview", "inspection", "history"]
              : [
                  "overview",
                  "documents",
                  "verification",
                  "inspection",
                  "decision",
                  "history",
                ]
            ).map((k) => (
              <button
                key={k}
                disabled={busy}
                aria-pressed={tab === k}
                onClick={() => {
                  select(k);
                  show(undefined);
                }}
              >
                {l(k)}
              </button>
            ))}
          </nav>
          {tab === "overview" && overview}
          {tab === "documents" && (
            <>
              <h2
                id="document-list"
                className="document-scroll-target"
                tabIndex={-1}
              >
                {l("documents")}
              </h2>
              {[...a.config.docs, ...(a.invoice ? ["invoice"] : [])].map(
                (k) => {
                  const d = docs.find((x) => x.kind === k);
                  return (
                    <div
                      key={k}
                      className="document document-scroll-target"
                      id={"document-row-" + k}
                      tabIndex={-1}
                    >
                      <div className="document-identity">
                        <strong>{l(k)}</strong>
                        <span className="badge">
                          {l(d?.state || "missing")}
                        </span>
                        {d && (
                          <button
                            type="button"
                            className="outlineBtn"
                            aria-label={l("reviewDocument") + " · " + l(k)}
                            aria-pressed={d.id === active}
                            disabled={busy || uploading}
                            onClick={() => openDocumentReview(d)}
                          >
                            {l("reviewDocument")}
                          </button>
                        )}
                      </div>
                      {stage === 0 && a.actions.length > 0 && upload(k)}
                    </div>
                  );
                },
              )}
              {doc && (
                <div
                  className="document-review document-scroll-target"
                  id="document-review"
                  tabIndex={-1}
                >
                  <div className="line">
                    <h3>
                      {l("reviewDocument")} · {l(doc.kind)}
                    </h3>
                    <a
                      id="review-preview"
                      href={link(doc)}
                      target="_blank"
                      rel="noopener"
                    >
                      {l("openOriginalDocument")} ↗
                    </a>
                  </div>
                  <fieldset disabled={readonly || busy || uploading}>
                    {!readonly && <p>{l("documentReviewHelp")}</p>}
                    {Object.entries(fields).map(([k, v]) => (
                      <label key={k}>
                        {l("fields")} · {k}
                        <input
                          value={v}
                          onChange={(e) =>
                            edit({ ...fields, [k]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                    <div className="document-review-controls">
                      <label>
                        {l("documentReviewStatus")}
                        <select
                          value={state}
                          onChange={(e) => mark(e.target.value)}
                        >
                          {[
                            "pending",
                            "verified",
                            "missing",
                            "inconsistent",
                            "clarify",
                          ].map((k) => (
                            <option key={k} value={k}>
                              {l(k)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {!readonly && (
                        <Button
                          onClick={() =>
                            ask("verify", l(doc.kind) + " · " + l(state), () =>
                              perform(async () => {
                                await api(
                                  "documents/" + doc.id + "/verification",
                                  {
                                    version: a.version,
                                    confirm: true,
                                    state,
                                    fields,
                                  },
                                  "PATCH",
                                );
                                pick("");
                                focusDocumentSection(
                                  "document-row-" + doc.kind,
                                );
                              }),
                            )
                          }
                        >
                          {l("verify")}
                        </Button>
                      )}
                    </div>
                  </fieldset>
                  <iframe
                    title={l("preview") + " · " + l(doc.kind)}
                    src={link(doc)}
                    className="w-full h-96"
                  />
                  {showData(
                    doc.kind === "invoice" ? a.invoice : a,
                    doc.kind === "invoice"
                      ? ["number", "issued", "amount", "area", "dealer"]
                      : ["name", "village", "land", "survey"],
                  )}
                </div>
              )}
            </>
          )}
          {tab === "verification" && (
            <>
              {overview}
              {checklist}
            </>
          )}
          {tab === "inspection" && inspection}
          {tab === "decision" && (
            <>
              {overview}
              {checklist}
              {a.inspection && inspection}
              {a.calculation && (
                <>
                  <h3>{l("subsidy")}</h3>
                  <p className="warn">{l("example")}</p>
                  {showData(a.calculation, ["base", "cap", "rate", "subsidy"])}
                  {showData(a, ["recommended"])}
                </>
              )}
              {a.history
                .filter((h) => h.remarks)
                .map((h) => (
                  <p key={h.id}>
                    {h.actor_name} · {h.remarks}
                  </p>
                ))}
            </>
          )}
          {tab === "history" &&
            a.history.map((h) => (
              <article key={h.id}>
                <b>
                  {l(h.action)} · {h.actor_name}
                </b>
                <small>
                  {date(h.created)} ·{" "}
                  {h.previous !== h.status && (
                    <>{l(h.previous || "received")} → </>
                  )}
                  {l(h.status)}
                </small>
                {h.remarks && l(h.remarks)}
              </article>
            ))}
        </section>
        {hasActions && (
          <div>
            <section className="actions" id="case-actions" tabIndex={-1}>
              <strong className="next-label">{l("nextAction")}</strong>
              <h3>{l(a.status)}</h3>
              {stage === 3 &&
                a.issues?.map((k) => (
                  <p className="warn" key={k}>
                    {l("inconsistent")} · {l(k)}
                  </p>
                ))}
              {stage >= 6 && stage <= 7 && (
                <p className="warn">
                  {l("example")}{" "}
                  {a.calculation && "₹" + num(+a.calculation.subsidy)}
                </p>
              )}
              {stage === 6 &&
                a.config.questions.some(
                  (k) => draft.answers[k] !== a.config.clear[k],
                ) && <p className="warn">{l("followup")}</p>}
              {stage === 0 && <small>{l("manual")}</small>}
              {stage >= 1 && stage <= 3 && <small>{l("prior")}</small>}
              {stage === 3 && (
                <label>
                  {l("officer")}
                  <select
                    value={assigned}
                    onChange={(e) => assign(e.target.value)}
                  >
                    <option value="">—</option>
                    {a.staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {stage !== 4 && (
                <label>
                  {l("remarks")}
                  <textarea
                    value={remarks}
                    onChange={(e) => note(e.target.value)}
                  />
                </label>
              )}
              {a.actions.includes("return") && (
                <label>
                  {l("target")}
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">—</option>
                    {a.targets.map((k) => (
                      <option key={k} value={k}>
                        {l(k)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {stage === 3 && assignmentBlock && (
                <div aria-live="polite">
                  <p className="warn p-2 rounded" id="assignment-help">
                    {l(assignmentBlock)}
                  </p>
                  {assignmentBlock === "invoicePending" && invoiceDoc && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => openDocumentReview(invoiceDoc)}
                    >
                      {l("openInvoice")}
                    </Button>
                  )}
                </div>
              )}
              {a.actions.includes("receiveInvoice") && (
                <>
                  {(
                    Object.keys(invoiceInput) as (keyof typeof invoiceInput)[]
                  ).map((key) => (
                    <label key={key}>
                      {l(key)}
                      <input
                        type={
                          key === "invoice_issued"
                            ? "date"
                            : key === "invoice_amount"
                              ? "number"
                              : "text"
                        }
                        min={key === "invoice_amount" ? 0.01 : undefined}
                        step={key === "invoice_amount" ? "0.01" : undefined}
                        value={invoiceInput[key]}
                        onChange={(event) =>
                          setInvoiceInput({
                            ...invoiceInput,
                            [key]: event.target.value,
                          })
                        }
                      />
                    </label>
                  ))}
                  {upload("invoice")}
                </>
              )}
              {a.actions.includes("verify-invoice") &&
                a.officer_intake &&
                upload("invoice")}
              {a.actions.includes("confirm-verification") &&
                blockedChecks.length > 0 && (
                  <div className="verification-block" id="verification-help">
                    <p>{l("verificationIncomplete")}</p>
                    <ul>
                      {blockedChecks.map((check) => {
                        const saved = docs.find(
                          (item) => item.kind === check.id,
                        );
                        return (
                          <li key={check.id}>
                            {saved ? (
                              <button
                                type="button"
                                className="verification-document-link"
                                disabled={busy || uploading}
                                onClick={() => openDocumentReview(saved)}
                              >
                                {l(check.id)} · {l(saved.state)} →
                              </button>
                            ) : (
                              <>
                                {l(check.id)} ·{" "}
                                {l(
                                  a.config.docs.includes(check.id)
                                    ? "missing"
                                    : "unknown",
                                )}
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <button
                      type="button"
                      disabled={busy || uploading}
                      onClick={reviewPendingDocuments}
                    >
                      {l("reviewDocuments")}
                    </button>
                  </div>
                )}
              {a.actions.map((k, i) => (
                <Button
                  key={k}
                  disabled={
                    busy ||
                    uploading ||
                    (k === "confirm-verification" &&
                      blockedChecks.length > 0) ||
                    (k === "verify-invoice" && !!assignmentBlock) ||
                    (k === "receiveInvoice" &&
                      (!invoiceDoc ||
                        Object.values(invoiceInput).some(
                          (value) => !value.trim(),
                        ))) ||
                    (k === "recordCorrection" && !remarks.trim())
                  }
                  aria-describedby={
                    k === "verify-invoice" && assignmentBlock
                      ? "assignment-help"
                      : k === "confirm-verification" && blockedChecks.length
                        ? "verification-help"
                        : undefined
                  }
                  variant={i && k !== "submit" ? "outline" : "default"}
                  onClick={() => act(k)}
                >
                  {l(k)}
                </Button>
              ))}
            </section>
          </div>
        )}
      </div>
      <ConfirmationDialog request={pending} close={() => setPending(null)} />
    </>
  );
}
function Upload({
  kind,
  url,
  done,
  stored,
  disabled,
  setUploading,
}: {
  kind: string;
  url: string;
  done: () => Promise<void>;
  stored?: Doc;
  disabled: boolean;
  setUploading: (value: boolean) => void;
}) {
  const { label: l } = useLabels();
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [file, setFile] = useState<File>();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function send() {
    if (!file || disabled || sending) return;
    const data = new FormData();
    data.append("file", file);
    setSending(true);
    setUploading(true);
    setFailed(false);
    try {
      await api(url, data);
      if (input.current) input.current.value = "";
      setFile(undefined);
      await done();
      toast.success(l("uploaded") + " · " + l(kind), { role: "status" });
    } catch (error) {
      setFailed(true);
      toast.error(
        l(
          error instanceof Error && error.message === "stale"
            ? "stale"
            : "uploadFailed",
        ),
      );
    } finally {
      setSending(false);
      setUploading(false);
    }
  }
  function clear() {
    if (input.current) input.current.value = "";
    setFile(undefined);
    setFailed(false);
  }
  return (
    <div className="upload">
      <input
        id={inputId}
        ref={input}
        type="file"
        aria-label={l(kind)}
        hidden
        disabled={disabled}
        accept={
          "image/png,image/jpeg" + (kind === "photo" ? "" : ",application/pdf")
        }
        onChange={(event) => {
          setFile(event.target.files?.[0]);
          setFailed(false);
        }}
      />
      {stored && (
        <small title={stored.filename ?? undefined}>
          {l("uploaded")}
          {stored.filename && " · " + stored.filename}
        </small>
      )}
      {file && (
        <small role="status">
          {l("selectedFile")} · {file.name}
        </small>
      )}
      <div className="upload-actions">
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          {l(stored ? "replaceFile" : "chooseDocument")}
        </button>
        {file && (
          <>
            <button
              type="button"
              className="primary"
              disabled={disabled}
              onClick={send}
            >
              {l(sending ? "uploading" : failed ? "retry" : "upload")}
            </button>
            <button type="button" disabled={disabled} onClick={clear}>
              {l("cancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
