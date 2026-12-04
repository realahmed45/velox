/** @jsxRuntime automatic @jsxImportSource react */
import { Line, Link, Path, renderToBuffer, Svg, Text, View, Circle } from '@react-pdf/renderer';
import { ENGINE_LABELS } from '@velox/core/config';
import { PLANS } from '@velox/core/config/pricing';
import type { MonthlyReportData } from '@velox/core/delivery/clients';
import { C, fmtDate, s, safe, Shell, Stat, Table } from './theme';

const label = (engine: string) => (ENGINE_LABELS as Record<string, string>)[engine] ?? engine;

function ScoreChart({ history }: { history: Array<{ date: Date; score: number }> }) {
  const W = 515;
  const H = 140;
  const pad = { l: 28, r: 10, t: 10, b: 20 };
  const x = (i: number) => pad.l + (history.length <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (history.length - 1));
  const y = (v: number) => pad.t + ((100 - v) * (H - pad.t - pad.b)) / 100;
  const path = history.map((h, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(h.score).toFixed(1)}`).join(' ');
  return (
    <View>
      <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        {[0, 25, 50, 75, 100].map((v) => (
          <Line key={v} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={C.line} strokeWidth={0.5} />
        ))}
        {history.length > 1 && <Path d={path} stroke={C.gold} strokeWidth={2} fill="none" />}
        {history.map((h, i) => (
          <Circle key={i} cx={x(i)} cy={y(h.score)} r={2.5} fill={C.ink} />
        ))}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: pad.l }}>
        <Text style={s.small}>{fmtDate(history[0]?.date)}</Text>
        <Text style={s.small}>Score (0-100) per scan</Text>
        <Text style={s.small}>{fmtDate(history[history.length - 1]?.date)}</Text>
      </View>
    </View>
  );
}

export async function renderMonthlyReport(data: MonthlyReportData): Promise<Buffer> {
  const name = data.business?.name ?? data.client.email;
  const change = data.scoreStart != null && data.scoreEnd != null ? data.scoreEnd - data.scoreStart : null;
  const plan = PLANS[data.client.plan];
  const doc = (
    <Shell title={`Monthly report - ${name}`} meta={`Monthly report - ${fmtDate(data.periodStart)} to ${fmtDate(data.periodEnd)}`}>
      <Text style={s.h1}>{safe(name)}</Text>
      <Text style={s.sub}>
        {safe(plan.name)} plan - {fmtDate(data.periodStart)} to {fmtDate(data.periodEnd)}
      </Text>

      <View style={s.statRow}>
        <Stat value={data.scoreStart != null ? `${data.scoreStart}` : 'n/a'} label="Score at start of period" />
        <Stat value={data.scoreEnd != null ? `${data.scoreEnd}` : 'n/a'} label="Score now" />
        <Stat value={change != null ? `${change >= 0 ? '+' : ''}${change}` : 'n/a'} label="Change" />
        <Stat value={String(data.completed.length)} label="Tasks completed" last />
      </View>
      <Text style={s.small}>Score = the share of tracked AI answers that named your business. AI answers vary, so we judge progress by the trend across weekly scans.</Text>

      <Text style={s.h2}>Score over time</Text>
      {data.history.length ? <ScoreChart history={data.history} /> : <Text style={s.p}>No completed scans yet. Your first scan runs as soon as onboarding is complete.</Text>}

      <Text style={s.h2}>AI tools that mention you now</Text>
      {data.engines.length ? (
        <Table
          columns={[{ label: 'AI tool', flex: 3 }, { label: 'Mentioned you', flex: 2, align: 'right' }, { label: 'Share', flex: 1, align: 'right' }]}
          rows={data.engines.map((e) => [label(e.engine), `${e.mentions} of ${e.total} answers`, `${Math.round((100 * e.mentions) / Math.max(1, e.total))}%`])}
        />
      ) : (
        <Text style={s.p}>No scan data yet.</Text>
      )}

      <Text style={s.h2}>Competitors AI recommends</Text>
      {data.competitors.length ? (
        <Table columns={[{ label: 'Business', flex: 5 }, { label: 'Mentions in latest scan', flex: 2, align: 'right' }]} rows={data.competitors.map((c) => [c.name, String(c.mentions)])} />
      ) : (
        <Text style={s.p}>No competitor data yet.</Text>
      )}

      <Text style={s.h2}>Work completed this period</Text>
      {data.completed.length ? (
        data.completed.map((t) => (
          <View key={t.id} style={s.row} wrap={false}>
            <Text style={{ flex: 5, paddingRight: 6 }}>{safe(t.title)}</Text>
            <Text style={{ flex: 1.5, color: C.muted }}>{fmtDate(t.completedAt)}</Text>
            {t.proofUrl && /^https?:\/\//.test(t.proofUrl) ? (
              <Link src={t.proofUrl} style={{ flex: 1, color: C.goldDark, textAlign: 'right' }}>
                Proof
              </Link>
            ) : (
              <Text style={{ flex: 1 }} />
            )}
          </View>
        ))
      ) : (
        <Text style={s.p}>No tasks were marked complete in this period.</Text>
      )}

      <Text style={s.h2}>Plan for next month</Text>
      {data.upcoming.length ? (
        <Table columns={[{ label: 'Task', flex: 5 }, { label: 'Due', flex: 1.5, align: 'right' }]} rows={data.upcoming.map((t) => [t.title, fmtDate(t.dueDate)])} />
      ) : (
        <Text style={s.p}>All current tasks are complete. We continue weekly tracking and monitoring.</Text>
      )}
    </Shell>
  );
  return renderToBuffer(doc);
}
