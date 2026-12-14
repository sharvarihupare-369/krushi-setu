import { LoadingIndicator } from "./loading-indicator";
import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import { api, go, useLabels, type Person } from "../lib";

type Locale = "en" | "mr";
type Labels = Record<string, Partial<Record<Locale, string>>>;
type Scheme = {
  version: string;
  scheme: string;
  config: {
    source: string;
    days: number;
    maxHa: number;
    exampleCapPerHa: string;
    rates: Record<string, number>;
    docs: string[];
    questions: string[];
    pendingDays?: number;
    dueDays?: number;
    stageLabels?: Labels;
  };
};
type Location = {
  id: number;
  district: string;
  taluka: string;
  intake_enabled: boolean;
  version: number;
};
const documents = ["7-12", "8-A", "identity", "electricity", "caste"];
const questions = ["installed", "working", "matches", "water", "discrepancy"];
const initialScheme: Scheme = {
  version: "",
  scheme: "",
  config: {
    source: "",
    days: 30,
    maxHa: 5,
    exampleCapPerHa: "60000",
    rates: { small: 55, other: 45 },
    docs: documents.slice(0, 4),
    questions,
  },
};
function useSubmit() {
  const { label: l } = useLabels();
  const [busy, setBusy] = useState(false);
  async function submit(
    event: FormEvent<HTMLFormElement>,
    save: (form: FormData) => Promise<unknown>,
  ) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await save(new FormData(event.currentTarget));
      toast.success(l("saved"));
    } catch (error) {
      toast.error(
        l(
          error instanceof Error && error.message === "stale"
            ? "stale"
            : "error",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, submit };
}
function TextField({
  name,
  value,
  type = "text",
  min,
  max,
  step,
}: {
  name: string;
  value?: string | number;
  type?: string;
  min?: number;
  max?: number;
  step?: string;
}) {
  const { label: l } = useLabels();
  return (
    <label>
      {l(name)}
      <input
        name={name}
        defaultValue={value}
        type={type}
        min={min}
        max={max}
        step={step}
        maxLength={100}
        required
      />
    </label>
  );
}
function FormGrid({ children }: { children: ReactNode }) {
  return <div className="filters">{children}</div>;
}

export function Directory() {
  const { label: l } = useLabels();
  const query = useQuery({
    queryKey: ["configuration"],
    queryFn: () =>
      api<{ locations: Location[]; schemes: Scheme[]; stages: string[] }>(
        "admin/configuration",
      ),
  });
  const { busy, submit } = useSubmit();
  const [selected, select] = useState("");
  if (!query.data)
    return query.isError ? (
      <button onClick={() => query.refetch()}>{l("retry")}</button>
    ) : (
      <LoadingIndicator compact />
    );
  const { locations, schemes, stages } = query.data;
  const scheme =
    schemes.find((item) => item.version === selected) || initialScheme;
  return (
    <>
      <section>
        <h1>{l("locationDirectory")}</h1>
        <form
          onSubmit={(event) =>
            submit(event, async (form) => {
              await api("admin/locations", {
                district: form.get("districtName"),
                taluka: form.get("talukaName"),
              });
              await query.refetch();
            })
          }
        >
          <FormGrid>
            <TextField name="districtName" />
            <TextField name="talukaName" />
          </FormGrid>
          <button className="primary" disabled={busy}>
            {l("addLocation")}
          </button>
        </form>
        {locations.map((area) => (
          <div className="line" key={area.id}>
            <span>
              {area.district} · {area.taluka}
            </span>
            <form
              onSubmit={(event) =>
                submit(event, async () => {
                  await api(
                    "admin/locations/" + area.id,
                    { version: area.version, enabled: !area.intake_enabled },
                    "PATCH",
                  );
                  await query.refetch();
                })
              }
            >
              <button disabled={busy}>
                {l(area.intake_enabled ? "pauseIntake" : "resumeIntake")}
              </button>
            </form>
          </div>
        ))}
      </section>
      <section>
        <h2>{l("schemeSettings")}</h2>
        <label>
          {l("baseScheme")}
          <select
            value={scheme?.version || ""}
            onChange={(event) => select(event.target.value)}
          >
            <option value="">{l("blankScheme")}</option>
            {schemes.map((item) => (
              <option value={item.version} key={item.version}>
                {item.scheme} · {item.version}
              </option>
            ))}
          </select>
        </label>
        {scheme && (
          <SchemeForm
            key={scheme.version}
            scheme={scheme}
            stages={stages}
            saved={async (version) => {
              await query.refetch();
              select(version);
            }}
          />
        )}
      </section>
    </>
  );
}

function SchemeForm({
  scheme,
  stages,
  saved,
}: {
  scheme: Scheme;
  stages: string[];
  saved: (version: string) => Promise<void>;
}) {
  const { label: l } = useLabels();
  const { busy, submit } = useSubmit();
  const config = scheme.config;
  return (
    <form
      onSubmit={(event) =>
        submit(event, async (form) => {
          const labels: Labels = {};
          for (const id of stages) {
            for (const locale of ["en", "mr"] as const) {
              const value = String(form.get(id + "-" + locale) || "").trim();
              if (value) (labels[id] ??= {})[locale] = value;
            }
          }
          const version = String(form.get("version"));
          await api("admin/schemes", {
            base: scheme.version || null,
            version,
            scheme: form.get("scheme"),
            source: form.get("ruleSource"),
            days: Number(form.get("installationDays")),
            max_area: form.get("maxArea"),
            cap: form.get("cap"),
            small_rate: Number(form.get("smallRate")),
            other_rate: Number(form.get("otherRate")),
            pending_days: Number(form.get("pendingDays")),
            due_days: Number(form.get("dueDays")),
            docs: form.getAll("documents"),
            questions: form.getAll("questions"),
            labels,
          });
          await saved(version);
        })
      }
    >
      <FormGrid>
        <TextField name="version" />
        <TextField name="scheme" value={scheme.scheme} />
        <TextField name="ruleSource" type="url" value={config.source} />
        <TextField
          name="installationDays"
          type="number"
          min={1}
          max={365}
          value={config.days}
        />
        <TextField
          name="maxArea"
          type="number"
          min={0.001}
          step="0.001"
          value={config.maxHa}
        />
        <TextField
          name="cap"
          type="number"
          min={0.01}
          step="0.01"
          value={config.exampleCapPerHa}
        />
        <TextField
          name="smallRate"
          type="number"
          min={0}
          max={100}
          value={config.rates.small}
        />
        <TextField
          name="otherRate"
          type="number"
          min={0}
          max={100}
          value={config.rates.other}
        />
        <TextField
          name="pendingDays"
          type="number"
          min={1}
          max={365}
          value={config.pendingDays ?? 10}
        />
        <TextField
          name="dueDays"
          type="number"
          min={0}
          max={90}
          value={config.dueDays ?? 5}
        />
      </FormGrid>
      {(
        [
          ["documents", documents, config.docs],
          ["questions", questions, config.questions],
        ] as const
      ).map(([key, options, existing]) => (
        <fieldset key={key}>
          <legend>{l(key)}</legend>
          {options.map((id) => (
            <label className="checkbox-field" key={id}>
              <input
                type="checkbox"
                name={key}
                value={id}
                defaultChecked={existing.includes(id)}
              />
              {l(id)}
            </label>
          ))}
        </fieldset>
      ))}
      <details>
        <summary>{l("stageLabels")}</summary>
        {stages.map((id) => (
          <fieldset key={id}>
            <legend>{l(id)}</legend>
            <FormGrid>
              <label>
                English
                <input
                  name={id + "-en"}
                  defaultValue={config.stageLabels?.[id]?.en}
                  maxLength={100}
                />
              </label>
              <label>
                मराठी
                <input
                  name={id + "-mr"}
                  defaultValue={config.stageLabels?.[id]?.mr}
                  maxLength={100}
                />
              </label>
            </FormGrid>
          </fieldset>
        ))}
      </details>
      <button className="primary" disabled={busy}>
        {l("publishScheme")}
      </button>
    </form>
  );
}

export function IntakeForm() {
  const { label: l } = useLabels();
  const { busy, submit } = useSubmit();
  const { data, isError, refetch } = useQuery({
    queryKey: ["intake-schemes"],
    queryFn: () => api<Scheme[]>("intake/schemes"),
  });
  return (
    <section>
      <h1>{l("newApplication")}</h1>
      {isError ? (
        <button onClick={() => refetch()}>{l("retry")}</button>
      ) : !data ? (
        <LoadingIndicator compact />
      ) : (
        <form
          onSubmit={(event) =>
            submit(event, async (form) => {
              const result = await api<{ id: string }>(
                "applications",
                Object.fromEntries(form),
              );
              go("list", { id: result.id });
            })
          }
        >
          <FormGrid>
            {["name", "village", "crop", "survey"].map((name) => (
              <TextField key={name} name={name} />
            ))}
            <label>
              {l("category")}
              <select name="category">
                <option value="small">{l("small")}</option>
                <option value="other">{l("other")}</option>
              </select>
            </label>
            <label>
              {l("scheme")}
              <select name="rule" required>
                <option value="">{l("selectScheme")}</option>
                {data.map((item) => (
                  <option key={item.version} value={item.version}>
                    {item.scheme} · {item.version}
                  </option>
                ))}
              </select>
            </label>
            <TextField name="land" type="number" min={0.001} step="0.001" />
            <TextField name="area" type="number" min={0.001} step="0.001" />
            <TextField name="cost" type="number" min={0.01} step="0.01" />
          </FormGrid>
          <button className="primary" disabled={busy || !data.length}>
            {l("newApplication")}
          </button>
        </form>
      )}
    </section>
  );
}

export function PreferencesForm({
  user,
  onLanguage,
}: {
  user: Person;
  onLanguage: (locale: Locale) => void;
}) {
  const { label: l, locale } = useLabels();
  const { busy, submit } = useSubmit();
  const queryClient = useQueryClient();
  return (
    <form
      onSubmit={(event) =>
        submit(event, async (form) => {
          const language = form.get("language") === "en" ? "en" : "mr";
          const reminders = form.has("reminders");
          try {
            await api(
              "auth/preferences",
              { version: user.preference_version, language, reminders },
              "PATCH",
            );
          } finally {
            await queryClient.invalidateQueries({ queryKey: ["me"] });
            await queryClient.invalidateQueries({ queryKey: ["summary"] });
          }
          onLanguage(language);
        })
      }
    >
      <label>
        {l("language")}
        <select name="language" defaultValue={user.language || locale}>
          <option value="mr">मराठी</option>
          <option value="en">English</option>
        </select>
      </label>
      <label className="checkbox-field">
        <input
          name="reminders"
          type="checkbox"
          defaultChecked={user.reminders ?? true}
        />
        {l("enableReminders")}
      </label>
      <button className="primary" disabled={busy}>
        {l("savePreferences")}
      </button>
    </form>
  );
}
