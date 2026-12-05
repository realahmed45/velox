/** Small CSV reader (RFC 4180: quoted cells, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const filled = rows.filter((r) => r.some((v) => v.trim() !== ''));
  if (!filled.length) return [];
  const header = filled[0].map((h) => h.trim());
  return filled.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** "$12.50 / seat" → 12.5. Null when the cell has no number. */
export function firstNumber(cell: string | undefined): number | null {
  const m = (cell ?? '').replace(/,(?=\d{3}\b)/g, '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** "a.com; b.com | c.com" → ["a.com", "b.com", "c.com"] */
export const splitList = (cell: string | undefined) =>
  (cell ?? '')
    .split(/[;|\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);

export const truthy = (cell: string | undefined) => /^(y|yes|true|1|replace|replaceable)\b/i.test((cell ?? '').trim());
