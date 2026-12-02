export function CatalogSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="animate-pulse">
          <div className="aspect-[4/5] rounded-lg border border-line bg-paper" />
          <div className="space-y-3 pt-4">
            <div className="h-5 w-4/5 rounded bg-sand" />
            <div className="h-3 w-full rounded bg-sand/70" />
            <div className="h-3 w-2/3 rounded bg-sand/70" />
            <div className="h-9 w-32 rounded bg-sand" />
          </div>
        </div>
      ))}
    </div>
  );
}
