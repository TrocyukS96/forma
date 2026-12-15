import { getSessionProfile } from '@/shared/lib/auth/get-session-profile';
import { listStoredFinanceCategories } from '@/shared/lib/finance/finance-category-service';
import { getFinanceData } from '@/shared/lib/finance/finance-service';
import { FinancePage } from '@/screens/finance/ui/FinancePage';

export default async function Page() {
  const profile = await getSessionProfile();
  let initialBooks = null;
  let initialCategories = null;

  if ('id' in profile && profile.id) {
    try {
      [initialBooks, initialCategories] = await Promise.all([
        getFinanceData(profile.id),
        listStoredFinanceCategories(profile.id),
      ]);
    } catch {
      initialBooks = null;
      initialCategories = null;
    }
  }

  return <FinancePage initialBooks={initialBooks} initialCategories={initialCategories} />;
}
