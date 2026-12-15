import { PlanningAnalyticsPage } from '@/screens/tasks/ui/PlanningAnalyticsPage';
import { getSessionProfile } from '@/shared/lib/auth/get-session-profile';

export default async function Page() {
  const profile = await getSessionProfile();
  return <PlanningAnalyticsPage authenticated={profile.role !== 'GUEST'} />;
}
