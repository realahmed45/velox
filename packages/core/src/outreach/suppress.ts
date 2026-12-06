// The do-not-contact list. Checked when an email is queued and again at the moment it is sent.
import { Suppression, type SuppressionDoc } from '../models/index';

/** Personal mailbox providers. We only write to company addresses (briefing 2.6). */
export const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|ymail|icloud|me|mac|aol|btinternet|proton|protonmail|pm|msn|gmx|mail|sky|virginmedia|talktalk)\.[a-z.]+$/i;

export const domainOf = (email: string) => email.toLowerCase().trim().split('@')[1] ?? '';
export const isPersonalAddress = (email: string) => FREE_MAIL.test(domainOf(email));

const BEST_INBOX = /^(hello|hi|hey|info|contact|contactus|enquir(y|ies)|inquir(y|ies)|team|office|mail|studio|sales|newbusiness|new-business|newbiz|business|partnerships?|grow|growth|talk|start|work|projects?)$/;
const WRONG_INBOX = /podcast|career|recruit|reply|(^|[._-])(hr|jobs?|talent|people|press|pr|media|news|podcast|events?|accounts?|finance|billing|invoices?|payments?|support|help|privacy|dpo|gdpr|legal|compliance|no-?reply|donotreply|webmaster|admin|abuse|security|complaints?)([._-]|$)/;

/**
 * How suitable a published address is for a first business email. 3 = the company's general or new-business inbox,
 * 2 = a named person, 0 = a department it should not go to (HR, press, accounts, support): never chosen automatically.
 */
export function addressScore(email: string): 0 | 2 | 3 {
  const local = email.toLowerCase().split('@')[0] ?? '';
  if (WRONG_INBOX.test(local)) return 0;
  return BEST_INBOX.test(local) ? 3 : 2;
}

/** Is this address (or its whole domain) on the do-not-contact list? */
export async function isSuppressed(email: string): Promise<boolean> {
  const address = email.toLowerCase().trim();
  const domain = domainOf(address);
  return !!(await Suppression.exists({ $or: [{ email: address }, ...(domain ? [{ domain }] : [])] }));
}

/**
 * Adds an address to the list, for good. With `wholeDomain` the company's domain is blocked too
 * (used when someone says no or unsubscribes: nobody else at that agency is emailed either).
 * A personal mailbox provider's domain is never blocked as a whole.
 */
export async function suppress(email: string, reason: SuppressionDoc['reason'], opts: { wholeDomain?: boolean } = {}): Promise<void> {
  const address = email.toLowerCase().trim();
  if (!address.includes('@')) return;
  const domain = domainOf(address);
  const set = opts.wholeDomain && domain && !FREE_MAIL.test(domain) ? { domain } : {};
  await Suppression.updateOne({ email: address }, { $setOnInsert: { email: address, reason }, ...(Object.keys(set).length ? { $set: set } : {}) }, { upsert: true });
}
