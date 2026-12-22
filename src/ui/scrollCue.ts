export type ScrollFadeAxis = 'y' | 'x';

export interface ScrollFadeBinding {
  readonly refresh: () => void;
  readonly dispose: () => void;
}

const SCROLL_EPSILON_PX = 2;

export function updateScrollFadeClasses(
  el: HTMLElement | null | undefined,
  axis: ScrollFadeAxis = 'y',
): void {
  if (!el) return;
  const cls = axis === 'x' ? 'scroll-fade-x' : 'scroll-fade-y';
  el.classList.add(cls);

  const canStart =
    axis === 'x'
      ? el.scrollWidth - el.clientWidth > SCROLL_EPSILON_PX && el.scrollLeft > SCROLL_EPSILON_PX
      : el.scrollHeight - el.clientHeight > SCROLL_EPSILON_PX && el.scrollTop > SCROLL_EPSILON_PX;

  const canEnd =
    axis === 'x'
      ? el.scrollWidth - el.clientWidth > SCROLL_EPSILON_PX &&
        el.scrollLeft + el.clientWidth < el.scrollWidth - SCROLL_EPSILON_PX
      : el.scrollHeight - el.clientHeight > SCROLL_EPSILON_PX &&
        el.scrollTop + el.clientHeight < el.scrollHeight - SCROLL_EPSILON_PX;

  el.classList.toggle('can-scroll-start', canStart);
  el.classList.toggle('can-scroll-end', canEnd);
}

export function bindScrollFade(
  el: HTMLElement,
  axis: ScrollFadeAxis = 'y',
): ScrollFadeBinding {
  let rafId = 0;

  const syncNow = (): void => {
    updateScrollFadeClasses(el, axis);
  };

  const scheduleSync = (): void => {
    syncNow();
    if (typeof requestAnimationFrame === 'function') {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncNow();
      });
    }
  };

  el.addEventListener('scroll', syncNow, { passive: true });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    try {
      ro = new ResizeObserver(syncNow);
      ro.observe(el);
    } catch {
      ro = null;
    }
  }

  scheduleSync();

  return {
    refresh: scheduleSync,
    dispose: () => {
      el.removeEventListener('scroll', syncNow);
      ro?.disconnect();
      ro = null;
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
  };
}
