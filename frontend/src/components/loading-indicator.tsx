"use client";
import { useSyncExternalStore } from "react";
import {
  getApiActivity,
  subscribeApiActivity,
  useLabels,
} from "../lib";

export function LoadingIndicator({ compact = false }: { compact?: boolean }) {
  const { label } = useLabels();

  return (
    <div
      className={compact ? "loading-indicator compact" : "loading-indicator"}
      role="status"
      aria-label={label("loading")}
    >
      <span className="loading-indicator-ring" aria-hidden="true" />
    </div>
  );
}

export function ApiLoader() {
  const { label } = useLabels();
  const active = useSyncExternalStore(
    subscribeApiActivity,
    getApiActivity,
    () => 0,
  );
  if (!active) return null;
  return (
    <div
      className="api-loader"
      role="progressbar"
      aria-label={label("loading")}
      aria-valuetext={label("loading")}
    >
      <div className="api-loader-bar" aria-hidden="true" />
      <div className="api-loader-pill">
        <span className="loading-indicator-ring small" aria-hidden="true" />
        <span>{label("loading")}</span>
      </div>
    </div>
  );
}
