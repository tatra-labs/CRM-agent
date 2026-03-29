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

import { SESSION_STORAGE_KEYS } from "@/lib/api/session-keys";

export type CompanyFilter = "a" | "b" | "all";

const TAB_LINKS: { href: string; label: string }[] = [
  { href: "/demo/database", label: "Database" },
  { href: "/demo/ingestion", label: "Ingestion" },
  { href: "/demo/agent-1", label: "Agent 1" },
  { href: "/demo/agent-2", label: "Agent 2" },
  { href: "/demo/architecture", label: "Architecture" },
  { href: "/demo/graph", label: "Graph" },
  { href: "/demo/observation", label: "Observation" },
];

function readCompanyFilter(): CompanyFilter {
  if (typeof window === "undefined") return "all";
  const raw = sessionStorage.getItem(SESSION_STORAGE_KEYS.companyFilter);
  if (raw === "a" || raw === "b" || raw === "all") return raw;
  return "all";
}

export function DemoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const apiKeyId = useId();
  const tenantId = useId();

  const [apiKeyInput, setApiKeyInput] = useState("");
  const [company, setCompany] = useState<CompanyFilter>("all");

  useEffect(() => {
    setApiKeyInput(sessionStorage.getItem(SESSION_STORAGE_KEYS.apiKey) ?? "");
    setCompany(readCompanyFilter());
  }, []);

  const saveApiKey = useCallback(() => {
    sessionStorage.setItem(SESSION_STORAGE_KEYS.apiKey, apiKeyInput.trim());
  }, [apiKeyInput]);

  const onCompanyChange = useCallback((value: CompanyFilter) => {
    setCompany(value);
    sessionStorage.setItem(SESSION_STORAGE_KEYS.companyFilter, value);
  }, []);

  return (
    <div className="demo-shell">
      <header className="demo-shell__header">
        <div className="demo-shell__headerRow">
          <Link href="/demo/database" className="demo-shell__brand">
            Tatra
          </Link>
          <div className="demo-shell__controls">
            <div className="demo-shell__field">
              <label htmlFor={apiKeyId}>API key</label>
              <input
                id={apiKeyId}
                type="password"
                autoComplete="off"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Bearer token"
              />
            </div>
            <button type="button" className="demo-shell__save" onClick={saveApiKey}>
              Save
            </button>
            <div className="demo-shell__field">
              <label htmlFor={tenantId}>Tenant (accounts filter)</label>
              <select
                id={tenantId}
                value={company}
                onChange={(e) =>
                  onCompanyChange(e.target.value as CompanyFilter)
                }
              >
                <option value="all">All</option>
                <option value="a">Company A</option>
                <option value="b">Company B</option>
              </select>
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
