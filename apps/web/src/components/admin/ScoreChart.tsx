'use client';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** AI visibility score over time (one point per finished scan). */
export function ScoreChart({ points }: { points: Array<{ date: string; score: number }> }) {
  if (points.length === 0) return <p className="py-6 text-center text-sm text-bone-dim">No finished scans yet.</p>;
  const data = points.map((p) => ({
    score: p.score,
    label: new Date(p.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
  }));
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
          <CartesianGrid stroke="#26262c" vertical={false} />
          <XAxis dataKey="label" stroke="#77736a" tick={{ fontSize: 11, fill: '#a8a397' }} tickLine={false} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#77736a" tick={{ fontSize: 11, fill: '#a8a397' }} tickLine={false} />
          <Tooltip
            contentStyle={{ background: '#151518', border: '1px solid #34343c', borderRadius: 0, fontSize: 12 }}
            labelStyle={{ color: '#a8a397' }}
            itemStyle={{ color: '#c5a358' }}
          />
          <Line type="monotone" dataKey="score" name="Score" stroke="#c5a358" strokeWidth={2} dot={{ r: 3, fill: '#c5a358' }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
