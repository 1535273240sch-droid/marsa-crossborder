import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanObservation,
  observationFrom,
  storePath,
  matchingShop,
  fromDashboard,
} from '../src/noon-observation.mjs'
const raw = 'https://noon-store.noon.partners/en/STR123456-NAE/home'
const example = {
  view: 'store',
  store: 'STR123456-NAE',
  project: 'PRJ101010',
  metrics: { sales: 0, live: 12, pending: 0 },
}
const summary = { view: 'dashboard', country: 'AE', metrics: example.metrics }
test('auto recognition validates business identifiers separately from login and URL parameters', () => {
  assert.deepEqual(
    fromDashboard(raw + '?tracking=omit#anchor', summary, [], ['Demo Holdings (PRJ101010)', 'PRJ101010']),
    example,
  )
  assert.equal(fromDashboard(raw, summary, [], []), null)
  assert.deepEqual(fromDashboard(raw + '?project=PRJ101010&tracking=omit', summary, [], []), example)
  assert.equal(fromDashboard(raw + '?project=PRJ223344', summary, [], ['PRJ101010']), null)
  assert.equal(fromDashboard(raw + '?project=PRJ101010&project=PRJ222', summary, [], []), null)
  assert.equal(fromDashboard(raw + '?project=unknown', summary, [], []), null)
  assert.equal(fromDashboard(raw, summary, [], ['PRJ101010', 'PRJ887766']), null)
  assert.equal(fromDashboard(raw, { ...summary, busy: true }, [], ['PRJ101010']), null)
  assert.equal(fromDashboard(raw, { ...summary, country: 'SA' }, [], ['PRJ101010']), null)
  assert.deepEqual(
    fromDashboard(
      'https://welcome.noon.partners/en/',
      { view: 'welcome' },
      [raw, raw, raw.replace('NAE', 'NSA'), raw.replace('partners', 'partners.invalid')],
      [],
    ),
    { view: 'welcome', stores: ['STR123456-NAE', 'STR123456-NSA'] },
  )
  for (const url of [
    raw.replace('noon-store', 'login'),
    raw.replace('partners', 'partners.invalid'),
    raw.replace('https', 'http'),
    raw.replace('home', 'oauth'),
    raw.replace('partners', 'partners:4321'),
    raw.replace('STR', 'other'),
    'https://welcome.noon.partners/en/login',
  ]) {
    assert.equal(storePath(url), null)
  }
  assert.equal(observationFrom(raw.replace('NAE', 'NSA'), example), null)
  for (const value of [
    { email: 'demo@example.invalid' },
    { project: 'merchant' },
    { store: 'N/A' },
    { metrics: { title: 'x' } },
    { metrics: { sales: '3' } },
    { metrics: { conversion: 150 } },
    { metrics: { pending: -1 } },
    { metrics: { units: 1.5 } },
  ])
    assert.equal(cleanObservation({ ...example, ...value }), null)
})
test('auto shop matching requires a unique, consistent store, project, region and currency', () => {
  const a = {
    platform: 'Noon',
    currency: 'AED',
    noon: { country: 'AE', project: example.project, store: 'STR123456' },
  }
  assert.equal(matchingShop([a], example), a)
  assert.equal(matchingShop([a, a], example), null)
  for (const other of [
    { noonFixture: true },
    { currency: 'SAR' },
    { platform: 'Amazon' },
    { noon: { ...a.noon, project: 'PRJ020202' } },
    { noon: { ...a.noon, store: 'STR123456-NSA' } },
  ]) {
    assert.equal(matchingShop([{ ...a, ...other }], example), null)
  }
  assert.equal(matchingShop([a], { view: 'welcome', stores: [example.store] }), null)
})
