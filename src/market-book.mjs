import { zipSync, strToU8 } from 'fflate'
// Bounded tabular export. All imported values use literal inline strings. No formulas or external relationships.
const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replace(/_x([a-f0-9]{4})_/gi, '_x005F_x$1_')
function column(i) {
  return (i >= 26 ? column(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
}
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const wrap = (body) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body)
const relationships = (items) =>
  wrap(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      items
        .map(
          ([name, target], i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            rel +
            '/' +
            name +
            '" Target="' +
            target +
            '"/>',
        )
        .join('') +
      '</Relationships>',
  )
function sheet(rows, rtl) {
  const width = rows[0].length
  const range = 'A1:' + column(width - 1) + rows.length
  const spans = rows.map((row) =>
    row.map((v) => Array.from(String(v ?? '')).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 1.9 : 1), 0)),
  )
  const widths = rows[0].map((_, j) =>
    Math.min(60, Math.max(14, Math.ceil(spans.reduce((m, row) => Math.max(m, row[j] || 0), 0)) + 5)),
  )
  const cols = rows[0]
    .map((_, j) => {
      return '<col min="' + (j + 1) + '" max="' + (j + 1) + '" width="' + widths[j] + '" customWidth="1"/>'
    })
    .join('')
  const values = rows
    .map(
      (row, i) =>
        '<row r="' +
        (i + 1) +
        '" ht="' +
        Math.min(
          300,
          (i ? 24 : 32) +
            18 * (spans[i].reduce((m, w, j) => Math.max(m, Math.ceil(w / ((widths[j] || 60) - 3))), 1) - 1),
        ) +
        '" customHeight="1">' +
        row
          .map((v, j) => {
            const start = '<c r="' + column(j) + (i + 1) + '" s="' + (!i ? 1 : i % 2 ? 2 : 0) + '"'
            if (v == null) return start + '/>'
            if (Number.isFinite(v)) return start + '><v>' + v + '</v></c>'
            return start + ' t="inlineStr"><is><t xml:space="preserve">' + xml(v) + '</t></is></c>'
          })
          .join('') +
        '</row>',
    )
    .join('')
  return wrap(
    '<worksheet xmlns="' +
      ns +
      '"><dimension ref="' +
      range +
      '"/><sheetViews><sheetView workbookViewId="0" rightToLeft="' +
      Number(rtl) +
      '"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      cols +
      '</cols><sheetData>' +
      values +
      '</sheetData><autoFilter ref="' +
      range +
      '"/></worksheet>',
  )
}
export function marketBook(tabs, rtl = false) {
  const entries = Object.entries(tabs)
  const parts = {
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': wrap(
      '<workbook xmlns="' +
        ns +
        '" xmlns:r="' +
        rel +
        '"><sheets>' +
        entries
          .map(
            ([name], i) =>
              '<sheet name="' + xml(name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>',
          )
          .join('') +
        '</sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': relationships([
      ...entries.map((_, i) => ['worksheet', 'worksheets/sheet' + (i + 1) + '.xml']),
      ['styles', 'styles.xml'],
    ]),
    'xl/styles.xml': wrap(
      '<styleSheet xmlns="' +
        ns +
        '"><fonts count="2"><font><sz val="11"/><color rgb="FF183D39"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF155A54"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF8F4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3">' +
        [0, 2, 3]
          .map(
            (n) =>
              '<xf xfId="0" numFmtId="0" fontId="' +
              (n === 2 ? 1 : 0) +
              '" fillId="' +
              n +
              '" borderId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>',
          )
          .join('') +
        '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ),
  }
  const types = [
    ['workbook.xml', 'sheet.main'],
    ['styles.xml', 'styles'],
  ]
  entries.forEach(([, rows], i) => {
    const path = 'worksheets/sheet' + (i + 1) + '.xml'
    parts['xl/' + path] = sheet(rows, rtl)
    types.push([path, 'worksheet'])
  })
  parts['[Content_Types].xml'] = wrap(
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      types
        .map(
          ([path, kind]) =>
            '<Override PartName="/xl/' +
            path +
            '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
            kind +
            '+xml"/>',
        )
        .join('') +
      '</Types>',
  )
  return zipSync(parts, { level: 3 })
}
