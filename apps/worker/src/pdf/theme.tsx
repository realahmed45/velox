/** @jsxRuntime automatic @jsxImportSource react */
import { Document, Font, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';

// Never split business names or domains with hyphens.
Font.registerHyphenationCallback((word) => [word]);

export const C = { ink: '#16161a', gold: '#c5a358', goldDark: '#8a6d2f', text: '#26262c', muted: '#6f6b63', line: '#dcd8cf', paper: '#ffffff', tint: '#f6f3ec', ok: '#2e7d32', bad: '#b3402e' };

export const s = StyleSheet.create({
  page: { paddingTop: 84, paddingBottom: 50, paddingHorizontal: 0, fontFamily: 'Helvetica', fontSize: 9, color: C.text, lineHeight: 1.4 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, height: 68, backgroundColor: C.ink, paddingVertical: 0, paddingHorizontal: 40, borderBottomWidth: 3, borderBottomColor: C.gold, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: C.gold, fontFamily: 'Helvetica-Bold', fontSize: 18, letterSpacing: 4, lineHeight: 1.2 },
  headerMeta: { color: '#b9b4a8', fontSize: 9 },
  body: { paddingHorizontal: 40 },
  h1: { fontFamily: 'Helvetica-Bold', fontSize: 20, lineHeight: 1.25, color: C.ink, marginBottom: 4 },
  sub: { fontSize: 10.5, color: C.muted, marginBottom: 18 },
  h2: { fontFamily: 'Helvetica-Bold', fontSize: 13, lineHeight: 1.3, color: C.ink, marginTop: 12, marginBottom: 6, paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: C.gold },
  p: { marginBottom: 6 },
  small: { fontSize: 8.5, color: C.muted },
  bold: { fontFamily: 'Helvetica-Bold' },
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: C.line, paddingVertical: 5 },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 8, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  statRow: { flexDirection: 'row', marginBottom: 6 },
  stat: { flex: 1, backgroundColor: C.tint, padding: 12, marginRight: 8, borderLeftWidth: 3, borderLeftColor: C.gold },
  statValue: { fontFamily: 'Helvetica-Bold', fontSize: 16, lineHeight: 1.2, color: C.ink },
  statLabel: { fontSize: 8, lineHeight: 1.4, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4 },
  footer: { position: 'absolute', bottom: 22, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8, color: C.muted, borderTopWidth: 0.5, borderTopColor: C.line, paddingTop: 8 },
  callout: { backgroundColor: C.ink, padding: 16, marginTop: 20 },
  calloutTitle: { color: C.gold, fontFamily: 'Helvetica-Bold', fontSize: 12, lineHeight: 1.3, marginBottom: 4 },
  calloutText: { color: '#e8e4da', fontSize: 9.5 },
});

/** Built-in PDF fonts only cover Latin-1; replace the few symbols we might receive from AI answers. */
export const safe = (v: unknown): string =>
  String(v ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ]/g, '');

export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

export function Shell({ title, meta, children }: { title: string; meta: string; children: ReactNode }) {
  return (
    <Document title={safe(title)} author="VELOX" creator="VELOX">
      <Page size="A4" style={s.page}>
        <View style={s.header} fixed>
          <Text style={s.brand}>VELOX</Text>
          <Text style={s.headerMeta}>{safe(meta)}</Text>
        </View>
        <View style={s.body}>{children}</View>
        <View style={s.footer} fixed>
          <Text>VELOX - velox.click - an estimate from public information, to be confirmed on a call</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export function Stat({ value, label, last }: { value: string; label: string; last?: boolean }) {
  return (
    <View style={[s.stat, last ? { marginRight: 0 } : {}]}>
      <Text style={s.statValue}>{safe(value)}</Text>
      <Text style={s.statLabel}>{safe(label)}</Text>
    </View>
  );
}

export function Table({ columns, rows }: { columns: Array<{ label: string; flex: number; align?: 'left' | 'right' | 'center' }>; rows: string[][] }) {
  return (
    <View>
      <View style={[s.row, { borderBottomColor: C.muted }]}>
        {columns.map((c, i) => (
          <Text key={i} style={[s.th, { flex: c.flex, textAlign: c.align ?? 'left' }]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((r, ri) => (
        <View key={ri} style={s.row} wrap={false}>
          {r.map((cell, ci) => (
            <Text key={ci} style={{ flex: columns[ci].flex, textAlign: columns[ci].align ?? 'left', paddingRight: 6 }}>
              {safe(cell)}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
