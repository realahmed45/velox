import { decryptSecret, encryptSecret } from '@velox/core/crypto';
import { EmailAccount, OutboundEmail } from '@velox/core/models';
import { testConnection } from '@velox/core/outreach/accounts';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('test') }),
  z.object({ action: z.literal('rename'), displayName: z.string().trim().min(1).max(80) }),
  z.object({ action: z.literal('password'), appPassword: z.string().min(8).max(100) }),
]);

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, schema);
  const account = await EmailAccount.findById(assertId(id));
  if (!account) throw new ApiError(404, 'Account not found');

  switch (input.action) {
    case 'pause':
      account.status = 'paused';
      account.pausedReason = 'Paused manually';
      break;
    case 'resume': // resuming is always a manual decision
      account.status = 'active';
      account.pausedReason = null;
      break;
    case 'rename':
      account.displayName = input.displayName;
      break;
    case 'test': {
      let password: string;
      try {
        password = decryptSecret(account.appPasswordEncrypted);
      } catch {
        throw new ApiError(500, 'The stored app password cannot be decrypted. Was ENCRYPTION_KEY changed? Enter the app password again.');
      }
      const test = await testConnection(account.address, password);
      if (!test.smtp || !test.imap) {
        throw new ApiError(400, `Connection test failed (SMTP ${test.smtp ? 'ok' : 'failed'}, IMAP ${test.imap ? 'ok' : 'failed'}). ${test.error ?? ''}`.trim());
      }
      return { ok: true, smtp: true, imap: true };
    }
    case 'password': {
      const test = await testConnection(account.address, input.appPassword);
      if (!test.smtp || !test.imap) {
        throw new ApiError(400, `Connection test failed (SMTP ${test.smtp ? 'ok' : 'failed'}, IMAP ${test.imap ? 'ok' : 'failed'}). ${test.error ?? ''}`.trim());
      }
      account.appPasswordEncrypted = encryptSecret(input.appPassword.replace(/\s+/g, ''));
      account.lastInboxError = null;
      break;
    }
  }
  await account.save();
  return { ok: true };
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  assertId(id);
  if (await OutboundEmail.exists({ emailAccountId: id })) {
    throw new ApiError(400, 'This account has sent emails, and replies to those threads still arrive here. Pause it instead of deleting it.');
  }
  const res = await EmailAccount.deleteOne({ _id: id });
  if (!res.deletedCount) throw new ApiError(404, 'Account not found');
  return { ok: true };
});
