import { useState, useEffect, useCallback } from 'react';

/**
 * Calculates a fixed row/card count per page based on the current viewport height
 * so paginated tables and card lists fit without vertical scrolling across screen sizes.
 */
export function useViewportPageSize({
  headerOffset = 285,
  rowHeight = 42,
  mobileHeaderOffset = 310,
  mobileRowHeight = 86,
  min = 5,
  max = 20,
} = {}) {
  const computeLimit = useCallback(() => {
    if (typeof window === 'undefined') return 10;
    const isMobile = window.innerWidth < 640;
    const offset = isMobile ? mobileHeaderOffset : headerOffset;
    const itemHeight = isMobile ? mobileRowHeight : rowHeight;
    const available = window.innerHeight - offset;
    const count = Math.floor(available / itemHeight);
    return Math.max(min, Math.min(max, count));
  }, [headerOffset, rowHeight, mobileHeaderOffset, mobileRowHeight, min, max]);

  const [limit, setLimit] = useState(computeLimit);

  useEffect(() => {
    setLimit(computeLimit());
    let timer;
    const handleResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = computeLimit();
        setLimit((prev) => (prev === next ? prev : next));
      }, 150);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [computeLimit]);

  return limit;
}
