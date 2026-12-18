// CSV export. Observed on the original: every cell quoted, arrays joined with ",", booleans as true/false,
// null as "". The header is the union of row keys in first-seen order (the live export also carries `lp_via`).
const cell = v => {
  if (v == null) return '""';
  const s = Array.isArray(v) ? v.map(x => (x && typeof x === 'object' ? JSON.stringify(x) : x)).join(',')
    : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return '"' + s.replace(/"/g, '""') + '"';
};

export function rowsToCsv(rows) {
  const cols = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  if (rows.length && !cols.includes('lp_via')) cols.push('lp_via');
  return [cols.map(cell).join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n') + '\n';
}
