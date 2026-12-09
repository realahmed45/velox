import Link from 'next/link';
import { workspaceOverview } from '@velox/core/account';
import { cheapestPlanWhere } from '@velox/core/config';
import { planOf } from '@velox/core/usage';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Table, Td, Th } from '@/components/ui/basics';
import { Button, buttonVariants } from '@/components/ui/button';
import { requireUser } from '@/lib/user';
import { branding, invite, remove } from './actions';

export const metadata = { title: 'Workspace' };

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ notice?: string; problem?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const plan = await planOf(user.id);

  if (user.role === 'member') {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Workspace</CardTitle>
          <CardDescription>You are a member of a workspace. Its owner manages members, branding and billing.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (plan.seats < 2) {
    const unlock = cheapestPlanWhere(plan, (p) => p.seats > 1);
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Workspace</CardTitle>
          <CardDescription>Share searches with teammates. The {plan.name} plan has 1 seat.</CardDescription>
        </CardHeader>
        {unlock && (
          <CardContent>
            <Link href={`/billing?plan=${unlock.id}`} className={buttonVariants({})}>
              Upgrade to {unlock.name} for {unlock.seats} seats
            </Link>
          </CardContent>
        )}
      </Card>
    );
  }

  const { workspace, members, invites, seats, seatsUsed } = await workspaceOverview(user.id);
  const brand = (workspace.branding as { name?: string; logoUrl?: string } | null) ?? {};
  const whiteLabel = plan.exports.includes('whitelabel');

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
          <CardTitle className="text-xl">Members</CardTitle>
          <CardDescription>
            {seatsUsed} of {seats} seats used. Members share your plan and see the workspace&apos;s searches.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Table>
            <thead>
              <tr>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <Td className="font-medium">{m.email}</Td>
                  <Td>{m.role === 'owner' ? <Badge>Owner</Badge> : <Badge variant="secondary">Member</Badge>}</Td>
                  <Td className="text-right">
                    {m.role !== 'owner' && (
                      <form action={remove}>
                        <input type="hidden" name="userId" value={m.id} />
                        <Button type="submit" size="sm" variant="outline">
                          Remove
                        </Button>
                      </form>
                    )}
                  </Td>
                </tr>
              ))}
              {invites.map((i) => (
                <tr key={i.id}>
                  <Td>{i.email}</Td>
                  <Td>
                    <Badge variant="warn">Invited, has not signed in yet</Badge>
                  </Td>
                  <Td className="text-right">
                    <form action={remove}>
                      <input type="hidden" name="inviteId" value={i.id} />
                      <Button type="submit" size="sm" variant="outline">
                        Remove
                      </Button>
                    </form>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <form action={invite} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1 space-y-1.5">
              <Label htmlFor="invite-email">Add a member by email</Label>
              <Input id="invite-email" name="email" type="email" placeholder="teammate@company.com" required />
            </div>
            <Button type="submit" disabled={seatsUsed >= seats}>
              Add member
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>White-label branding</CardTitle>
          <CardDescription>
            {whiteLabel ? 'White-label CSV files carry your name in the file name and no mention of VELOX.' : 'White-label exports are part of the Agency plan.'}
          </CardDescription>
        </CardHeader>
        {whiteLabel && (
          <CardContent>
            <form action={branding} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="brand-name">Your brand name</Label>
                <Input id="brand-name" name="name" defaultValue={brand.name ?? ''} maxLength={80} placeholder="Acme Leads" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="brand-logo">Logo address (optional)</Label>
                <Input id="brand-logo" name="logoUrl" type="url" defaultValue={brand.logoUrl ?? ''} placeholder="https://…" />
              </div>
              <Button type="submit" variant="outline">
                Save
              </Button>
            </form>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
