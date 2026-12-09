import Link from 'next/link';
import type { Search } from '@velox/core/db';
import { Badge, Table, Td, Th } from '@/components/ui/basics';

const STATUS = { queued: 'Queued', running: 'Running', done: 'Done', failed: 'Failed' } as const;
const when = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** A table of searches. `extra` adds a last column (for example a "Run again" button). */
export function SearchList({ searches, extra }: { searches: Search[]; extra?: (s: Search) => React.ReactNode }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Niche</Th>
          <Th>City</Th>
          <Th>Status</Th>
          <Th className="text-right">Results</Th>
          <Th>Started</Th>
          {extra && <Th />}
        </tr>
      </thead>
      <tbody>
        {searches.map((s) => (
          <tr key={s.id}>
            <Td className="font-medium">
              <Link href={`/search/${s.id}`} className="text-primary hover:underline">
                {s.niche}
              </Link>
            </Td>
            <Td>{s.city}</Td>
            <Td>
              <Badge variant={s.status === 'done' ? 'good' : s.status === 'failed' ? 'bad' : 'warn'}>{STATUS[s.status]}</Badge>
              {(s.note || s.error) && <span className="ml-2 text-xs text-muted-foreground">{s.note ?? s.error}</span>}
            </Td>
            <Td className="text-right tabular-nums">{s.resultCount}</Td>
            <Td className="whitespace-nowrap text-muted-foreground">{when(s.createdAt)}</Td>
            {extra && <Td className="text-right">{extra(s)}</Td>}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
