import { TimeAnalyticsPage } from '@/screens/time-tracker/ui/TimeAnalyticsPage';
import { Suspense } from 'react';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TimeAnalyticsPage />
    </Suspense>
  );
}
