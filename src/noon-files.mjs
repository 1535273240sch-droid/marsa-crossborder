import { parse } from 'csv-parse/browser/esm/sync'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { parseHeaders, kinds, isUnsafe, common } from './noon.mjs'
const error = (key = 'nHeader') => {
  throw Error(key)
}
function col(n) {
  return (n >= 26 ? col(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26))
}
const number = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
const all = (el, n) => Array.from(el.getElementsByTagNameNS('*', n))
const xml = (data) => {
  if (!data) error()
  const txt = strFromU8(data)
  if (/<!DOCTYPE|<!ENTITY/i.test(txt)) error()
  const doc = new DOMParser().parseFromString(txt, 'application/xml')
  if (doc.querySelector('parsererror')) error()
  return doc
}
const pathFor = (target) => (target.startsWith('/xl/') ? target.slice(1) : 'xl/' + target)
const textOf = (el) =>
  all(el, 't')
    .map((x) => x.textContent)
    .join('')
export function sheets(bytes, finance = false, { plainNumbers = false } = {}) {
  let size = 0,
    count = 0
  const entries = unzipSync(bytes, {
    filter(f) {
      size += f.originalSize
      if (
        ++count > 512 ||
        size > 32 * 1024 * 1024 ||
        /(\.\.|vbaProject|externalLinks|embeddings|activeX)/i.test(f.name)
      )
        error('nBook')
      return true
    },
  })
  const shared = entries['xl/sharedStrings.xml']
    ? all(xml(entries['xl/sharedStrings.xml']), 'si').map(textOf)
    : []
  // Excel stores 10% as 0.1, while price templates use percentage points.
  // Only accept plain decimal formats in this workflow. Existing store reports keep their own conventions.
  let formats = [0]
  if (plainNumbers && entries['xl/styles.xml']) {
    const styles = xml(entries['xl/styles.xml'])
    const xfs = all(styles, 'cellXfs')[0]
    if (xfs) formats = all(xfs, 'xf').map((x) => Number(x.getAttribute('numFmtId') || 0))
  }
  const rel = all(xml(entries['xl/_rels/workbook.xml.rels']), 'Relationship')
  const workbook = xml(entries['xl/workbook.xml'])
  if (
    finance &&
    all(workbook, 'workbookPr').some((e) => ['1', 'true'].includes(e.getAttribute('date1904')))
  )
    error('nBook')
  return all(workbook, 'sheet')
    .filter((s) => !['hidden', 'veryHidden'].includes(s.getAttribute('state')))
    .map((sheet) => {
      const target = rel
        .find((r) => r.getAttribute('Id') === sheet.getAttribute('r:id'))
        ?.getAttribute('Target')
      if (!target || !target.includes('worksheets/')) return null
      const path = pathFor(target),
        doc = xml(entries[path])
      const data = all(doc, 'sheetData')[0]
      if (!data) error()
      const rows = all(data, 'row').map((el, index) => {
        const values = []
        for (const cell of all(el, 'c')) {
          const address = cell.getAttribute('r')?.match(/^([A-Z]{1,3})[0-9]+$/)
          if (!address) error()
          const i = number(address[1])
          if (finance && (all(cell, 'f').length || cell.getAttribute('t') === 'e')) error('nBook')
          const type = cell.getAttribute('t'),
            value = all(cell, 'v')[0]?.textContent || ''
          if (
            plainNumbers &&
            value &&
            (!type || type === 'n') &&
            ![0, 1, 2, 3, 4, 49].includes(formats[Number(cell.getAttribute('s') || 0)])
          )
            error('nBook')
          const v = type === 's' ? shared[+value] : type === 'inlineStr' ? textOf(cell) : value
          if (v || all(cell, 'f').length) {
            if (i >= 420) error()
            values[i] = v || '=FORMULA'
          }
        }
        return {
          el,
          n: Number(el.getAttribute('r') || index + 1),
          values: Array.from(values, (x) => x ?? ''),
        }
      })
      function write(header, cells) {
        if (all(doc, 'sheetProtection').length || all(doc, 'tableParts').length || all(data, 'f').length)
          error('nBook')
        const templates = rows.filter((row) => row.n > header.n)
        if (templates.some((row) => row.values.some(Boolean))) error('nBlank')
        if (
          all(doc, 'mergeCell').some(
            (e) => Number(e.getAttribute('ref').split(':').at(-1).replace(/\D/g, '')) > header.n,
          )
        )
          error('nBook')
        const newDoc = doc.cloneNode(true),
          out = all(newDoc, 'sheetData')[0]
        const original = all(out, 'row')
        const create = (name) => newDoc.createElementNS(out.namespaceURI, name)
        for (const [idx, values] of cells.entries()) {
          const n = header.n + idx + 1
          const existing = original.find((x) => Number(x.getAttribute('r')) === n)
          const tr = existing || create('row')
          tr.setAttribute('r', String(n))
          const prev = all(existing || templates[0]?.el || create('row'), 'c')
          tr.replaceChildren()
          values.forEach((value, i) => {
            const c = create('c'),
              k = col(i)
            const style = prev.find((x) => x.getAttribute('r').replace(/\d/g, '') === k)?.getAttribute('s')
            c.setAttribute('r', k + n)
            if (style) c.setAttribute('s', style)
            if (value !== '') {
              c.setAttribute('t', 'inlineStr')
              const inline = create('is'),
                text = create('t')
              text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
              text.textContent = value
              inline.append(text)
              c.append(inline)
            }
            tr.append(c)
          })
          if (!existing) out.insertBefore(tr, original.find((r) => Number(r.getAttribute('r')) > n) || null)
        }
        all(newDoc, 'dimension')[0]?.setAttribute(
          'ref',
          'A1:' + col(header.values.length - 1) + Math.max(header.n + cells.length, rows.at(-1).n),
        )
        return zipSync({ ...entries, [path]: strToU8(new XMLSerializer().serializeToString(newDoc)) })
      }
      return { sheet: sheet.getAttribute('name'), rows, write }
    })
    .filter(Boolean)
}
export function delimited(rows, sep = ',') {
  return (
    '\ufeff' +
    rows.map((r) => r.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(sep)).join('\r\n')
  )
}
export function plainTable(text, sep = ',', keepLines = false) {
  const raw = parse(text, {
    bom: true,
    delimiter: sep,
    skip_empty_lines: !keepLines,
    relax_column_count: true,
    max_record_size: 128000,
  })
  return {
    sheet: '',
    rows: raw.map((values, i) => ({ values, n: i + 1 })),
    write(h, rows) {
      if (raw.slice(h.n).some((r) => r.some(Boolean))) error('nBlank')
      return delimited([...raw.slice(0, h.n), ...rows], sep)
    },
  }
}
export async function readTable(file, kind) {
  if (!file || file.size > 8 * 1024 * 1024) error('fileSize')
  const ext = file.name.split('.').at(-1).toLowerCase()
  if (!['csv', 'tsv', 'xlsx'].includes(ext)) error()
  const docs =
    ext === 'xlsx'
      ? sheets(new Uint8Array(await file.arrayBuffer()))
      : [plainTable(await file.text(), ext === 'tsv' ? '\t' : ',')]
  const matches = []
  for (const doc of docs)
    for (const h of doc.rows.slice(0, 40)) {
      const header = h.values.map((k) => k.trim())
      try {
        const keys = parseHeaders(header, kind)
        matches.push({ doc, h, header, keys })
      } catch {}
    }
  if (matches.length !== 1) error('nHeader')
  const { doc, h, keys, header } = matches[0]
  if (header.some(isUnsafe)) error('nHeader')
  const rows = doc.rows.filter((r) => r.n > h.n && r.values.some((v) => v.trim()))
  if (rows.length > 10000) error('fileSize')
  if (kinds.includes(kind)) {
    if (rows.length) error('nBlank')
    doc.write(h, [])
  } else if (!rows.length) error('nEmpty')
  const records = rows.map(({ values }) => {
    if (values.length > header.length) error()
    return Object.fromEntries(keys.map((k, i) => [k, (values[i] || '').trim()]))
  })
  return {
    header,
    keys,
    records,
    ext,
    filename: file.name,
    sheet: doc.sheet,
    write: (cells) => doc.write(h, cells),
  }
}
export function saveFile(name, data) {
  const blob = new Blob([data], {
    type:
      name.endsWith('.png') && data instanceof Blob && data.type === 'image/png'
        ? 'image/png'
        : name.endsWith('.xlsx')
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'text/plain;charset=utf-8',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
export function scopeReceipts(profile, records) {
  // A platform result can lack the country/partner columns. The operator must
  // explicitly confirm the selected batch before these missing fields are added.
  return records.map((r) => ({
    ...Object.fromEntries(
      common.slice(0, 2).map((k) => [k, k === 'country_code' ? profile.country : profile.partner]),
    ),
    ...r,
  }))
}
