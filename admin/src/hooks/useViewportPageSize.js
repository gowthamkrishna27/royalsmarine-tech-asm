import { useState, useEffect, useCallback } from 'react';

/**
 * Calculates a fixed row/card count per page based on the current viewport height
 * and optional container anchor so paginated tables and card lists adapt to all
 * screen sizes and browser/OS zoom scales without vertical scrolling.
 */
export function useViewportPageSize({
  containerRef = null,
  headerOffset = 285,
  footerOffset = 56,
  rowHeight = 42,
  mobileHeaderOffset = 310,
  mobileRowHeight = 86,
  min = 5,
  max = 20,
} = {}) {
  const computeLimit = useCallback(() => {
    if (typeof window === 'undefined') return 10;
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const viewportWidth = window.visualViewport?.width || window.innerWidth;
    const isMobile = viewportWidth < 768;

    let available;
    if (containerRef?.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const theadHeight = isMobile ? 0 : 38;
      available = viewportHeight - rect.top - theadHeight - footerOffset;
    } else {
      const offset = isMobile ? mobileHeaderOffset : headerOffset;
      available = viewportHeight - offset;
    }

    const itemHeight = isMobile ? mobileRowHeight : rowHeight;
    const count = Math.floor(available / itemHeight);
    return Math.max(min, Math.min(max, count));
  }, [
    containerRef,
    headerOffset,
    footerOffset,
    rowHeight,
    mobileHeaderOffset,
    mobileRowHeight,
    min,
    max,
  ]);

  const [limit, setLimit] = useState(computeLimit);

  useEffect(() => {
    const updateLimit = () => {
      const next = computeLimit();
      setLimit((prev) => (prev === next ? prev : next));
    };

    updateLimit();
    let timer;
    const handleResize = () => {
      clearTimeout(timer);
      timer = setTimeout(updateLimit, 120);
    };

    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    let observer;
    if (containerRef?.current && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(containerRef.current);
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [computeLimit, containerRef]);

  return limit;
}
