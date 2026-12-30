// Lokaler Speicher (IndexedDB). Es gibt keine Verbindung zu einem Server.
let dbp;
const open = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('daily-win', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('habits', { keyPath: 'id' });
    r.result.createObjectStore('entries', { keyPath: ['habitId', 'date'] });
    r.result.createObjectStore('wins', { keyPath: 'date' });
    r.result.createObjectStore('meta', { keyPath: 'key' });
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => { dbp = null; rej(r.error); };
}));

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(['habits', 'entries', 'wins', 'meta'], mode);
    const out = fn((n) => t.objectStore(n));
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export async function load() {
  const r = await tx('readonly', (s) => ['habits', 'entries', 'wins', 'meta'].map((n) => s(n).getAll()));
  const [habits, entries, wins, meta] = r.map((x) => x.result);
  return { habits, entries, wins, meta: Object.fromEntries(meta.map((m) => [m.key, m.value])) };
}
export const saveHabits = (...hs) => tx('readwrite', (s) => { hs.forEach((h) => s('habits').put(h)); });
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
export const replaceAll = ({ habits, entries, wins, settings }) => tx('readwrite', (s) => {
  s('habits').clear(); s('entries').clear(); s('wins').clear();
  habits.forEach((h) => s('habits').put(h));
  entries.forEach((e) => s('entries').put(e));
  wins.forEach((w) => s('wins').put(w));
  s('meta').put({ key: 'accent', value: settings.accent });
});
