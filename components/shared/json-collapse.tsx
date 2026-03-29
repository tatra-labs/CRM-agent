"use client";

import { useId, useState, type ReactNode } from "react";

const MAX_DEPTH = 14;
const STRING_PREVIEW = 400;

function JsonString({ value }: { value: string }) {
  const [full, setFull] = useState(value.length <= STRING_PREVIEW);
  const shown = full ? value : value.slice(0, STRING_PREVIEW);
  return (
    <span className="json-collapse__string">
      &quot;
      {shown}
      {!full ? "…" : null}
      &quot;
      {!full ? (
        <button
          type="button"
          className="json-collapse__more"
          onClick={() => setFull(true)}
        >
          Show all
        </button>
      ) : null}
    </span>
  );
}

function JsonValue({
  value,
  depth,
  seen,
}: {
  value: unknown;
  depth: number;
  seen: WeakSet<object>;
}): ReactNode {
  if (depth > MAX_DEPTH) {
    return <span className="json-collapse__trunc">…</span>;
  }

  if (value === null) {
    return <span className="json-collapse__keyword">null</span>;
  }

  if (typeof value === "boolean") {
    return (
      <span className="json-collapse__keyword">{String(value)}</span>
    );
  }

  if (typeof value === "number") {
    return <span className="json-collapse__number">{value}</span>;
  }

  if (typeof value === "string") {
    return <JsonString value={value} />;
  }

  if (typeof value === "object") {
    if (seen.has(value as object)) {
      return <span className="json-collapse__cycle">[Circular]</span>;
    }
    seen.add(value as object);

    if (Array.isArray(value)) {
      return (
        <JsonArray value={value} depth={depth} seen={seen} />
      );
    }

    return (
      <JsonObject value={value as Record<string, unknown>} depth={depth} seen={seen} />
    );
  }

  return <span className="json-collapse__unknown">{String(value)}</span>;
}

function JsonArray({
  value,
  depth,
  seen,
}: {
  value: unknown[];
  depth: number;
  seen: WeakSet<object>;
}) {
  const [open, setOpen] = useState(depth < 2);
  const id = useId();
  const count = value.length;
  if (!open) {
    return (
      <span className="json-collapse__branch">
        <button
          type="button"
          className="json-collapse__toggle"
          aria-expanded={false}
          aria-controls={id}
          onClick={() => setOpen(true)}
        >
          ▶
        </button>
        <span className="json-collapse__meta"> Array({count})</span>
      </span>
    );
  }
  return (
    <span className="json-collapse__branch json-collapse__branch--open">
      <button
        type="button"
        className="json-collapse__toggle"
        aria-expanded
        aria-controls={id}
        onClick={() => setOpen(false)}
      >
        ▼
      </button>
      <span id={id} className="json-collapse__children">
        [
        <ul className="json-collapse__list">
          {value.map((item, i) => (
            <li key={i} className="json-collapse__item">
              <JsonValue value={item} depth={depth + 1} seen={seen} />
              {i < value.length - 1 ? "," : null}
            </li>
          ))}
        </ul>
        ]
      </span>
    </span>
  );
}

function JsonObject({
  value,
  depth,
  seen,
}: {
  value: Record<string, unknown>;
  depth: number;
  seen: WeakSet<object>;
}) {
  const [open, setOpen] = useState(depth < 2);
  const id = useId();
  const keys = Object.keys(value);
  if (!open) {
    return (
      <span className="json-collapse__branch">
        <button
          type="button"
          className="json-collapse__toggle"
          aria-expanded={false}
          aria-controls={id}
          onClick={() => setOpen(true)}
        >
          ▶
        </button>
        <span className="json-collapse__meta"> Object({keys.length})</span>
      </span>
    );
  }
  return (
    <span className="json-collapse__branch json-collapse__branch--open">
      <button
        type="button"
        className="json-collapse__toggle"
        aria-expanded
        aria-controls={id}
        onClick={() => setOpen(false)}
      >
        ▼
      </button>
      <span id={id} className="json-collapse__children">
        {"{"}
        <ul className="json-collapse__list">
          {keys.map((k, i) => (
            <li key={k} className="json-collapse__item">
              <span className="json-collapse__key">&quot;{k}&quot;:</span>{" "}
              <JsonValue value={value[k]} depth={depth + 1} seen={seen} />
              {i < keys.length - 1 ? "," : null}
            </li>
          ))}
        </ul>
        {"}"}
      </span>
    </span>
  );
}

export type JsonCollapseProps = {
  data: unknown;
  /** Summary line when collapsed at root (default: "JSON"). */
  label?: string;
  /** Start with root expanded (default true). */
  defaultOpen?: boolean;
};

/**
 * Collapsible JSON for `extensions`, tool args, and `trace.digests`
 * (`plan/frontend_plan.md` §3.2).
 */
export function JsonCollapse({
  data,
  label = "JSON",
  defaultOpen = true,
}: JsonCollapseProps) {
  const [open, setOpen] = useState(defaultOpen);
  const seen = new WeakSet<object>();
  const bodyId = useId();

  return (
    <div className="json-collapse">
      <button
        type="button"
        className="json-collapse__rootToggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "▼" : "▶"} {label}
      </button>
      <div className="json-collapse__rootBody" id={bodyId} hidden={!open}>
        {open ? <JsonValue value={data} depth={0} seen={seen} /> : null}
      </div>
    </div>
  );
}
