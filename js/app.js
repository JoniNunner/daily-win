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

const st = { habits: [], logs: new Map(), wins: new Map(), meta: {}, period: 'month', ref: null, cal: {}, year: {}, sel: null };
let today = L.todayKey();
const habit = (id) => st.habits.find((h) => h.id === id);
const active = () => st.habits.filter((h) => !L.isArchived(h));

async function load() {
  const d = await db.load();
  st.habits = d.habits.sort((a, b) => a.order - b.order);
  st.logs = new Map(d.habits.map((h) => [h.id, new Map()]));
  for (const e of d.entries) st.logs.get(e.habitId)?.set(e.date, e.value);
  st.wins = new Map(d.wins.map((w) => [w.date, w.areas]));
  st.meta = d.meta;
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

function backupNote() {
  const oldest = [L.firstWin(st.wins), ...st.habits.map((h) => h.start)].filter(Boolean).sort()[0] || today, last = st.meta.lastBackup;
  if ((last || oldest) >= L.addDays(today, last ? -30 : -7)) return '';
  return `<a class="note" href="#/einstellungen">${icon('shield-check')}<span>${last ? `Letztes Backup: ${short(last)}` : 'Noch kein Backup erstellt'}. Jetzt sichern</span>${icon('chevron-right')}</a>`;
}

function streakLine(h) {
  const log = st.logs.get(h.id);
  const { cur, unit } = L.streaks(h, log, today);
  const w = L.current(h).mode === 'week' ? L.weekInfo(h, log, L.weekStart(today), today) : null;
  const parts = [];
  if (w) parts.push(`${w.done}/${w.target} Woche`);
  if (cur) parts.push(`<span class="fl">${icon('flame')}${w ? cur : unitText(cur, unit)}</span>`);
  return parts.join(' ');
}

/* ---------- Seiten ---------- */
function pageHome() {
  const hs = active();
  const days = [-4, -3, -2, -1, 0].map((n) => L.addDays(today, n));
  const top = head('Habits', '', `${gear}<a class="ib accent" href="#/neu" aria-label="Neue Gewohnheit">${icon('plus')}</a>`) + homeTabs(0);
  if (!hs.length) return `${top}<section class="empty">${icon('list-checks')}<h2>Womit möchtest du anfangen?</h2><p>Lege deine erste Gewohnheit an, zum Beispiel Sport oder kein Alkohol.</p><a class="btn" href="#/neu">Gewohnheit anlegen</a>${st.habits.length ? '' : '<p>Neues Handy? <a href="#/einstellungen">Backup importieren</a></p>'}</section>`;
  const due = hs.filter((h) => L.current(h).mode === 'days').map((h) => L.dayStatus(h, st.logs.get(h.id), today, today).s).filter((s) => ['done', 'failed', 'open'].includes(s));
  const done = due.filter((s) => s === 'done').length;
  const summary = due.length ? `<p class="sum"><strong>${done} von ${due.length}</strong> heute erledigt</p><div class="bar big"><i data-w="${(done / due.length) * 100}"></i></div>` : '<p class="sum">Für heute ist nichts fest geplant.</p>';
  return `${top}<section class="hero"><p class="date">${long(today)}</p>${summary}</section>
  ${backupNote()}
  <section class="grid"><div class="row hd" aria-hidden="true"><span></span>${days.map((k) => `<span class="dh${k === today ? ' now' : ''}">${k === today ? 'Heute' : WD[L.weekday(k)]}<b>${+k.slice(8)}</b></span>`).join('')}</div>
  ${hs.map((h) => `<div class="row c-${h.color}"><a class="who" href="#/gewohnheit/${h.id}">${badge(h)}<span class="nm"><span>${esc(h.name)}</span><small>${streakLine(h)}</small></span></a>${days.map((k) => dayButton(h, k)).join('')}</div>`).join('')}</section>
  <p class="hint">Antippen wechselt den Status. Ältere Tage trägst du im Kalender nach: Tippe dafür auf den Namen.</p>`;
}

function periodTitle(kind, ref) {
  const { from, to } = L.periodRange(kind, ref);
  if (kind === 'week') return `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  return kind === 'month' ? `${MON[+ref.slice(5, 7) - 1]} ${ref.slice(0, 4)}` : ref.slice(0, 4);
}
const shift = (kind, ref, n) => { const r = L.periodRange(kind, ref); return n > 0 ? L.addDays(r.to, 1) : L.addDays(r.from, -1); };
const stepper = (a, title, nextOff, extra = '') => `<div class="step"><button class="ib" data-a="${a}" data-n="-1" ${extra} data-f="${a}-" aria-label="Zurückblättern">${icon('chevron-left')}</button><h2>${title}</h2><button class="ib" data-a="${a}" data-n="1" ${extra} data-f="${a}+" ${nextOff ? 'disabled' : ''} aria-label="Weiterblättern">${icon('chevron-right')}</button></div>`;

function pageStats() {
  const ref = st.ref && st.ref <= today ? st.ref : today;
  const rows = active().map((h) => ({ h, r: L.rate(h, st.logs.get(h.id), st.period, ref, today), s: L.streaks(h, st.logs.get(h.id), today) }));
  const sum = rows.reduce((a, { r }) => ({ done: a.done + r.done, total: a.total + r.total }), { done: 0, total: 0 });
  sum.pct = sum.total ? Math.round((sum.done / sum.total) * 100) : null;
  return `${head('Habits', '', gear)}${homeTabs(1)}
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
  <p class="rule">${badge(h)}<span>${ruleText(L.current(h))}<br><small>Start: ${short(h.start)}${arch ? ' · archiviert' : ''}</small></span></p>
  <section class="tiles">${tile(unitText(s.cur, s.unit), 'Aktuelle Serie')}${tile(unitText(s.best, s.unit), 'Längste Serie')}${tile(pctText(L.rate(h, log, 'week', today, today)), 'Diese Woche')}${tile(pctText(L.rate(h, log, 'month', today, today)), 'Dieser Monat')}</section>
  <section class="card">${stepper('cal', `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ym >= today.slice(0, 7), `data-id="${id}"`)}
  <div class="cal">${WD.map((d) => `<span class="wd">${d}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>
  <p class="legend"><span><i class="s-done"></i>erledigt</span><span><i class="s-failed"></i>nicht geschafft</span><span><i class="s-open"></i>offen</span></p></section>
  <section class="card">${stepper('year', y, y >= today.slice(0, 4), `data-id="${id}"`)}<div class="year">${year}</div><p class="hint" role="status">${sel}</p></section>
  ${arch ? '' : `<div class="acts"><button class="btn ghost" data-a="move" data-id="${id}" data-n="-1" data-f="up">${icon('arrow-up')}Nach oben</button><button class="btn ghost" data-a="move" data-id="${id}" data-n="1" data-f="dn">${icon('arrow-down')}Nach unten</button></div>`}
  <div class="acts"><button class="btn ghost" data-a="archive" data-id="${id}">${icon(arch ? 'archive-restore' : 'archive')}${arch ? 'Reaktivieren' : 'Archivieren'}</button><button class="btn ghost bad" data-a="delete" data-id="${id}">${icon('trash-2')}Löschen</button></div></div>`;
}

function pageForm(id) {
  const h = id ? habit(id) : null;
  if (id && !h) return pageMissing();
  const v = h ? L.current(h) : { mode: 'days', days: [0, 1, 2, 3, 4, 5, 6], target: 3, def: 'open' };
  const kind = v.mode === 'week' ? 'week' : v.days.length === 7 ? 'daily' : 'days';
  const col = h?.color || Object.keys(L.COLORS)[st.habits.length % 7];
  const radio = (name, val, label, on, sub = '') => `<label><input type="radio" name="${name}" value="${val}" ${on ? 'checked' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
  return `${head(h ? 'Bearbeiten' : 'Neue Gewohnheit', h ? `#/gewohnheit/${id}` : '#/')}
  <form id="hf" data-id="${id || ''}" autocomplete="off">
  <label class="fld"><span>Name</span><input name="name" maxlength="60" required value="${esc(h?.name || '')}" placeholder="z. B. Sport"></label>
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
  return `${head('Daily Win', '', gear)}
  <div class="wtop"><p><strong>${k === today ? 'Heute' : 'Nachtragen'}</strong><span>${long(k)}</span></p>${k === today ? '' : '<button class="btn ghost" data-a="wtoday">Zu heute</button>'}</div>
  ${ring(k)}${backupNote()}
  <section class="card">${stepper('wm', `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ym >= today.slice(0, 7))}
  <div class="total"><strong>${pctText(m)}</strong><span>${m.pct === null ? 'Noch keine Daten in diesem Monat' : 'der Tage mit allen 3 Wins'}</span></div>
  <div class="cal">${WD.map((d) => `<span class="wd">${d}</span>`).join('')}${'<span></span>'.repeat(L.weekday(`${ym}-01`))}${dates(ym).map(cell).join('')}</div>${legend}</section>
  <section class="card areas"><h2>Wins pro Bereich im ${MON[+ym.slice(5) - 1]}</h2>${L.AREAS.map((a) => `<div class="srow c-${AREA[a][2]}"><span class="badge">${icon(AREA[a][1])}</span><span class="sm"><span class="sl"><span>${AREA[a][0]}</span><b>${m.areas[a]}</b></span><span class="bar"><i data-w="${m.days ? (m.areas[a] / m.days) * 100 : 0}"></i></span></span></div>`).join('')}</section>
  <section class="tiles gap"><div class="tile"><strong>${unitText(s.cur, 'day')}</strong><span>Aktuelle Serie (3 Wins)</span></div><div class="tile"><strong>${unitText(s.best, 'day')}</strong><span>Längste Serie (3 Wins)</span></div></section>
  <section class="card">${stepper('wy', y, y >= today.slice(0, 4))}<div class="year">${year}</div><p class="hint" role="status">${sel}</p></section>`;
}
const pageGoals = () => `${head('Goals', '', gear)}<section class="empty">${icon('target')}<h2>Hier entstehen deine Ziele</h2><p>Dieser Bereich ist vorbereitet, aber noch ohne Funktion.</p></section>`;
const pageMissing = () => `${head('Nicht gefunden', '#/')}<section class="empty"><p>Diese Gewohnheit gibt es nicht mehr.</p></section>`;

function pageSettings() {
  const arch = st.habits.filter(L.isArchived);
  return `${head('Einstellungen', '#/')}
  <section class="card"><h2>Akzentfarbe</h2><div class="sw">${Object.entries(L.COLORS).map(([c, t]) => `<label class="c-${c}"><input type="radio" name="accent" data-c="accent" value="${c}" aria-label="${t}" ${c === (st.meta.accent || 'cyan') ? 'checked' : ''}><span></span></label>`).join('')}</div></section>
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
  const [, page, id] = route.split('/');
  const tab = page === 'win' ? 0 : page === 'goals' ? 2 : page === 'einstellungen' ? -1 : 1;
  const f = document.activeElement?.dataset?.f;
  const pages = { '': pageHome, statistik: pageStats, gewohnheit: pageHabit, neu: () => pageForm(), bearbeiten: pageForm, win: pageWin, goals: pageGoals, einstellungen: pageSettings };
  document.body.className = `a-${st.meta.accent || 'cyan'}`;
  $('#view').innerHTML = (pages[page] || pageHome)(id);
  $('#tabs').innerHTML = TABS.map(([to, t, i], n) => `<a href="${to}" ${n === tab ? 'aria-current="page"' : ''}><span>${icon(i)}</span>${t}</a>`).join('');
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

// Dialog mit optionalen Passwortfeldern. run() darf Fehler werfen, sie erscheinen im Dialog.
function dialog({ title, text, fields = [], ok, bad, run }) {
  const d = $('#dlg');
  d.innerHTML = `<form><h2 id="dlg-title">${esc(title)}</h2><p>${esc(text)}</p>${fields.map(([n, l, ac]) => `<label class="fld"><span>${l}</span><input type="password" name="${n}" autocomplete="${ac}" required></label>`).join('')}<p class="err" role="alert"></p><div class="acts"><button type="button" class="btn ghost" data-x>Abbrechen</button><button class="btn ${bad ? 'danger' : ''}">${esc(ok)}</button></div></form>`;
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
      fields: [['pw', 'Passwort (mindestens 8 Zeichen)', 'new-password'], ['pw2', 'Passwort wiederholen', 'new-password']],
      run: async ({ pw, pw2 }) => {
        if (pw.length < 8) throw new Error('Das Passwort braucht mindestens 8 Zeichen.');
        if (pw !== pw2) throw new Error('Die Passwörter stimmen nicht überein.');
        const entries = [...st.logs].flatMap(([habitId, m]) => [...m].map(([date, value]) => ({ habitId, date, value })));
        const text = await encrypt({ habits: st.habits, entries, wins: [...st.wins].map(([date, areas]) => ({ date, areas })), settings: { accent: st.meta.accent || 'cyan' } }, pw);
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
      if (!st.habits.length && !st.wins.size) return go();
      return () => dialog({ title: 'Vorhandene Daten ersetzen?', text: `Das Backup enthält ${data.habits.length} Gewohnheiten mit ${data.entries.length} Einträgen und ${data.wins.length} Tage mit Wins. Alles, was jetzt in der App steht (${st.habits.length} Gewohnheiten, ${st.wins.size} Tage mit Wins), wird dabei überschrieben.`, ok: 'Ersetzen', bad: true, run: go });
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
  const h = { ...base, name, start, icon: d.get('icon'), color: d.get('color') };
  h.versions = old ? L.changeRules({ ...old, start }, rules, today, !$('#retro').hidden && d.get('retro') === 'on') : [{ from: start, ...rules }];
  await db.saveHabits(h);
  navigator.storage?.persist?.();
  await load();
  goBack(old ? `#/gewohnheit/${h.id}` : '#/');
}

const guard = (p) => Promise.resolve(p).catch((e) => { console.error(e); toast('Das hat nicht geklappt. Es wurde nichts gespeichert.'); });
document.addEventListener('click', (e) => { const el = e.target.closest('[data-a]'); if (el) guard(act[el.dataset.a]?.(el.dataset)); });
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.wseg')) { e.preventDefault(); guard(act.win(e.target.dataset)); }
});
document.addEventListener('submit', (e) => { if (e.target.id === 'hf') { e.preventDefault(); guard(saveForm(e.target)); } });
document.addEventListener('change', (e) => {
  if (e.target.dataset.c === 'file') return guard(importFile(e.target));
  if (e.target.dataset.c === 'accent') { const v = e.target.value; return guard(db.setMeta('accent', v).then(() => { st.meta.accent = v; document.body.className = `a-${v}`; })); }
  if (e.target.closest('#hf')) syncForm();
});
addEventListener('hashchange', () => { depth++; st.sel = null; st.day = null; render(); });

// Nach Mitternacht oder beim Zurückkehren den Tag aktualisieren, aber keine offene Eingabe verwerfen.
async function refresh() {
  if (document.hidden || $('#hf') || $('#dlg').open) return;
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
