'use client';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface ScorePoint {
  date: string; // ISO
  score: number;
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export default function ScoreChart({ points }: { points: ScorePoint[] }) {
  const data = points.map((p) => ({ ...p, label: fmt(p.date) }));
  return (
    <div className="h-64 w-full" role="img" aria-label={`AI visibility score over time. Latest score ${points[points.length - 1]?.score ?? 0} out of 100.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
          <CartesianGrid stroke="#26262c" vertical={false} />
          <XAxis dataKey="label" stroke="#77736a" tick={{ fontSize: 11, fill: '#a8a397' }} tickLine={false} axisLine={{ stroke: '#34343c' }} minTickGap={24} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#77736a" tick={{ fontSize: 11, fill: '#a8a397' }} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ stroke: '#34343c' }}
            contentStyle={{ background: '#151518', border: '1px solid #c5a358', borderRadius: 0, fontSize: 12 }}
            labelStyle={{ color: '#a8a397' }}
            itemStyle={{ color: '#f3efe6' }}
            formatter={(value) => [`${value} / 100`, 'Score']}
          />
          <Line type="linear" dataKey="score" stroke="#c5a358" strokeWidth={2} dot={{ r: 3, fill: '#c5a358', strokeWidth: 0 }} activeDot={{ r: 5, fill: '#e2cc8f', strokeWidth: 0 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
