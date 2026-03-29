"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const sel =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(sel)).filter(
    (el) => !el.closest("[hidden]") && el.offsetParent !== null,
  );
}

export type DataDrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Optional line under the title (e.g. row count). */
  subtitle?: string;
  children: ReactNode;
  /** Optional class on the scrollable body (e.g. for table layout). */
  bodyClassName?: string;
};

/**
 * Right-hand drawer for large tabular `ui_payload` or full account rows — keeps
 * heavy data out of inline trace/chat UI (`plan/frontend_plan.md` §3.1).
 */
export function DataDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  bodyClassName,
}: DataDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose],
  );

  useEffect(() => {
    if (!open) return;
    const root = panelRef.current;
    if (!root) return;

    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusFirst = () => {
      const nodes = getFocusableElements(root);
      (nodes[0] ?? root).focus();
    };
    queueMicrotask(focusFirst);

    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const nodes = getFocusableElements(root);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!e.shiftKey) {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      } else if (active === first) {
        e.preventDefault();
        last.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keydown", trapTab, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keydown", trapTab, true);
      document.body.style.overflow = prev;
    };
  }, [open, onKeyDown]);

  if (!open) return null;

  return (
    <div className="data-drawer-root" aria-hidden={false}>
      <button
        type="button"
        className="data-drawer__backdrop"
        aria-label="Close drawer"
        tabIndex={-1}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        className="data-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="data-drawer__header">
          <div className="data-drawer__headerText">
            <h2 id={titleId} className="data-drawer__title">
              {title}
            </h2>
            {subtitle ? (
              <p className="data-drawer__subtitle">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="data-drawer__close"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </header>
        <div className={`data-drawer__body ${bodyClassName ?? ""}`.trim()}>
          {children}
        </div>
      </aside>
    </div>
  );
}
