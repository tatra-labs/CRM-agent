import type { ReactNode } from "react";

export type EmptyStateProps = {
  title: string;
  description?: string;
  children?: ReactNode;
};

/**
 * Shared empty pattern for tables, lists, and agent panes (`plan/frontend_plan.md` §3.5).
 */
export function EmptyState({ title, description, children }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <p className="empty-state__title">{title}</p>
      {description ? (
        <p className="empty-state__desc">{description}</p>
      ) : null}
      {children ? (
        <div className="empty-state__actions">{children}</div>
      ) : null}
    </div>
  );
}
