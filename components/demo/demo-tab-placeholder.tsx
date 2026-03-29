export function DemoTabPlaceholder({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="demo-tab-placeholder">
      <h1 className="demo-tab-placeholder__title">{title}</h1>
      {description ? (
        <p className="demo-tab-placeholder__desc">{description}</p>
      ) : null}
    </div>
  );
}
