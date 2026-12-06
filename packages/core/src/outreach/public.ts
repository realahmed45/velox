// What the two public pages need (unsubscribe). Nothing here needs a login.
import { readUnsubscribeToken } from '../crypto';
import { OutboundEmail, Prospect } from '../models/index';
import { suppress } from './suppress';

/** The unsubscribe link: permanent, and for the whole agency. True when the token is one we issued. */
export async function unsubscribeByToken(token: string): Promise<boolean> {
  const prospectId = readUnsubscribeToken(token);
  if (!prospectId) return false;
  const prospect = await Prospect.findById(prospectId);
  if (!prospect) return true; // already gone: nothing left to email
  if (prospect.email) await suppress(prospect.email, 'unsubscribe', { wholeDomain: true });
  const sent = await OutboundEmail.find({ prospectId: prospect._id }).distinct('toAddress');
  for (const address of sent) await suppress(String(address), 'unsubscribe', { wholeDomain: true });
  await OutboundEmail.updateMany({ prospectId: prospect._id, status: 'scheduled' }, { $set: { status: 'cancelled', error: 'unsubscribed' } });
  if (prospect.status !== 'converted') {
    prospect.status = 'unsubscribed';
    await prospect.save();
  }
  return true;
}
