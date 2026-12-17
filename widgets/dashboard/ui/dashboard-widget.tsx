'use client';

import { useStore } from '@/shared/store/store-config';
import { useEffect } from 'react';
import { Overview } from './overview';

export function DashboardWidget() {
  const markOverdueTasks = useStore((state) => state.markOverdueTasks);

  useEffect(() => {
    markOverdueTasks();
  }, [markOverdueTasks]);

  return <Overview />;
}
