import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { z } from "zod";
import { Area, PlacementFields } from "./placement";
import { AccountError, api, go, useLabels } from "../lib";
import { Button } from "./ui/button";

type Credentials = {
  employee_id: string;
  mobile: string;
  name: string;
  email: string;
  password: string;
  confirm: string;
};
type Key = keyof Credentials;
const labels = {
  employee_id: "employeeId",
  mobile: "mobile",
  name: "fullName",
  email: "email",
  password: "password",
  confirm: "confirmPassword",
};
const normalizeName = (name: string) => name.trim().replace(/\s+/gu, " ");

function validate(
  key: Key,
  value: string,
  values: Credentials,
  signup: boolean,
) {
  if (!value?.trim()) return key + "Required";
  switch (key) {
    case "employee_id":
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/.test(value.trim()))
        return "employeeInvalid";
      break;
    case "mobile":
      if (!/^[6-9][0-9]{9}$/.test(value.trim())) return "mobileInvalid";
      break;
    case "name": {
      const name = normalizeName(value);
      if (
        Array.from(name).length > 80 ||
        !/^\p{L}[\p{L}\p{M} .’'\-]*$/u.test(name) ||
        (name.match(/\p{L}/gu)?.length ?? 0) < 2
      )
        return "nameInvalid";
      break;
    }
    case "email":
      if (!z.email().max(120).safeParse(value.trim()).success)
        return "emailInvalid";
      break;
    case "password":
      if (signup && Array.from(value).length < 10) return "passwordShort";
      if (signup && new TextEncoder().encode(value).length > 72)
        return "passwordLong";
      if (signup && !/\p{Lu}/u.test(value)) return "passwordUpper";
      if (signup && !/\p{Ll}/u.test(value)) return "passwordLower";
      if (signup && !/\p{Nd}/u.test(value)) return "passwordDigit";
      if (signup && !/[\p{P}\p{S}]/u.test(value)) return "passwordSpecial";
      if (!signup && Array.from(value).length > 150) return "loginLong";
      break;
    case "confirm":
      if (value !== values.password) return "mismatch";
  }
  return true;
}

export default function AuthForm({
  allowSignup,
  language,
  areas,
  onCreated,
}: {
  allowSignup: boolean;
  language?: ReactNode;
  areas: Area[];
  onCreated?: () => void;
}) {
  const { label: l } = useLabels();
  const [signup, setSignup] = useState(!!onCreated);
  const [placement, change] = useState({ role: "field", j: areas[0]?.id ?? 0 });
  const [notice, setNotice] = useState<{ key: string; reason?: string } | null>(
    null,
  );
  const jurisdiction = placement.j || areas[0]?.id || 0;
  const [visible, setVisible] = useState<Partial<Record<Key, boolean>>>({});
  const {
    register,
    handleSubmit,
    reset,
    setError,
    clearErrors,
    formState: { errors, isSubmitting, touchedFields, isSubmitted },
  } = useForm<Credentials>({ mode: "onTouched", shouldUnregister: true });
  const keys: Key[] = signup
    ? ["name", "email", "employee_id", "mobile", "password", "confirm"]
    : ["email", "password"];
  async function submit(data: Credentials) {
    try {
      setNotice(null);
      await api(
        onCreated ? "admin/users" : signup ? "auth/signup" : "auth/login",
        {
          email: data.email.trim(),
          password: data.password,
          ...(signup
            ? {
                name: normalizeName(data.name),
                employee_id: data.employee_id.trim(),
                mobile: data.mobile.trim(),
                requested_role: placement.role,
                jurisdiction,
              }
            : {}),
        },
      );
      if (onCreated) {
        onCreated();
        return;
      }
      if (signup) {
        reset();
        setVisible({});
        setSignup(false);
        setNotice({ key: "requestSent" });
        return;
      }
      go("home");
    } catch (error) {
      if (error instanceof AccountError) {
        setNotice({ key: "login_" + error.message, reason: error.reason });
        return;
      }
      const message = error instanceof Error ? error.message : "";
      const field =
        message === "emailInvalid"
          ? "email"
          : message === "invalid" || message === "passwordHelp"
            ? "password"
            : message === "nameInvalid"
              ? "name"
              : null;
      if (field)
        setError(field, { type: "server", message }, { shouldFocus: true });
      else
        setError("root", {
          message: ["authLimit", "signupConflict"].includes(message)
            ? message
            : "authUnavailable",
        });
    }
  }
  return (
    <form
      noValidate
      onSubmit={handleSubmit(submit)}
      onChange={() => {
        if (errors.root) clearErrors("root");
        if (errors.password?.message === "invalid") clearErrors("password");
      }}
    >
      {language}
      <h2>{l(onCreated ? "createOfficer" : signup ? "signup" : "login")}</h2>
      {notice && (
        <p className="account-notice" role="status">
          {l(notice.key)}
          {notice.reason && (
            <>
              <br />
              {notice.reason}
            </>
          )}
        </p>
      )}
      {signup && <small>{l(onCreated ? "directInfo" : "signupRole")}</small>}
      {keys.map((key) => {
        const secret = key === "password" || key === "confirm";
        const shown = visible[key] ?? false;
        const msg = errors[key]?.message;
        const id = "auth-" + key;
        const toggle =
          key === "confirm"
            ? shown
              ? "hideConfirm"
              : "showConfirm"
            : shown
              ? "hidePassword"
              : "showPassword";
        return (
          <div className="auth-field" key={key}>
            <label htmlFor={id}>{l(labels[key])}</label>
            <div className={secret ? "auth-secret" : undefined}>
              <input
                id={id}
                type={
                  secret && !shown
                    ? "password"
                    : key === "mobile"
                      ? "tel"
                      : key === "email"
                        ? "email"
                        : "text"
                }
                autoComplete={
                  secret
                    ? signup
                      ? "new-password"
                      : "current-password"
                    : key === "name"
                      ? "name"
                      : key === "mobile"
                        ? "tel"
                        : key === "employee_id"
                          ? "off"
                          : "username"
                }
                required
                aria-invalid={!!msg}
                aria-describedby={msg ? id + "-error" : undefined}
                {...register(key, {
                  validate: (value, values) =>
                    validate(key, value, values, signup),
                  deps:
                    key === "password" &&
                    signup &&
                    (touchedFields.confirm || isSubmitted)
                      ? "confirm"
                      : undefined,
                })}
              />
              {secret && (
                <button
                  type="button"
                  aria-label={l(toggle)}
                  title={l(toggle)}
                  aria-controls={id}
                  onClick={() =>
                    setVisible((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                >
                  {shown ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              )}
            </div>
            {msg ? (
              <small id={id + "-error"} role="alert">
                {l(msg)}
              </small>
            ) : null}
          </div>
        );
      })}
      {signup && (
        <PlacementFields
          request={!onCreated}
          value={{ ...placement, j: jurisdiction }}
          change={change}
          areas={areas}
        />
      )}
      {errors.root?.message && <p role="alert">{l(errors.root.message)}</p>}
      <Button
        type="submit"
        disabled={isSubmitting || (signup && !jurisdiction)}
      >
        {l(
          isSubmitting
            ? "loading"
            : onCreated
              ? "createOfficer"
              : signup
                ? "sendRequest"
                : "enter",
        )}
        <ArrowRight size={18} />
      </Button>
      {allowSignup && (
        <button
          type="button"
          className="w-full mt-2"
          disabled={isSubmitting}
          onClick={() => {
            setNotice(null);
            reset();
            setVisible({});
            setSignup(!signup);
          }}
        >
          {l(signup ? "backLogin" : "newAccount")}
        </button>
      )}
    </form>
  );
}
