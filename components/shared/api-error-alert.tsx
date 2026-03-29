import { ApiRequestError } from "@/lib/api/client";

export type ApiErrorAlertProps = {
  error:
    | ApiRequestError
    | Error
    | {
        message: string;
        code?: string;
        status?: number;
        details?: Record<string, unknown>;
      };
};

function normalize(
  error: ApiErrorAlertProps["error"],
): {
  message: string;
  code: string | undefined;
  status: number | undefined;
  details: Record<string, unknown> | undefined;
} {
  if (error instanceof ApiRequestError) {
    return {
      message: error.message,
      code: error.body?.code,
      status: error.status,
      details: error.body?.details,
    };
  }
  const rec = error as Record<string, unknown>;
  if (typeof rec.message === "string") {
    return {
      message: rec.message,
      code: typeof rec.code === "string" ? rec.code : undefined,
      status: typeof rec.status === "number" ? rec.status : undefined,
      details:
        rec.details &&
        typeof rec.details === "object" &&
        rec.details !== null &&
        !Array.isArray(rec.details)
          ? (rec.details as Record<string, unknown>)
          : undefined,
    };
  }
  return {
    message: String(error),
    code: undefined,
    status: undefined,
    details: undefined,
  };
}

/**
 * Renders API error `code` / `message` from §0.2; **422** gets HITL / mapping copy
 * (`plan/frontend_plan.md` §3.4).
 */
export function ApiErrorAlert({ error }: ApiErrorAlertProps) {
  const { message, code, status, details } = normalize(error);
  const is422 = status === 422;

  return (
    <div className="api-error-alert" role="alert">
      <p className="api-error-alert__title">Request failed</p>
      {code ? (
        <p className="api-error-alert__code">
          <code className="demo-shell__code">{code}</code>
        </p>
      ) : null}
      <p className="api-error-alert__message">{message}</p>
      {is422 ? (
        <p className="api-error-alert__hint">
          Invalid payload (e.g. column mapping or review body). Fix the mapping
          or approval and try again.
        </p>
      ) : null}
      {details && Object.keys(details).length > 0 ? (
        <pre className="api-error-alert__details">
          {JSON.stringify(details, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}
