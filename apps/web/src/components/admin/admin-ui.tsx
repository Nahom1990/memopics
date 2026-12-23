import { Card } from "@photobook/ui";

export function AdminPageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        {eyebrow ? (
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="mt-1 font-serif text-3xl font-semibold text-ink-950 sm:text-4xl">{title}</h1>
        {description ? (
          <p className="mt-2 text-sm leading-relaxed text-ink-700">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function AdminStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <Card className="p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">{label}</p>
      <p className="mt-2 font-serif text-3xl font-semibold text-ink-950">{value}</p>
      {hint ? <p className="mt-1 text-xs text-ink-600">{hint}</p> : null}
    </Card>
  );
}

export function AdminNotice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success";
  children: React.ReactNode;
}) {
  const classes =
    tone === "error"
      ? "border-danger/40 bg-danger/5 text-danger"
      : tone === "success"
        ? "border-brand-300 bg-brand-50 text-brand-900"
        : "border-line bg-surface-raised text-ink-700";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg border p-4 text-sm ${classes}`}
    >
      {children}
    </div>
  );
}
