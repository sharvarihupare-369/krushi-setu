import { useLabels } from "../lib";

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
