export default function LoadingPage() {
  return (
    <div
      className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-6 px-gutter py-section"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-4 w-40 animate-pulse rounded bg-surface-muted" />
      <div className="h-16 w-full max-w-2xl animate-pulse rounded bg-surface-muted" />
      <div className="h-24 w-full max-w-xl animate-pulse rounded bg-surface-muted" />
      <span className="sr-only">Loading page</span>
    </div>
  );
}
