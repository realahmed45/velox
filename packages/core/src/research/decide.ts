// The qualify-or-skip decision for one agency, from what is already stored. No network: safe to call from the dashboard.
import { Agency, Client, Contact, CostEstimate, getSettings, Prospect, Suppression, Tool, ToolDetection, type AgencyDoc } from '../models/index';
import { addressScore, isPersonalAddress } from '../outreach/suppress';
import { buildEstimate, moneySkipReason } from './estimate';
import { parseSizeBand, sizeSkipReason } from './size';

/**
 * Applies the briefing's rules to what is stored for the agency and saves the estimate and the outcome.
 * Runs at the end of research, and again whenever the headcount is corrected by hand (no pages are re-read).
 */
export async function decide(agencyId: unknown): Promise<{ status: string; skipReason: string; replaceableMonthlyUsd: number | null }> {
  const agency = await Agency.findById(agencyId).lean();
  if (!agency) throw new Error('Agency not found');
  const [tools, detections, settings] = await Promise.all([Tool.find({}).lean(), ToolDetection.find({ agencyId: agency._id }).lean(), getSettings()]);

  let estimate = null;
  if (agency.headcountEstimate) {
    estimate = buildEstimate(agency.headcountEstimate, detections.filter((d) => d.priced !== false), tools);
    await CostEstimate.updateOne({ agencyId: agency._id }, { $set: estimate }, { upsert: true });
  } else {
    await CostEstimate.deleteOne({ agencyId: agency._id });
  }

  const domain = agency.domain;
  const isClient = domain ? await Client.exists({ domain }) : null;
  const suppressed = domain ? await Suppression.exists({ domain }) : null;
  const detectedPhase1 = (estimate?.lines ?? []).some((l) => l.source === 'detected' && l.replaceable);
  const onZoho = detections.some((d) => d.toolKey === 'zoho');

  let status: AgencyDoc['status'] = 'qualified';
  let skipReason = '';
  if (isClient) skipReason = 'Already a client';
  else if (suppressed) skipReason = 'On the do-not-contact list';
  else if (agency.holdingGroup) skipReason = `Part of a larger group: ${agency.holdingGroup}`;
  else if (agency.internalToolsSignal && settings.skipInternalTools !== false) skipReason = `Signs of an in-house tools or IT team: “${agency.internalToolsSignal.slice(0, 120)}”`;
  else if (!agency.headcountEstimate) {
    status = 'researched';
    skipReason = 'Team size not found on the website. Enter the headcount (or a size band) to finish the estimate.';
  } else if ((skipReason = sizeSkipReason(agency.headcountEstimate, agency.sizeBand, agency.headcountConfidence))) {
    /* size rule */
  } else if (onZoho && !detectedPhase1) skipReason = 'Appears to run on a low-cost Zoho stack; none of the tools we replace were found';
  else skipReason = moneySkipReason(estimate!);
  if (skipReason && status === 'qualified') status = 'skipped';
  // Ahmed's own decision wins over the rules (never for clients or the do-not-contact list).
  if (agency.manualDecision === 'skipped') [status, skipReason] = ['skipped', 'Skipped by hand'];
  else if (agency.manualDecision === 'qualified' && !isClient && !suppressed) [status, skipReason] = ['qualified', skipReason ? `Qualified by hand. The rules said: ${skipReason}` : ''];

  await Agency.updateOne({ _id: agency._id }, { $set: { status, skipReason } });

  // The prospect record is what Phase 3 writes an email for. Never touch one that is already in outreach.
  const prospect = await Prospect.findOne({ agencyId: agency._id }).lean();
  const untouched = !prospect || prospect.status === 'qualified' || prospect.status === 'skipped';
  // A draft that has not been queued is withdrawn when the agency stops qualifying (skipped by hand, now a client…).
  if (prospect && (prospect.status === 'draft' || prospect.status === 'approved') && status !== 'qualified') {
    await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'skipped', skipReason } });
  } else if (untouched) {
    if (status === 'qualified') {
      // The general or new-business inbox first, then a named person. Never HR, press, accounts or support.
      const contacts = await Contact.find({ agencyId: agency._id, verifiedMx: true }).sort({ createdAt: 1 }).lean();
      const contact = contacts.filter((c) => addressScore(c.email) > 0 && !isPersonalAddress(c.email)).sort((a, b) => addressScore(b.email) - addressScore(a.email))[0];
      await Prospect.updateOne({ agencyId: agency._id }, { $set: { status: 'qualified', skipReason: '', contactId: contact?._id ?? null, email: contact?.email ?? '' } }, { upsert: true });
    } else if (prospect) {
      await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'skipped', skipReason } });
    }
  }
  return { status, skipReason, replaceableMonthlyUsd: estimate?.replaceableBaseUsd ?? null };
}
