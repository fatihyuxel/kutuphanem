// Raftan çekilen kitabın hızlı kartı. Mobilde ve masaüstünde yan yana sığar.
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, X } from 'lucide-react';
import type { BookItem } from '../types/library';
import { useCoverUrl } from '../hooks/useCoverUrl';
import { STATUS_BADGE_CLASS, STATUS_LABELS } from '../utils/bookUi';
import { StarRating } from './StarRating';
import { ghostButtonClass, primaryButtonClass } from './formStyles';

interface BookPulloutCardProps {
  book: BookItem | null;
  onClose: () => void;
  onOpenDetail: () => void;
}

export function BookPulloutCard({ book, onClose, onOpenDetail }: BookPulloutCardProps) {
  const coverSrc = useCoverUrl(book?.coverBlobId, book?.coverUrl);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const isOpen = book !== null;

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const focusTimer = window.setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 60);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.clearTimeout(focusTimer);
    };
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {book ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-[#080c13]/62 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            key={book.id}
            ref={cardRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={`${book.title} kitap kartı`}
            className="relative z-10 w-full max-w-[420px] overflow-hidden rounded-[24px] border border-frame-line bg-paper-bright text-ink shadow-[0_30px_70px_-24px_rgba(0,0,0,0.6)] outline-none sm:max-w-[560px]"
            initial={{ opacity: 0, y: 26, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Kitap kartını kapat"
              className="absolute right-2.5 top-2.5 z-10 flex size-9 items-center justify-center rounded-full border border-frame-line bg-paper text-ink-muted transition-colors hover:border-brass hover:text-ink"
            >
              <X size={17} aria-hidden="true" />
            </button>

            <div className="flex items-start gap-3 p-3.5 sm:gap-6 sm:p-6">
              {/* 3B eğik kapak */}
              <div className="perspective-book relative w-[96px] shrink-0 pt-1 min-[380px]:w-[104px] sm:w-[164px]">
                <motion.div
                  className="preserve-3d relative aspect-[2/3] w-full origin-left"
                  style={{ transformPerspective: 800 }}
                  initial={{ rotateY: 0 }}
                  animate={{ rotateY: -14 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                >
                  <div
                    className="absolute inset-0 overflow-hidden rounded-[3px_6px_6px_3px]"
                    style={{
                      backgroundColor: book.spineColor,
                      boxShadow: '0 16px 24px -12px rgba(0,0,0,0.55), inset 0 0 0 1px rgba(0,0,0,0.2)',
                    }}
                  >
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={`${book.title} kapak görseli`}
                        className="h-full w-full object-cover"
                        draggable={false}
                      />
                    ) : (
                      <div
                        className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-2 text-center"
                        style={{
                          background: `linear-gradient(150deg, ${book.spineColor} 0%, rgba(0,0,0,0.4) 100%)`,
                          color: book.spineTextColor,
                        }}
                      >
                        <span
                          className="absolute inset-[6px] rounded-[2px] border"
                          style={{ borderColor: book.spineAccent, opacity: 0.75 }}
                          aria-hidden="true"
                        />
                        <span
                          className="absolute inset-x-[11px] top-[12px] h-px"
                          style={{ backgroundColor: book.spineAccent }}
                          aria-hidden="true"
                        />
                        <span
                          className="font-display text-[11px] font-semibold leading-tight sm:text-base"
                          style={{
                            display: '-webkit-box',
                            WebkitLineClamp: 4,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {book.title}
                        </span>
                        <span className="text-[8px] font-semibold uppercase tracking-wider opacity-80 sm:text-[10px]">
                          {book.author}
                        </span>
                        <span
                          className="absolute inset-x-[11px] bottom-[12px] h-px"
                          style={{ backgroundColor: book.spineAccent }}
                          aria-hidden="true"
                        />
                      </div>
                    )}
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(100deg, rgba(255,255,255,0.2) 0%, transparent 26%, transparent 80%, rgba(0,0,0,0.22) 100%)',
                      }}
                      aria-hidden="true"
                    />
                  </div>
                  {/* Kâğıt yaprağı kesiti */}
                  <span
                    className="paper-edge-vertical absolute bottom-[2px] right-[-6px] top-[2px] w-[6px] rounded-r-[2px]"
                    style={{ boxShadow: '1px 2px 5px rgba(0,0,0,0.32)' }}
                    aria-hidden="true"
                  />
                  <span
                    className="pointer-events-none absolute -bottom-[7px] left-[6%] right-[4%] h-[10px] rounded-full"
                    style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.4) 0%, transparent 70%)' }}
                    aria-hidden="true"
                  />
                </motion.div>
              </div>

              {/* Bilgi sütunu */}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 pr-7 sm:gap-2.5 sm:pr-9">
                <div className="min-w-0">
                  <h2 className="font-display text-[17px] font-semibold leading-snug text-ink sm:text-2xl">
                    {book.title}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-ink-muted sm:text-sm">{book.author}</p>
                </div>

                <p className="text-[11px] font-medium text-ink-muted sm:text-xs">
                  {book.pages} sayfa
                  {book.publishedYear ? `, ${book.publishedYear}` : ''}
                </p>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold sm:px-2.5 sm:py-1 sm:text-xs ${STATUS_BADGE_CLASS[book.status]}`}
                  >
                    {STATUS_LABELS[book.status]}
                  </span>
                  <StarRating value={book.rating} size={13} label="Puan" />
                </div>

                {book.summary.trim().length > 0 ? (
                  <p className="max-h-[6.8rem] overflow-y-auto overscroll-contain pr-1 text-[12px] leading-[1.55] text-ink-muted sm:max-h-[8.6rem] sm:text-[13px]">
                    {book.summary}
                  </p>
                ) : (
                  <p className="text-[12px] italic text-ink-muted/80">Bu kitap için henüz özet eklenmedi.</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 border-t border-frame-line/70 px-3.5 py-3 sm:px-6 sm:py-4">
              <button type="button" onClick={onOpenDetail} className={`${primaryButtonClass} min-w-0 flex-1`}>
                <BookOpen size={16} aria-hidden="true" />
                Detay ve Notlar
              </button>
              <button type="button" onClick={onClose} className={ghostButtonClass}>
                Kapat
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
