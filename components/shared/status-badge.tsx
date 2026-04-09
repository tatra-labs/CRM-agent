import type { IngestJobStatus } from "@/lib/types/api";

/** Ingest job lifecycle status (`doc/backend-design.md` §4.3). */
export type IngestStatusValue = IngestJobStatus["status"];

const INGEST_LABEL: Record<IngestStatusValue, string> = {
  queued: "Queued",
  processing: "Processing",
  awaiting_review: "Awaiting review",
  complete: "Complete",
  failed: "Failed",
};

export type StatusBadgeProps = {
  status: IngestStatusValue;
  /** Optional override for the visible label. */
  label?: string;
};

/**
 * Ingest job status chip — **amber** for `awaiting_review` (`plan/frontend_plan.md` §3.3).
 */
export function StatusBadge({ status, label }: StatusBadgeProps) {
  return (
    <span
      className={`status-badge status-badge--${status}`}
      title={INGEST_LABEL[status]}
    >
      {label ?? INGEST_LABEL[status]}
    </span>
  );
}
