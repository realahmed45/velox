import { cookies } from 'next/headers';
import Link from 'next/link';
import { cheapestPlanWhere, type ExportKind, type Plan } from '@velox/core/config';
import { getIntegration, sheetsConfigured } from '@velox/core/integrations';
import { planOf } from '@velox/core/usage';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui/basics';
import { Button, buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/lib/user';
import { newApiKey, removeApiKey, removeGoogle, saveWebhook } from './actions';

export const metadata = { title: 'Integrations' };

function Locked({ plan, kind }: { plan: Plan; kind: ExportKind }) {
  const unlock = cheapestPlanWhere(plan, (p) => p.exports.includes(kind));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-accent p-3 text-sm">
      <span>Not included in the {plan.name} plan.</span>
      {unlock && (
        <Link href={`/billing?plan=${unlock.id}`} className={buttonVariants({ size: 'sm' })}>
          Upgrade to {unlock.name}
        </Link>
      )}
    </div>
  );
}

function WebhookForm({ kind, value, placeholder }: { kind: 'ghl' | 'webhook'; value: string | null; placeholder: string }) {
  return (
    <form action={saveWebhook} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="kind" value={kind} />
      <div className="min-w-[260px] flex-1 space-y-1.5">
        <Label htmlFor={`${kind}-url`}>Webhook address</Label>
        <Input id={`${kind}-url`} name="url" type="url" defaultValue={value ?? ''} placeholder={placeholder} />
      </div>
      <Button type="submit" variant="outline">
        Save
      </Button>
    </form>
  );
}

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ notice?: string; problem?: string; key?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [plan, integration] = await Promise.all([planOf(user.id), getIntegration(user.id)]);
  const has = (k: ExportKind) => plan.exports.includes(k);
  const newKey = sp.key === 'new' ? ((await cookies()).get('vx_new_key')?.value ?? null) : null;
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');

  return (
    <div className="space-y-6">
      {sp.notice && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {sp.notice}
        </p>
      )}
      {sp.problem && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {sp.problem}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Google Sheets</CardTitle>
          <CardDescription>Send a search to a new spreadsheet in your Google Drive. VELOX can only see the sheets it creates.</CardDescription>
        </CardHeader>
        <CardContent>
          {!has('sheets') ? (
            <Locked plan={plan} kind="sheets" />
          ) : !sheetsConfigured() ? (
            <p className="text-sm text-muted-foreground">Google Sheets is not switched on for this site yet.</p>
          ) : integration.googleConnected ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant="good">Connected</Badge>
              <span>{integration.googleEmail}</span>
              <form action={removeGoogle}>
                <Button type="submit" variant="outline" size="sm">
                  Disconnect
                </Button>
              </form>
            </div>
          ) : (
            <a href="/api/integrations/google/start" className={buttonVariants({})}>
              Connect Google Sheets
            </a>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>GoHighLevel</CardTitle>
          <CardDescription>In GoHighLevel, create a workflow with the &quot;Inbound Webhook&quot; trigger and paste its address here.</CardDescription>
        </CardHeader>
        <CardContent>{has('ghl') ? <WebhookForm kind="ghl" value={integration.ghlWebhookUrl} placeholder="https://services.leadconnectorhq.com/hooks/…" /> : <Locked plan={plan} kind="ghl" />}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Zapier, Make or any webhook</CardTitle>
          <CardDescription>
            We send one POST request per export with this JSON: <code className="text-xs">{'{ source, search, count, leads: [ … ] }'}</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>{has('webhook') ? <WebhookForm kind="webhook" value={integration.webhookUrl} placeholder="https://hooks.zapier.com/hooks/catch/…" /> : <Locked plan={plan} kind="webhook" />}</CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>API key</CardTitle>
          <CardDescription>Start searches and read leads from your own code.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!has('api') ? (
            <Locked plan={plan} kind="api" />
          ) : (
            <>
              {newKey && (
                <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm">
                  <p className="font-medium text-emerald-900">Your new key. Copy it now: it is not shown again.</p>
                  <code className="mt-2 block break-all rounded bg-white p-2 text-xs">{newKey}</code>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {integration.apiKeyPrefix ? (
                  <>
                    <span>
                      Current key: <code>{integration.apiKeyPrefix}…</code> (made {integration.apiKeyCreatedAt?.toISOString().slice(0, 10)})
                    </span>
                    <form action={removeApiKey}>
                      <Button type="submit" variant="outline" size="sm">
                        Delete key
                      </Button>
                    </form>
                  </>
                ) : (
                  <span className="text-muted-foreground">No key yet.</span>
                )}
                <form action={newApiKey}>
                  <Button type="submit" size="sm">
                    {integration.apiKeyPrefix ? 'Replace with a new key' : 'Create a key'}
                  </Button>
                </form>
              </div>
              <pre className="overflow-x-auto rounded-md bg-secondary p-3 text-xs">{`# Start a search
curl -X POST ${appUrl}/api/v1/searches -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" -d '{"niche":"dentists","city":"Dubai"}'

# Read its leads (status is "done" when ready)
curl ${appUrl}/api/v1/searches/SEARCH_ID -H "Authorization: Bearer YOUR_KEY"`}</pre>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
