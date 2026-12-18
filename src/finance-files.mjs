import { sheets, plainTable, saveFile, delimited } from './noon-files.mjs'
import { required, mapField } from './finance.mjs'
export async function reportFile(file, kind) {
  if (!file || file.size > 8 * 1024 * 1024) throw Error('fileSize')
  const ext = file.name.split('.').at(-1).toLowerCase()
  if (!['csv', 'tsv', 'xlsx'].includes(ext)) throw Error('nHeader')
  const docs =
    ext === 'xlsx'
      ? sheets(new Uint8Array(await file.arrayBuffer()), true)
      : [plainTable(await file.text(), ext === 'tsv' ? '\t' : ',', true)]
  const tables = []
  for (const doc of docs) {
    let best
    for (const row of doc.rows.slice(0, 40)) {
      if (row.values.length < 2 || row.values.length > 180) continue
      const header = row.values.map((x) => x.trim())
      const mapping = header.map((x) => mapField(kind, x))
      const score =
        mapping.filter(Boolean).length + mapping.filter((k) => required[kind].includes(k)).length * 3
      if (!best || score > best.score) best = { header, mapping, score, sheet: doc.sheet, line: row.n }
    }
    if (best) {
      const rows = doc.rows.filter((x) => x.n > best.line && x.values.some((v) => v.trim()))
      if (rows.length) tables.push({ ...best, rows })
    }
  }
  if (!tables.length) throw Error('nEmpty')
  return tables.sort((a, b) => b.score - a.score)
}
export function mapReport(table, mapping, kind) {
  const cols = mapping.filter(Boolean)
  if (!required[kind].every((k) => cols.includes(k)) || new Set(cols).size !== cols.length)
    throw Error('nHeader')
  if (table.rows.length > 5000) throw Error('fileSize')
  return table.rows.map(({ values, n }) => {
    if (values.length > mapping.length && values.slice(mapping.length).some(Boolean)) throw Error('nHeader')
    const r = { _line: n }
    mapping.forEach((k, i) => {
      if (k) r[k] = String(values[i] ?? '').trim()
    })
    return r
  })
}
export function safeCsv(rows) {
  return delimited(
    rows.map((row) =>
      row.map((v) =>
        typeof v === 'string' && /^[\s\uFEFF]*[=+@-]/.test(v) && !/^[-+]\d+(\.\d+)?$/.test(v) ? "'" + v : v,
      ),
    ),
  )
}
export function outputCsv(name, rows) {
  saveFile(name + '.csv', safeCsv(rows))
}
