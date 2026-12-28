const ACTION_STRIP_SELECTOR =
  '.panel-table-actions, .schedule-toolbar-actions, .calendar-page-toolbar-actions, .kiosk-topbar-actions, .topbar-scroll-strip, .qr-card-grid';

let initialized = false;

function findActionStrip(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>(ACTION_STRIP_SELECTOR);
}

/** Mengaktifkan fitur geser horizontal (drag mouse, scroll wheel, & swipe sentuh) pada baris tombol aksi. */
export function initHorizontalActionSwipe(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  let activeStrip: HTMLElement | null = null;
  let pointerId: number | null = null;
  let startX = 0;
  let startScrollLeft = 0;
  let moved = false;
  let suppressClickUntil = 0;

  const syncScrollableState = (strip: HTMLElement) => {
    const canScroll = strip.scrollWidth - strip.clientWidth > 2;
    if (canScroll) {
      strip.dataset.scrollable = 'true';
    } else {
      delete strip.dataset.scrollable;
    }
  };

  const syncAllStrips = () => {
    document.querySelectorAll<HTMLElement>(ACTION_STRIP_SELECTOR).forEach(syncScrollableState);
  };

  syncAllStrips();
  window.addEventListener('resize', syncAllStrips, { passive: true });

  if (typeof MutationObserver !== 'undefined') {
    let rafPending = 0;
    const observer = new MutationObserver(() => {
      if (rafPending) return;
      rafPending = window.requestAnimationFrame(() => {
        rafPending = 0;
        syncAllStrips();
      });
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    } else {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          syncAllStrips();
          observer.observe(document.body, { childList: true, subtree: true });
        },
        { once: true },
      );
    }
  }

  document.addEventListener(
    'pointerover',
    (event) => {
      const strip = findActionStrip(event.target);
      if (strip) syncScrollableState(strip);
    },
    { passive: true },
  );

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const strip = findActionStrip(event.target);
    if (!strip || strip.scrollWidth - strip.clientWidth <= 2) return;

    activeStrip = strip;
    pointerId = event.pointerId;
    startX = event.clientX;
    startScrollLeft = strip.scrollLeft;
    moved = false;
  });

  window.addEventListener('pointermove', (event) => {
    if (!activeStrip || event.pointerId !== pointerId) return;
    const deltaX = event.clientX - startX;
    if (!moved && Math.abs(deltaX) > 5) {
      moved = true;
      activeStrip.dataset.dragging = 'true';
    }
    if (moved) {
      activeStrip.scrollLeft = startScrollLeft - deltaX;
    }
  });

  const endDrag = (event: PointerEvent) => {
    if (!activeStrip || event.pointerId !== pointerId) return;
    if (moved) {
      suppressClickUntil = Date.now() + 180;
    }
    delete activeStrip.dataset.dragging;
    activeStrip = null;
    pointerId = null;
    moved = false;
  };

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  document.addEventListener(
    'click',
    (event) => {
      if (Date.now() < suppressClickUntil && findActionStrip(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );

  document.addEventListener(
    'wheel',
    (event) => {
      const strip = findActionStrip(event.target);
      if (!strip || strip.scrollWidth - strip.clientWidth <= 2) return;
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        strip.scrollLeft += event.deltaY;
        event.preventDefault();
      }
    },
    { passive: false },
  );
}
