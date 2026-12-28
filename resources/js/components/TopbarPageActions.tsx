import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useKioskShell } from './AuthenticatedLayout';

const COMPACT_MEDIA_QUERY = '(max-width: 56em)';

interface TopbarPageActionsProps {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  variant?: 'actions' | 'tabs';
}

interface ScrollEdgeState {
  scrollable: boolean;
  moreStart: boolean;
  moreEnd: boolean;
}

/**
 * Menampilkan tombol aksi halaman atau tab kategori di slot tengah navbar pada layar desktop (> 56em),
 * dan kembali merendernya di dalam halaman pada layar tablet/mobile (<= 56em).
 */
export function TopbarPageActions({
  children,
  className,
  ariaLabel,
  variant = 'actions',
}: TopbarPageActionsProps) {
  const { topbarCenterSlot } = useKioskShell();
  const stripRef = useRef<HTMLDivElement | null>(null);

  const [isCompact, setIsCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(COMPACT_MEDIA_QUERY).matches;
  });

  const [edges, setEdges] = useState<ScrollEdgeState>({
    scrollable: false,
    moreStart: false,
    moreEnd: false,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(COMPACT_MEDIA_QUERY);
    const updateMatch = () => setIsCompact(mql.matches);
    updateMatch();

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', updateMatch);
      return () => mql.removeEventListener('change', updateMatch);
    }
    mql.addListener(updateMatch);
    return () => mql.removeListener(updateMatch);
  }, []);

  const updateScrollEdges = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const scrollable = maxScroll > 2;
    const moreStart = scrollable && el.scrollLeft > 2;
    const moreEnd = scrollable && el.scrollLeft < maxScroll - 2;

    if (scrollable) {
      el.dataset.scrollable = 'true';
    } else {
      delete el.dataset.scrollable;
    }

    setEdges((prev) =>
      prev.scrollable === scrollable && prev.moreStart === moreStart && prev.moreEnd === moreEnd
        ? prev
        : { scrollable, moreStart, moreEnd },
    );
  }, []);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;

    updateScrollEdges();
    const rafId = window.requestAnimationFrame(updateScrollEdges);

    el.addEventListener('scroll', updateScrollEdges, { passive: true });
    window.addEventListener('resize', updateScrollEdges, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateScrollEdges);
      resizeObserver.observe(el);
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(updateScrollEdges);
      mutationObserver.observe(el, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected', 'aria-current', 'class', 'disabled', 'hidden'],
      });
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', updateScrollEdges);
      window.removeEventListener('resize', updateScrollEdges);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [children, isCompact, topbarCenterSlot, updateScrollEdges]);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(() => {
      if (el.scrollWidth - el.clientWidth <= 2) return;
      const activeItem = el.querySelector<HTMLElement>(
        '[aria-selected="true"], [aria-current="page"], .is-active',
      );
      if (!activeItem) return;
      const containerRect = el.getBoundingClientRect();
      const itemRect = activeItem.getBoundingClientRect();
      if (itemRect.left < containerRect.left + 28 || itemRect.right > containerRect.right - 28) {
        activeItem.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [children, isCompact, topbarCenterSlot]);

  const scrollStrip = (direction: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    const distance = Math.max(140, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const canPortalToTopbar = !isCompact && Boolean(topbarCenterSlot);

  const shellNode = (
    <div
      className={
        canPortalToTopbar
          ? 'topbar-scroll-shell is-desktop-topbar no-print'
          : 'topbar-scroll-shell is-mobile-inline no-print'
      }
      data-variant={variant}
      data-scrollable={edges.scrollable ? 'true' : undefined}
    >
      {canPortalToTopbar && edges.scrollable && (
        <button
          type="button"
          className="topbar-scroll-arrow topbar-scroll-prev"
          onClick={() => scrollStrip(-1)}
          disabled={!edges.moreStart}
          aria-label="Geser ke kiri"
          title="Geser ke kiri"
        >
          <span aria-hidden="true">‹</span>
        </button>
      )}

      <div
        ref={stripRef}
        className={[
          'topbar-scroll-strip',
          variant === 'tabs' ? 'topbar-scroll-tabs tablist' : 'page-actions panel-table-actions',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        role={variant === 'tabs' ? 'tablist' : undefined}
        aria-label={ariaLabel}
        data-more-start={edges.moreStart ? 'true' : undefined}
        data-more-end={edges.moreEnd ? 'true' : undefined}
      >
        {children}
      </div>

      {canPortalToTopbar && edges.scrollable && (
        <button
          type="button"
          className="topbar-scroll-arrow topbar-scroll-next"
          onClick={() => scrollStrip(1)}
          disabled={!edges.moreEnd}
          aria-label="Geser ke kanan"
          title="Geser ke kanan"
        >
          <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  );

  if (canPortalToTopbar && topbarCenterSlot) {
    return createPortal(shellNode, topbarCenterSlot);
  }

  return shellNode;
}
