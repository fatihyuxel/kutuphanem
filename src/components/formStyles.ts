// Form ve düğme sınıfları. Tüm sayfalarda aynı görünümü korur.

export const fieldClass =
  'w-full rounded-xl border border-frame-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 outline-none transition-colors focus:border-brass disabled:opacity-60';

export const labelClass = 'mb-1 block text-xs font-semibold text-ink-muted';

export const primaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-shelf px-4 py-2.5 text-sm font-semibold text-paper-bright transition-colors hover:bg-shelf-bevel disabled:cursor-not-allowed disabled:opacity-50';

export const ghostButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-frame-line bg-paper px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-brass disabled:cursor-not-allowed disabled:opacity-50';

export const quietButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:bg-frame-deep hover:text-ink disabled:opacity-50';

export const dangerButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-wine/50 bg-transparent px-3.5 py-2.5 text-sm font-semibold text-wine transition-colors hover:bg-wine/10 disabled:opacity-50';

export const dangerSolidButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#8f3737] px-3.5 py-2.5 text-sm font-semibold text-[#fbf7ef] transition-colors hover:bg-[#7a2e2e] disabled:opacity-50';

export const sectionTitleClass = 'font-display text-base font-semibold tracking-tight text-ink';

export const dividerClass = 'my-4 h-px w-full bg-frame-line/80';

export const statusMessageClass = 'rounded-xl border border-frame-line bg-paper px-3 py-2 text-xs leading-relaxed text-ink-muted';
