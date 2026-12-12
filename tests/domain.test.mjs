import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculate,
  starting,
  convert,
  massUnits,
  lengthUnits,
  cleanProductUrl,
  classify,
  csv,
} from '../src/domain.mjs'
import { locale, messages } from '../src/i18n.mjs'
const example = {
  ...starting,
  price: '30',
  qty: '10',
  length: '30',
  width: '20',
  height: '15',
  weight: '0.75',
  perKg: '12',
  base: '5',
  rate: '.5',
  other: '10',
  duty: '3',
  commission: '10',
  sale: '35',
}
test('F2 · dimensional weight, freight, tax, conversion and profit (hand-calculated)', () => {
  const z = calculate(example)
  assert.deepEqual(z.errors, {})
  assert.equal(z.volume, 0.09)
  assert.equal(z.dimensional, 15)
  assert.equal(z.actual, 7.5)
  assert.equal(z.charge, 15)
  assert.equal(z.goods, 300)
  assert.equal(z.freight, 185)
  assert.equal(z.tax, 9)
  assert.equal(z.total, 504)
  assert.equal(z.converted, 252)
  assert.equal(z.unit, 25.2)
  assert.equal(z.breakEven, 28)
  assert.equal(z.revenue, 350)
  assert.equal(z.fees, 35)
  assert.equal(z.profit, 63)
  assert.equal(z.margin, 18)
  assert.equal(calculate({ ...example, rate: '0.55' }).converted, 277.2)
})
test('F2 · actual weight, unit conversion, rounding, minimums and zero sales', () => {
  const input = {
    ...example,
    length: 300,
    width: 200,
    height: 150,
    lengthUnit: 'mm',
    weight: 1530,
    weightUnit: 'g',
    minimum: 200,
    sale: '',
    to: 'CNY',
    rate: '',
  }
  const z = calculate(input)
  assert.equal(z.basis, 'actual')
  assert.equal(z.actual, 15.3)
  assert.equal(z.charge, 15.5)
  assert.equal(z.freight, 200)
  assert.equal(z.total, 519)
  assert.equal(z.converted, 519)
  assert.equal(z.margin, null)
  assert.equal(calculate({ ...input, step: 0 }).charge, 15.3)
  assert.equal(convert('1', 'lb', 'kg', massUnits), '0.45359237')
  assert.equal(convert('12', 'in', 'cm', lengthUnits), '30.48')
  assert.equal(calculate({ ...input, commission: '100' }).breakEven, null)
})
test('F2 · invalid input, precision and boundaries', () => {
  for (const [key, value] of [
    ['qty', '1.5'],
    ['price', ''],
    ['width', '0'],
    ['weight', -1],
    ['rate', 0],
    ['divisor', 0],
    ['duty', '101'],
    ['perKg', ''],
    ['commission', -1],
    ['length', '1e9'],
    ['lengthUnit', 'px'],
    ['from', 'XYZ'],
  ]) {
    assert.ok(calculate({ ...example, [key]: value }).errors[key], key)
  }
  assert.equal(calculate({ ...example, price: '0.1', qty: 3 }).goods, 0.3)
  assert.equal(
    calculate({ ...example, qty: 1, price: 0, perKg: 0, base: 0, minimum: 0, other: 0 }).converted,
    0,
  )
})
test('F6 · brand evidence, review override and safe imports', () => {
  assert.equal(classify({ brand: null, oem: false }, 'either'), 'pending')
  assert.equal(classify({ brand: '', oem: false }, 'either'), 'yes')
  assert.equal(classify({ brand: '', oem: false }, 'both'), 'no')
  assert.equal(classify({ brand: 'ACME', oem: true }, 'oem'), 'yes')
  assert.equal(classify({ brand: 'ACME', oem: true }, 'blank'), 'no')
  assert.equal(classify({ brand: 'ACME', oem: true, review: 'no' }, 'either'), 'no')
  assert.equal(
    cleanProductUrl('https://example.org/abc?token=secret&id=15&ref=x#track'),
    'https://example.org/abc?id=15',
  )
  assert.equal(cleanProductUrl('javascript:alert(1)'), '')
  assert.match(csv([{ key: '=SUM(1)' }], ['key']), /'=SUM/)
})
test('F7 · bilingual dictionary, Gregorian dates, localized money, same numerical results', () => {
  for (const [k, [zh, ar]] of Object.entries(messages)) {
    assert.ok(zh && ar && /[\u0600-\u06ff]/.test(ar), k)
    assert.deepEqual(zh.match(/\{\w+\}/g)?.sort(), ar.match(/\{\w+\}/g)?.sort(), k)
  }
  assert.match(locale('ar').date('2026-12-01'), /٢٠٢٦/)
  assert.match(locale('ar').money(252, 'SAR'), /٢٥٢/)
  assert.match(locale('zh').money(252, 'SAR'), /252/)
  assert.equal(calculate({ ...example, lang: 'ar' }).total, calculate({ ...example, lang: 'zh' }).total)
  assert.equal(calculate({ ...example, qty: '١٠', weight: '٠٫٧٥', rate: '٠٫٥' }).converted, 252)
})
