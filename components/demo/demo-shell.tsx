"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";

import { useDemoCompanies } from "@/components/demo/demo-companies-provider";
import { useDemoSettings } from "@/components/demo/demo-settings-provider";
import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";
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

function readSidebarOpen(): boolean {
  if (typeof window === "undefined") return true;
  const v = sessionStorage.getItem(SESSION_STORAGE_KEYS.sidebarCompaniesOpen);
  if (v === "false") return false;
  if (v === "true") return true;
  return true;
}

export function DemoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const scopeLabelId = useId();
  const sidebarId = useId();
  const { companies, loading, error, refetch } = useDemoCompanies();
  const {
    accessibleCompanies,
    toggleCompany,
    lockedSession,
    isScopeLocked,
  } = useDemoSettings();

  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    setSidebarOpen(readSidebarOpen());
  }, []);

  const persistSidebar = useCallback((open: boolean) => {
    setSidebarOpen(open);
    sessionStorage.setItem(
      SESSION_STORAGE_KEYS.sidebarCompaniesOpen,
      open ? "true" : "false",
    );
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && sidebarOpen) {
        persistSidebar(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen, persistSidebar]);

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
          <button
            type="button"
            className="demo-shell__sidebarToggle"
            aria-expanded={sidebarOpen}
            aria-controls={sidebarId}
            onClick={() => persistSidebar(!sidebarOpen)}
          >
            <span className="demo-shell__sidebarToggleLabel">
              Accessible companies
            </span>
            <span className="demo-shell__sidebarToggleChev" aria-hidden>
              {sidebarOpen ? "⟩" : "⟨"}
            </span>
          </button>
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
      <div className="demo-shell__body">
        <main className="demo-shell__main">{children}</main>
        <aside
          id={sidebarId}
          className={`demo-shell__sidebar${sidebarOpen ? " demo-shell__sidebar--open" : ""}`}
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen ? true : undefined}
        >
          <div className="demo-shell__sidebarInner">
            <div className="demo-shell__sidebarHead">
              <span id={scopeLabelId} className="demo-shell__fieldLabel">
                Accessible companies (agents)
              </span>
              <button
                type="button"
                className="demo-shell__sidebarClose"
                aria-label="Close companies panel"
                onClick={() => persistSidebar(false)}
              >
                ×
              </button>
            </div>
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
                No companies yet. Add one per ingest:{" "}
                <strong>company name</strong> + <strong>CSV file</strong> on the
                Ingestion tab.
              </p>
            ) : (
              <div
                className="demo-shell__checkboxRow demo-shell__checkboxRow--stack"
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
            <p className="demo-shell__hint demo-shell__hint--sidebarFoot">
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
                  Uncheck all for <strong>no</strong> access. Selection is fixed
                  when a chat session starts (server-side).
                </>
              )}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
