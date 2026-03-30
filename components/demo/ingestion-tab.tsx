"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useToast } from "@/components/demo/toast-provider";
import {
  ApiErrorAlert,
  EmptyState,
  JsonCollapse,
  SkeletonText,
  StatusBadge,
} from "@/components/shared";
import {
  fetchIngestList,
  fetchIngestStatus,
  patchIngestReview,
  postIngestMultipart,
} from "@/lib/api/ingest";
import { rememberIngestJobId, readFallbackIngestJobIds } from "@/lib/demo/ingest-fallback";
import { ingestReviewBodySchema, type IngestReviewBody } from "@/lib/types/api";
import { ApiRequestError } from "@/lib/api/client";
import type { IngestJobStatus, IngestJobSummary } from "@/lib/types/api";

const POLL_MS = 3000;

const BADGE_STATUSES = [
  "queued",
  "processing",
  "awaiting_review",
  "complete",
  "failed",
] as const satisfies readonly IngestJobStatus["status"][];

function isBadgeStatus(s: string): s is IngestJobStatus["status"] {
  return (BADGE_STATUSES as readonly string[]).includes(s);
}

function isTerminal(status: string): boolean {
  return status === "complete" || status === "failed";
}

function ListJobStatus({ status }: { status: string }) {
  if (status === "unknown") {
    return <span className="ingestion-tab__muted">unknown</span>;
  }
  if (isBadgeStatus(status)) {
    return <StatusBadge status={status} />;
  }
  return <span>{status}</span>;
}

function IngestStepper({ status }: { status: IngestJobStatus | null }) {
  if (!status) return null;
  const s = status.status;
  const stage = status.stage ?? null;

  const pastQueued = s !== "queued";
  const inProcessing = s === "processing";
  /** True once the job has left the processing phase (review, complete, or failed). */
  const processingDone =
    s === "awaiting_review" || s === "complete" || s === "failed";
  const inReview = s === "awaiting_review";
  const terminal = isTerminal(s);
  const failed = s === "failed";

  return (
    <div className="ingestion-tab__stepper" aria-label="Ingest progress">
      <div
        className={`ingestion-tab__step ${pastQueued ? "ingestion-tab__step--done" : s === "queued" ? "ingestion-tab__step--active" : ""}`}
      >
        <span className="ingestion-tab__stepDot">1</span>
        <span className="ingestion-tab__stepLabel">Queued</span>
      </div>
      <div className="ingestion-tab__stepLine" data-done={pastQueued} />
      <div
        className={`ingestion-tab__step ${inProcessing ? "ingestion-tab__step--active" : processingDone ? "ingestion-tab__step--done" : ""}`}
      >
        <span className="ingestion-tab__stepDot">2</span>
        <span className="ingestion-tab__stepLabel">
          Processing
          {inProcessing && stage ? (
            <span className="ingestion-tab__stage"> ({stage})</span>
          ) : null}
        </span>
      </div>
      <div
        className="ingestion-tab__stepLine"
        data-done={processingDone}
      />
      <div
        className={`ingestion-tab__step ${inReview ? "ingestion-tab__step--active" : terminal && !failed ? "ingestion-tab__step--done" : ""}`}
      >
        <span className="ingestion-tab__stepDot">3</span>
        <span className="ingestion-tab__stepLabel">Awaiting review</span>
      </div>
      <div className="ingestion-tab__stepLine" data-done={terminal} />
      <div
        className={`ingestion-tab__step ${terminal ? (failed ? "ingestion-tab__step--fail" : "ingestion-tab__step--done") : ""}`}
      >
        <span className="ingestion-tab__stepDot">4</span>
        <span className="ingestion-tab__stepLabel">
          {failed ? "Failed" : terminal ? "Complete" : "Done"}
        </span>
      </div>
    </div>
  );
}

function toastIngestApiError(err: unknown, showToast: ReturnType<typeof useToast>["showToast"]) {
  if (err instanceof ApiRequestError && err.status === 422) {
    showToast(
      `Mapping / validation failed (422): ${err.message}`,
      "error",
    );
    return;
  }
  const msg =
    err instanceof ApiRequestError ? err.message : String(err);
  showToast(msg, "error");
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function IngestionTab() {
  const { showToast } = useToast();
  const ingestPrevStatusRef = useRef<string | null>(null);
  const reviewPrefillJobRef = useRef<string | null>(null);
  const [jobs, setJobs] = useState<IngestJobSummary[]>([]);
  const [listFromFallback, setListFromFallback] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<unknown>(null);

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<IngestJobStatus | null>(null);
  const [statusError, setStatusError] = useState<unknown>(null);

  const [companyName, setCompanyName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const [reviewJson, setReviewJson] = useState(
    '{"mapping":{"preset":"company_a"}}',
  );
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<unknown>(null);

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    setListFromFallback(false);
    try {
      const res = await fetchIngestList();
      setJobs(res.data);
    } catch (e) {
      setListError(e);
      const fallbackIds = readFallbackIngestJobIds();
      setJobs(
        fallbackIds.map((job_id) => ({
          job_id,
          status: "unknown",
          filename: "local fallback",
        })),
      );
      setListFromFallback(true);
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    setReviewError(null);
  }, [selectedJobId]);

  useEffect(() => {
    ingestPrevStatusRef.current = null;
  }, [selectedJobId]);

  useEffect(() => {
    if (!selectedJobId) {
      setJobStatus(null);
      setStatusError(null);
      return;
    }

    let cancelled = false;
    const pollRef = { id: null as ReturnType<typeof setInterval> | null };

    const tick = async () => {
      try {
        const st = await fetchIngestStatus(selectedJobId);
        if (cancelled) return;
        const prev = ingestPrevStatusRef.current;
        ingestPrevStatusRef.current = st.status;
        if (
          prev !== null &&
          !isTerminal(prev) &&
          isTerminal(st.status)
        ) {
          if (st.status === "complete") {
            showToast("Ingest complete.", "success");
          } else if (st.status === "failed") {
            showToast("Ingest failed.", "error");
          }
        }
        setJobStatus(st);
        setStatusError(null);
        if (isTerminal(st.status)) {
          if (pollRef.id) {
            clearInterval(pollRef.id);
            pollRef.id = null;
          }
          void loadList();
        }
      } catch (e) {
        if (!cancelled) {
          setStatusError(e);
          setJobStatus(null);
        }
      }
    };

    void tick();
    pollRef.id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      if (pollRef.id) clearInterval(pollRef.id);
    };
  }, [selectedJobId, loadList, showToast]);

  const onUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !companyName.trim()) {
      showToast("Choose a CSV file and company name.", "error");
      return;
    }
    setUploading(true);
    try {
      const res = await postIngestMultipart(file, companyName.trim());
      rememberIngestJobId(res.job_id);
      const modeHint =
        res.delivery_mode === "inline"
          ? res.final_status ?? res.status
          : "queued (async)";
      showToast(
        res.message ??
          `Job ${res.job_id.slice(0, 8)}… ${modeHint}`,
        res.deduplicated
          ? "info"
          : res.final_status === "complete"
            ? "success"
            : res.final_status === "failed"
              ? "error"
              : "info",
      );
      setFile(null);
      setCompanyName("");
      setSelectedJobId(res.job_id);
      await loadList();
    } catch (err) {
      toastIngestApiError(err, showToast);
    } finally {
      setUploading(false);
    }
  };

  const onSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJobId || !jobStatus) return;
    let body: IngestReviewBody;
    try {
      const parsed = ingestReviewBodySchema.safeParse(JSON.parse(reviewJson));
      if (!parsed.success) {
        showToast("Review JSON must match the mapping contract.", "error");
        return;
      }
      body = parsed.data;
    } catch {
      showToast("Review body must be valid JSON.", "error");
      return;
    }
    setReviewBusy(true);
    setReviewError(null);
    try {
      await patchIngestReview(selectedJobId, body);
      showToast("Review submitted.", "info");
      const st = await fetchIngestStatus(selectedJobId);
      setJobStatus(st);
      void loadList();
    } catch (err) {
      setReviewError(err);
      toastIngestApiError(err, showToast);
    } finally {
      setReviewBusy(false);
    }
  };

  const reviewDisabled =
    reviewBusy ||
    !jobStatus ||
    jobStatus.status !== "awaiting_review";

  const errors = jobStatus?.errors ?? [];
  const warnings = jobStatus?.warnings ?? [];
  const fieldStatus = jobStatus?.field_status;
  const tableMeta = useMemo(() => {
    const tm = jobStatus?.table_metadata;
    return tm && typeof tm === "object" ? tm : {};
  }, [jobStatus?.table_metadata]);

  const reviewReasons = useMemo(
    () => asStringArray(asRecord(tableMeta)?.review_reasons),
    [tableMeta],
  );
  const reviewConflicts = useMemo(() => {
    const raw = asRecord(tableMeta)?.conflicts;
    return Array.isArray(raw) ? raw : [];
  }, [tableMeta]);
  const proposedMapping = useMemo(() => {
    const raw = asRecord(tableMeta)?.proposed_mapping;
    return asRecord(raw);
  }, [tableMeta]);

  useEffect(() => {
    if (!selectedJobId || !jobStatus) return;
    if (jobStatus.status !== "awaiting_review") return;
    if (!proposedMapping) return;
    if (reviewPrefillJobRef.current === selectedJobId) return;
    setReviewJson(JSON.stringify({ mapping: proposedMapping }, null, 2));
    reviewPrefillJobRef.current = selectedJobId;
  }, [selectedJobId, jobStatus, proposedMapping]);

  const selectedSummary = useMemo(
    () => jobs.find((j) => j.job_id === selectedJobId),
    [jobs, selectedJobId],
  );

  return (
    <div className="ingestion-tab">
      <header className="ingestion-tab__header">
        <h1 className="ingestion-tab__title">Ingestion</h1>
        <p className="ingestion-tab__lead">
          Upload CSVs, track jobs, and complete HITL mapping review when the
          worker pauses at{" "}
          <code className="demo-shell__code">awaiting_review</code>. In this
          dev build the worker usually runs right after upload; in production
          jobs are picked up on a schedule unless configured otherwise.{" "}
          <strong>Accessible companies</strong> (sidebar) only affects agent
          chat scope — it does not block ingestion; use the company name field
          above for the logical company row.
        </p>
      </header>

      <section className="ingestion-tab__section" aria-labelledby="ing-upload-h">
        <h2 id="ing-upload-h" className="ingestion-tab__h2">
          Upload
        </h2>
        <form className="ingestion-tab__upload" onSubmit={onUpload}>
          <label className="demo-shell__field">
            <span className="demo-shell__fieldLabel">Company name</span>
            <input
              className="ingestion-tab__input"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Company A or company_a (matches seeded company-a)"
              required
              autoComplete="off"
            />
          </label>
          <label className="demo-shell__field">
            <span className="demo-shell__fieldLabel">CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="ingestion-tab__file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <button
            type="submit"
            className="ingestion-tab__btn"
            disabled={uploading}
          >
            {uploading ? "Uploading…" : "Start ingest"}
          </button>
        </form>
      </section>

      <section className="ingestion-tab__section" aria-labelledby="ing-list-h">
        <div className="ingestion-tab__sectionHead">
          <h2 id="ing-list-h" className="ingestion-tab__h2">
            Recent jobs
          </h2>
          <button
            type="button"
            className="ingestion-tab__btn ingestion-tab__btn--ghost"
            onClick={() => void loadList()}
            disabled={listLoading}
          >
            Refresh list
          </button>
        </div>
        {listFromFallback ? (
          <p className="ingestion-tab__banner" role="status">
            <code className="demo-shell__code">GET /api/ingest</code> failed —
            showing job ids from local storage (Phase 5.1 fallback).
          </p>
        ) : null}
        {listError && !listFromFallback ? (
          <ApiErrorAlert
            error={
              listError instanceof ApiRequestError
                ? listError
                : listError instanceof Error
                  ? listError
                  : new Error(String(listError))
            }
          />
        ) : null}
        {listLoading ? (
          <SkeletonText lines={3} />
        ) : jobs.length === 0 ? (
          <EmptyState
            title="No ingest jobs"
            description="Upload a CSV or start a job from the API to see it here."
          />
        ) : (
          <div className="ingestion-tab__tableWrap">
            <table className="ingestion-tab__table">
              <thead>
                <tr>
                  <th scope="col">job_id</th>
                  <th scope="col">filename</th>
                  <th scope="col">status</th>
                  <th scope="col">rows_loaded</th>
                  <th scope="col">created</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr
                    key={j.job_id}
                    className={
                      selectedJobId === j.job_id
                        ? "ingestion-tab__tr ingestion-tab__tr--selected"
                        : "ingestion-tab__tr"
                    }
                  >
                    <td>
                      <button
                        type="button"
                        className="ingestion-tab__select"
                        onClick={() => setSelectedJobId(j.job_id)}
                      >
                        <code className="demo-shell__code">
                          {j.job_id.slice(0, 8)}…
                        </code>
                      </button>
                    </td>
                    <td>{j.filename ?? "—"}</td>
                    <td>
                      <ListJobStatus status={j.status} />
                    </td>
                    <td>{j.rows_loaded ?? "—"}</td>
                    <td>{j.created_at ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ingestion-tab__section" aria-labelledby="ing-detail-h">
        <h2 id="ing-detail-h" className="ingestion-tab__h2">
          Job detail
        </h2>
        {!selectedJobId ? (
          <p className="ingestion-tab__muted">Select a job from the list.</p>
        ) : (
          <>
            <p className="ingestion-tab__jobId">
              <code className="demo-shell__code">{selectedJobId}</code>
              {selectedSummary?.filename ? (
                <span className="ingestion-tab__filename">
                  {" "}
                  · {selectedSummary.filename}
                </span>
              ) : null}
            </p>
            {statusError ? (
              <ApiErrorAlert
                error={
                  statusError instanceof ApiRequestError
                    ? statusError
                    : statusError instanceof Error
                      ? statusError
                      : new Error(String(statusError))
                }
              />
            ) : null}
            {jobStatus ? (
              <>
                <div className="ingestion-tab__statusRow">
                  <StatusBadge status={jobStatus.status} />
                  {jobStatus.stage ? (
                    <span className="ingestion-tab__muted">
                      stage:{" "}
                      <code className="demo-shell__code">{jobStatus.stage}</code>
                    </span>
                  ) : null}
                  {jobStatus.rows_total !== undefined ? (
                    <span className="ingestion-tab__muted">
                      rows {jobStatus.rows_processed ?? 0} /{" "}
                      {jobStatus.rows_total}
                    </span>
                  ) : null}
                </div>
                <IngestStepper status={jobStatus} />
                {errors.length > 0 ? (
                  <details className="ingestion-tab__details">
                    <summary>
                      errors ({errors.length})
                    </summary>
                    <JsonCollapse data={errors} label="errors" />
                  </details>
                ) : null}
                {warnings.length > 0 ? (
                  <details className="ingestion-tab__details">
                    <summary>
                      warnings ({warnings.length})
                    </summary>
                    <JsonCollapse data={warnings} label="warnings" />
                  </details>
                ) : null}
                {fieldStatus && Object.keys(fieldStatus).length > 0 ? (
                  <details className="ingestion-tab__details">
                    <summary>field_status</summary>
                    <JsonCollapse data={fieldStatus} label="field_status" />
                  </details>
                ) : null}
                {jobStatus.table_metadata &&
                Object.keys(jobStatus.table_metadata).length > 0 ? (
                  <details className="ingestion-tab__details">
                    <summary>table_metadata</summary>
                    <JsonCollapse
                      data={jobStatus.table_metadata}
                      label="table_metadata"
                    />
                  </details>
                ) : null}

                {jobStatus.status === "awaiting_review" ? (
                  <section className="ingestion-tab__hitlCard" aria-label="HITL context">
                    <h3 className="ingestion-tab__h3">Review context</h3>
                    {reviewReasons.length > 0 ? (
                      <div>
                        <p className="ingestion-tab__muted">Blocking reasons</p>
                        <ul className="ingestion-tab__reasonList">
                          {reviewReasons.map((reason) => (
                            <li key={reason}>
                              <code className="demo-shell__code">{reason}</code>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {reviewConflicts.length > 0 ? (
                      <details className="ingestion-tab__details">
                        <summary>Detected mapping conflicts ({reviewConflicts.length})</summary>
                        <JsonCollapse data={reviewConflicts} label="conflicts" />
                      </details>
                    ) : null}
                    {proposedMapping ? (
                      <div className="ingestion-tab__proposedActions">
                        <button
                          type="button"
                          className="ingestion-tab__btn ingestion-tab__btn--ghost"
                          onClick={() =>
                            setReviewJson(
                              JSON.stringify({ mapping: proposedMapping }, null, 2),
                            )
                          }
                        >
                          Use proposed mapping
                        </button>
                        <details className="ingestion-tab__details">
                          <summary>Preview proposed mapping</summary>
                          <JsonCollapse data={proposedMapping} label="proposed_mapping" />
                        </details>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                <form
                  className="ingestion-tab__review"
                  onSubmit={onSubmitReview}
                >
                  <h3 className="ingestion-tab__h3">HITL review (PATCH)</h3>
                  <p className="ingestion-tab__reviewHint">
                    When status is{" "}
                    <code className="demo-shell__code">awaiting_review</code>,
                    submit{" "}
                    <code className="demo-shell__code">
                      {`{ "mapping": { "preset": "company_a" | "company_b" } }`}
                    </code>{" "}
                    or a{" "}
                    <code className="demo-shell__code">columns</code> map from
                    Tatra field names to CSV headers (see API / plan §7).
                  </p>
                  {reviewError ? (
                    <ApiErrorAlert
                      error={
                        reviewError instanceof ApiRequestError
                          ? reviewError
                          : reviewError instanceof Error
                            ? reviewError
                            : new Error(String(reviewError))
                      }
                    />
                  ) : null}
                  <textarea
                    className="ingestion-tab__textarea"
                    value={reviewJson}
                    onChange={(e) => setReviewJson(e.target.value)}
                    rows={8}
                    spellCheck={false}
                    aria-label="Review request JSON body"
                  />
                  <button
                    type="submit"
                    className="ingestion-tab__btn"
                    disabled={reviewDisabled}
                  >
                    {reviewBusy ? "Submitting…" : "Submit review"}
                  </button>
                  {jobStatus.status === "awaiting_review" ? null : (
                    <p className="ingestion-tab__muted">
                      Submit enabled only while job is awaiting_review.
                    </p>
                  )}
                </form>
              </>
            ) : !statusError ? (
              <p className="ingestion-tab__muted">Loading status…</p>
            ) : (
              <p className="ingestion-tab__muted">
                Fix the error above or pick another job.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
