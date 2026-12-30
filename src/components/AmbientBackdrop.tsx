export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      {/* Subtle architectural dot grid */}
      <div className="gt-card-pattern absolute inset-0 opacity-75" />

      {/* Gently drifting translucent aurora orbs tuned for light & dark themes */}
      <div className="animate-gt-float absolute -left-24 -top-24 h-80 w-80 rounded-full bg-teal-300/30 blur-3xl dark:bg-teal-500/15 sm:h-[440px] sm:w-[440px]" />
      <div className="animate-gt-float-reverse absolute -right-28 top-1/4 h-80 w-80 rounded-full bg-indigo-300/30 blur-3xl dark:bg-indigo-500/15 sm:h-[420px] sm:w-[420px]" />
      <div className="animate-gt-float absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-amber-200/35 blur-3xl dark:bg-emerald-500/12 sm:h-[380px] sm:w-[380px]" />
    </div>
  );
}
