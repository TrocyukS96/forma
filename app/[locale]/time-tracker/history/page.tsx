import { TimeHistoryPage } from '@/screens/time-tracker/ui/TimeHistoryPage';
import { Suspense } from 'react';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TimeHistoryPage />
    </Suspense>
  );
}
