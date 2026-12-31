// Okuma istatistikleri sayfası. Tüm değerler Dexie öğelerinden canlı hesaplanır.
import { useMemo } from 'react';
import type { ShelfItem } from '../types/library';
import { STATUS_BAR_COLOR, STATUS_LABELS, STATUS_ORDER, formatRating } from '../utils/bookUi';
import { MONTHS_SHORT_TR, computeLibraryStats } from '../utils/stats';
import { Sheet } from './Sheet';
import { sectionTitleClass } from './formStyles';

interface StatsSheetProps {
  open: boolean;
  onClose: () => void;
  items: readonly ShelfItem[];
  yearlyGoal: number;
}

export function StatsSheet({ open, onClose, items, yearlyGoal }: StatsSheetProps) {
  const stats = useMemo(() => computeLibraryStats(items, yearlyGoal), [items, yearlyGoal]);
  const maxMonthly = Math.max(1, ...stats.monthlyCounts);
  const goalPercent = Math.round(stats.goalProgress * 100);
  const currentMonth = new Date().getMonth();

  const monthlyLabel = stats.monthlyCounts
    .map((count, index) => `${MONTHS_SHORT_TR[index]} ${count}`)
    .join(', ');

  const summaryCells = [
    {
      label: 'Okunan kitap',
      value: String(stats.readCount),
      note: `Toplam ${stats.totalBooks} kitap`,
    },
    {
      label: 'Toplam sayfa',
      value: stats.totalPagesRead.toLocaleString('tr-TR'),
      note: 'Okunan kitapların sayfaları',
    },
    {
      label: 'Ortalama puan',
      value: stats.ratedCount > 0 ? formatRating(stats.averageRating) : '—',
      note: stats.ratedCount > 0 ? `${stats.ratedCount} puanlı kitap` : 'Henüz puan yok',
    },
    {
      label: 'Yıllık hedef',
      value: `${stats.finishedThisYear} / ${stats.yearlyGoal}`,
      note: `%${goalPercent} tamamlandı`,
    },
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Okuma istatistikleri"
      subtitle={`${stats.currentYear} yılı ve tüm kitaplığın`}
      size="lg"
    >
      {stats.totalBooks === 0 ? (
        <p className="mb-4 rounded-2xl border border-dashed border-frame-line px-4 py-5 text-center text-xs leading-relaxed text-ink-muted">
          Henüz kitap yok. İlk kitabını ekleyip okumaya başladığında istatistikler burada belirir.
        </p>
      ) : null}

      {/* Özet kutuları */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-frame-line bg-frame-line">
        {summaryCells.map((cell) => (
          <div key={cell.label} className="bg-paper px-3.5 py-3.5 sm:px-4">
            <p className="text-[11px] font-semibold text-ink-muted sm:text-xs">{cell.label}</p>
            <p className="mt-1 font-display text-[26px] font-semibold leading-none tracking-tight text-ink sm:text-3xl">
              {cell.value}
            </p>
            <p className="mt-1.5 text-[11px] leading-snug text-ink-muted">{cell.note}</p>
          </div>
        ))}
      </div>

      {/* Yıllık hedef ilerlemesi */}
      <div className="mt-4 rounded-2xl border border-frame-line bg-paper px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className={sectionTitleClass}>Yıllık hedef ilerlemesi</h3>
          <span className="text-xs font-semibold tabular-nums text-ink-muted">%{goalPercent}</span>
        </div>
        <div
          className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-frame-deep"
          role="progressbar"
          aria-label="Yıllık okuma hedefi"
          aria-valuemin={0}
          aria-valuemax={stats.yearlyGoal}
          aria-valuenow={Math.min(stats.finishedThisYear, stats.yearlyGoal)}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${Math.max(goalPercent, stats.finishedThisYear > 0 ? 3 : 0)}%`,
              background: 'linear-gradient(90deg, #b7813c 0%, #ffc070 100%)',
            }}
          />
        </div>
        <p className="mt-2 text-[11px] text-ink-muted">
          {stats.finishedThisYear} kitap bitirildi, hedef {stats.yearlyGoal} kitap.
        </p>
      </div>

      {/* Durum dağılımı */}
      <div className="mt-5">
        <h3 className={sectionTitleClass}>Okuma durumu</h3>
        <div className="mt-2.5 flex flex-col gap-2.5">
          {STATUS_ORDER.map((status) => {
            const count =
              status === 'read' ? stats.readCount : status === 'reading' ? stats.readingCount : stats.wantCount;
            const share = stats.totalBooks > 0 ? (count / stats.totalBooks) * 100 : 0;
            return (
              <div key={status} className="flex items-center gap-3">
                <span className="w-[72px] shrink-0 text-xs font-medium text-ink">{STATUS_LABELS[status]}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-frame-deep">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{ width: `${share}%`, backgroundColor: STATUS_BAR_COLOR[status] }}
                  />
                </div>
                <span className="w-6 shrink-0 text-right text-xs font-semibold tabular-nums text-ink-muted">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Aylık okuma grafiği */}
      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className={sectionTitleClass}>Aylık okuma</h3>
          <span className="text-[11px] text-ink-muted">{stats.currentYear}</span>
        </div>
        <div
          className="mt-3 rounded-2xl border border-frame-line bg-paper px-3 pb-3 pt-4 sm:px-4"
          role="img"
          aria-label={`${stats.currentYear} aylık okuma grafiği: ${monthlyLabel}`}
        >
          <div className="flex items-end gap-1 sm:gap-2" aria-hidden="true">
            {stats.monthlyCounts.map((count, index) => {
              const isCurrent = index === currentMonth;
              const heightPercent = count > 0 ? Math.max(8, Math.round((count / maxMonthly) * 100)) : 0;
              return (
                <div key={index} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span className="h-3.5 text-[10px] font-semibold tabular-nums leading-none text-ink-muted">
                    {count > 0 ? count : ''}
                  </span>
                  <div className="flex h-[88px] w-full items-end justify-center">
                    {count > 0 ? (
                      <div
                        className="w-full max-w-[22px] rounded-t-[4px] transition-[height] duration-500"
                        style={{
                          height: `${heightPercent}%`,
                          background: isCurrent
                            ? 'linear-gradient(180deg, #ffc070 0%, #c69246 100%)'
                            : 'linear-gradient(180deg, #c69246 0%, #8b6a3e 100%)',
                        }}
                      />
                    ) : (
                      <div className="h-[2px] w-full max-w-[22px] rounded-full bg-frame-line" />
                    )}
                  </div>
                  <span
                    className={`text-[10px] leading-none ${
                      isCurrent ? 'font-bold text-ink' : 'text-ink-muted'
                    }`}
                  >
                    {MONTHS_SHORT_TR[index]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* En çok okunan yazarlar */}
      <div className="mt-5">
        <h3 className={sectionTitleClass}>En çok okunan yazarlar</h3>
        {stats.topAuthors.length === 0 ? (
          <p className="mt-2 text-xs text-ink-muted">Henüz yazar verisi yok.</p>
        ) : (
          <ol className="mt-2 overflow-hidden rounded-2xl border border-frame-line bg-paper">
            {stats.topAuthors.map((entry, index) => (
              <li
                key={entry.author}
                className={`flex items-center gap-3 px-3.5 py-2.5 ${
                  index > 0 ? 'border-t border-frame-line/70' : ''
                }`}
              >
                <span className="w-5 shrink-0 font-display text-sm font-semibold text-brass">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{entry.author}</span>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-muted">
                  {entry.count} kitap
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Sheet>
  );
}
