import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { encrypt, decrypt } from '../js/backup.js';

const all = [0, 1, 2, 3, 4, 5, 6];
const T = '2026-12-30'; // Mittwoch
const mk = (rules = {}, start = '2026-12-01') => ({ id: 'a', name: 'A', icon: 'star', color: 'cyan', order: 1, start, pauses: [], versions: [{ from: start, mode: 'days', days: all, target: 3, def: 'open', ...rules }] });
const log = (o) => new Map(Object.entries(o));

test('Datum', () => {
  assert.equal(L.weekday(T), 2);
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(L.daysInMonth(2028, 2), 29);
  assert.equal(L.isDate('2026-02-30'), false);
  assert.equal(L.isDate('2026-13-01'), false);
});
test('Standard offen: offen, erledigt, nicht geschafft, offen', () => {
  const h = mk(), m = new Map();
  assert.equal(L.nextEntry(h, m, T, T), 'done');
  assert.equal(L.nextEntry(h, log({ [T]: 'done' }), T, T), 'failed');
  assert.equal(L.nextEntry(h, log({ [T]: 'failed' }), T, T), null);
});
test('Standard erledigt: zählt automatisch, Verstoß beendet die Serie', () => {
  const h = mk({ def: 'done' });
  assert.deepEqual(L.streaks(h, new Map(), T), { cur: 30, best: 30, unit: 'day' });
  assert.equal(L.nextEntry(h, new Map(), T, T), 'failed');
  assert.deepEqual(L.streaks(h, log({ '2026-12-20': 'failed' }), T), { cur: 10, best: 19, unit: 'day' });
  assert.deepEqual(L.rate(h, log({ '2026-12-28': 'failed' }), 'week', T, T), { done: 2, total: 3, pct: 67 });
});
test('Offenes Heute unterbricht nicht, offenes Gestern schon', () => {
  const h = mk();
  assert.equal(L.streaks(h, log({ '2026-12-28': 'done', '2026-12-29': 'done' }), T).cur, 2);
  assert.equal(L.streaks(h, log({ '2026-12-28': 'done' }), T).cur, 0);
});
test('Wochentage: ungeplante Tage zählen nicht', () => {
  const h = mk({ days: [0, 2, 4] });
  assert.equal(L.dayStatus(h, null, '2026-12-29', T).s, 'off');
  assert.equal(L.streaks(h, log({ '2026-12-25': 'done', '2026-12-28': 'done', [T]: 'done' }), T).cur, 3);
});
test('Wochenziel: Serie in Wochen, laufende Woche bleibt neutral', () => {
  const h = mk({ mode: 'week', target: 2 }, '2026-12-14');
  const m = log({ '2026-12-14': 'done', '2026-12-16': 'done', '2026-12-21': 'done', '2026-12-26': 'done', '2026-12-28': 'done' });
  assert.deepEqual(L.streaks(h, m, T), { cur: 2, best: 2, unit: 'week' });
  assert.deepEqual(L.rate(h, m, 'week', T, T), { done: 1, total: 2, pct: 50 });
  assert.equal(L.rate(h, m, 'month', T, T).pct, 100);
});
test('Regeländerung lässt alte Tage unverändert, außer rückwirkend', () => {
  const h = mk();
  const rules = { mode: 'days', days: all, target: 3, def: 'done' };
  const later = { ...h, versions: L.changeRules(h, rules, T, false) };
  assert.equal(L.dayStatus(later, null, '2026-12-29', T).s, 'open');
  assert.equal(L.dayStatus(later, null, T, T).s, 'done');
  const retro = { ...h, versions: L.changeRules(h, rules, T, true) };
  assert.equal(L.dayStatus(retro, null, '2026-12-02', T).s, 'done');
});
test('Archivpause zählt nicht als Lücke', () => {
  const h = { ...mk({ def: 'done' }, '2026-12-01'), pauses: [{ from: '2026-12-11', to: '2026-12-21' }] };
  assert.equal(L.streaks(h, new Map(), T).cur, 20);
  assert.equal(L.rate(h, new Map(), 'month', T, T).total, 20);
});
test('Daily Win: Stufen, Quote und Serie', () => {
  const A = L.AREAS, w = new Map([['2026-12-25', A], ['2026-12-26', A], ['2026-12-28', A], ['2026-12-29', A]]);
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-27', T, '2026-12-31'].map((k) => L.winLevel(w, k, T)), ['before', 3, 0, 'none', 'future']);
  assert.equal(L.winRate(w, 'month', T, T).pct, 80); // 4 von 5, heute noch neutral
  assert.deepEqual(L.winStreaks(w, T), { cur: 2, best: 2 });
  w.set(T, ['physical']);
  assert.equal(L.winRate(w, 'month', T, T).pct, 80);
  assert.deepEqual(L.winRate(w, 'month', T, T).areas, { physical: 5, mental: 4, social: 4 });
  w.set(T, A);
  assert.equal(L.winRate(w, 'month', T, T).pct, 83);
  assert.deepEqual(L.winStreaks(w, T), { cur: 3, best: 3 });
  assert.deepEqual(L.winRate(new Map(), 'month', T, T).pct, null);
  assert.deepEqual(L.winStreaks(new Map(), T), { cur: 0, best: 0 });
});
test('Backup: Hin- und Rückweg, falsches Passwort, fremde und manipulierte Daten', async () => {
  const data = { habits: [mk()], entries: [{ habitId: 'a', date: T, value: 'done' }], wins: [{ date: T, areas: ['mental'] }], settings: { accent: 'blau' } };
  const f = await encrypt(data, 'geheim-äöü');
  assert.ok(!f.includes('habits'));
  assert.deepEqual(await decrypt(f, 'geheim-äöü'), data);
  await assert.rejects(decrypt(f, 'falsch'), /Passwort falsch/);
  await assert.rejects(decrypt('{}', 'x'), /keine Backup-Datei/);
  const evil = await encrypt({ ...data, habits: [{ ...mk(), id: '"><b>' }] }, 'pw');
  await assert.rejects(decrypt(evil, 'pw'), /ungültiges Format/);
});
