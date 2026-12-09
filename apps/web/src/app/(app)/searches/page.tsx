import { prisma } from '@velox/core/db';
import { SearchList } from '@/components/SearchList';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { mySearches } from '@/lib/access';
import { requireUser } from '@/lib/user';
import { rerunSearch } from '../search/actions';

export const metadata = { title: 'Searches' };

export default async function SearchesPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const user = await requireUser();
  const { problem } = await searchParams;
  const searches = await prisma.search.findMany({ where: mySearches(user), orderBy: { createdAt: 'desc' }, take: 200 });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Your searches</CardTitle>
        <CardDescription>
          {user.workspaceId ? 'Searches by everyone in your workspace are listed here.' : 'Open a search to see its leads again.'} &quot;Run again&quot; counts as a
          new search.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {problem && (
          <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
            {problem}
          </p>
        )}
        {searches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No searches yet.</p>
        ) : (
          <SearchList
            searches={searches}
            extra={(s) => (
              <form action={rerunSearch}>
                <input type="hidden" name="niche" value={s.niche} />
                <input type="hidden" name="city" value={s.city} />
                <Button type="submit" size="sm" variant="outline">
                  Run again
                </Button>
              </form>
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}
