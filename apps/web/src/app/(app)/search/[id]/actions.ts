'use server';

import { redirect } from 'next/navigation';
import { getPlan, type ExportKind } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { exportToSheets, pushToWebhook } from '@velox/core/integrations';
import { getLeads } from '@velox/core/leads';
import { enforcePlan, planOf } from '@velox/core/usage';
import { searchFor } from '@/lib/access';
import { requireUser } from '@/lib/user';

const back = (id: string, kind: 'notice' | 'problem', text: string) =>
  redirect(`/search/${id}?${kind}=${encodeURIComponent(text)}`);

/** Sends the leads of a search to Google Sheets, GoHighLevel or a generic webhook. The plan is checked here. */
export async function pushLeads(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get('searchId') ?? '');
  const kind = String(formData.get('kind') ?? '') as Extract<ExportKind, 'sheets' | 'ghl' | 'webhook'>;
  if (!['sheets', 'ghl', 'webhook'].includes(kind)) return;
  const search = await searchFor(user, id);
  if (!search) return;

  const allowed = await enforcePlan(user.id, `export:${kind}`);
  if (!allowed.ok) {
    return back(id, 'problem', `${allowed.message}${allowed.upgradeTo ? ` It is included in ${getPlan(allowed.upgradeTo).name}.` : ''}`);
  }

  const plan = await planOf(user.id);
  const { columns, rows } = await getLeads(id, plan.id);
  let message: string;
  try {
    if (kind === 'sheets') {
      const url = await exportToSheets(user.id, `VELOX leads: ${search.niche} in ${search.city}`, columns, rows);
      message = `Created a Google Sheet with ${rows.length} leads: ${url}`;
    } else {
      await pushToWebhook(user.id, kind, { id: search.id, niche: search.niche, city: search.city }, columns, rows);
      message = `Sent ${rows.length} leads to your ${kind === 'ghl' ? 'GoHighLevel' : ''} webhook.`.replace('  ', ' ');
    }
  } catch (err) {
    return back(id, 'problem', err instanceof Error ? err.message : 'That did not work. Please try again.');
  }
  await prisma.export.create({ data: { userId: user.id, searchId: id, format: kind, rowCount: rows.length } });
  back(id, 'notice', message);
}
