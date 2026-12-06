// Loads the research data (data/agencies_tools.csv and data/opensource_replacements.csv) into MongoDB.
// The CSVs are the source of truth for prices and replacements, so every column is kept as written (`raw`);
// the few fields the code needs are picked out by column name.
import fs from 'node:fs';
import path from 'node:path';
import { Replacement, Settings, Tool } from '../models/index';
import { offerFor, toolGroup } from '../config/index';
import { parseCsv, slug } from './csv';
import { parsePriceRange, parseSignatures, seatPriceIsAddOn } from './signatures';

export const TOOLS_FILE = 'agencies_tools.csv';
export const REPLACEMENTS_FILE = 'opensource_replacements.csv';

/** Projects whose licences forbid hosting them for clients (briefing, licence rules). */
const NOT_FOR_CLIENTS = /^(outline|invoice ?ninja|windmill|affine|n8n|atrium|cal\.(com|diy))\b/i;

type Row = Record<string, string>;
/** First column whose header matches one of the patterns. */
function pick(row: Row, patterns: RegExp[]): { column: string; value: string } | null {
  for (const p of patterns) {
    const column = Object.keys(row).find((h) => p.test(h));
    if (column) return { column, value: row[column] };
  }
  return null;
}

export interface ImportReport {
  file: string;
  found: boolean;
  rows: number;
  imported: number;
  /** Which CSV column was used for each field, so a wrong match is visible at a glance. */
  columnsUsed: Record<string, string>;
  /** Fields the code wanted but found no column for. */
  missing: string[];
  problems: string[];
}

const TOOL_FIELDS: Record<string, RegExp[]> = {
  name: [/^(tool|name|tool[_ ]name|product|saas)$/i, /name/i],
  category: [/^category$/i, /categor/i],
  pricePerSeat: [/price.*(seat|user)|(seat|user).*price|per[_ ](seat|user)/i],
  flatMonthly: [/flat|price.*(month|mo)\b(?!.*(seat|user))/i],
  replacement: [/^replacement$/i, /replace[_ ]with/i],
  replacementType: [/replacement[_ ]type/i],
  priceCheckedAt: [/checked|verified|as[_ ]of/i],
};
const REPLACEMENT_FIELDS: Record<string, RegExp[]> = {
  name: [/^(project|name|tool|software|replacement)$/i, /name|project/i],
  replaces: [/replaces|instead[_ ]of|alternative[_ ]to/i],
  licence: [/licen[cs]e(?!.*(ok|check|allow))/i, /licen[cs]e/i],
  allowed: [/allowed|ok[_ ]for|can[_ ]host|hosting[_ ]ok|licen[cs]e[_ ](ok|check)/i],
};

function mapRow(row: Row, fields: Record<string, RegExp[]>) {
  const used: Record<string, string> = {};
  const values: Record<string, string> = {};
  for (const [field, patterns] of Object.entries(fields)) {
    const hit = pick(row, patterns);
    if (hit) {
      used[field] = hit.column;
      values[field] = hit.value;
    }
  }
  return { used, values };
}

export async function importTools(csvText: string | null): Promise<ImportReport> {
  const report: ImportReport = { file: TOOLS_FILE, found: csvText !== null, rows: 0, imported: 0, columnsUsed: {}, missing: [], problems: [] };
  if (csvText === null) return report;
  const rows = parseCsv(csvText);
  report.rows = rows.length;
  if (!rows.length) {
    report.problems.push('The file has no data rows.');
    return report;
  }
  report.columnsUsed = mapRow(rows[0], TOOL_FIELDS).used;
  report.missing = Object.keys(TOOL_FIELDS).filter((f) => !report.columnsUsed[f]);
  if (!report.columnsUsed.name) {
    report.problems.push(`No column holds the tool name. Columns found: ${Object.keys(rows[0]).join(', ')}`);
    return report;
  }
  const keys: string[] = [];
  for (const [i, row] of rows.entries()) {
    const { values } = mapRow(row, TOOL_FIELDS);
    const key = slug(values.name ?? '');
    if (!key) {
      report.problems.push(`Row ${i + 2}: no tool name, skipped.`);
      continue;
    }
    if (keys.includes(key)) {
      report.problems.push(`Row ${i + 2}: "${values.name}" appears twice; the later row wins.`);
    }
    keys.push(key);
    const seatPrice = parsePriceRange(values.pricePerSeat);
    const flatPrice = parsePriceRange(values.flatMonthly);
    // Seats × price unless the tool is sold flat, or its per-seat figure is only the price of an extra seat.
    const pricing = seatPrice && !(flatPrice && seatPriceIsAddOn(values.pricePerSeat)) ? 'seat' : flatPrice ? 'flat' : 'none';
    const { offer, replacement } = offerFor(values.name, values.replacementType);
    const signatures = parseSignatures(row);
    await Tool.updateOne(
      { key },
      {
        $set: {
          key,
          name: values.name,
          category: values.category ?? '',
          group: toolGroup(values.category ?? ''),
          pricePerSeatUsd: seatPrice?.base ?? null,
          flatMonthlyUsd: flatPrice?.base ?? null,
          seatPrice,
          flatPrice,
          pricing,
          offer,
          replaceable: offer === 'phase1',
          // The briefing's Phase 1 table decides what we install; the CSV's own suggestion is kept for the rest.
          replacement: offer === 'phase1' ? replacement : offer === 'never' ? '' : (values.replacement ?? ''),
          signatures,
          detectionDnsTxt: [...signatures.txt, ...signatures.spf.map((h) => `SPF ${h}`), ...signatures.mx.map((h) => `MX ${h}`), ...signatures.cname.map((h) => `CNAME ${h.host}`)],
          detectionScriptHosts: [...signatures.scriptHosts.map((h) => h.host + (h.path ?? '')), ...signatures.urlContains],
          priceCheckedAt: values.priceCheckedAt ?? '',
          raw: row,
        },
      },
      { upsert: true },
    );
    report.imported++;
  }
  // The CSV is the source of truth: tools that are no longer in it are removed.
  await Tool.deleteMany({ key: { $nin: keys } });
  return report;
}

export async function importReplacements(csvText: string | null): Promise<ImportReport> {
  const report: ImportReport = { file: REPLACEMENTS_FILE, found: csvText !== null, rows: 0, imported: 0, columnsUsed: {}, missing: [], problems: [] };
  if (csvText === null) return report;
  const rows = parseCsv(csvText);
  report.rows = rows.length;
  if (!rows.length) {
    report.problems.push('The file has no data rows.');
    return report;
  }
  report.columnsUsed = mapRow(rows[0], REPLACEMENT_FIELDS).used;
  report.missing = Object.keys(REPLACEMENT_FIELDS).filter((f) => !report.columnsUsed[f]);
  if (!report.columnsUsed.name) {
    report.problems.push(`No column holds the project name. Columns found: ${Object.keys(rows[0]).join(', ')}`);
    return report;
  }
  const keys: string[] = [];
  for (const [i, row] of rows.entries()) {
    const { values } = mapRow(row, REPLACEMENT_FIELDS);
    const key = slug(values.name ?? '');
    if (!key) {
      report.problems.push(`Row ${i + 2}: no project name, skipped.`);
      continue;
    }
    keys.push(key);
    // Never trust the CSV alone for the projects the briefing forbids.
    const allowed = NOT_FOR_CLIENTS.test(values.name) ? false : values.allowed !== undefined ? /^(y|yes|true|1|ok|allowed)\b/i.test(values.allowed.trim()) : true;
    await Replacement.updateOne({ key }, { $set: { key, name: values.name, replaces: values.replaces ?? '', licence: values.licence ?? '', allowedForClients: allowed, raw: row } }, { upsert: true });
    report.imported++;
  }
  await Replacement.deleteMany({ key: { $nin: keys } });
  return report;
}

const read = (dir: string, file: string) => {
  const p = path.join(dir, file);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
};

/** Looks for the data folder next to the repo root (works from the root and from apps/*). */
export function findDataDir(): string {
  for (const dir of [process.cwd(), path.resolve(process.cwd(), '..'), path.resolve(process.cwd(), '../..')]) {
    const candidate = path.join(dir, 'data');
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(candidate) && fs.existsSync(path.join(dir, 'apps'))) return candidate;
  }
  return path.resolve(process.cwd(), 'data');
}

/** Job data.import — loads both files from the data folder (or the given texts, when uploaded from the dashboard). */
export async function importData(input: { toolsCsv?: string | null; replacementsCsv?: string | null } = {}): Promise<{ tools: ImportReport; replacements: ImportReport }> {
  const dir = findDataDir();
  const tools = await importTools(input.toolsCsv !== undefined ? input.toolsCsv : read(dir, TOOLS_FILE));
  const replacements = await importReplacements(input.replacementsCsv !== undefined ? input.replacementsCsv : read(dir, REPLACEMENTS_FILE));
  if (tools.imported || replacements.imported) {
    await Settings.updateOne({ key: 'global' }, { $set: { dataImportedAt: new Date(), dataImportSummary: `${tools.imported} tools, ${replacements.imported} replacements` } }, { upsert: true });
  }
  return { tools, replacements };
}
