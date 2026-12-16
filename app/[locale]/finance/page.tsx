import { getSessionProfile } from '@/shared/lib/auth/get-session-profile';
import { listStoredFinanceCategories } from '@/shared/lib/finance/finance-category-service';
import { storedFromTag } from '@/shared/lib/finance/finance-tag-rules';
import { listFinanceTags } from '@/shared/lib/finance/finance-tag-service';
import { getFinanceData } from '@/shared/lib/finance/finance-service';
import { FinancePage } from '@/screens/finance/ui/FinancePage';

export default async function Page() {
  const profile = await getSessionProfile();
  let initialBooks = null;
  let initialCategories = null;
  let initialTags = null;

  if ('id' in profile && profile.id) {
    try {
      const [books, categories, tags] = await Promise.all([
        getFinanceData(profile.id),
        listStoredFinanceCategories(profile.id),
        listFinanceTags(profile.id, { includeArchived: true }),
      ]);
      initialBooks = books;
      initialCategories = categories;
      initialTags = tags.map(storedFromTag);
    } catch {
      initialBooks = null;
      initialCategories = null;
      initialTags = null;
    }
  }

  return (
    <FinancePage
      initialBooks={initialBooks}
      initialCategories={initialCategories}
      initialTags={initialTags}
    />
  );
}
