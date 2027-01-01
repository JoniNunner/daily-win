import * as L from './logic.js';
import * as db from './db.js';
import { encrypt, decrypt } from './backup.js';
import { icon, HABIT_ICONS } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const LABEL = { done: 'erledigt', failed: 'nicht geschafft', open: 'offen', off: 'nicht geplant', paused: 'archiviert', before: 'vor dem Start', future: 'in der Zukunft' };
const fmt = (k, o) => new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', ...o }).format(new Date(k + 'T00:00:00Z'));
const long = (k) => fmt(k, { weekday: 'long', day: 'numeric', month: 'long' });
const short = (k) => fmt(k, { day: '2-digit', month: '2-digit', year: 'numeric' });
const unitText = (n, u) => `${n} ${u === 'week' ? (n === 1 ? 'Woche' : 'Wochen') : n === 1 ? 'Tag' : 'Tage'}`;
const pctText = (r) => (r.pct === null ? '–' : `${r.pct} %`);

const st = { habits: [], logs: new Map(), wins: new Map(), goals: [], gt: {}, gq: {}, gm: {}, meta: {}, period: 'month', ref: null, cal: {}, year: {}, sel: null };
let today = L.todayKey();
const habit = (id) => st.habits.find((h) => h.id === id);
const active = () => st.habits.filter((h) => !L.isArchived(h));

async function load() {
  const d = await db.load();
  st.habits = d.habits.sort((a, b) => a.order - b.order);
  st.logs = new Map(d.habits.map((h) => [h.id, new Map()]));
  for (const e of d.entries) st.logs.get(e.habitId)?.set(e.date, e.value);
  st.wins = new Map(d.wins.map((w) => [w.date, w.areas]));
  st.goals = d.goals.sort((a, b) => (a.created === b.created ? (a.id < b.id ? -1 : 1) : a.created < b.created ? -1 : 1));
  st.meta = d.meta;
  await dailyQuote();
}
const quotes = () => st.meta.quotes || [];
async function dailyQuote() {
  const now = L.pickQuote(st.meta.quoteState, quotes().map((q) => q.id), today);
  if (now === (st.meta.quoteState || null)) return;
  st.meta.quoteState = now;
  await db.setMeta('quoteState', now);
}
async function saveQuotes(list) {
  await db.setMeta('quotes', list);
  st.meta.quotes = list;
  await dailyQuote();
  render();
}

/* ---------- Bausteine ---------- */
const badge = (h, cls = '') => `<span class="badge c-${h.color} ${cls}">${icon(h.icon)}</span>`;
const head = (title, back, right = '') => `<header class="top">${back ? `<button class="ib" data-a="back" data-to="${back}" aria-label="Zurück">${icon('chevron-left')}</button>` : ''}<h1>${title}</h1>${right}</header>`;
const gear = `<a class="ib" href="#/einstellungen" aria-label="Einstellungen">${icon('settings')}</a>`;
const mark = (s) => (s === 'done' ? icon('check') : s === 'failed' ? icon('x') : '');
function dayButton(h, k, text = '') {
  const { s, auto } = L.dayStatus(h, st.logs.get(h.id), k, today);
  return `<button class="day s-${s}${auto ? ' auto' : ''}${k === today ? ' today' : ''}" data-a="tap" data-id="${h.id}" data-k="${k}" data-f="${h.id}${k}"${s === 'future' ? ' disabled' : ''} aria-label="${esc(h.name)}, ${long(k)}: ${LABEL[s]}"><span class="box">${text && s !== 'done' && s !== 'failed' ? text : mark(s)}</span>${text ? `<small>${text}</small>` : ''}</button>`;
}
const homeTabs = (on) => `<div class="seg" role="group" aria-label="Ansicht"><a href="#/" ${on === 0 ? 'aria-current="page"' : ''}>Übersicht</a><a href="#/statistik" ${on === 1 ? 'aria-current="page"' : ''}>Statistik</a></div>`;

function quote() {
  const q = quotes().find((x) => x.id === st.meta.quoteState?.id);
  return q ? `<p class="quote">${icon('quote')}<span>${esc(q.text)}</span></p>` : '';
}
function backupNote() {
  const oldest = [L.firstWin(st.wins), ...st.habits.map((h) => h.start), ...st.goals.map((g) => g.created)].filter(Boolean).sort()[0] || today, last = st.meta.lastBackup;
  if ((last || oldest) >= L.addDays(today, last ? -30 : -7)) return '';
  return `<a class="note" href="#/einstellungen">${icon('shield-check')}<span>${last ? `Letztes Backup: ${short(last)}` : 'Noch kein Backup erstellt'}. Jetzt sichern</span>${icon('chevron-right')}</a>`;
}

function streakLine(h) {
  const log = st.logs.get(h.id);
  const { cur, unit } = L.streaks(h, log, today);
  const w = L.current(h).mode === 'week' ? L.weekInfo(h, log, L.weekStart(today), today) : null;
  const parts = [];
  if (w) parts.push(`${w.done}/${w.target} Woche`);
  if (h.goal) parts.unshift(`<span class="fl">${icon('target')}</span>`);
  if (cur) parts.push(`<span class="fl">${icon('flame')}${w ? cur : unitText(cur, unit)}</span>`);
  return parts.join(' ');
}

/* ---------- Seiten ---------- */
function pageHome() {
  const hs = active();
  const days = [-4, -3, -2, -1, 0].map((n) => L.addDays(today, n));
  const top = head('Habits', '', `${gear}<a class="ib accent" href="#/neu" aria-label="Neue Gewohnheit">${icon('plus')}</a>`) + quote() + homeTabs(0);
  if (!hs.length) return `${top}<section class="empty">${icon('list-checks')}<h2>Womit möchtest du anfangen?</h2><p>Lege deine erste Gewohnheit an, zum Beispiel Sport oder kein Alkohol.</p><a class="btn" href="#/neu">Gewohnheit anlegen</a>${st.habits.length ? '' : '<p>Neues Handy? <a href="#/einstellungen">Backup importieren</a></p>'}</section>`;
  const due = hs.filter((h) => L.current(h).mode === 'days').map((h) => L.dayStatus(h, st.logs.get(h.id), today, today).s).filter((s) => ['done', 'failed', 'open'].includes(s));
  const done = due.filter((s) => s === 'done').length;
  const summary = due.length ? `<p class="sum"><strong>${done} von ${due.length}</strong> heute geschafft</p><div class="bar big"><i data-w="${(done / due.length) * 100}"></i></div>` : '<p class="sum">Für heute ist nichts fest geplant.</p>';
  return `${top}<section class="hero"><p class="date">${long(today)}</p>${summary}</section>
  ${backupNote()}
  <section class="grid"><div class="row hd" aria-hidden="true"><span></span>${days.map((k) => `<span class="dh${k === today ? ' now' : ''}">${k === today ? 'Heute' : WD[L.weekday(k)]}<b>${+k.slice(8)}</b></span>`).join('')}</div>
  ${hs.map((h) => `<div class="row c-${h.color}" data-id="${h.id}"><a class="who" draggable="false" href="#/gewohnheit/${h.id}">${badge(h)}<span class="nm"><span>${esc(h.name)}</span><small>${streakLine(h)}</small></span></a>${days.map((k) => dayButton(h, k)).join('')}</div>`).join('')}</section>
  <p class="hint">Antippen wechselt den Status. Zum Umsortieren eine Zeile gedrückt halten und verschieben. Ältere Tage trägst du im Kalender nach: Tippe dafür auf den Namen.</p>`;
}

function periodTitle(kind, ref) {
  const { from, to } = L.periodRange(kind, ref);
  if (kind === 'week') return `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return kind === 'month' ? `${MON[+ref.slice(5, 7) - 1]} ${ref.slice(0, 4)}` : ref.slice(0, 4);
}
const shift = (kind, ref, n) => { const r = L.periodRange(kind, ref); return n > 0 ? L.addDays(r.to, 1) : L.addDays(r.from, -1); };
const stepper = (a, title, nextOff, extra = '', prevOff = false) => `<div class="step"><button class="ib" data-a="${a}" data-n="-1" ${extra} data-f="${a}-" ${prevOff ? 'disabled' : ''} aria-label="Zurückblättern">${icon('chevron-left')}</button><h2>${title}</h2><button class="ib" data-a="${a}" data-n="1" ${extra} data-f="${a}+" ${nextOff ? 'disabled' : ''} aria-label="Weiterblättern">${icon('chevron-right')}</button></div>`;

function pageStats() {
  const ref = st.ref && st.ref <= today ? st.ref : today;
  const rows = active().map((h) => ({ h, r: L.rate(h, st.logs.get(h.id), st.period, ref, today), s: L.streaks(h, st.logs.get(h.id), today) }));
  const sum = rows.reduce((a, { r }) => ({ done: a.done + r.done, total: a.total + r.total }), { done: 0, total: 0 });
  sum.pct = sum.total ? Math.round((sum.done / sum.total) * 100) : null;
  return `${head('Habits', '', gear)}${quote()}${homeTabs(1)}
  <div class="seg small" role="group" aria-label="Zeitraum">${[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr']].map(([k, t]) => `<button data-a="period" data-v="${k}" data-f="p${k}" aria-pressed="${st.period === k}">${t}</button>`).join('')}</div>
  ${stepper('ref', periodTitle(st.period, ref), L.periodRange(st.period, ref).to >= today)}
  <section class="card total"><strong>${pctText(sum)}</strong><span>${sum.total ? `${sum.done} von ${sum.total} erreicht` : 'Noch keine Daten in diesem Zeitraum'}</span></section>
  <section class="list">${rows.map(({ h, r, s }) => `<a class="srow c-${h.color}" href="#/gewohnheit/${h.id}">${badge(h)}<span class="sm"><span class="sl"><span>${esc(h.name)}</span><b>${pctText(r)}</b></span><span class="bar"><i data-w="${r.pct ?? 0}"></i></span><small>${r.total ? `${r.done} von ${r.total}` : 'keine Daten'} · Serie ${unitText(s.cur, s.unit)}, längste ${s.best}</small></span></a>`).join('') || '<p class="hint">Lege zuerst eine Gewohnheit an.</p>'}</section>`;
}

const ruleText = (v) => (v.mode === 'week' ? `${v.target}-mal pro Woche` : v.days.length === 7 ? 'Täglich' : v.days.map((d) => WD[d]).join(', ')) + (v.def === 'done' ? ' · Standard: erledigt' : '');

function pageHabit(id) {
  const h = habit(id);
  if (!h) return pageMissing();
  const log = st.logs.get(id);
  const s = L.streaks(h, log, today), ym = st.cal[id] || today.slice(0, 7), y = st.year[id] || today.slice(0, 4);
  const n = L.daysInMonth(+ym.slice(0, 4), +ym.slice(5)), lead = L.weekday(`${ym}-01`);
  const cells = Array.from({ length: n }, (_, i) => dayButton(h, `${ym}-${String(i + 1).padStart(2, '0')}`, String(i + 1))).join('');
  const tile = (v, t) => `<div class="tile"><strong>${v}</strong><span>${t}</span></div>`;
  const year = MON.map((m, i) => {
    const p = `${y}-${String(i + 1).padStart(2, '0')}`;
    const r = L.rate(h, log, 'month', `${p}-01`, today);
    const c = Array.from({ length: L.daysInMonth(+y, i + 1) }, (_, d) => {
      const k = `${p}-${String(d + 1).padStart(2, '0')}`;
      return `<i class="s-${L.dayStatus(h, log, k, today).s}" data-a="ydsel" data-k="${k}"></i>`;
    }).join('');
    return `<div class="yr"><span>${m.slice(0, 3)}</span><div class="yc" role="img" aria-label="${m}: ${r.total ? `${r.done} von ${r.total}` : 'keine Daten'}">${c}</div><b>${pctText(r)}</b></div>`;
  }).join('');
  const yr = L.rate(h, log, 'year', `${y}-01-01`, today);
  const sel = st.sel?.startsWith(y) ? `${long(st.sel)}: ${LABEL[L.dayStatus(h, log, st.sel, today).s]}` : `${yr.total ? `${yr.done} von ${yr.total} erreicht (${pctText(yr)})` : 'Noch keine Daten'}`;
  const arch = L.isArchived(h);
  return `<div class="c-${h.color}">${head(esc(h.name), '#/', `<a class="ib" href="#/bearbeiten/${id}" aria-label="Bearbeiten">${icon('pencil')}</a>`)}
  <p class="rule">${badge(h)}<span>${ruleText(L.current(h))}<br><small>Start: ${short(h.start)}${arch ? ' · archiviert' : ''}</small></span></p>${h.goal && goal(h.goal) ? `<a class="note" href="#/ziel/${h.goal}">${icon('target')}<span>${esc(goal(h.goal).title)}${h.note ? `<small>${esc(h.note)}</small>` : ''}</span>${icon('chevron-right')}</a>` : ''}
  <section class="tiles">${tile(unitText(s.cur, s.unit), 'Aktuelle Serie')}${tile(unitText(s.best, s.unit), 'Längste Serie')}${tile(pctText(L.rate(h, log, 'week', today, today)), 'Diese Woche')}${tile(pctText(L.rate(h, log, 'month', today, today)), 'Dieser Monat')}</section>
  <section class="card">${stepper('cal', `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ym >= today.slice(0, 7), `data-id="${id}"`)}
  <div class="cal">${WD.map((d) => `<span class="wd">${d}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>
  <p class="legend"><span><i class="s-done"></i>erledigt</span><span><i class="s-failed"></i>nicht geschafft</span><span><i class="s-open"></i>offen</span></p></section>
  <section class="card">${stepper('year', y, y >= today.slice(0, 4), `data-id="${id}"`)}<div class="year">${year}</div><p class="hint" role="status">${sel}</p></section>
  ${arch ? '' : `<div class="acts"><button class="btn ghost" data-a="move" data-id="${id}" data-n="-1" data-f="up">${icon('arrow-up')}Nach oben</button><button class="btn ghost" data-a="move" data-id="${id}" data-n="1" data-f="dn">${icon('arrow-down')}Nach unten</button></div>`}
  <div class="acts"><button class="btn ghost" data-a="archive" data-id="${id}">${icon(arch ? 'archive-restore' : 'archive')}${arch ? 'Reaktivieren' : 'Archivieren'}</button><button class="btn ghost bad" data-a="delete" data-id="${id}">${icon('trash-2')}Löschen</button></div></div>`;
}

function pageForm(id, gid, replaces) {
  const h = id ? habit(id) : null, g = goal(h ? h.goal : gid);
  if ((id && !h) || (gid && !g)) return pageMissing();
  const v = h ? L.current(h) : { mode: 'days', days: [0, 1, 2, 3, 4, 5, 6], target: 3, def: 'open' };
  const kind = v.mode === 'week' ? 'week' : v.days.length === 7 ? 'daily' : 'days';
  const col = h?.color || Object.keys(L.COLORS)[st.habits.length % 7];
  const radio = (name, val, label, on, sub = '') => `<label><input type="radio" name="${name}" value="${val}" ${on ? 'checked' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  return `${head(h ? 'Bearbeiten' : replaces ? 'Habit ersetzen' : 'Neue Gewohnheit', h ? `#/gewohnheit/${id}` : g ? `#/ziel/${gid}` : '#/')}
  <form id="hf" data-id="${id || ''}" autocomplete="off">
  <label class="fld"><span>Name</span><input name="name" maxlength="60" required value="${esc(h?.name || '')}" placeholder="z. B. Sport"></label>
  ${g ? `<label class="fld"><span>Was genau ist zu tun?</span><textarea name="note" rows="3" maxlength="500">${esc(h?.note || '')}</textarea><small>Ziel: ${esc(g.title)}${habit(replaces) ? `. Ersetzt „${esc(habit(replaces).name)}“, der ins Archiv wandert.` : ''}</small></label>` : ''}
  <fieldset><legend>Wie oft?</legend><div class="seg radios">${radio('kind', 'daily', 'Täglich', kind === 'daily')}${radio('kind', 'days', 'Wochentage', kind === 'days')}${radio('kind', 'week', 'Pro Woche', kind === 'week')}</div>
  <div class="wds" data-for="days">${WD.map((d, i) => `<label><input type="checkbox" name="day" value="${i}" ${kind === 'days' && v.days.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div>
  <div class="wds" data-for="week" role="group" aria-label="Wie oft pro Woche">${[1, 2, 3, 4, 5, 6, 7].map((n) => radio('target', n, `${n}×`, v.target === n)).join('')}</div></fieldset>
  <fieldset><legend>Standard für jeden Tag</legend><div class="opts">${radio('def', 'open', 'Offen', v.def === 'open', 'Du hakst ab, was du geschafft hast. Gut für Sport.')}${radio('def', 'done', 'Erledigt', v.def === 'done', 'Zählt automatisch als erledigt. Du änderst nur Tage, an denen es nicht geklappt hat. Gut für kein Alkohol.')}</div></fieldset>
  ${h ? '<label class="check" id="retro" hidden><input type="checkbox" name="retro"><span>Neue Regeln auch für vergangene Tage anwenden<small>Sonst gelten sie ab heute.</small></span></label>' : ''}
  <label class="fld"><span>Startdatum</span><input type="date" name="start" required max="${today}" value="${h?.start || today}"><small>Liegt es in der Vergangenheit, kannst du ab dort nachtragen.</small></label>
  <fieldset><legend>Farbe</legend><div class="sw">${Object.entries(L.COLORS).map(([c, t]) => `<label class="c-${c}"><input type="radio" name="color" value="${c}" aria-label="${t}" ${c === col ? 'checked' : ''}><span></span></label>`).join('')}</div></fieldset>
  <fieldset><legend>Symbol</legend><div class="ics">${Object.entries(HABIT_ICONS).map(([n, t], i) => `<label title="${t}"><input type="radio" name="icon" value="${n}" aria-label="${t}" ${(h ? h.icon === n : i === 0) ? 'checked' : ''}><span>${icon(n)}</span></label>`).join('')}</div></fieldset>
  <p class="err" role="alert"></p><button class="btn wide">Speichern</button></form>`;
}

const AREA = { physical: ['Physical', 'dumbbell', 'orange', 210], mental: ['Mental', 'brain', 'blau', 330], social: ['Spiritual / Social', 'heart', 'violett', 90] };
const winText = (l) => (typeof l === 'number' ? `${l} von 3 Wins` : { future: 'in der Zukunft', before: 'vor dem ersten Eintrag', none: 'noch nichts markiert' }[l]);

function ring(k) {
  const got = st.wins.get(k) || [], n = got.length;
  const pt = (r, deg) => { const a = (deg * Math.PI) / 180; return `${(150 + r * Math.cos(a)).toFixed(2)} ${(150 + r * Math.sin(a)).toFixed(2)}`; };
  const seg = (a) => {
    const [name, ic, col, mid] = AREA[a], [x, y] = pt(94, mid).split(' ').map(Number);
    // Außen und innen gleich breite Lücke zwischen den Feldern
    const o = 60 - 1.6, i = 60 - 6.9;
    const d = `M${pt(146, mid - o)}A146 146 0 0 1 ${pt(146, mid + o)}L${pt(34, mid + i)}A34 34 0 0 0 ${pt(34, mid - i)}Z`;
    return `<g class="wseg c-${col}" role="button" tabindex="0" aria-pressed="${got.includes(a)}" aria-label="${name} Win" data-a="win" data-v="${a}" data-k="${k}" data-f="w${a}"><path d="${d}"/><g transform="translate(${x - 25} ${y - 34})">${icon(ic, 'wi').replace('<svg', '<svg width="50" height="50"')}</g><text x="${x}" y="${y + 34}">${name}</text></g>`;
  };
  return `<div class="ring${st.party ? ' party' : ''}"><svg viewBox="0 0 300 300" role="group" aria-label="Wins für ${long(k)}">${L.AREAS.map(seg).join('')}</svg><div class="mid" role="status">${n === 3 ? `${icon('trophy')}<span class="vh">Alle 3 Wins</span>` : `<strong>${n}/3</strong>`}</div></div>`;
}

function pageWin() {
  const w = st.wins, k = st.day || today, ym = st.wm || today.slice(0, 7), y = st.wy || today.slice(0, 4), first = L.firstWin(w);
  const m = L.winRate(w, 'month', `${ym}-01`, today), s = L.winStreaks(w, today), yr = L.winRate(w, 'year', `${y}-01-01`, today);
  const dates = (p) => Array.from({ length: L.daysInMonth(+p.slice(0, 4), +p.slice(5)) }, (_, i) => `${p}-${String(i + 1).padStart(2, '0')}`);
  const lvl = (d) => L.winLevel(w, d, today, first);
  const cell = (d) => { const l = lvl(d); return `<button class="wday l-${l}${d === today ? ' today' : ''}${d === k ? ' sel' : ''}" data-a="wday" data-k="${d}" data-f="d${d}"${l === 'future' ? ' disabled' : ''} aria-label="${long(d)}: ${winText(l)}"><span>${+d.slice(8)}<em>${typeof l === 'number' ? '<i class="on"></i>'.repeat(l) + '<i></i>'.repeat(3 - l) : ''}</em></span></button>`; };
  const year = MON.map((name, i) => {
    const p = `${y}-${String(i + 1).padStart(2, '0')}`, r = L.winRate(w, 'month', `${p}-01`, today);
    return `<div class="yr"><span>${name.slice(0, 3)}</span><div class="yc" role="img" aria-label="${name}: ${r.pct === null ? 'keine Daten' : `${r.pct} % der Tage mit allen 3 Wins`}">${dates(p).map((d) => `<i class="l-${lvl(d)}" data-a="ydsel" data-k="${d}"></i>`).join('')}</div><b>${pctText(r)}</b></div>`;
  }).join('');
  const sel = st.sel?.startsWith(y) ? `${long(st.sel)}: ${winText(lvl(st.sel))}` : yr.pct === null ? 'Noch keine Daten' : `${yr.pct} % der Tage mit allen 3 Wins`;
  const legend = `<p class="legend">${[0, 1, 2, 3].map((n) => `<span><i class="l-${n}"></i>${n} ${n === 1 ? 'Win' : 'Wins'}</span>`).join('')}</p>`;
  return `${head('Daily Win', '', gear)}${quote()}
  <div class="wtop"><p><strong>${k === today ? 'Heute' : 'Nachtragen'}</strong><span>${long(k)}</span></p>${k === today ? '' : '<button class="btn ghost" data-a="wtoday">Zu heute</button>'}</div>
  ${ring(k)}${backupNote()}
  <section class="card">${stepper('wm', `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ym >= today.slice(0, 7))}
  <div class="total"><strong>${pctText(m)}</strong><span>${m.pct === null ? 'Noch keine Daten in diesem Monat' : 'der Tage mit allen 3 Wins'}</span></div>
  <div class="cal">${WD.map((d) => `<span class="wd">${d}</span>`).join('')}${'<span></span>'.repeat(L.weekday(`${ym}-01`))}${dates(ym).map(cell).join('')}</div>${legend}</section>
  <section class="card areas"><h2>Wins pro Bereich im ${MON[+ym.slice(5) - 1]}</h2>${L.AREAS.map((a) => `<div class="srow c-${AREA[a][2]}"><span class="badge">${icon(AREA[a][1])}</span><span class="sm"><span class="sl"><span>${AREA[a][0]}</span><b>${m.areas[a]}</b></span><span class="bar"><i data-w="${m.days ? (m.areas[a] / m.days) * 100 : 0}"></i></span></span></div>`).join('')}</section>
  <section class="tiles gap"><div class="tile"><strong>${unitText(s.cur, 'day')}</strong><span>Aktuelle Serie (3 Wins)</span></div><div class="tile"><strong>${unitText(s.best, 'day')}</strong><span>Längste Serie (3 Wins)</span></div></section>
  <section class="card">${stepper('wy', y, y >= today.slice(0, 4))}<div class="year">${year}</div><p class="hint" role="status">${sel}</p></section>`;
}

/* ---------- Goals ---------- */
const POINTS = [['what', '1. What you want'], ['hard', '2. How hard it is'], ['why', '3. Why you want it'], ['feel', '4. How you hope to feel']];
const KINDS = [['wrong', 'What could go wrong'], ['fear', 'What fears do you have']];
const REVIEW = [['keep', 'Should I keep it?', 'Läuft unverändert weiter'], ['adjust', 'Should I adjust it?', 'Habit anpassen'], ['replace', 'Should I replace it?', 'Durch einen neuen Habit ersetzen']];
const goal = (id) => st.goals.find((g) => g.id === id);
const qText = (q) => `${q.slice(5)} ${q.slice(0, 4)}`;
const mText = (m) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const starBtn = (g) => `<button class="ib star${g.fav ? ' on' : ''}" data-a="fav" data-id="${g.id}" data-f="s${g.id}" aria-pressed="${!!g.fav}" aria-label="Favorit">${icon('star')}</button>`;
const due = (g) => L.goalDue(g, st.habits, today);
const dueText = (g) => { const d = due(g); return [d.quarter && `Quarterly ${L.quarterOf(today).slice(5)} steht an`, d.month && `Monthly ${MON[+d.month.slice(5) - 1]} bewerten`].filter(Boolean).join(' · '); };
const points = (g) => POINTS.map(([k, t]) => `<div class="pt"><h3>${t}</h3><p>${esc(g[k])}</p></div>`).join('');

function goalCard(g) {
  const d = dueText(g);
  return `<div class="gcard${g.fav ? ' fav' : ''}" data-gid="${g.id}"><button class="gmain" data-a="peek" data-id="${g.id}" data-f="g${g.id}"><span>${esc(g.title)}</span>${g.doneOn ? `<small>${icon('check')}Erreicht am ${short(g.doneOn)}</small>` : d ? `<small class="due">${d}</small>` : ''}</button>${g.doneOn ? '' : starBtn(g)}</div>`;
}
function pageGoals() {
  const open = st.goals.filter((g) => !g.doneOn).sort((a, b) => !!b.fav - !!a.fav), done = st.goals.filter((g) => g.doneOn).sort((a, b) => (a.doneOn < b.doneOn ? 1 : -1));
  return `${head('Goals', '', `${gear}<a class="ib accent" href="#/zielneu" aria-label="Neues Ziel">${icon('plus')}</a>`)}${quote()}
  ${open.length ? `<section class="gl">${open.map(goalCard).join('')}</section>` : `<section class="empty">${icon('target')}<h2>Was möchtest du erreichen?</h2><p>Erstelle eine Zielkarte und beantworte dazu vier Punkte.</p><a class="btn" href="#/zielneu">Ziel erstellen</a></section>`}
  ${done.length ? `<h2 class="sub">Erreicht</h2><section class="gl done">${done.map(goalCard).join('')}</section>` : ''}`;
}
function pageGoalForm(id) {
  const g = id ? goal(id) : null;
  if (id && !g) return pageMissing();
  return `${head(g ? 'Ziel bearbeiten' : 'Neues Ziel', g ? `#/ziel/${id}` : '#/goals')}<form id="gf" data-id="${id || ''}" autocomplete="off">
  <label class="fld"><span>Dein Ziel</span><textarea name="title" rows="2" maxlength="120" required>${esc(g?.title || '')}</textarea></label>
  ${POINTS.map(([k, t]) => `<label class="fld"><span>${t}</span><textarea name="${k}" rows="3" maxlength="2000" required>${esc(g?.[k] || '')}</textarea></label>`).join('')}
  <p class="err" role="alert"></p><button class="btn wide">Speichern</button></form>`;
}

function pageGoal(id) {
  const g = goal(id);
  if (!g) return pageMissing();
  const t = st.gt[id] || 'ziel', d = due(g);
  const tab = (k, l, dot) => `<button data-a="gtab" data-id="${id}" data-v="${k}" data-f="t${k}" aria-pressed="${t === k}"><span>${l}${dot ? '<i class="dot"></i><span class="vh"> steht an</span>' : ''}</span></button>`;
  return `<div class="gpage" data-gid="${id}">${head(esc(g.title), '#/goals', g.doneOn ? '' : starBtn(g))}
  <div class="seg" role="group" aria-label="Ansicht">${tab('ziel', 'Ziel')}${tab('q', 'Quarterly', d.quarter)}${tab('m', 'Monthly', d.month)}</div>
  ${{ ziel: goalMain, q: goalQuarter, m: goalMonth }[t](g)}</div>`;
}
const goalMain = (g) => `${g.doneOn ? `<p class="note">${icon('trophy')}<span>Erreicht am ${short(g.doneOn)}</span></p>` : ''}<section class="card">${points(g)}</section>
  <div class="acts"><a class="btn ghost" href="#/zielbearbeiten/${g.id}">${icon('pencil')}Bearbeiten</a><button class="btn ${g.doneOn ? 'ghost' : ''}" data-a="reach" data-id="${g.id}">${icon(g.doneOn ? 'archive-restore' : 'trophy')}${g.doneOn ? 'Wieder öffnen' : 'Ziel erreicht'}</button></div>
  <div class="acts"><button class="btn ghost bad" data-a="delgoal" data-id="${g.id}">${icon('trash-2')}Ziel löschen</button></div>`;

function goalQuarter(g) {
  const now = L.quarterOf(today), q = st.gq[g.id] || now, old = q === now && !g.doneOn ? L.openFromLast(g, q) : [];
  return `${stepper('gq', qText(q), q >= now, `data-id="${g.id}"`)}
  ${KINDS.map(([k, t]) => {
    const rs = g.risks.filter((r) => r.q === q && r.kind === k);
    return `<section class="card"><h2>${t}</h2>${rs.map((r) => `<div class="risk"><button class="sm" data-a="risk" data-id="${g.id}" data-r="${r.id}" data-f="r${r.id}"><span>${esc(r.text)}</span><small class="${r.action ? '' : 'due'}">${r.action ? `<b>Action:</b> ${esc(r.action)}` : 'Action ergänzen'}</small></button><button class="ib" data-a="delrisk" data-id="${g.id}" data-r="${r.id}" aria-label="Stichpunkt löschen">${icon('trash-2')}</button></div>`).join('')}
    <button class="btn ghost wide" data-a="risk" data-id="${g.id}" data-k="${k}" data-q="${q}" data-f="n${k}">${icon('plus')}Stichpunkt</button></section>`;
  }).join('')}
  ${old.length ? `<section class="card"><h2>Aus ${qText(old[0].q)} übernehmen</h2><p>Gilt etwas davon auch in diesem Quartal? Die Action kommt mit.</p>${old.map((r) => `<button class="pick" data-a="take" data-id="${g.id}" data-r="${r.id}"><span>${esc(r.text)}</span>${icon('plus')}</button>`).join('')}</section>` : ''}`;
}

function goalMonth(g) {
  const now = today.slice(0, 7), first = g.created.slice(0, 7), m = st.gm[g.id] || due(g).month || now, q = L.quarterOf(`${m}-01`);
  const canRate = !g.doneOn && m >= L.addDays(`${now}-01`, -1).slice(0, 7);
  const hs = st.habits.filter((h) => h.goal === g.id && !L.isArchived(h) && h.start <= L.monthEnd(m));
  const riskOf = (h) => g.risks.filter((r) => r.root === h.risk).sort((a, b) => (a.q < b.q ? 1 : -1))[0];
  const groups = new Map();
  for (const h of hs) { const r = riskOf(h), key = r?.root || ''; if (!groups.has(key)) groups.set(key, { r, hs: [] }); groups.get(key).hs.push(h); }
  const card = (h) => {
    const r = L.rate(h, st.logs.get(h.id), 'month', `${m}-01`, today), v = g.reviews[m]?.[h.id];
    return `<div class="gh c-${h.color}"><a class="srow" href="#/gewohnheit/${h.id}">${badge(h)}<span class="sm"><span class="sl"><span>${esc(h.name)}</span><b>${pctText(r)}</b></span><span class="bar"><i data-w="${r.pct ?? 0}"></i></span><small>${ruleText(L.current(h))} · ${r.total ? `${r.done} von ${r.total}` : 'noch keine Daten'}</small></span></a>
    ${h.note ? `<p>${esc(h.note)}</p>` : ''}
    <div class="rev" role="group" aria-label="Bewertung ${mText(m)}">${REVIEW.map(([k, t, s]) => `<button data-a="review" data-id="${g.id}" data-h="${h.id}" data-v="${k}" data-m="${m}" data-f="v${h.id}${k}" aria-pressed="${v === k}"${canRate ? '' : ' disabled'}><span>${t}<small>${v === k ? { keep: 'Bleibt so', adjust: 'Angepasst', replace: 'Ist der neue Habit' }[k] : s}</small></span>${v === k ? icon('check') : ''}</button>`).join('')}</div></div>`;
  };
  const risks = g.risks.filter((r) => r.q === q);
  const add = (root, label, sub) => `<a class="pick" href="#/neu/${g.id}/${root}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span>${icon('plus')}</a>`;
  return `${stepper('gm', mText(m), m >= now, `data-id="${g.id}"`, m <= first)}
  ${[...groups.values()].sort((a, b) => !a.r - !b.r).map(({ r, hs: list }) => `<section class="card"><h2>${r ? esc(r.text) : 'Ohne Stichpunkt'}</h2>${r?.action ? `<p><b>Action:</b> ${esc(r.action)}</p>` : ''}${list.map(card).join('')}</section>`).join('')}
  ${hs.length ? '' : '<p class="hint">Noch keine Habits für dieses Ziel. Nimm dir einen Stichpunkt vor und lege fest, was genau zu tun ist.</p>'}
  ${g.doneOn || m !== now ? '' : `<section class="card"><h2>Habit aufstellen</h2><p>Wähle einen Stichpunkt aus ${qText(q)}. Der Habit erscheint dann auch im Bereich Habits zum Abhaken.</p>${risks.map((r) => add(r.root, esc(r.text), KINDS.find(([k]) => k === r.kind)[1])).join('')}${add('-', 'Ohne Stichpunkt', '')}</section>`}`;
}

// Karte vergrößern: nutzt View Transitions, wo der Browser sie kann, sonst einfacher Wechsel.
async function morph(from, update, to) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  if (from) from.style.viewTransitionName = 'goal';
  let end;
  const t = document.startViewTransition(async () => {
    if (from) from.style.viewTransitionName = '';
    await update();
    end = to();
    if (end) end.style.viewTransitionName = 'goal';
  });
  t.ready.catch(() => {});
  await t.updateCallbackDone;
  t.finished.finally(() => { if (end) end.style.viewTransitionName = ''; });
}
const gcard = (id) => $(`.gcard[data-gid="${id}"]`);
function fillPeek(id) {
  const g = goal(id), d = dueText(g);
  $('#peek').innerHTML = `<div class="ph"><h2 id="peek-title">${esc(g.title)}</h2>${g.doneOn ? '' : starBtn(g)}<button class="ib" data-a="unpeek" data-id="${id}" aria-label="Schließen">${icon('x')}</button></div><div class="pb">${d ? `<p class="due">${d}</p>` : ''}${points(g)}</div><button class="btn wide" data-a="opengoal" data-id="${id}">${icon('maximize-2')}Ziel öffnen</button>`;
}
async function saveGoal(g, habits = []) {
  await db.saveGoal(g, habits);
  await load(); render();
  if ($('#peek').open) fillPeek(g.id);
}
const pageMissing = () => `${head('Nicht gefunden', '#/')}<section class="empty"><p>Diese Gewohnheit gibt es nicht mehr.</p></section>`;

function pageSettings() {
  const arch = st.habits.filter(L.isArchived);
  return `${head('Einstellungen', '#/')}
  <section class="card"><h2>Akzentfarbe</h2><div class="sw">${Object.entries(L.COLORS).map(([c, t]) => `<label class="c-${c}"><input type="radio" name="accent" data-c="accent" value="${c}" aria-label="${t}" ${c === (st.meta.accent || 'cyan') ? 'checked' : ''}><span></span></label>`).join('')}</div></section>
  <section class="card"><h2>Motivationssprüche</h2><p>${quotes().length ? 'Jeden Tag erscheint einer davon in zufälliger Reihenfolge. Tippe auf einen Spruch, um ihn zu ändern.' : 'Trage eigene Sprüche ein. Jeden Tag erscheint dann ein anderer in der App.'}</p>
  ${quotes().length ? `<div class="list qlist">${quotes().map((q) => `<div class="srow"><button class="sm" data-a="quote" data-id="${q.id}" data-f="q${q.id}">${esc(q.text)}</button><button class="ib" data-a="delquote" data-id="${q.id}" aria-label="Spruch löschen">${icon('trash-2')}</button></div>`).join('')}</div>` : ''}
  <button class="btn ghost wide" data-a="quote" data-f="qnew">${icon('plus')}Spruch hinzufügen</button></section>
  <section class="card"><h2>Backup</h2><p>Sichert alles in einer verschlüsselten Datei, auch für den Umzug auf ein neues Handy. ${st.meta.lastBackup ? `Letztes Backup: ${short(st.meta.lastBackup)}.` : 'Du hast noch kein Backup erstellt.'}</p>
  <button class="btn wide" data-a="export">${icon('download')}Backup erstellen</button><button class="btn ghost wide" data-a="import">${icon('upload')}Backup importieren</button><input type="file" id="file" data-c="file" hidden></section>
  ${arch.length ? `<section class="card"><h2>Archiv</h2><div class="list">${arch.map((h) => `<a class="srow" href="#/gewohnheit/${h.id}">${badge(h)}<span class="sm">${esc(h.name)}</span>${icon('chevron-right')}</a>`).join('')}</div></section>` : ''}
  <section class="card"><h2>Deine Daten</h2><p>Alle Einträge liegen nur auf diesem Gerät. Die App sendet sie nirgendwohin.</p><p id="persist"></p><p>Wenn du in Chrome die Websitedaten löschst, sind auch deine Einträge weg. Ein aktuelles Backup schützt davor.</p></section>`;
}

/* ---------- Anzeige ---------- */
const TABS = [['#/win', 'Daily Win', 'trophy'], ['#/', 'Habits', 'list-checks'], ['#/goals', 'Goals', 'target']];
let lastRoute;
function render() {
  const route = location.hash || '#/';
  const [, page, id, ...rest] = route.split('/');
  const tab = page === 'win' ? 0 : page === 'goals' || page.startsWith('ziel') ? 2 : page === 'einstellungen' ? -1 : 1;
  const f = document.activeElement?.dataset?.f;
  const pages = { '': pageHome, statistik: pageStats, gewohnheit: pageHabit, neu: (gid, root, replaces) => pageForm(null, gid, replaces), bearbeiten: (x) => pageForm(x), zielneu: () => pageGoalForm(), zielbearbeiten: pageGoalForm, ziel: pageGoal, win: pageWin, goals: pageGoals, einstellungen: pageSettings };
  document.body.className = `a-${st.meta.accent || 'cyan'}${page === 'ziel' ? ' full' : ''}`;
  $('#view').innerHTML = (pages[page] || pageHome)(id, ...rest);
  $('#tabs').innerHTML = TABS.map(([to, t, i], n) => `<a href="${to}" ${n === tab ? 'aria-current="page"' : ''}><span>${icon(i)}${n === 2 && st.goals.some(dueText) ? '<i class="dot"></i>' : ''}</span>${t}</a>`).join('');
  for (const el of document.querySelectorAll('[data-w]')) el.style.width = `${el.dataset.w}%`;
  if (route !== lastRoute) { scrollTo(0, 0); lastRoute = route; }
  else if (f) $(`[data-f="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
  if ($('#hf')) syncForm();
  if ($('#persist')) navigator.storage?.persisted?.().then((p) => {
    const el = $('#persist');
    if (el) el.textContent = p ? 'Der Speicher ist gegen automatisches Aufräumen durch Android geschützt.' : 'Der Speicher ist noch nicht dauerhaft geschützt. Das klappt meist, sobald die App auf dem Startbildschirm installiert ist.';
  });
}

let toastT;
function toast(text, action, fn) {
  const t = $('#toast');
  t.textContent = text;
  if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = fn; t.append(b); }
  t.classList.add('on');
  clearTimeout(toastT);
  if (!action) toastT = setTimeout(() => t.classList.remove('on'), 3500);
}

// Dialog mit optionalen Passwort- oder Textfeldern. run() darf Fehler werfen, sie erscheinen im Dialog.
function dialog({ title, text, fields = [], ok, bad, run }) {
  const d = $('#dlg');
  d.innerHTML = `<form><h2 id="dlg-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${fields.map(([n, l, ac, val, optional]) => `<label class="fld"><span>${l}</span>${ac === 'area' ? `<textarea name="${n}" rows="4" maxlength="300" ${optional ? '' : 'required'}>${esc(val)}</textarea>` : `<input type="password" name="${n}" autocomplete="${ac}" required>`}</label>`).join('')}<p class="err" role="alert"></p><div class="acts"><button type="button" class="btn ghost" data-x>Abbrechen</button><button class="btn ${bad ? 'danger' : ''}">${esc(ok)}</button></div></form>`;
  $('[data-x]', d).onclick = () => d.close();
  const form = $('form', d);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('button:not([data-x])', form);
    b.disabled = true; $('.err', form).textContent = '';
    try { const next = await run(Object.fromEntries(new FormData(form))); d.close(); next?.(); }
    catch (x) { $('.err', form).textContent = x.message; b.disabled = false; }
  };
  if (!d.open) d.showModal();
}
// close kommt verzögert: Ein inzwischen geöffneter Folgedialog darf nicht geleert werden.
$('#dlg').addEventListener('close', () => { if (!$('#dlg').open) $('#dlg').innerHTML = ''; });

/* ---------- Aktionen ---------- */
let depth = 0;
const goBack = (to) => { if (depth > 0) { depth -= 2; history.back(); } else location.replace(to); };
const act = {
  back: (d) => goBack(d.to),
  async tap({ id, k }) {
    const h = habit(id), log = st.logs.get(id), { s } = L.dayStatus(h, log, k, today);
    if (s === 'before') return toast(`Liegt vor dem Start (${short(h.start)}). Du kannst das Startdatum beim Bearbeiten ändern.`);
    if (s === 'off') return toast('An diesem Tag ist die Gewohnheit nicht geplant.');
    if (s === 'paused') return toast('An diesem Tag war die Gewohnheit archiviert.');
    const v = L.nextEntry(h, log, k, today);
    await db.setEntry(id, k, v);
    if (v) log.set(k, v); else log.delete(k);
    render();
  },
  fav({ id }) { const g = goal(id); return saveGoal({ ...g, fav: !g.fav }); },
  peek: ({ id }) => morph(gcard(id), () => { fillPeek(id); $('#peek').showModal(); }, () => $('#peek')),
  unpeek: ({ id }) => morph($('#peek'), () => $('#peek').close(), () => gcard(id)),
  opengoal: ({ id }) => morph($('#peek'), () => {
    $('#peek').close();
    const done = new Promise((r) => addEventListener('hashchange', r, { once: true }));
    location.hash = `#/ziel/${id}`;
    return done;
  }, () => $('.gpage')),
  gtab: ({ id, v }) => { st.gt[id] = v; render(); },
  gq: ({ id, n }) => { st.gq[id] = L.quarterShift(st.gq[id] || L.quarterOf(today), +n); render(); },
  gm: ({ id, n }) => { st.gm[id] = shift('month', `${st.gm[id] || due(goal(id)).month || today.slice(0, 7)}-01`, +n).slice(0, 7); render(); },
  reach({ id }) {
    const g = goal(id);
    if (g.doneOn) return saveGoal({ ...g, doneOn: null });
    const n = active().filter((h) => h.goal === id).length;
    dialog({ title: 'Ziel erreicht?', text: `Glückwunsch! Das Ziel wandert in die Liste „Erreicht“.${n ? ' Die zugehörigen Habits laufen weiter, du kannst sie im Bereich Habits archivieren.' : ''}`, ok: 'Erreicht',
      run: async () => { await saveGoal({ ...g, doneOn: today, fav: false }); return () => goBack('#/goals'); } });
  },
  delgoal({ id }) {
    dialog({ title: 'Ziel löschen?', text: 'Das Ziel samt Quarterly und Monthly geht dauerhaft verloren. Zugehörige Habits bleiben im Bereich Habits erhalten.', ok: 'Löschen', bad: true,
      run: async () => {
        await db.deleteGoal(id, st.habits.filter((h) => h.goal === id).map(({ goal: _g, risk: _r, note: _n, ...h }) => h));
        await load();
        return () => goBack('#/goals');
      } });
  },
  risk({ id, r, k, q }) {
    const g = goal(id), old = g.risks.find((x) => x.id === r);
    dialog({ title: KINDS.find(([x]) => x === (old?.kind || k))[1], ok: 'Speichern', fields: [['text', 'Stichpunkt', 'area', old?.text || ''], ['action', 'Action: Wenn das eintritt, dann …', 'area', old?.action || '', true]],
      run: async (f) => {
        const text = f.text.trim(), action = f.action.trim();
        if (!text) throw new Error('Bitte gib einen Stichpunkt ein.');
        const nid = crypto.randomUUID();
        await saveGoal({ ...g, risks: old ? g.risks.map((x) => (x === old ? { ...x, text, action } : x)) : [...g.risks, { id: nid, root: nid, q, kind: k, text, action }] });
      } });
  },
  delrisk({ id, r }) {
    const g = goal(id);
    dialog({ title: 'Stichpunkt löschen?', text: g.risks.find((x) => x.id === r).text, ok: 'Löschen', bad: true, run: () => saveGoal({ ...g, risks: g.risks.filter((x) => x.id !== r) }) });
  },
  take({ id, r }) {
    const g = goal(id), old = g.risks.find((x) => x.id === r);
    return saveGoal({ ...g, risks: [...g.risks, { ...old, id: crypto.randomUUID(), q: L.quarterOf(today) }] });
  },
  review({ id, h, v, m }) {
    const g = goal(id);
    st.gm[id] = m;
    if (v === 'adjust') { location.hash = `#/bearbeiten/${h}/${m}`; return; }
    if (v === 'replace') { location.hash = `#/neu/${id}/${habit(h).risk || '-'}/${h}/${m}`; return; }
    const month = { ...g.reviews[m] };
    if (month[h] === 'keep') delete month[h]; else month[h] = 'keep';
    return saveGoal({ ...g, reviews: { ...g.reviews, [m]: month } });
  },
  quote({ id }) {
    const q = quotes().find((x) => x.id === id);
    dialog({ title: q ? 'Spruch ändern' : 'Neuer Spruch', ok: 'Speichern', fields: [['text', 'Dein Spruch', 'area', q?.text || '']],
      run: async ({ text }) => {
        const t = text.trim().slice(0, 300);
        if (!t) throw new Error('Bitte gib einen Spruch ein.');
        await saveQuotes(q ? quotes().map((x) => (x.id === id ? { id, text: t } : x)) : [...quotes(), { id: crypto.randomUUID(), text: t }]);
      } });
  },
  delquote({ id }) {
    dialog({ title: 'Spruch löschen?', text: quotes().find((x) => x.id === id).text, ok: 'Löschen', bad: true, run: () => saveQuotes(quotes().filter((x) => x.id !== id)) });
  },
  async win({ v, k }) {
    const old = st.wins.get(k) || [], now = L.AREAS.filter((a) => (a === v ? !old.includes(a) : old.includes(a)));
    await db.setWin(k, now);
    if (now.length) st.wins.set(k, now); else st.wins.delete(k);
    navigator.storage?.persist?.();
    st.party = now.length === 3;
    render();
    st.party = false;
  },
  wday: ({ k }) => { st.day = k === today ? null : k; render(); scrollTo({ top: 0, behavior: 'smooth' }); },
  wtoday: () => { st.day = null; render(); },
  wm: ({ n }) => { st.wm = shift('month', `${st.wm || today.slice(0, 7)}-01`, +n).slice(0, 7); render(); },
  wy: ({ n }) => { st.wy = String(+(st.wy || today.slice(0, 4)) + +n); st.sel = null; render(); },
  period: ({ v }) => { st.period = v; st.ref = today; render(); },
  ref: ({ n }) => { st.ref = shift(st.period, st.ref || today, +n); render(); },
  cal: ({ id, n }) => { st.cal[id] = shift('month', `${st.cal[id] || today.slice(0, 7)}-01`, +n).slice(0, 7); render(); },
  year: ({ id, n }) => { st.year[id] = String(+(st.year[id] || today.slice(0, 4)) + +n); st.sel = null; render(); },
  ydsel: ({ k }) => { st.sel = k; render(); },
  async move({ id, n }) {
    const hs = active(), i = hs.findIndex((h) => h.id === id), o = hs[i + +n];
    if (!o) return toast(+n < 0 ? 'Steht schon ganz oben.' : 'Steht schon ganz unten.');
    const a = { ...hs[i], order: o.order }, b = { ...o, order: hs[i].order };
    await db.saveHabits(a, b); await load(); render(); toast('Reihenfolge geändert.');
  },
  async archive({ id }) {
    const h = structuredClone(habit(id)), p = h.pauses.find((x) => !x.to);
    if (p) { if (p.from === today) h.pauses = h.pauses.filter((x) => x !== p); else p.to = today; } else h.pauses.push({ from: today, to: null });
    await db.saveHabits(h); await load(); render();
    toast(p ? 'Wieder aktiv. Die Pause zählt nicht als Lücke.' : 'Archiviert. Du findest sie in den Einstellungen.');
  },
  delete({ id }) {
    dialog({ title: `„${habit(id).name}“ löschen?`, text: 'Alle Einträge dieser Gewohnheit gehen dauerhaft verloren. Beim Archivieren bleiben sie erhalten.', ok: 'Löschen', bad: true,
      run: async () => { await db.deleteHabit(id); await load(); return () => location.replace('#/'); } });
  },
  export() {
    dialog({ title: 'Backup erstellen', text: 'Ohne dieses Passwort lässt sich das Backup nicht wiederherstellen. Bewahre es sicher auf.', ok: 'Erstellen',
      fields: [['pw', 'Passwort (mindestens 6 Zeichen)', 'new-password'], ['pw2', 'Passwort wiederholen', 'new-password']],
      run: async ({ pw, pw2 }) => {
        if (pw.length < 6) throw new Error('Das Passwort braucht mindestens 6 Zeichen.');
        if (pw !== pw2) throw new Error('Die Passwörter stimmen nicht überein.');
        const entries = [...st.logs].flatMap(([habitId, m]) => [...m].map(([date, value]) => ({ habitId, date, value })));
        const text = await encrypt({ habits: st.habits, entries, wins: [...st.wins].map(([date, areas]) => ({ date, areas })), goals: st.goals, settings: { accent: st.meta.accent || 'cyan', quotes: quotes() } }, pw);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = `daily-win-backup-${today}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        await db.setMeta('lastBackup', today); st.meta.lastBackup = today;
        return () => { render(); toast('Backup erstellt. Du findest es unter Downloads.'); };
      } });
  },
  import: () => $('#file').click(),
};

async function importFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 5e7) return toast('Das ist keine Backup-Datei dieser App.');
  const text = await file.text();
  dialog({ title: 'Backup importieren', text: `Datei: ${file.name}`, ok: 'Öffnen', fields: [['pw', 'Passwort', 'current-password']],
    run: async ({ pw }) => {
      const data = await decrypt(text, pw);
      const go = async () => { await db.replaceAll(data); navigator.storage?.persist?.(); await load(); return () => { render(); toast('Backup importiert.'); }; };
      if (!st.habits.length && !st.wins.size && !quotes().length && !st.goals.length) return go();
      return () => dialog({ title: 'Vorhandene Daten ersetzen?', text: `Das Backup enthält ${data.habits.length} Gewohnheiten mit ${data.entries.length} Einträgen und ${data.wins.length} Tage mit Wins, ${data.goals.length} Ziele und ${data.settings.quotes.length} Sprüche. Alles, was jetzt in der App steht (${st.habits.length} Gewohnheiten, ${st.wins.size} Tage mit Wins, ${st.goals.length} Ziele, ${quotes().length} Sprüche), wird dabei überschrieben.`, ok: 'Ersetzen', bad: true, run: go });
    } });
}

function readRules(f) {
  const d = new FormData(f), kind = d.get('kind');
  return { mode: kind === 'week' ? 'week' : 'days', days: kind === 'days' ? d.getAll('day').map(Number) : [0, 1, 2, 3, 4, 5, 6], target: Number(d.get('target')), def: d.get('def') };
}
function syncForm() {
  const f = $('#hf'), kind = f.elements.kind.value;
  for (const el of f.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== kind;
  if ($('#retro')) {
    const h = habit(f.dataset.id);
    $('#retro').hidden = h.start >= today || L.changeRules(h, readRules(f), today) === h.versions;
  }
}
async function saveForm(f) {
  const d = new FormData(f), rules = readRules(f), old = habit(f.dataset.id);
  const fail = (t) => { $('.err', f).textContent = t; };
  const name = d.get('name').trim(), start = d.get('start');
  if (!name) return fail('Bitte gib einen Namen ein.');
  if (!rules.days.length) return fail('Bitte wähle mindestens einen Wochentag.');
  if (!L.isDate(start) || start > today) return fail('Bitte wähle ein gültiges Startdatum, spätestens heute.');
  const base = old || { id: crypto.randomUUID(), order: Math.max(0, ...st.habits.map((h) => h.order)) + 1, pauses: [] };
  // Aus dem Monthly heraus: neu/Ziel/Stichpunkt/Ersetzt/Monat oder bearbeiten/Habit/Monat
  const [, page, , ...rest] = location.hash.split('/');
  const g = goal(old ? old.goal : location.hash.split('/')[2]), replaced = page === 'neu' ? habit(rest[1]) : null, month = page === 'neu' ? rest[2] : rest[0];
  const h = { ...base, name, start, icon: d.get('icon'), color: d.get('color') };
  h.versions = old ? L.changeRules({ ...old, start }, rules, today, !$('#retro').hidden && d.get('retro') === 'on') : [{ from: start, ...rules }];
  if (g) {
    h.goal = g.id; h.note = d.get('note').trim();
    if (!old) h.risk = rest[0] === '-' ? null : rest[0];
    const extra = replaced && !L.isArchived(replaced) ? [{ ...replaced, pauses: [...replaced.pauses, { from: today, to: null }] }] : [];
    const reviews = month ? { ...g.reviews, [month]: { ...g.reviews[month], [h.id]: replaced ? 'replace' : 'adjust' } } : g.reviews;
    await db.saveGoal({ ...g, reviews }, [h, ...extra]);
  } else await db.saveHabits(h);
  navigator.storage?.persist?.();
  await load();
  goBack(g && (month || !old) ? `#/ziel/${g.id}` : old ? `#/gewohnheit/${h.id}` : '#/');
}
async function saveGoalForm(f) {
  const d = new FormData(f), v = Object.fromEntries(['title', ...POINTS.map(([k]) => k)].map((k) => [k, d.get(k).trim()]));
  v.title = v.title.replace(/\s+/g, ' ');
  if (Object.values(v).some((x) => !x)) { $('.err', f).textContent = 'Bitte fülle das Ziel und alle 4 Punkte aus.'; return; }
  const old = goal(f.dataset.id);
  const g = { ...(old || { id: crypto.randomUUID(), fav: false, created: today, doneOn: null, risks: [], reviews: {} }), ...v };
  await db.saveGoal(g);
  navigator.storage?.persist?.();
  await load();
  goBack(old ? `#/ziel/${g.id}` : '#/goals');
}

/* ---------- Gesten ---------- */
// Wischen wechselt den Hauptbereich. Langes Drücken auf eine Habit-Zeile startet das Umsortieren.
let swipe = null, hold = null;
const mainTab = () => ({ win: 0, '': 1, statistik: 1, goals: 2 })[location.hash.split('/')[1] || ''];

function startDrag() {
  const rows = [...document.querySelectorAll('.grid .row[data-id]')], from = rows.indexOf(hold.row);
  if (rows.length < 2 || from < 0) return;
  swipe = null;
  Object.assign(hold, { on: true, rows, from, to: from, scroll: scrollY, h: hold.row.offsetHeight, mid: rows.map((r) => r.offsetTop + r.offsetHeight / 2) });
  hold.row.classList.add('drag');
  $('.grid').classList.add('sorting');
  navigator.vibrate?.(20);
  const loop = () => {
    if (!hold?.on) return;
    const d = hold.y < 90 ? -7 : hold.y > innerHeight - 130 ? 7 : 0;
    if (d) { scrollBy(0, d); moveDrag(); }
    requestAnimationFrame(loop);
  };
  loop();
}
function moveDrag() {
  const { rows, from, mid, h } = hold;
  const min = mid[0] - mid[from], max = mid[mid.length - 1] - mid[from];
  const dy = Math.max(min, Math.min(max, hold.y - hold.y0 + scrollY - hold.scroll)), c = mid[from] + dy;
  hold.to = from;
  while (hold.to < rows.length - 1 && c > mid[hold.to + 1] - h / 2) hold.to++;
  while (hold.to > 0 && c < mid[hold.to - 1] + h / 2) hold.to--;
  rows.forEach((r, i) => {
    const s = i === from ? dy : i > from && i <= hold.to ? -h : i < from && i >= hold.to ? h : 0;
    r.style.transform = s ? `translateY(${s}px)` : '';
  });
}
async function endDrag({ rows, from, to }) {
  const ids = rows.map((r) => r.dataset.id);
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  const orders = ids.map((id) => habit(id).order).sort((a, b) => a - b);
  try { if (to !== from) { await db.saveHabits(...ids.map((id, i) => ({ ...habit(id), order: orders[i] }))); await load(); } }
  finally { render(); }
}
const cancelHold = () => { clearTimeout(hold?.timer); hold = null; };

document.addEventListener('touchstart', (e) => {
  if (hold?.on) return;
  cancelHold(); swipe = null;
  if (e.touches.length > 1 || $('dialog[open]')) return;
  const { clientX: x, clientY: y } = e.touches[0];
  // Der äußerste Rand gehört der Zurück-Geste von Android.
  if (mainTab() !== undefined && x > 24 && x < innerWidth - 24 && !e.target.closest('#tabs')) swipe = { x, y, t: e.timeStamp };
  const row = e.target.closest('.grid .row[data-id]');
  if (row) hold = { row, x0: x, y0: y, y, timer: setTimeout(startDrag, 420) };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  const { clientX: x, clientY: y } = e.touches[0];
  if (hold?.on) { e.preventDefault(); hold.y = y; moveDrag(); } else if (hold && Math.hypot(x - hold.x0, y - hold.y0) > 10) cancelHold();
}, { passive: false });
document.addEventListener('touchend', (e) => {
  const h = hold, s = swipe;
  if (h?.on) { if (e.touches.length) return; e.preventDefault(); cancelHold(); guard(endDrag(h)); return; }
  cancelHold(); swipe = null;
  if (!s || e.touches.length) return;
  const { clientX, clientY } = e.changedTouches[0], dx = clientX - s.x, dy = clientY - s.y;
  if (Math.abs(dx) < 60 || Math.abs(dx) < 1.8 * Math.abs(dy) || e.timeStamp - s.t > 700) return;
  const dir = dx < 0 ? 1 : -1, to = TABS[mainTab() + dir];
  if (!to) return;
  const v = $('#view');
  v.classList.remove('from-l', 'from-r'); void v.offsetWidth;
  v.classList.add(dir > 0 ? 'from-r' : 'from-l');
  location.hash = to[0];
}, { passive: false });
document.addEventListener('touchcancel', () => { const on = hold?.on; cancelHold(); swipe = null; if (on) render(); });
document.addEventListener('contextmenu', (e) => { if (hold) e.preventDefault(); });
$('#view').addEventListener('animationend', (e) => { if (e.target.id === 'view') e.target.classList.remove('from-l', 'from-r'); });

const guard = (p) => Promise.resolve(p).catch((e) => { console.error(e); toast('Das hat nicht geklappt. Es wurde nichts gespeichert.'); });
document.addEventListener('click', (e) => { const el = e.target.closest('[data-a]'); if (el) guard(act[el.dataset.a]?.(el.dataset)); });
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.wseg')) { e.preventDefault(); guard(act.win(e.target.dataset)); }
});
document.addEventListener('submit', (e) => { if (e.target.id === 'hf') { e.preventDefault(); guard(saveForm(e.target)); } if (e.target.id === 'gf') { e.preventDefault(); guard(saveGoalForm(e.target)); } });
document.addEventListener('change', (e) => {
  if (e.target.dataset.c === 'file') return guard(importFile(e.target));
  if (e.target.dataset.c === 'accent') { const v = e.target.value; return guard(db.setMeta('accent', v).then(() => { st.meta.accent = v; document.body.className = `a-${v}`; })); }
  if (e.target.closest('#hf')) syncForm();
});
$('#peek').addEventListener('click', (e) => { if (e.target.id === 'peek') act.unpeek({ id: $('[data-a=unpeek]', e.target).dataset.id }); });
addEventListener('hashchange', () => { if ($('#peek').open) $('#peek').close(); depth++; st.sel = null; st.day = null; render(); });

// Nach Mitternacht oder beim Zurückkehren den Tag aktualisieren, aber keine offene Eingabe verwerfen.
async function refresh() {
  if (document.hidden || hold?.on || $('#hf') || $('#gf') || $('dialog[open]')) return;
  today = L.todayKey();
  await load(); render();
}
document.addEventListener('visibilitychange', () => guard(refresh()));
setInterval(() => { if (L.todayKey() !== today) guard(refresh()); }, 30000);

if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (w) => { if (w && had) toast('Neue Version verfügbar.', 'Aktualisieren', () => w.postMessage('update')); };
    offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  }).catch(console.error);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
}

try { await load(); render(); }
catch (e) { console.error(e); $('#view').innerHTML = '<section class="empty"><h2>Der lokale Speicher ist nicht verfügbar</h2><p>Öffne die App nicht im Inkognito-Modus und prüfe, ob auf dem Handy noch Speicher frei ist.</p></section>'; }
