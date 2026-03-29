"use client";

import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { labelForCompanyId } from "@/lib/demo/company-scope";

/**
 * Surfaces `session_company_scope` context for the Observation tab (tree Metadata
 * in `doc/frontend-design.md` §9.3).
 */
export function ObservationScopePanel() {
  const { companies } = useDemoCompanies();
  const { accessibleCompanies, lockedSession, isScopeLocked } = useDemoSettings();

  const scopeLabel =
    accessibleCompanies.length === 0
      ? "none"
      : accessibleCompanies
          .map((id) => labelForCompanyId(id, companies))
          .join(", ");

  return (
    <section className="obs-scope-panel" aria-label="Observation session scope">
      <h2 className="obs-scope-panel__title">Metadata — company scope</h2>
      <p className="obs-scope-panel__text">
        Traces and <code className="demo-shell__code">GET /api/debug/traces/:trace_id</code>{" "}
        include <code className="demo-shell__code">session_company_scope</code>{" "}
        (see <code className="demo-shell__code">trace</code> / debug payload) so
        Observation matches the frozen Agent 2 session.
      </p>
      <dl className="obs-scope-panel__dl">
        <div>
          <dt>Current accessible companies</dt>
          <dd>{scopeLabel}</dd>
        </div>
        <div>
          <dt>Chat session lock</dt>
          <dd>
            {isScopeLocked ? (
              <>
                <span className="obs-scope-panel__yes">yes</span> —{" "}
                <code className="demo-shell__code">{lockedSession?.sessionId}</code>{" "}
                (frozen:{" "}
                {lockedSession?.companies.length
                  ? lockedSession.companies
                      .map((id) => labelForCompanyId(id, companies))
                      .join(", ")
                  : "none"}
                )
              </>
            ) : (
              <span className="obs-scope-panel__no">no active lock</span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}
