// Lokaler Speicher (IndexedDB). Es gibt keine Verbindung zu einem Server.
let dbp;
const open = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('daily-win', 2);
  r.onupgradeneeded = () => {
    // Nur fehlende Bereiche anlegen, damit vorhandene Einträge bei Updates erhalten bleiben.
    const stores = { habits: 'id', entries: ['habitId', 'date'], wins: 'date', meta: 'key', goals: 'id' };
    for (const [n, keyPath] of Object.entries(stores)) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath });
  };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
  r.onerror = () => { dbp = null; rej(r.error); };
}));

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(['habits', 'entries', 'wins', 'goals', 'meta'], mode);
    const out = fn((n) => t.objectStore(n));
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export async function load() {
  const r = await tx('readonly', (s) => ['habits', 'entries', 'wins', 'goals', 'meta'].map((n) => s(n).getAll()));
  const [habits, entries, wins, goals, meta] = r.map((x) => x.result);
  return { habits, entries, wins, goals, meta: Object.fromEntries(meta.map((m) => [m.key, m.value])) };
}
export const saveHabits = (...hs) => tx('readwrite', (s) => { hs.forEach((h) => s('habits').put(h)); });
// Ziele und Habits gemeinsam speichern: beides oder nichts.
export const saveGoal = (goal, habits = []) => tx('readwrite', (s) => { s('goals').put(goal); habits.forEach((h) => s('habits').put(h)); });
export const deleteGoal = (id, habits) => tx('readwrite', (s) => { s('goals').delete(id); habits.forEach((h) => s('habits').put(h)); });
export const setMeta = (key, value) => tx('readwrite', (s) => { s('meta').put({ key, value }); });
export const setEntry = (habitId, date, value) => tx('readwrite', (s) => {
  if (value) s('entries').put({ habitId, date, value }); else s('entries').delete([habitId, date]);
});
export const setWin = (date, areas) => tx('readwrite', (s) => {
  if (areas.length) s('wins').put({ date, areas }); else s('wins').delete(date);
});
export const deleteHabit = (id) => tx('readwrite', (s) => {
  s('habits').delete(id);
  s('entries').delete(IDBKeyRange.bound([id], [id, []]));
});
// Alles in einer Transaktion: Entweder klappt der ganze Import oder nichts ändert sich.
export const replaceAll = ({ habits, entries, wins, goals, settings }) => tx('readwrite', (s) => {
  s('habits').clear(); s('entries').clear(); s('wins').clear(); s('goals').clear();
  habits.forEach((h) => s('habits').put(h));
  entries.forEach((e) => s('entries').put(e));
  wins.forEach((w) => s('wins').put(w));
  goals.forEach((g) => s('goals').put(g));
  s('meta').put({ key: 'accent', value: settings.accent });
  s('meta').put({ key: 'quotes', value: settings.quotes });
  s('meta').delete('quoteState');
});
