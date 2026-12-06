import { Agency, Contact, OutboundEmail, Prospect } from '@velox/core/models';
import { loadProspect } from '@velox/core/outreach/facts';
import { blockReason } from '@velox/core/outreach/sender';
import { cleanBody, cleanSubject, draftProblems } from '@velox/core/outreach/writer';
import { enqueue } from '@velox/core/queue';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z.object({
  action: z.enum(['save', 'approve', 'unapprove', 'redraft', 'cancel', 'email', 'estimate']),
  subject: z.string().max(200).optional(),
  body: z.string().max(6000).optional(),
  email: z.string().max(200).optional(),
});

/** Everything Ahmed can do with one prospect's email. The id in the address is the agency's. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, schema);
  const agency = await Agency.findById(assertId(id)).select('_id domain').lean();
  if (!agency) throw new ApiError(404, 'Not found');
  const prospect = await Prospect.findOne({ agencyId: agency._id });
  if (!prospect) throw new ApiError(400, 'This agency is not qualified, so there is no email to work on. Qualify it first.');
  const before = ['qualified', 'draft', 'approved'].includes(prospect.status);

  if (input.action === 'redraft') {
    if (!before) throw new ApiError(400, `Already ${prospect.status.replace(/_/g, ' ')}: a new draft cannot be written.`);
    await Prospect.updateOne({ _id: prospect._id }, { $set: { draftError: '' } });
    await enqueue('writer.draft', { prospectId: String(prospect._id) }, { unique: true, maxAttempts: 2 });
    return { ok: true };
  }
  if (input.action === 'estimate') {
    await enqueue('estimate.pdf', { prospectId: String(prospect._id) }, { unique: true, maxAttempts: 2 });
    return { ok: true };
  }
  if (input.action === 'email') {
    if (!before) throw new ApiError(400, 'The address cannot be changed after the email is queued.');
    const email = (input.email ?? '').toLowerCase().trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(400, 'That is not an email address.');
    // Only addresses the agency itself published: one of the saved contacts, or an address on its own domain.
    if (email && !(await Contact.exists({ agencyId: agency._id, email })) && email.split('@')[1] !== agency.domain) {
      throw new ApiError(400, `Use an address the agency publishes on its own website (one ending in @${agency.domain}). Addresses are never guessed.`);
    }
    const contact = email ? await Contact.findOne({ agencyId: agency._id, email }).select('_id').lean() : null;
    prospect.email = email;
    prospect.contactId = contact?._id ?? null;
    await prospect.save();
    return { ok: true };
  }
  if (input.action === 'cancel') {
    // Take a queued email back out, as long as it has not gone.
    const res = await OutboundEmail.updateMany({ prospectId: prospect._id, status: 'scheduled' }, { $set: { status: 'cancelled', error: 'cancelled by hand' } });
    if (prospect.status === 'queued') {
      prospect.status = 'draft';
      if (prospect.draft) prospect.draft.approvedAt = null;
      await prospect.save();
    }
    return { ok: true, cancelled: res.modifiedCount };
  }
  if (input.action === 'unapprove') {
    if (prospect.status !== 'approved') throw new ApiError(400, 'This draft is not waiting as approved.');
    prospect.status = 'draft';
    if (prospect.draft) prospect.draft.approvedAt = null;
    await prospect.save();
    return { ok: true };
  }

  // save / approve
  if (!before) throw new ApiError(400, `Already ${prospect.status.replace(/_/g, ' ')}: the draft can no longer be changed.`);
  const subject = cleanSubject(input.subject ?? prospect.draft?.subject ?? '');
  const text = cleanBody(input.body ?? prospect.draft?.body ?? '');
  if (!subject || text.length < 40) throw new ApiError(400, 'The email needs a subject and a body.');
  const edited = !!prospect.draft && (subject !== prospect.draft.subject || text !== prospect.draft.body);
  const { facts } = await loadProspect(prospect._id);
  // After an edit the checks run again, as advice: Ahmed's own wording is his decision.
  const problems = facts ? draftProblems(facts, { subject, body: text }, 0) : [];
  const approve = input.action === 'approve';
  if (approve) {
    const reason = await blockReason(prospect.email, prospect, 0);
    if (reason) throw new ApiError(400, `Cannot be approved: ${reason}.`);
  }
  prospect.draft = {
    subject,
    body: text,
    edited: edited || !!prospect.draft?.edited,
    approvedAt: approve ? new Date() : null,
    writtenAt: prospect.draft?.writtenAt ?? new Date(),
    source: prospect.draft?.source ?? 'hand',
    problems,
  };
  prospect.status = approve ? 'approved' : 'draft';
  await prospect.save();
  return { ok: true, problems };
});
