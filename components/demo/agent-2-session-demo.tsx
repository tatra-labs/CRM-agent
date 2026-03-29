"use client";

import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { labelForCompanyId } from "@/lib/demo/company-scope";

/**
 * Until Phase 7 wires POST /api/chat, this simulates “session started” so the
 * shell freezes accessible companies (`doc/backend-design.md` §2.4).
 */
export function Agent2SessionDemo() {
  const { companies } = useDemoCompanies();
  const {
    accessibleCompanies,
    beginSessionLock,
    endSessionLock,
    lockedSession,
    isScopeLocked,
  } = useDemoSettings();

  return (
    <div className="demo-session-demo">
      <p className="demo-session-demo__lead">
        When the real chat API exists, the first successful{" "}
        <code className="demo-shell__code">POST /api/chat</code> will lock{" "}
        <code className="demo-shell__code">session_company_scope</code> for that{" "}
        <code className="demo-shell__code">session_id</code>. For now, use the
        button below to simulate that lock.
      </p>
      {!isScopeLocked ? (
        <button
          type="button"
          className="demo-session-demo__btn"
          onClick={() =>
            beginSessionLock(crypto.randomUUID(), accessibleCompanies)
          }
        >
          Start session (lock company scope)
        </button>
      ) : (
        <div className="demo-session-demo__locked">
          <p>
            Active session{" "}
            <code className="demo-shell__code">{lockedSession?.sessionId}</code>
          </p>
          <p>
            Frozen scope:{" "}
            <strong>
              {lockedSession?.companies.length
                ? lockedSession.companies
                    .map((id) => labelForCompanyId(id, companies))
                    .join(", ")
                : "none"}
            </strong>
          </p>
          <button
            type="button"
            className="demo-session-demo__btn demo-session-demo__btn--secondary"
            onClick={endSessionLock}
          >
            End session
          </button>
        </div>
      )}
    </div>
  );
}
