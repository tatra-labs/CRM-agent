import type { CSSProperties } from "react";

export type SkeletonProps = {
  className?: string;
  style?: CSSProperties;
};

export function Skeleton({ className, style }: SkeletonProps) {
  return (
    <div
      className={`skeleton ${className ?? ""}`.trim()}
      style={style}
      aria-hidden
    />
  );
}

export type SkeletonTextProps = {
  lines?: number;
};

export function SkeletonText({ lines = 1 }: SkeletonTextProps) {
  return (
    <div className="skeleton-text">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="skeleton-text__line" />
      ))}
    </div>
  );
}

export type SkeletonTableRowProps = {
  cells: number;
};

export function SkeletonTableRow({ cells }: SkeletonTableRowProps) {
  return (
    <div className="skeleton-table-row" role="row">
      {Array.from({ length: cells }, (_, i) => (
        <Skeleton key={i} className="skeleton-table-row__cell" />
      ))}
    </div>
  );
}
