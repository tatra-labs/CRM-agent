"use client";

import { useState } from "react";

import { ObservationScopePanel } from "@/components/demo/observation-scope-panel";
import { ObservationSessionSidebar } from "@/components/demo/observation-session-sidebar";
import { ObservationTraceBar } from "@/components/demo/observation-trace-bar";
import { ObservationTraceDetail } from "@/components/demo/observation-trace-detail";

type Props = {
  initialAgent?: string;
  initialTraceId?: string;
  initialSessionId?: string;
};

/**
 * Observation tab shell — search state for tree filter (`plan/frontend_plan.md` §10.1).
 */
export function ObservationTab({
  initialAgent,
  initialTraceId,
  initialSessionId,
}: Props) {
  const [searchQuery, setSearchQuery] = useState("");

  return (
    <>
      <header className="obs-tab__header">
        <h1 className="obs-tab__title">Observation</h1>
        <p className="obs-tab__lead">
          Trace tree, filters, and export — aligned with{" "}
          <code className="demo-shell__code">GET /api/debug/traces/:trace_id</code>{" "}
          and embedded <code className="demo-shell__code">trace</code> fallback.
        </p>
      </header>
      <ObservationScopePanel />
      <ObservationTraceBar
        initialAgent={initialAgent}
        initialTraceId={initialTraceId}
        initialSessionId={initialSessionId}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
      />
      <section className="obs-tab__content" aria-label="Observation content">
        <ObservationSessionSidebar />
        <ObservationTraceDetail searchQuery={searchQuery} />
      </section>
    </>
  );
}
