"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useId, type ReactNode } from "react";

import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useDemoScope } from "@/components/demo/demo-scope-provider";
import { labelForCompanyId } from "@/lib/demo/company-scope";
import type { CompanyId } from "@/lib/types/api";

const TAB_LINKS: { href: string; label: string }[] = [
  { href: "/demo/database", label: "Database" },
  { href: "/demo/ingestion", label: "Ingestion" },
  { href: "/demo/agent-1", label: "Agent 1" },
  { href: "/demo/agent-2", label: "Agent 2" },
  { href: "/demo/architecture", label: "Architecture" },
  { href: "/demo/graph", label: "Graph" },
  { href: "/demo/observation", label: "Observation" },
];

export function DemoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const scopeLabelId = useId();
  const { companies, loading, error, refetch } = useDemoCompanies();
  const {
    accessibleCompanies,
    toggleCompany,
    lockedSession,
    isScopeLocked,
  } = useDemoScope();

  const onToggle = useCallback(
    (id: CompanyId) => {
      toggleCompany(id);
    },
    [toggleCompany],
  );

  return (
    <div className="demo-shell">
      <header className="demo-shell__header">
        <div className="demo-shell__headerRow">
          <div className="demo-shell__brandRow">
            <Link href="/demo/database" className="demo-shell__brand">
              Tatra
            </Link>
            <Link href="/demo/docs" className="demo-shell__docs">
              Docs
            </Link>
          </div>
          <div className="demo-shell__controls">
            <div className="demo-shell__field demo-shell__field--grow">
              <span
                id={scopeLabelId}
                className="demo-shell__fieldLabel"
              >
                Accessible companies (agents)
              </span>
              {loading ? (
                <p className="demo-shell__hint">Loading companies…</p>
              ) : error ? (
                <p className="demo-shell__hint demo-shell__hint--error">
                  {error}{" "}
                  <button
                    type="button"
                    className="demo-shell__linkBtn"
                    onClick={() => void refetch()}
                  >
                    Retry
                  </button>
                </p>
              ) : companies.length === 0 ? (
                <p className="demo-shell__hint">
                  No companies yet. Add one per ingest: <strong>company name</strong>{" "}
                  + <strong>CSV file</strong> on the Ingestion tab. The list grows
                  with each new company.
                </p>
              ) : (
                <div
                  className="demo-shell__checkboxRow"
                  role="group"
                  aria-labelledby={scopeLabelId}
                >
                  {companies.map((c) => (
                    <label key={c.id} className="demo-shell__check">
                      <input
                        type="checkbox"
                        checked={accessibleCompanies.includes(c.id)}
                        disabled={isScopeLocked}
                        onChange={() => onToggle(c.id)}
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              )}
              <p className="demo-shell__hint">
                {isScopeLocked ? (
                  <>
                    Locked for session{" "}
                    <code className="demo-shell__code">
                      {lockedSession?.sessionId.slice(0, 8)}…
                    </code>
                    {" — "}
                    scope:{" "}
                    {lockedSession?.companies.length
                      ? lockedSession.companies
                          .map((id) => labelForCompanyId(id, companies))
                          .join(", ")
                      : "none"}
                    . End session on Agent 2 to change.
                  </>
                ) : (
                  <>
                    Uncheck all for <strong>no</strong> access. Selection is copied
                    when a chat session starts and stored on the session server-side.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
        <nav className="demo-shell__nav" aria-label="Demo tabs">
          {TAB_LINKS.map(({ href, label }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`demo-shell__tab${active ? " demo-shell__tab--active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="demo-shell__main">{children}</main>
    </div>
  );
}
