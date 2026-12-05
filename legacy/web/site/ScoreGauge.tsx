/** Semi-circular 0–100 gauge drawn with plain SVG. */
export function ScoreGauge({ score, size = 240, label = 'AI visibility score' }: { score: number; size?: number; label?: string }) {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const r = 90;
  const length = Math.PI * r;
  const color = s >= 60 ? '#5fae7a' : s >= 25 ? '#d9a441' : '#d9604c';
  return (
    <figure className="flex flex-col items-center" role="img" aria-label={`${label}: ${s} out of 100`}>
      <svg width={size} height={size * 0.6} viewBox="0 0 220 132">
        <path d="M20 115 A90 90 0 0 1 200 115" fill="none" stroke="#26262c" strokeWidth="16" />
        <path d="M20 115 A90 90 0 0 1 200 115" fill="none" stroke={color} strokeWidth="16" strokeDasharray={`${(s / 100) * length} ${length}`} />
        <text x="110" y="104" textAnchor="middle" fontSize="54" fontWeight="800" fill="#f3efe6">
          {s}
        </text>
        <text x="110" y="126" textAnchor="middle" fontSize="12" fill="#a8a397" letterSpacing="2">
          OUT OF 100
        </text>
      </svg>
      <figcaption className="eyebrow mt-2">{label}</figcaption>
    </figure>
  );
}
