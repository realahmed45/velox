/** @jsxRuntime automatic @jsxImportSource react */
// The one-page estimate (briefing 2.2 step 7). Made when a prospect asks; Ahmed reads it before it is sent.
import { renderToBuffer, Text, View } from '@react-pdf/renderer';
import { VELOX_PRICING } from '@velox/core/config';
import type { AgencyDoc, CostEstimateDoc, ToolDetectionDoc } from '@velox/core/models';
import { offerRange } from '@velox/core/outreach/facts';
import { fmtDate, s, safe, Shell, Stat, Table } from './theme';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const range = (low: number, high: number) => (Math.round(low) === Math.round(high) ? usd(low) : `${usd(low)} - ${usd(high)}`);
const EVIDENCE: Record<string, string> = { dns_txt: 'DNS record', spf: 'DNS (email)', mx: 'DNS (email)', dkim: 'DNS (email)', subdomain: 'Subdomain', script: 'Website', iframe: 'Website', link: 'Website link', careers: 'Careers page' };

export async function renderEstimate(input: { agency: AgencyDoc; estimate: CostEstimateDoc; detections: ToolDetectionDoc[]; date?: Date }): Promise<Buffer> {
  const { agency, estimate, detections } = input;
  const offer = offerRange(estimate);
  const evidenceFor = new Map(detections.map((d) => [d.toolKey, d]));
  const lines = estimate.lines.filter((l) => l.counted);
  const rows = lines.slice(0, 12).map((l) => {
    const d = evidenceFor.get(l.toolKey);
    const basis =
      l.source === 'assumed'
        ? 'Assumed: typical for an agency this size, not seen'
        : `${l.confidence === 'confirmed' ? 'Found' : 'Likely'}: ${[...new Set((d?.evidence ?? []).map((e) => EVIDENCE[e.type] ?? e.type))].slice(0, 2).join(', ') || 'public signal'}`;
    const seats = l.pricing === 'seat' ? `${l.seats} seats` : 'flat plan';
    const replace = l.offer === 'phase1' ? l.replacement : l.offer === 'never' ? 'Stays as it is' : 'Later, optional';
    return [l.source === 'assumed' ? `${l.category} tool` : l.toolName, basis, seats, range(l.source === 'assumed' ? l.monthlyUsd : l.monthlyLowUsd, l.monthlyHighUsd), replace];
  });

  const doc = (
    <Shell title={`Software cost estimate - ${agency.name}`} meta={`Software cost estimate - ${fmtDate(input.date ?? new Date())}`}>
      <Text style={s.h1}>{safe(agency.name)}</Text>
      <Text style={s.sub}>{safe(`An estimate for a team of about ${estimate.headcount} people, built from public information only`)}</Text>

      <View style={s.statRow}>
        <Stat value={range(offer.billLow, offer.billHigh)} label="Estimated monthly cost of the tools we can replace" />
        <Stat value={range(offer.feeLow, offer.feeHigh)} label="VELOX monthly fee, all included" />
        <Stat value={range(offer.savingLow, offer.savingHigh)} label="Estimated saving per month" last />
      </View>
      <Text style={s.small}>{safe(`Over a year the estimated saving is ${range(offer.savingLow * 12, offer.savingHigh * 12)}. Every figure on this page is an estimate from public list prices, not your real bill.`)}</Text>

      <Text style={s.h2}>The software, and what would replace it</Text>
      <Table
        columns={[
          { label: 'Tool', flex: 2.1 },
          { label: 'How we know', flex: 2.6 },
          { label: 'Seats', flex: 0.9 },
          { label: 'Est. per month', flex: 1.9 },
          { label: 'Open-source replacement', flex: 2.6 },
        ]}
        rows={rows}
      />
      <Text style={[s.small, { marginTop: 6 }]}>
        Seats are worked out from team size (for example, a CRM for the sales and account team only). Tools marked "assumed" were not seen: nearly every agency pays for one, so a typical price is used.
      </Text>

      <Text style={s.h2}>What VELOX does</Text>
      <Text style={s.p}>
        We install ready-made open-source software on a server that belongs to you, move your data across, and then host, back up, update and support it. Your team keeps working the same way, and you own the data.
      </Text>
      <Text style={s.p}>{safe(`Monthly fee: ${VELOX_PRICING.feeShareOfReplacedBill * 100}% of the software bill we replace (minimum ${usd(VELOX_PRICING.minMonthlyUsd)}), including hosting, nightly off-site backups, updates and support.`)}</Text>
      <Text style={s.p}>{safe(`Setup and migration: ${usd(VELOX_PRICING.setupMinUsd)} - ${usd(VELOX_PRICING.setupMaxUsd)} once, depending on how many tools and how much data. 50% upfront.`)}</Text>
      <Text style={s.p}>Guarantee: if your monthly total is not lower than before, the first month is free.</Text>

      <View style={s.callout}>
        <Text style={s.calloutTitle}>This is an estimate, to be confirmed on a call</Text>
        <Text style={s.calloutText}>
          It is based on what can be seen from outside (your website and public DNS records) and on vendors' public list prices. We do not know your real plans, discounts or seat counts. A free 20-minute call with your actual invoices turns this
          into a firm figure. Not replaced: email and office suite, accounting, payroll, SEO and design tools.
        </Text>
      </View>
    </Shell>
  );
  return renderToBuffer(doc);
}
