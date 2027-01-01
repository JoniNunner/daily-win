// Reine Rechenlogik ohne Oberfläche und Speicher. Tage sind Texte im Format JJJJ-MM-TT.
const pad = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const ms = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));

export const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (k, n) => new Date(ms(k) + n * DAY).toISOString().slice(0, 10);
export const weekday = (k) => (new Date(ms(k)).getUTCDay() + 6) % 7; // 0 = Montag
export const weekStart = (k) => addDays(k, -weekday(k));
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12
export const isDate = (k) =>
  typeof k === 'string' && /^\d{4}-\d\d-\d\d$/.test(k) && !Number.isNaN(ms(k)) && new Date(ms(k)).toISOString().slice(0, 10) === k;

export function periodRange(kind, ref) {
  if (kind === 'week') { const from = weekStart(ref); return { from, to: addDays(from, 6) }; }
  if (kind === 'month') { const p = ref.slice(0, 7); return { from: `${p}-01`, to: `${p}-${pad(daysInMonth(+p.slice(0, 4), +p.slice(5)))}` }; }
  const y = ref.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

// Regeln können sich ändern. Jede Version gilt ab ihrem Datum, damit alte Tage unverändert bleiben.
export function versionAt(h, k) {
  let v = h.versions[0];
  for (const x of h.versions) if (x.from <= k) v = x;
  return v;
}
export const current = (h) => h.versions[h.versions.length - 1];
export const isArchived = (h) => h.pauses.some((p) => !p.to);
const isActive = (h, k) => k >= h.start && !h.pauses.some((p) => k >= p.from && (!p.to || k < p.to));

export function changeRules(h, rules, today, retroactive) {
  const last = current(h);
  const same = ['mode', 'target', 'def'].every((x) => last[x] === rules[x]) && String(last.days) === String(rules.days);
  if (retroactive) return [{ ...rules, from: h.start }];
  if (same) return h.versions;
  return [...h.versions.filter((v) => v.from < today), { ...rules, from: today }];
}

// Ergebnis: future | before | paused | off | done | failed | open. auto = durch den Standard gesetzt.
export function dayStatus(h, log, k, today) {
  if (k > today) return { s: 'future' };
  if (k < h.start) return { s: 'before' };
  if (!isActive(h, k)) return { s: 'paused' };
  const v = versionAt(h, k);
  if (v.mode === 'days' && !v.days.includes(weekday(k))) return { s: 'off' };
  const e = log?.get(k);
  if (e) return { s: e };
  return v.def === 'done' ? { s: 'done', auto: true } : { s: 'open' };
}

// Nächster Eintrag beim Antippen. null = Eintrag löschen, also Standard.
export function nextEntry(h, log, k, today) {
  const { s } = dayStatus(h, log, k, today);
  if (versionAt(h, k).def === 'done') return s === 'done' ? 'failed' : null;
  return s === 'open' ? 'done' : s === 'done' ? 'failed' : null;
}

export function weekInfo(h, log, ws, today) {
  const end = addDays(ws, 6);
  const v = versionAt(h, end < today ? end : today);
  let done = 0, active = 0;
  for (let i = 0; i < 7; i++) {
    const k = addDays(ws, i);
    if (!isActive(h, k)) continue;
    active++;
    if (dayStatus(h, log, k, today).s === 'done') done++;
  }
  return { mode: v.mode, done, target: Math.min(v.target, active), closed: end < today };
}

function* weeks(h, from, to) {
  for (let w = weekStart(from > h.start ? from : h.start); w <= to; w = addDays(w, 7)) yield w;
}

// Quote im Zeitraum. Heute zählt erst, wenn der Tag entschieden ist.
// Wochenziele gehören zu dem Monat/Jahr, in dem der Donnerstag der Woche liegt.
export function rate(h, log, kind, ref, today) {
  const { from, to } = periodRange(kind, ref);
  let done = 0, total = 0;
  for (const w of weeks(h, from, to < today ? to : today)) {
    const info = weekInfo(h, log, w, today);
    if (info.mode === 'week') {
      const thu = addDays(w, 3);
      if (thu < from || thu > to) continue;
      const got = Math.min(info.done, info.target);
      done += got;
      total += info.closed || kind === 'week' ? info.target : got;
    } else {
      for (let i = 0; i < 7; i++) {
        const k = addDays(w, i);
        if (k < from || k > to || versionAt(h, k).mode !== 'days') continue;
        const { s } = dayStatus(h, log, k, today);
        if (s === 'done') { done++; total++; }
        else if (s === 'failed' || (s === 'open' && k < today)) total++;
      }
    }
  }
  return { done, total, pct: total ? Math.round((done / total) * 100) : null };
}

// Serien: Tage bei Tagesplänen, Wochen bei Wochenzielen. Ein noch offenes Heute unterbricht nichts.
export function streaks(h, log, today) {
  const unit = current(h).mode === 'week' ? 'week' : 'day';
  let cur = 0, best = 0;
  const step = (u, ok) => {
    if (ok === null) return;
    cur = ok && u === unit ? cur + 1 : 0;
    best = Math.max(best, cur);
  };
  for (const w of weeks(h, h.start, today)) {
    const info = weekInfo(h, log, w, today);
    if (info.mode === 'week') {
      if (info.target > 0) step('week', info.done >= info.target ? true : info.closed ? false : null);
      continue;
    }
    for (let i = 0; i < 7; i++) {
      const k = addDays(w, i);
      if (versionAt(h, k).mode !== 'days') continue;
      const { s } = dayStatus(h, log, k, today);
      if (s === 'done') step('day', true);
      else if (s === 'failed') step('day', false);
      else if (s === 'open') step('day', k < today ? false : null);
    }
  }
  return { cur, best, unit };
}

// Daily Win: pro Tag bis zu drei Bereiche. wins ist eine Map von Tag auf Liste der erreichten Bereiche.
export const AREAS = ['physical', 'mental', 'social'];
export const firstWin = (wins) => [...wins.keys()].reduce((a, b) => (a && a < b ? a : b), null);

// Ergebnis: 0-3, 'future', 'before' (vor dem ersten Eintrag) oder 'none' (heute noch nichts markiert).
export function winLevel(wins, k, today, first = firstWin(wins)) {
  if (k > today) return 'future';
  const n = wins.get(k)?.length || 0;
  if (n) return n;
  return k === today ? 'none' : !first || k < first ? 'before' : 0;
}

// Anteil der Tage mit allen drei Wins. Heute zählt erst mit, wenn alle drei erreicht sind.
export function winRate(wins, kind, ref, today) {
  const { from, to } = periodRange(kind, ref), first = firstWin(wins);
  const areas = Object.fromEntries(AREAS.map((a) => [a, 0]));
  let full = 0, total = 0, days = 0;
  for (let k = from; k <= to && k <= today; k = addDays(k, 1)) {
    const l = winLevel(wins, k, today, first);
    if (typeof l !== 'number') continue;
    days++;
    for (const a of wins.get(k) || []) areas[a]++;
    if (l === 3) full++;
    if (l === 3 || k < today) total++;
  }
  return { full, total, days, areas, pct: total ? Math.round((full / total) * 100) : null };
}

export function winStreaks(wins, today) {
  let cur = 0, best = 0;
  const first = firstWin(wins);
  if (first) for (let k = first; k <= today; k = addDays(k, 1)) {
    if (winLevel(wins, k, today, first) === 3) best = Math.max(best, ++cur);
    else if (k < today) cur = 0;
  }
  return { cur, best };
}

// Goals. Quartale als Text JJJJ-Qn, Monate als JJJJ-MM.
// Ein Stichpunkt (risk) behält beim Übernehmen ins nächste Quartal seine root. Habits verweisen auf diese root.
export const quarterOf = (k) => `${k.slice(0, 4)}-Q${Math.ceil(+k.slice(5, 7) / 3)}`;
export function quarterShift(q, n) {
  const i = +q.slice(0, 4) * 4 + +q.slice(6) - 1 + n;
  return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`;
}
export const monthEnd = (m) => `${m}-${pad(daysInMonth(+m.slice(0, 4), +m.slice(5)))}`;

// Stichpunkte aus dem letzten ausgefüllten Quartal, die im Quartal q noch fehlen.
export function openFromLast(goal, q) {
  const last = goal.risks.map((r) => r.q).filter((x) => x < q).sort().pop();
  const have = new Set(goal.risks.filter((r) => r.q === q).map((r) => r.root));
  return goal.risks.filter((r) => r.q === last && !have.has(r.root));
}

// Bewerten steht in den letzten 5 Tagen des Monats an, Versäumtes noch in den ersten 7 Tagen danach.
export function reviewMonth(today) {
  const d = +today.slice(8);
  if (d <= 7) return addDays(today, -d).slice(0, 7);
  return d > +monthEnd(today.slice(0, 7)).slice(8) - 5 ? today.slice(0, 7) : null;
}
export function goalDue(goal, habits, today) {
  if (goal.doneOn) return { quarter: false, month: null };
  const m = reviewMonth(today);
  const open = m && habits.some((h) => h.goal === goal.id && !isArchived(h) && h.start <= monthEnd(m) && !goal.reviews[m]?.[h.id]);
  return { quarter: !goal.risks.some((r) => r.q === quarterOf(today)), month: open ? m : null };
}

// Motivationsspruch des Tages: In jeder Runde kommt jeder Spruch einmal in neuer Zufallsreihenfolge,
// und nie derselbe zweimal hintereinander. state = { date, id, seen } wird gespeichert.
export function pickQuote(state, ids, today, rnd = Math.random) {
  if (!ids.length) return null;
  if (state?.date === today && ids.includes(state.id)) return state;
  let seen = (state?.seen || []).filter((id) => ids.includes(id));
  let pool = ids.filter((id) => !seen.includes(id));
  if (!pool.length) {
    seen = [];
    pool = ids.length > 1 ? ids.filter((id) => id !== state.id) : ids;
  }
  const id = pool[Math.floor(rnd() * pool.length)];
  return { date: today, id, seen: [...seen, id] };
}

export const COLORS = { cyan: 'Cyan', orange: 'Orange', violett: 'Violett', gruen: 'Grün', pink: 'Pink', gelb: 'Gelb', blau: 'Blau' };

// Prüft den Inhalt eines Backups vollständig, bevor etwas überschrieben wird.
export function validateData(d) {
  const need = (ok) => { if (!ok) throw new Error('Das Backup hat ein ungültiges Format.'); };
  need(d && Array.isArray(d.habits) && Array.isArray(d.entries) && d.settings && typeof d.settings === 'object');
  const ids = new Set();
  const isId = (x) => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
  const isText = (x, max, min = 0) => typeof x === 'string' && x.length <= max && x.trim().length >= min;
  need(d.goals === undefined || Array.isArray(d.goals));
  const gids = new Set();
  const goals = (d.goals || []).map((g) => {
    need(g && isId(g.id) && !gids.has(g.id) && isText(g.title, 120, 1) && ['what', 'hard', 'why', 'feel'].every((x) => isText(g[x], 2000)));
    gids.add(g.id);
    need(isDate(g.created) && (g.doneOn === null || isDate(g.doneOn)) && Array.isArray(g.risks) && g.reviews && typeof g.reviews === 'object');
    const rids = new Set();
    const risks = g.risks.map((r) => {
      need(r && isId(r.id) && !rids.has(r.id) && isId(r.root) && /^\d{4}-Q[1-4]$/.test(r.q) && ['wrong', 'fear'].includes(r.kind) && isText(r.text, 300, 1) && isText(r.action, 300));
      rids.add(r.id);
      return { id: r.id, root: r.root, q: r.q, kind: r.kind, text: r.text, action: r.action };
    });
    const reviews = Object.fromEntries(Object.entries(g.reviews).map(([m, o]) => {
      need(isDate(`${m}-01`) && o && typeof o === 'object');
      return [m, Object.fromEntries(Object.entries(o).map(([id, v]) => { need(isId(id) && ['keep', 'adjust', 'replace'].includes(v)); return [id, v]; }))];
    }));
    return { id: g.id, title: g.title, what: g.what, hard: g.hard, why: g.why, feel: g.feel, fav: !!g.fav, created: g.created, doneOn: g.doneOn, risks, reviews };
  });
  const habits = d.habits.map((h) => {
    need(h && typeof h.id === 'string' && /^[\w-]{1,64}$/.test(h.id) && !ids.has(h.id));
    ids.add(h.id);
    need(typeof h.name === 'string' && h.name.trim() && h.name.length <= 60 && /^[a-z0-9-]+$/.test(h.icon) && Object.hasOwn(COLORS, h.color));
    need(isDate(h.start) && Number.isFinite(h.order) && Array.isArray(h.versions) && h.versions.length && Array.isArray(h.pauses));
    need((h.note === undefined || isText(h.note, 500)) && (!h.risk || isId(h.risk)));
    const link = gids.has(h.goal) ? { goal: h.goal, risk: h.risk || null, note: h.note || '' } : {};
    return {
      ...link, id: h.id, name: h.name, icon: h.icon, color: h.color, start: h.start, order: h.order,
      versions: h.versions.map((v) => {
        need(v && isDate(v.from) && ['days', 'week'].includes(v.mode) && ['open', 'done'].includes(v.def));
        need(Array.isArray(v.days) && v.days.length && v.days.every((x) => Number.isInteger(x) && x >= 0 && x < 7));
        need(Number.isInteger(v.target) && v.target >= 1 && v.target <= 7);
        return { from: v.from, mode: v.mode, days: [...v.days], target: v.target, def: v.def };
      }),
      pauses: h.pauses.map((p) => { need(p && isDate(p.from) && (p.to === null || isDate(p.to))); return { from: p.from, to: p.to }; }),
    };
  });
  const entries = d.entries.map((e) => {
    need(e && ids.has(e.habitId) && isDate(e.date) && ['done', 'failed'].includes(e.value));
    return { habitId: e.habitId, date: e.date, value: e.value };
  });
  const dates = new Set();
  need(d.wins === undefined || Array.isArray(d.wins));
  const wins = (d.wins || []).map((w) => {
    need(w && isDate(w.date) && !dates.has(w.date) && Array.isArray(w.areas) && w.areas.length);
    need(w.areas.every((a) => AREAS.includes(a)) && new Set(w.areas).size === w.areas.length);
    dates.add(w.date);
    return { date: w.date, areas: [...w.areas] };
  });
  const qids = new Set(), rawQuotes = d.settings.quotes ?? [];
  need(Array.isArray(rawQuotes));
  const quotes = rawQuotes.map((q) => {
    need(q && typeof q.id === 'string' && /^[\w-]{1,64}$/.test(q.id) && !qids.has(q.id) && typeof q.text === 'string' && q.text.trim() && q.text.length <= 300);
    qids.add(q.id);
    return { id: q.id, text: q.text };
  });
  return { habits, entries, wins, goals, settings: { quotes, accent: Object.hasOwn(COLORS, d.settings.accent) ? d.settings.accent : 'cyan' } };
}
