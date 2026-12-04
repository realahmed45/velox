import { encryptSecret } from '@velox/core/crypto';
import { EmailAccount } from '@velox/core/models';
import { testConnection } from '@velox/core/outreach/accounts';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({
  address: z.string().trim().toLowerCase().email().max(200),
  displayName: z.string().trim().min(1).max(80).default('Ahmed | VELOX'),
  appPassword: z.string().min(8).max(100),
});

/** Add a sending account. The SMTP + IMAP logins are tested first; the app password is stored encrypted only. */
export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, schema);
  if (await EmailAccount.exists({ address: input.address })) throw new ApiError(409, 'That account has already been added');
  if (!process.env.ENCRYPTION_KEY) throw new ApiError(500, 'ENCRYPTION_KEY is not set, so the app password cannot be stored safely');

  const test = await testConnection(input.address, input.appPassword);
  if (!test.smtp || !test.imap) {
    throw new ApiError(
      400,
      `Connection test failed (SMTP ${test.smtp ? 'ok' : 'failed'}, IMAP ${test.imap ? 'ok' : 'failed'}). ${test.error ?? ''} Check that 2-Step Verification is on, you used an App Password, and IMAP is enabled in Gmail settings.`.trim(),
    );
  }
  const account = await EmailAccount.create({
    address: input.address,
    displayName: input.displayName,
    appPasswordEncrypted: encryptSecret(input.appPassword.replace(/\s+/g, '')),
    startedAt: new Date(),
    status: 'active',
  });
  return { ok: true, id: String(account._id) };
});
