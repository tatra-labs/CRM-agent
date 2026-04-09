import Link from "next/link";

const DOCS = [
  { path: "doc/problem.md", label: "Problem / API surface" },
  { path: "doc/backend-design.md", label: "Backend & API" },
  { path: "doc/frontend-design.md", label: "Frontend design" },
  { path: "doc/agent-design.md", label: "Agents & LangGraph" },
  { path: "doc/design.md", label: "Data & schema" },
  { path: "doc/plan.md", label: "Delivery plan" },
  { path: "plan/frontend_plan.md", label: "Frontend implementation plan" },
] as const;

export default function DemoDocsPage() {
  return (
    <div className="demo-docs">
      <h1 className="demo-docs__title">Documentation</h1>
      <p className="demo-docs__lead">
        Markdown sources live in the repository under these paths. Open them in your
        editor or view them on GitHub if the repo is published.
      </p>
      <ul className="demo-docs__list">
        {DOCS.map(({ path, label }) => (
          <li key={path}>
            <code className="demo-shell__code">{path}</code>
            <span className="demo-docs__dash"> — </span>
            {label}
          </li>
        ))}
      </ul>
      <p className="demo-docs__back">
        <Link href="/demo/database">← Back to demo</Link>
      </p>
    </div>
  );
}
