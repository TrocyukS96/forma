'use client';

import { useEffect, useState } from 'react';

function localDay() {
  const date = new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Wake at the next local midnight or when a suspended tab becomes visible again. */
export function usePlannerDay() {
  const [day, setDay] = useState(localDay);
  useEffect(() => {
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      setDay(localDay());
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      timer = window.setTimeout(check, Math.max(1, next.getTime() - Date.now()));
    }
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}
