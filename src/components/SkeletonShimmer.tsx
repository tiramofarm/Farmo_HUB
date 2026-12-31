interface SkeletonShimmerProps {
  className?: string;
}

export function SkeletonShimmer({ className = 'h-4 w-full rounded-lg' }: SkeletonShimmerProps) {
  return <div aria-hidden="true" className={`farmo-shimmer ${className}`} />;
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Memuat dashboard">
      {/* Filter bar placeholder */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonShimmer className="h-5 w-48 rounded-lg" />
          <SkeletonShimmer className="h-3.5 w-64 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonShimmer className="h-9 w-24 rounded-xl" />
          <SkeletonShimmer className="h-9 w-28 rounded-xl" />
          <SkeletonShimmer className="h-9 w-28 rounded-xl" />
        </div>
      </div>

      {/* 10 KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {Array.from({ length: 10 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <SkeletonShimmer className="h-3.5 w-24 rounded-md" />
              <SkeletonShimmer className="h-7 w-7 rounded-xl" />
            </div>
            <SkeletonShimmer className="h-7 w-32 rounded-lg" />
            <SkeletonShimmer className="h-3 w-28 rounded-md" />
          </div>
        ))}
      </div>

      {/* 2 Chart Blocks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <SkeletonShimmer className="h-5 w-44 rounded-lg" />
            <SkeletonShimmer className="h-6 w-24 rounded-lg" />
          </div>
          <SkeletonShimmer className="h-60 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-5 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <SkeletonShimmer className="h-5 w-40 rounded-lg" />
            <SkeletonShimmer className="h-6 w-20 rounded-lg" />
          </div>
          <SkeletonShimmer className="h-60 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div
      className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden"
      aria-busy="true"
      aria-label="Memuat tabel"
    >
      {/* Header row */}
      <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0A1610] border-b border-[#E2E8E5] dark:border-[#1E3328] grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }).map((_, idx) => (
          <SkeletonShimmer key={idx} className="h-3.5 w-3/4 rounded-md" />
        ))}
      </div>
      {/* Body rows */}
      <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="px-4 py-3.5 grid gap-3 items-center"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, colIdx) => (
              <SkeletonShimmer
                key={colIdx}
                className={`h-4 rounded-md ${colIdx === 0 ? 'w-4/5' : colIdx === cols - 1 ? 'w-14 ml-auto' : 'w-2/3'}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Memuat daftar kartu">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <SkeletonShimmer className="w-11 h-11 rounded-xl shrink-0" />
            <div className="space-y-2 flex-1 min-w-0">
              <SkeletonShimmer className="h-4 w-44 max-w-full rounded-md" />
              <SkeletonShimmer className="h-3 w-64 max-w-full rounded-md" />
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <SkeletonShimmer className="h-8 w-20 rounded-xl" />
            <SkeletonShimmer className="h-8 w-20 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}
