// QER Dashboard: the whole front end.
// Reads the JSON files in site/data (built by `python -m qer.export`) and renders six views:
// Rankings, Week, Matchups, Quarterback, Compare, How QER Works. No framework, no build step:
// each view is a function that writes HTML into its <section>, and render() picks the view.
(() => {
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const f1 = v => v == null || isNaN(v) ? '–' : (+v).toFixed(1);
const f2 = v => v == null || isNaN(v) ? '–' : (+v).toFixed(2);
const C = { qer: '#4d9bff', pr: '#e2672f', qbr: '#22b07d', a: '#4d9bff', b: '#e2672f', c: '#22b07d', d: '#d39a1a', bonus: '#5b6878' };

// ---------- data
// Everything comes from site/data/*.json, written by `python -m qer.export` after each
// pipeline run. Seasons load on demand and are cached, so switching back is instant.
let MANIFEST = null, TEAM = {}, PL = {};
let S = null, GAMES = [], POWER = [], WEEKS = [], SCHED = [], INJ_ROWS = [], INJ = {}, INJ_WEEK = null;
let CURRENT = null, CAREER = null;
const cache = {};
const inflate = t => t.rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])));
async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
async function loadSeason(season) {
  if (!cache[season]) {
    const d = await getJSON(`data/season_${season}.json`);
    cache[season] = { ...d, games: inflate(d.games), power: inflate(d.power), schedule: inflate(d.schedule), injuries: inflate(d.injuries) };
  }
  return cache[season];
}
async function loadCareer() {
  if (!CAREER) CAREER = inflate(await getJSON('data/career.json'));
  return CAREER;
}
function useSeason(d) { S = d; GAMES = d.games; POWER = d.power; WEEKS = d.weeks; SCHED = d.schedule; INJ_ROWS = d.injuries; }
// Injury status "as of" the selected week: the latest report up to the next game.
function refreshInjuries() {
  const rows = INJ_ROWS.filter(i => i.report_status && i.week <= state.week + 1);
  INJ_WEEK = rows.length ? Math.max(...rows.map(i => i.week)) : null;
  INJ = Object.fromEntries(rows.filter(i => i.week === INJ_WEEK).map(i => [i.player_id, i]));
}

const teamColor = ab => { const t = TEAM[ab]; if (!t) return '#33404f';
  const c = t.team_color; return lum(c) < .04 ? t.team_color2 : c; };
function lum(hex) { const n = parseInt(hex.slice(1), 16); const r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255; return .2126 * r + .7152 * g + .0722 * b; }
const nameOf = id => PL[id]?.name || id;
const initials = n => String(n).replace(/\b(Jr|Sr|II|III|IV)\.?$/,'').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const headshot = url => url ? url.replace('/upload/', '/upload/c_fill,g_face,w_256,h_256/') : '';
const photoOf = id => { const p = PL[id] || {}; return p.photo ? headshot(p.photo) : (p.photo_espn || ''); };

let state = { rf: { minGames: 'auto', hideInjured: false, lastN: 3 }, rcmp: '', rtie: 'qer', qbN: 3, season: null, week: null, view: 'rankings', qb: null, mweek: null, xm: 'pr', sm: 'season', chart: 'scatter', mmetric: 'power', dpct: true, dmed: true, dall: false, rby: 'power', rmetric: 'qer',
  cmp: { a: null, b: null, opp: '', from: null, to: null, type: 'all', metric: 'qer' } };
try { const r = JSON.parse(localStorage.getItem('qer.rank') || '{}'); if (r.rby) state.rby = r.rby; if (r.rmetric) state.rmetric = r.rmetric; if (r.rf) state.rf = { ...state.rf, ...r.rf }; if (r.rcmp != null) state.rcmp = r.rcmp; if (r.rtie != null) state.rtie = r.rtie; } catch (e) {}
try { const q = +localStorage.getItem('qer.qbN'); if (q) state.qbN = q; } catch (e) {}
try { const v = localStorage.getItem('qer.view'); if (v) state.view = v; } catch (e) {}

function avatar(id, team, size = 36, showNum = false) {
  const nm = nameOf(id); const tc = teamColor(team);
  const url = photoOf(id);
  const img = url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<span class="av" style="--s:${size}px;--tc:${tc}"><b>${esc(initials(nm))}</b>${img}</span>`;
}
function injPill(id) {
  const i = INJ[id]; if (!i) return '';
  const cls = /out|doubtful|ir/i.test(i.report_status) ? 'inj out' : 'inj';
  return `<span class="${cls}" title="${esc(i.report_primary_injury || '')} · ${esc(i.practice_status || '')}">${esc(i.report_status)}${i.report_primary_injury ? ' · ' + esc(i.report_primary_injury) : ''}</span>`;
}
function moveChip(rc, back = false) {
  if (rc == null) return back
    ? '<span class="chip new" title="Back in the rankings after missing games (QBs drop out after 3 weeks without playing)">BACK</span>'
    : '<span class="chip new" title="Ranked for the first time this season (a QB needs 2 games to be ranked)">NEW</span>';
  if (rc > 0) return `<span class="chip up">▲ ${rc}</span>`;
  if (rc < 0) return `<span class="chip down">▼ ${-rc}</span>`;
  return '<span class="chip flat">–</span>';
}
const snap = w => POWER.filter(p => p.week === w);
const gamesThrough = (id, w) => GAMES.filter(g => g.qb_id === id && g.week <= w).sort((a, b) => a.week - b.week);

function spark(vals, w = 96, h = 26, color = C.qer) {
  if (vals.length < 2) return `<svg class="spark" width="${w}" height="${h}"></svg>`;
  const x = i => 3 + i * (w - 6) / (vals.length - 1), y = v => h - 3 - (v / 100) * (h - 6);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = vals.length - 1;
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    <line x1="0" x2="${w}" y1="${y(50)}" y2="${y(50)}" stroke="#232e3b" stroke-dasharray="2 3"/>
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" opacity=".85"/>
    <circle cx="${x(last)}" cy="${y(vals[last])}" r="2.8" fill="${color}"/></svg>`;
}

// ---------- scoreboard strip (current season; this week with live scores, earlier weeks with finals)
// Live scores come straight from ESPN's public scoreboard feed in the visitor's browser.
// If it can't be reached, the strip falls back to the schedule from our data.
const ESPN_FIX = { WSH: 'WAS', LAR: 'LA' };
let LIVE = {}, liveTimer = null, STRIP_WK = null;   // STRIP_WK: week shown in the strip (null = this week)
async function pollLive() {
  try {
    const r = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard');
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    LIVE = {};
    for (const ev of j.events || []) {
      const comp = ev.competitions?.[0]; if (!comp) continue;
      const side = {};
      for (const c of comp.competitors) side[c.homeAway] = { ab: ESPN_FIX[c.team.abbreviation] || c.team.abbreviation, score: c.score };
      LIVE[`${side.away.ab}@${side.home.ab}`] = { id: ev.id, as: side.away.score, hs: side.home.score, state: ev.status.type.state, detail: ev.status.type.shortDetail };
    }
    $('#strip-sub').textContent = 'Live scores · ESPN';
  } catch (e) {
    $('#strip-sub').textContent = 'Scores · schedule';
  }
  renderStrip();
  if (state.view === 'week') ensureEstimates(state.week); else if (state.view === 'matchups') ensureEstimates(state.mweek);
  const anyLive = Object.values(LIVE).some(g => g.state === 'in');
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => { if (!document.hidden) pollLive(); else liveTimer = setTimeout(pollLive, 60000); }, anyLive ? 30000 : 300000);
}
function renderStrip() {
  if (!CURRENT) return;
  const sched = CURRENT.schedule;
  const open = sched.filter(g => g.home_score == null).map(g => g.week);
  const thisWk = open.length ? Math.min(...open) : Math.max(...sched.map(g => g.week));
  const weeks = [...new Set(sched.map(g => g.week))].sort((a, b) => a - b);
  const wk = STRIP_WK != null && weeks.includes(STRIP_WK) ? STRIP_WK : thisWk, i = weeks.indexOf(wk);
  const isNow = wk === thisWk;
  $('#strip-title').innerHTML = `<span class="strip-nav"><button data-strip="${weeks[i - 1] ?? ''}" ${i <= 0 ? 'disabled' : ''} aria-label="Previous week">‹</button>${CURRENT.season} · Week ${wk}<button data-strip="${weeks[i + 1] ?? ''}" ${i >= weeks.length - 1 ? 'disabled' : ''} aria-label="Next week">›</button></span>`;
  $('#strip-sub').textContent = isNow ? (Object.keys(LIVE).length ? 'Live scores · ESPN' : 'Scores · schedule') : 'Final scores';
  const games = sched.filter(g => g.week === wk).sort((a, b) => (a.gameday + a.gametime).localeCompare(b.gameday + b.gametime));
  $('#scores').innerHTML = games.map(g => {
    // live data only for this week (the same two teams can meet twice in a season);
    // earlier weeks open the game from its ESPN id in the schedule
    const lv = isNow ? LIVE[`${g.away_team}@${g.home_team}`] : (g.espn ? { id: g.espn, state: 'post', as: g.away_score, hs: g.home_score } : null);
    const live = lv && lv.state === 'in', post = (lv && lv.state === 'post') || g.home_score != null;
    const as = lv && lv.state !== 'pre' ? lv.as : g.away_score, hs = lv && lv.state !== 'pre' ? lv.hs : g.home_score;
    const showScore = live || post;
    const row = (t, sc, lost) => `<div class="row ${lost ? 'lost' : ''}"><span class="t"><i style="--tc:${teamColor(t)}"></i>${t}</span>${showScore ? `<span class="s num">${sc ?? ''}</span>` : ''}</div>`;
    const d = new Date(g.gameday + 'T12:00:00');
    const when = live ? `<span class="live-dot"></span>${esc(lv.detail)}` : post ? 'Final' : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${fmtTime(g.gametime)} ET`;
    return `<div class="sc ${live ? 'is-live' : ''} ${lv ? 'clickable' : ''}" ${lv ? `data-live-game="${lv.id}" data-away="${g.away_team}" data-home="${g.home_team}" role="button" tabindex="0" title="${isNow ? 'Live QB stats and QER estimate' : 'QB stats and QER'}"` : ''}>${row(g.away_team, as, post && +as < +hs)}${row(g.home_team, hs, post && +hs < +as)}<div class="st ${post ? 'final' : ''} ${live ? 'live' : ''}">${when}</div></div>`;
  }).join('');
}
function fmtTime(t) { if (!t) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${String(m).padStart(2, '0')} ${ap}`; }

// ---------- ranking modes: what to rank by (Power / Season / Last N games) x which metric (QER / Passer / QBR)
const METRICS = {
  qer: { label: 'QER', short: 'QER', game: g => g.qer, scale: v => v },
  pr: { label: 'Passer rating', short: 'Passer', unit: ' (0–158.3)', game: g => g.passer_rating, scale: v => v / 158.3 * 100 },
  qbr: { label: 'ESPN QBR', short: 'QBR', game: g => g.qbr, scale: v => v },
  // box/analytics companions, for ranking and context (not part of power)
  epa: { label: 'EPA per dropback', short: 'EPA/DB', dec: 2, game: g => g.epa_per_db, scale: v => Math.max(0, Math.min(100, (v + 0.5) / 1.1 * 100)) },
  epy: { label: 'EPY per dropback', short: 'EPY/DB', dec: 2, game: g => g.epy_per_db, scale: v => Math.max(0, Math.min(100, v / 9 * 100)) },
  cpoe: { label: 'CPOE', short: 'CPOE', dec: 1, game: g => g.cpoe, scale: v => Math.max(0, Math.min(100, (v + 20) / 40 * 100)) },
  // his team's record in the games he played (value = win share, ties count half; shown as W-L)
  rec: { label: 'Team record', short: 'Record', game: g => winVal(g), scale: v => v * 100 },
  // context-adjusted QER (FTN charting, 2022 on): drops caught, only his sacks, INT-worthy throws picked
  ctx: { label: 'Context QER', short: 'Context', game: g => g.qer_ctx, scale: v => v },
};
const fmtM = (k, v) => v == null ? '–' : (METRICS[k].dec === 2 ? f2(v) : f1(v));
// 'last3' is the stored key for "his last N games" (N = state.rf.lastN, 3 by default)
const lastN = () => Math.max(1, +state.rf.lastN || 3);
const BY = () => ({ power: 'Power rating', season: 'Season average', last3: `Last ${lastN()} games` });
// W-L(-T) over a list of his games (his team's result in each game he played)
const recOf = gs => { const w = gs.filter(g => g.result === 'W').length, l = gs.filter(g => g.result === 'L').length, t = gs.filter(g => g.result === 'T').length; return `${w}-${l}${t ? '-' + t : ''}`; };
// the "Last games" picker (Rankings and the QB page each have their own setting)
const lastCtrl = (N, name = 'rlast', max = 22) => `<div><span class="eyebrow">Last games</span><div style="display:flex;gap:6px;align-items:center"><div class="wk-toggle" role="group" aria-label="Last games">${[3, 4, 8].map(k => `<button data-${name}="${k}" aria-pressed="${k === N}">${k}</button>`).join('')}</div><input id="${name}-custom" type="number" min="1" max="${max}" value="${N}" title="Average and record over his last this many games this season" aria-label="Last games" style="width:58px;height:34px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2,#161f2a);color:var(--ink);padding:0 8px;font:inherit"></div></div>`;
// Season (or any multi-game) QER: every game counts, weighted by dropbacks, so a QB's
// 4-snap game counts as 4 snaps, not as a full start. Matches season_qer in qer/power.py.
const START_DB = 10;   // a game with this many dropbacks is a "start" (best game, elite/poor counts)
function avgQER(gs, key = 'qer') {
  const d = gs.reduce((a, g) => a + (g.dropbacks || 0), 0);
  return d ? gs.reduce((a, g) => a + (g[key] ?? 0) * (g.dropbacks || 0), 0) / d : null;
}
function passerRating(c, a, y, t, i) {
  if (!a) return null; const cl = v => Math.max(0, Math.min(2.375, v));
  return Math.floor((cl((c / a - .3) * 5) + cl((y / a - 3) * .25) + cl(t / a * 20) + cl(2.375 - i / a * 25)) / 6 * 1000 + .5) / 10;
}
// ---- values over any set of games (a season, or his last N games)
const winVal = g => g.result === 'W' ? 1 : g.result === 'T' ? 0.5 : g.result === 'L' ? 0 : null;
function metricOver(metric, gs) {
  if (!gs.length) return null;
  if (metric === 'qer') return avgQER(gs);
  if (metric === 'ctx') { const c = gs.filter(g => g.qer_ctx != null); return c.length ? avgQER(c, 'qer_ctx') : null; }
  if (metric === 'pr') {
    const s = gs.reduce((a, g) => [a[0] + g.comp, a[1] + g.att + (g.spikes || 0), a[2] + g.yds, a[3] + g.td, a[4] + g.ints], [0, 0, 0, 0, 0]);
    return passerRating(...s);
  }
  if (metric === 'qbr') { const q = gs.filter(g => g.qbr != null); return q.length ? q.reduce((a, g) => a + g.qbr, 0) / q.length : null; }
  if (metric === 'rec') { const r = gs.map(winVal).filter(v => v != null); return r.length ? r.reduce((a, v) => a + v, 0) / r.length : null; }
  if (metric === 'epa') { const d = gs.reduce((a, g) => a + g.dropbacks, 0); return d ? gs.reduce((a, g) => a + (g.epa_per_db ?? 0) * g.dropbacks, 0) / d : null; }
  if (metric === 'epy') { const d = gs.reduce((a, g) => a + (g.qer_db ?? g.dropbacks), 0); return d ? gs.reduce((a, g) => a + (g.epy ?? 0), 0) / d : null; }
  const c = gs.filter(g => g.cpoe != null), a = c.reduce((t, g) => t + g.att, 0);   // CPOE, per attempt
  return a ? c.reduce((t, g) => t + g.cpoe * g.att, 0) / a : null;
}
// His games through week W, oldest first. With back = true, last season's games (regular season and
// playoffs) come first, so "his last N games" reaches back into last season when N is more than he
// has played this season.
const PINS = new Set();   // QBs highlighted in the side-by-side view (kept while you change filters)
let PREV = null, PREV_LOADING = false;   // { season, games } for the season before the one shown, loaded on demand
const prevReady = () => !MANIFEST.seasons.some(x => x.season === state.season - 1) || (PREV && PREV.season === state.season - 1);
function poolGames(id, W, back = false) {
  const cur = gamesThrough(id, W);
  if (!back || !PREV || PREV.season !== state.season - 1) return cur;
  const prev = PREV.games.filter(g => g.qb_id === id)
    .sort((a, b) => (a.season_type === b.season_type ? 0 : a.season_type === 'POST' ? 1 : -1) || a.week - b.week);
  return [...prev, ...cur];
}
// "Last N games" counts back from the current week: his team's last N games through week W (byes
// skipped; reaching into last season when back = true). He gets the games he played in those weeks,
// so a QB who missed some of them has fewer than N.
const gKey = g => (g.season ?? state.season) * 100 + g.week;
function lastTeamGames(id, team, W, N, back = false) {
  const keys = new Set();
  if (back && PREV && PREV.season === state.season - 1) PREV.games.forEach(g => { if (g.team === team) keys.add(gKey(g)); });
  GAMES.forEach(g => { if (g.team === team && g.week <= W) keys.add(gKey(g)); });
  const lastN = new Set([...keys].sort((a, b) => a - b).slice(-N));
  return poolGames(id, W, back).filter(g => lastN.has(gKey(g)));
}
// this season's value, the value over his last n games (or over the games in win), and the trend line
function metricValues(sn, W, metric, n = 3, back = false, win = null) {
  const cur = gamesThrough(sn.qb_id, W), pool = poolGames(sn.qb_id, W, back), last = win || pool.slice(-n);
  const season = !cur.length ? null : ['rec', 'epa', 'epy', 'cpoe', 'ctx'].includes(metric) ? metricOver(metric, cur)
    : metric === 'qer' ? sn.season_qer : metric === 'pr' ? sn.season_passer_rating : sn.season_qbr;
  const recent = win ? metricOver(metric, win) : metric === 'qbr' ? metricOver('qbr', pool.filter(g => g.qbr != null).slice(-n)) : metricOver(metric, last);
  const tm = metric === 'rec' ? METRICS.qer : METRICS[metric], tg = back ? pool.slice(-Math.max(n, cur.length)) : cur;
  return { season, recent, trend: tg.filter(g => tm.game(g) != null).map(g => tm.scale(tm.game(g))) };
}
// minimum starts to be listed: a number, or 'auto' = half the weeks played so far (at least 2)
const saveRank = () => { try { localStorage.setItem('qer.rank', JSON.stringify({ rby: state.rby, rmetric: state.rmetric, rcmp: state.rcmp, rtie: state.rtie, rf: state.rf })); } catch (e) {} };
const saveQbN = () => { try { localStorage.setItem('qer.qbN', String(state.qbN)); } catch (e) {} };   // QB page's own memory
function minStarts(W) {
  const v = state.rf.minGames;
  if (v !== 'auto') return Math.max(0, +v || 0);
  const played = WEEKS.filter(w => w <= W && GAMES.some(g => g.week === w && g.season_type === 'REG')).length;
  return Math.max(2, Math.ceil(played / 2));
}
const startsOf = p => p.starts ?? p.games;
const gpLabel = p => `${startsOf(p)} GP${p.games > startsOf(p) ? '*' : ''}`;
const gpTitle = p => p.games > startsOf(p) ? `${startsOf(p)} starts (10+ dropbacks); plus ${p.games - startsOf(p)} short appearance${p.games - startsOf(p) === 1 ? '' : 's'}` : `${startsOf(p)} games`;
// Injury status as of a given week (the latest report up to that week's next game)
function injuredAt(week) {
  const rows = INJ_ROWS.filter(i => i.report_status && i.week <= week + 1);
  const wk = rows.length ? Math.max(...rows.map(i => i.week)) : null;
  return new Set(rows.filter(i => i.week === wk && /out|doubtful|ir|reserve/i.test(i.report_status)).map(i => i.player_id));
}
// Rank rows by a value (higher is better); equal values are separated by the tie-breaker when one is set.
function rankBy(rows, val, tie) {
  const k = rows.filter(r => val(r) != null).sort((a, b) => val(b) - val(a) || (tie ? (tie(b) ?? -1e9) - (tie(a) ?? -1e9) : 0));
  const same = (a, b) => val(a) === val(b) && (!tie || tie(a) === tie(b));
  const rank = new Map();
  k.forEach((r, i) => rank.set(r, i > 0 && same(k[i - 1], r) ? rank.get(k[i - 1]) : i + 1));
  return rank;
}
function pseudoSnap(id, gl) {   // a QB who hasn't played this season but whose last N games reach into last season
  const last = gl[gl.length - 1] || {};
  return { qb_id: id, team: last.team, ranked: true, games: 0, starts: 0, dropbacks: 0, wins: 0, losses: 0, ties: 0,
    power: null, season_qer: null, season_passer_rating: null, season_qbr: null, last3_qer: null, none_this_season: true };
}
// One ranking. by: power | season (this season) | last3 (his last N games, reaching into last season
// if needed). Min starts always counts starts this season.
function ranking(W, metric, by) {
  const f = state.rf, hurt = f.hideInjured ? injuredAt(W) : new Set(), N = lastN(), need = minStarts(W);
  const back = by === 'last3', tieK = state.rtie && state.rtie !== metric ? state.rtie : null;
  let base = snap(W);
  if (back) {
    const have = new Set(base.map(p => p.qb_id));
    const extra = [...new Set((PREV?.games || []).map(g => g.qb_id))].filter(id => !have.has(id));
    base = [...base, ...extra.map(id => pseudoSnap(id, poolGames(id, W, true)))];
  } else base = base.filter(p => p.ranked);
  const rows = base.filter(p => !hurt.has(p.qb_id)).map(sn => {
    const pool = poolGames(sn.qb_id, W, back), lastG = lastTeamGames(sn.qb_id, sn.team, W, N, true);
    const win = back ? lastG : gamesThrough(sn.qb_id, W);
    const starts = startsOf(sn);   // Min starts always counts starts this season (0 lists QBs with no games this year)
    const mv = metricValues(sn, W, metric, N, back, lastG);
    const r = { sn, ...mv, starts, pool, win, lastG, value: by === 'power' ? sn.power : by === 'season' ? mv.season : mv.recent };
    r.tb = tieK ? metricOver(tieK, win) : null;
    return r;
  }).filter(r => r.starts >= need && r.value != null);
  const rk = rankBy(rows, r => r.value, tieK ? r => r.tb : null);
  rows.forEach(r => r.rank = rk.get(r));
  return rows.sort((a, b) => a.rank - b.rank);
}
function seg(name, opts, cur, disabled = [], why = 'Power is built from QER only') {
  return `<div class="wk-toggle" role="group" aria-label="${name}">${Object.entries(opts).map(([k, l]) =>
    `<button data-${name}="${k}" aria-pressed="${k === cur}" ${disabled.includes(k) ? `disabled title="${why}"` : ''}>${l}</button>`).join('')}</div>`;
}

// ---------- rankings
const METRIC_OPTS = { qer: 'QER', pr: 'Passer rating', qbr: 'QBR', epa: 'EPA/DB', epy: 'EPY/DB', cpoe: 'CPOE', rec: 'Record', ctx: 'Context QER' };
const CTX_FROM = 2022;   // FTN charting starts in 2022
const selStyle = 'height:34px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2,#161f2a);color:var(--ink);padding:0 8px;font:inherit';
function renderRankings() {
  const W = state.week;
  if (state.season < CTX_FROM) { if (state.rmetric === 'ctx') state.rmetric = 'qer'; if (state.rcmp === 'ctx') state.rcmp = ''; }
  if (state.rcmp === state.rmetric) state.rcmp = '';
  const cmp = state.rcmp || null;
  // Power is QER-only; in compare, both sides rank by the same window, so Power isn't offered there
  if (state.rby === 'power' && (state.rmetric !== 'qer' || cmp)) state.rby = 'season';
  const metric = state.rmetric, by = state.rby;
  if (!prevReady()) {   // his last N games can reach into last season: load it first
    if (!PREV_LOADING) {
      PREV_LOADING = true;
      loadSeason(state.season - 1).then(d => { const ps = state.season - 1; PREV = { season: ps, games: d.games.map(g => ({ ...g, season: ps })) }; })
        .catch(() => { PREV = { season: state.season - 1, games: [] }; })
        .finally(() => { PREV_LOADING = false; if (state.view === 'rankings') renderRankings(); });
    }
    $('#view-rankings').innerHTML = `<div class="panel empty"><h3>Loading ${state.season - 1} games…</h3></div>`; return;
  }
  const N = lastN(), need = minStarts(W), back = by === 'last3';
  const rows = ranking(W, metric, by), brows = cmp ? ranking(W, cmp, by) : null;
  const pi = WEEKS.indexOf(W);
  const moves = (list, m) => {
    const prev = pi > 0 ? new Map(ranking(WEEKS[pi - 1], m, by).map(r => [r.sn.qb_id, r.rank])) : new Map();
    list.forEach(r => { r.change = prev.get(r.sn.qb_id) == null ? null : prev.get(r.sn.qb_id) - r.rank;
      r.back = r.change == null && POWER.some(p => p.qb_id === r.sn.qb_id && p.week < W && p.ranked); });
  };
  moves(rows, metric); if (brows) moves(brows, cmp);
  const s = snap(W), prov = s.filter(p => p.active && !p.ranked);
  const hiddenHurt = state.rf.hideInjured ? s.filter(p => p.ranked && injuredAt(W).has(p.qb_id)) : [];
  const shown = new Set(rows.map(r => r.sn.qb_id)), hurtIds = new Set(hiddenHurt.map(p => p.qb_id));
  const hiddenFew = s.filter(p => p.ranked && !shown.has(p.qb_id) && !hurtIds.has(p.qb_id));
  const M = METRICS[metric], B = cmp ? METRICS[cmp] : null;
  const tieTxt = m => state.rtie && state.rtie !== m ? ` Ties broken by ${METRICS[state.rtie].label}.` : '';
  const winWords = by === 'season' ? `${state.season} season, through week ${W}` : `his team's last ${N} game${N === 1 ? '' : 's'} through week ${W}`;
  const controls = `
      <div class="controls"><div><span class="eyebrow">Rank by</span>${seg('rby', BY(), by, metric === 'qer' && !cmp ? [] : ['power'], cmp ? 'Power has no second metric to compare' : 'Power is built from QER only')}</div>
        <div><span class="eyebrow">Metric</span>${seg('rmetric', METRIC_OPTS, metric, state.season < CTX_FROM ? ['ctx'] : [], `Context QER uses FTN data, ${CTX_FROM} on`)}</div>
        <div><span class="eyebrow">Compare side by side</span><div style="display:flex;gap:6px;align-items:center"><select id="rcmp" aria-label="Second ranking, side by side" style="${selStyle}">
          <option value="">Off</option>${Object.entries(METRIC_OPTS).filter(([k]) => k !== metric).map(([k, l]) => `<option value="${k}" ${k === cmp ? 'selected' : ''}>${l}</option>`).join('')}</select>${cmp ? `<button data-rswap="1" title="Swap the two sides" style="${selStyle};padding:0 10px;cursor:pointer">⇄ Swap</button>` : ''}</div></div>
        <div><span class="eyebrow">Ties broken by</span><select id="rtie" aria-label="Tie-breaker metric" style="${selStyle}">
          <option value="">None</option>${Object.entries(METRIC_OPTS).map(([k, l]) => `<option value="${k}" ${k === state.rtie ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><span class="eyebrow">Min starts</span><div style="display:flex;gap:6px;align-items:center"><div class="wk-toggle" role="group" aria-label="Minimum starts">${[['auto', `Auto (${state.rf.minGames === 'auto' ? need : '½ of weeks'})`], ['2', '2+'], ['4', '4+'], ['6', '6+']].map(([k, l]) => `<button data-rmin="${k}" aria-pressed="${k === String(state.rf.minGames)}" ${k === 'auto' ? 'title="Half the weeks played so far, at least 2"' : ''}>${l}</button>`).join('')}</div><input id="rmin-custom" type="number" min="0" max="22" value="${need}" title="Type any minimum number of ${state.season} starts (0 also lists QBs who haven't played this season)" aria-label="Minimum starts" style="width:58px;${selStyle}"></div></div>
        ${lastCtrl(N, 'rlast', 40)}
        <div><span class="eyebrow">Injured</span><div class="wk-toggle" role="group"><button data-rinj="1" aria-pressed="${state.rf.hideInjured}" title="Hide QBs listed Out, Doubtful or on IR in the latest injury report">${state.rf.hideInjured ? 'Hidden' : 'Shown'}</button></div></div></div>`;
  if (!rows.length) { $('#view-rankings').innerHTML = `<div class="sec-head"><div><h2>Rankings</h2></div>${controls}</div><div class="panel empty"><h3>No QBs match these filters</h3><p>Lower the minimum starts for week ${W}.</p></div>`; return; }
  const rec = p => p.none_this_season ? '–' : `${p.wins}-${p.losses}${p.ties ? '-' + p.ties : ''}`;
  const winLabel = by === 'season' ? 'season' : `last ${N}`;
  const valLabel = (m = metric) => by === 'power' ? 'Power' : `${METRICS[m].short} · ${winLabel}`;
  const fmtV = (v, r, k = metric) => by === 'power' ? f1(v) : k === 'rec' ? (r ? recOf(r.win) : '–') : fmtM(k, v);
  const teamsOf = r => { const ts = [...new Set(r.win.map(g => g.team).filter(Boolean))].reverse(); return ts.length > 1 ? ts.join(' · ') : (r.sn.team || ts[0] || ''); };
  const fromPrev = r => back ? r.win.filter(g => g.season === state.season - 1).length : 0;
  const sub = r => { const p = r.sn, k = fromPrev(r);
    const miss = back && r.lastG.length < N ? `played ${r.lastG.length} of last ${N}` : '';
    const extra = [miss, k ? `${k} from ${state.season - 1}` : ''].filter(Boolean).join(', ');
    return p.none_this_season ? `${teamsOf(r)} · <i>no ${state.season} games</i>`
      : `${back ? teamsOf(r) : p.team} · ${gpLabel(p)}${extra ? ` · <i>${extra}</i>` : ''}`; };
  const who = (r, link = false) => { const p = r.sn; return `<td class="l"><div class="who">${avatar(p.qb_id, p.team, 36)}<div><b${link ? ` data-qb="${p.qb_id}" class="qb-link" title="Open ${esc(nameOf(p.qb_id))}'s page" tabindex="0" style="cursor:pointer;text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px"` : ''}>${esc(nameOf(p.qb_id))}</b><span title="${p.none_this_season ? `${r.starts} starts in ${state.season - 1}` : gpTitle(p)}">${sub(r)}</span> ${injPill(p.qb_id)}</div></div></td>`; };
  const barCell = (r, list, m) => { const Mm = METRICS[m], sc = x => by === 'power' ? x.value : Mm.scale(x.value);
    const v = list.map(sc), lo = Math.min(...v), hi = Math.max(...v);
    return `<td><div class="pbar"><i style="--w:${hi === lo ? 100 : Math.max(4, (sc(r) - lo) / (hi - lo) * 100)}%"></i><b class="num">${fmtV(r.value, r, m)}</b></div></td>`; };
  const blurbFor = (m) => m === 'rec' ? `Team record in his games, ${winWords}.${tieTxt(m)}` : `${METRICS[m].label}, ${winWords}.${tieTxt(m)}`;
  const notes = `
    ${hiddenHurt.length || hiddenFew.length ? `<p class="note">Hidden by filters: ${[...hiddenHurt.map(p => `${esc(nameOf(p.qb_id))} (injured)`), ...hiddenFew.map(p => `${esc(nameOf(p.qb_id))} (${startsOf(p) >= need ? `didn't play in ${p.team}'s last ${N}` : `${startsOf(p)} GP`})`)].join(' · ')}.</p>` : ''}
    <p class="note">Last ${N} = his team's last ${N} games through week ${W}, byes skipped (into ${state.season - 1} early in the season); only games he played count. Min starts counts ${state.season} starts. GP = starts (10+ dropbacks); * = he also had a short appearance.${prov.length ? ` Too few games to rank: ${prov.map(p => `${esc(nameOf(p.qb_id))} (${p.team})`).join(' · ')}.` : ''}</p>`;

  // ---- side by side: two full rankings over the same games and filters
  if (cmp) {
    const otherRank = (list) => new Map(list.map(r => [r.sn.qb_id, r.rank]));
    const ra = otherRank(rows), rb = otherRank(brows);
    const table = (list, m, other, om) => `
      <div class="panel cmp-side" style="padding:16px 16px 6px"><h3 style="margin:0 0 4px">${METRICS[m].label}</h3><p class="dim" style="margin:0 0 10px;font-size:13px">${blurbFor(m)}</p>
        <div class="tbl-wrap"><table class="rank-table">
        <thead><tr><th class="l">#</th><th class="l">Quarterback</th><th>${valLabel(m)}</th><th title="Where he ranks by ${METRICS[om].label}">${METRICS[om].short} #</th></tr></thead>
        <tbody>${list.map(r => { const o = other.get(r.sn.qb_id), d = o == null ? null : o - r.rank;
          return `<tr data-pin="${r.sn.qb_id}" style="cursor:pointer" title="Click to highlight on both sides; click the name for his page" class="${r.rank === 1 ? 'top1' : ''}${PINS.has(r.sn.qb_id) ? ' pin-row' : ''}"><td class="l rk num">${r.rank}</td>${who(r, true)}<td class="num"><b style="font:600 18px/1 var(--f-display)">${fmtV(r.value, r, m)}</b></td>
          <td class="num" title="${o == null ? 'Not ranked by ' + METRICS[om].label : `No. ${o} by ${METRICS[om].label}`}">${o ?? '–'}${d ? ` <span class="dim" style="font-size:12px">(${d > 0 ? '+' : ''}${d})</span>` : ''}</td></tr>`; }).join('')}</tbody>
        </table></div></div>`;
    $('#view-rankings').innerHTML = `
      <div class="sec-head"><div><div class="eyebrow">${BY()[by]} · ${M.label} and ${B.label} · through week ${W}</div>
        <h2>${M.label} and ${B.label}, side by side</h2>
        <p>Same games and filters on both sides. "#" shows where he ranks on the other side. Click a row to highlight him on both sides; click his name for his page.${PINS.size ? ` <button data-unpin="1" style="${selStyle};height:28px;padding:0 10px;cursor:pointer">Clear highlights (${PINS.size})</button>` : ''}</p></div>
        ${controls}</div>
      <div class="cmp-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:16px;align-items:start">
        ${table(rows, metric, rb, cmp)}${table(brows, cmp, ra, metric)}
      </div>${notes}`;
    const grid = $('#view-rankings .cmp-grid');
    const mark = (id, on) => grid.querySelectorAll(`tr[data-pin="${id}"]`).forEach(tr => tr.classList.toggle('hl-row', on));
    grid.addEventListener('mouseover', e => { const tr = e.target.closest('tr[data-pin]'); if (tr) mark(tr.dataset.pin, true); });
    grid.addEventListener('mouseout', e => { const tr = e.target.closest('tr[data-pin]'); if (tr) mark(tr.dataset.pin, false); });
    return;
  }

  // ---- one ranking
  const top = rows[0], tsn = top.sn, t = TEAM[tsn.team] || {};
  const movers = rows.filter(r => r.change != null);
  const up = [...movers].sort((a, b) => b.change - a.change).slice(0, 2).filter(r => r.change > 0);
  const down = [...movers].sort((a, b) => a.change - b.change).slice(0, 2).filter(r => r.change < 0);
  const qerN = r => metricOver('qer', r.lastG);
  const recN = r => recOf(r.lastG);
  const blurb = by === 'power'
    ? `Power blends each QB's ${state.season} QER with his own ${state.season - 1} season (league average for rookies). The more he plays, the more his ${state.season} games count. Built from QER only.`
    : blurbFor(metric);
  const others = ['qer', 'pr', 'qbr', 'epa', 'epy'].filter(k => k !== metric && !(metric === 'rec' && k === 'qer'));
  const seasonOf = (sn, k) => sn.none_this_season ? null : k === 'qer' ? sn.season_qer : k === 'pr' ? sn.season_passer_rating : k === 'qbr' ? sn.season_qbr : metricValues(sn, W, k).season;
  $('#view-rankings').innerHTML = `
    <div class="sec-head"><div><div class="eyebrow">${BY()[by]}${by === 'power' ? '' : ' · ' + M.label} · through week ${W}</div>
      <h2>${by === 'power' ? "Who's playing the best football right now" : `${M.label} rankings`}</h2>
      <p>${blurb}</p></div>
      ${controls}</div>
    <div class="hero">
      <div class="panel hero-main" data-qb="${tsn.qb_id}" style="--tc:${teamColor(tsn.team)}" tabindex="0">
        ${avatar(tsn.qb_id, tsn.team, 108)}
        <div><div class="hero-rank">No. 1 · ${moveChip(top.change, top.back)}</div>
          <div class="hero-name">${esc(nameOf(tsn.qb_id))}</div>
          <div class="hero-team">${PL[tsn.qb_id]?.jersey ? '#' + esc(PL[tsn.qb_id].jersey) + ' · ' : ''}${esc(back ? teamsOf(top) : (t.team_name || tsn.team))} · ${rec(tsn)} ${injPill(tsn.qb_id)}</div>
          <div class="hero-stats">
            <div class="stat"><small>Season QER</small><b class="num">${f1(tsn.season_qer)}</b></div>
            <div class="stat"><small>Last ${N} QER</small><b class="num">${f1(qerN(top))}</b></div>
            <div class="stat"><small>Last ${N} record</small><b class="num">${recN(top)}</b></div>
            <div class="stat"><small>Power</small><b class="num">${f1(tsn.power)}</b></div>
            <div class="stat"><small>Passer Rtg</small><b class="num">${f1(tsn.season_passer_rating)}</b></div>
            <div class="stat"><small>QBR</small><b class="num">${f1(tsn.season_qbr)}</b></div>
          </div></div>
        <div class="hero-power"><small>${valLabel()}</small><b class="num">${fmtV(top.value, top)}</b><span title="${gpTitle(tsn)}">${back ? `played ${top.lastG.length} of ${esc(tsn.team)}'s last ${N}` : `${startsOf(tsn)} games · ${tsn.dropbacks} DB`}</span></div>
      </div>
      <div class="panel side">
        <h3>Movers this week</h3>
        ${up.map(r => moverRow(r, fmtV)).join('') || '<span class="dim">No risers yet.</span>'}
        ${down.length ? '<div class="divider"></div>' + down.map(r => moverRow(r, fmtV)).join('') : ''}
      </div>
    </div>
    <div class="panel"><div class="tbl-wrap"><table class="rank-table">
      <thead><tr><th class="l">#</th><th class="l hide-sm"></th><th class="l">Quarterback</th><th>${valLabel()}</th><th class="hide-sm">${(metric === 'rec' ? METRICS.qer : M).short} trend</th>
        ${metric === 'rec' ? `<th class="hide-sm">QER · ${winLabel}</th>` : `<th class="hide-sm">${by === 'season' ? `${M.short} last ${N}` : `${M.short} season`}</th>`}${by === 'power' ? `<th class="hide-sm">QER last ${N}</th>` : ''}
        ${others.map(k => `<th class="${['epa', 'epy'].includes(k) ? 'hide-sm' : ''}">${METRICS[k].short}</th>`).join('')}
        ${metric === 'rec' && back ? '' : `<th class="hide-sm" title="His team's record in his last ${N} games">Rec · last ${N}</th>`}<th class="hide-sm">Rec · ${state.season}</th></tr></thead>
      <tbody>${rows.map(r => { const p = r.sn; return `<tr data-qb="${p.qb_id}" class="${r.rank === 1 ? 'top1' : ''}">
        <td class="l rk num">${r.rank}</td><td class="l hide-sm">${moveChip(r.change, r.back)}</td>${who(r)}${barCell(r, rows, metric)}
        <td class="hide-sm">${spark(r.trend)}</td>
        ${metric === 'rec' ? `<td class="num hide-sm">${f1(metricOver('qer', r.win))}</td>` : `<td class="num hide-sm">${by === 'season' ? fmtM(metric, metricOver(metric, r.lastG)) : fmtM(metric, r.season)}</td>`}${by === 'power' ? `<td class="num hide-sm">${f1(qerN(r))}</td>` : ''}
        ${others.map(k => `<td class="num ${['epa', 'epy'].includes(k) ? 'hide-sm' : ''}">${fmtM(k, seasonOf(p, k))}</td>`).join('')}
        ${metric === 'rec' && back ? '' : `<td class="num hide-sm">${recN(r)}</td>`}<td class="num hide-sm dim">${rec(p)}</td></tr>`; }).join('')}</tbody>
    </table></div></div>${notes}`;
}
function moverRow(r, fmt) {
  const p = r.sn;
  return `<div class="mover" data-qb="${p.qb_id}">${avatar(p.qb_id, p.team, 40)}<div class="nm"><b>${esc(nameOf(p.qb_id))}</b><span>No. ${r.rank} · ${fmt ? fmt(r.value, r) : f1(r.value)}</span></div>${moveChip(r.change, r.back)}</div>`;
}

// ---------- week view
// Points of 100 each component contributed, using the weights/maxes the data was scored with
const P = () => MANIFEST.params;
const pts = g => ({ a: P().w_a * g.qer_a / P().a_max, b: P().w_b * g.qer_b / P().b_max, c: P().w_c * g.qer_c / P().c_max,
  d: P().w_d * g.qer_d / P().d_max, bonus: g.qer_bonus });
function stackBar(g) {
  const p = pts(g);
  return `<div class="stack" title="A ${f1(p.a)} · B ${f1(p.b)} · C ${f1(p.c)} · D ${f1(p.d)} · Win +${f1(p.bonus)}">${['a','b','c','d','bonus'].map(k => p[k] > 0 ? `<i style="width:${p[k]}%;background:${C[k]}"></i>` : '').join('')}</div>`;
}
// week label: regular-season weeks are numbers, playoff rounds get their names
function weekName(w) {
  const post = [...new Set(GAMES.filter(g => g.season_type === 'POST').map(g => g.week))].sort((a, b) => a - b);
  const i = post.indexOf(w);
  return i < 0 ? `Week ${w}` : (['Wild Card', 'Divisional', 'Conference', 'Super Bowl'][i + 4 - post.length] || `Week ${w}`);
}
function weekChips(W) {
  return `<div class="wkchips" role="group" aria-label="Choose a week">${WEEKS.map(w => {
    const n = weekName(w), short = n.startsWith('Week') ? w : ({ 'Wild Card': 'WC', Divisional: 'DIV', Conference: 'CONF', 'Super Bowl': 'SB' })[n];
    return `<button data-wk="${w}" aria-pressed="${w === W}" title="${n}">${short}</button>`; }).join('')}</div>`;
}
function renderWeek() {
  const W = state.week;
  ensureEstimates(W);   // games played but not yet in the official data
  const all = GAMES.filter(g => g.week === W).concat(estRowsFor(W));
  const wk = all.filter(g => g.dropbacks >= 14 && g.qer != null).sort((a, b) => b.qer - a.qer);
  const short = all.filter(g => g.dropbacks < 14 || g.qer == null).sort((a, b) => b.dropbacks - a.dropbacks);
  const nEst = wk.filter(g => g.estimate).length;
  // gold for the week's best start; green for #2-5 only in full regular-season weeks (not playoff rounds)
  const full = wk.length >= 10 && wk.every(g => g.season_type !== 'POST');
  const tier = i => i === 0 ? 'top1' : i < 5 && full ? 'top5' : '';
  $('#view-week').innerHTML = `
    ${weekChips(W)}
    <div class="sec-head"><div><div class="eyebrow">${state.season} · ${weekName(W)} · ${wk.length} starts${nEst ? ` · ${nEst} estimated` : ''}</div><h2>Every start, ranked by QER</h2>
      <p>The bar shows where each score came from. Hover or tap a bar for the points. QER and QBR run 0–100; passer rating keeps its usual 0–158.3 scale. Gold = best start of the week; in full regular-season weeks, green = the rest of the top 5.${nEst ? ` <b>Dashed cards are estimates</b> from ESPN's box score for games the official data hasn't posted yet (average miss about ±${Math.round(LIVE_MODEL?.mae ?? 7)}; about 1 in 5 is off by 10+); they're replaced by the official QER once it posts, usually the same night.` : ''}</p></div>
      <div class="legend">${[['A · Accuracy', C.a], ['B · Efficiency', C.b], ['C · Scoring', C.c], ['D · Security', C.d], ['Win bonus', C.bonus]].map(([l, c]) => `<span><i style="--c:${c}"></i>${l}</span>`).join('')}</div></div>
    <div class="cards">${wk.map((g, i) => `
      <article class="panel gcard ${tier(i)} ${g.estimate ? 'est' : ''}" data-qb="${g.qb_id}">
        <span class="wrank num">${g.estimate ? `<span class="esttag">${g.live ? 'Live est.' : 'Estimate'}</span> ` : ''}#${i + 1}</span>
        <div class="gtop">${avatar(g.qb_id, g.team, 46)}
          <div class="nm"><b>${esc(nameOf(g.qb_id))}</b><span>${g.result} ${g.pf}-${g.pa} ${g.home ? 'vs' : '@'} ${g.opp}</span></div>
          <div class="gq" title="${g.estimate ? `Estimated from ESPN's box score (average miss ±${Math.round(g.est_mae || 7)}; about 1 in 5 off by 10+). Official QER posts after the game, usually the same night.` : `${tierOf(g.qer)?.label} game · ${pctText(g.qer)}`}"><b class="num" style="color:${i === 0 ? 'var(--gold)' : 'var(--ink)'}">${f1(g.qer)}</b><span>QER</span></div></div>
        ${g.estimate ? '<div class="stack est-bar" title="Component points (A–D) arrive with the official QER"></div>' : stackBar(g)}
        <div class="gline num">${g.comp}/${g.att + (g.spikes || 0)} · ${g.yds} yds · ${g.td} TD · ${g.ints} INT${fumText(g)} · ${g.sacks} sk${g.sacks && g.sack_yds != null ? ` (${g.sack_yds > 0 ? "−" : ""}${g.sack_yds} yds)` : ''}${g.rush_att ? ` · ${g.rush_att} rush, ${g.rush_yds} yds${g.rush_td ? `, ${g.rush_td} TD` : ''}` : ''}</div>
        <div class="gmeta"><span class="tag" title="Passer rating, 0–158.3 scale">Passer <b class="num">${f1(g.passer_rating)}</b></span><span class="tag" title="${g.qbr == null && qbrOf(g) != null ? 'ESPN QBR from ESPN\'s game feed; the weekly QBR file posts in a few days' : 'ESPN QBR, 0–100'}">QBR <b class="num">${f1(qbrOf(g))}</b></span>${g.estimate ? '' : `<span class="tag" title="Expected points added per dropback: the standard analytics measure of QB efficiency">EPA/DB <b class="num">${f2(g.epa_per_db)}</b></span><span class="tag" title="Earned passing yards per dropback: the input to QER's B component">EPY/DB <b class="num">${f2(g.epy_per_db)}</b></span>`}</div>
      </article>`).join('')}</div>
    ${short.length ? `<p class="note">Also played (under 14 dropbacks, not in the ranking above): ${short.map(g => `<span data-qb="${g.qb_id}" tabindex="0" style="cursor:pointer;text-decoration:underline dotted">${esc(nameOf(g.qb_id))}</span> (${g.team}) ${g.comp}/${g.att + (g.spikes || 0)}, ${g.yds} yds, ${g.dropbacks} dropback${g.dropbacks === 1 ? '' : 's'} · QER ${g.qer == null ? '–' : f1(g.qer)}${g.estimate ? ' (est.)' : ''}`).join(' · ')}</p>` : ''}
    <div class="split">
      <div class="panel chart-panel" id="scatter-panel"><div class="sec-head" style="margin-bottom:4px"><h3>${state.chart === 'dist' ? 'How the QER scores spread out' : `QER vs ${state.xm === 'qbr' ? 'QBR' : 'passer rating'}`}</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <div class="wk-toggle" role="group" aria-label="Chart"><button data-chart="scatter" aria-pressed="${state.chart !== 'dist'}">Scatter</button><button data-chart="dist" aria-pressed="${state.chart === 'dist'}">Distribution</button></div>
          <label class="sr" for="scatter-weeks">Which starts</label><select id="scatter-weeks" class="small-select" data-sw>
            <option value="season" ${state.sm === 'season' ? 'selected' : ''}>Season to date</option>
            <option value="all" ${state.sm === 'all' ? 'selected' : ''}>Whole season</option>
            ${WEEKS.map(w => `<option value="${w}" ${state.sm === w ? 'selected' : ''}>${weekName(w)} only</option>`).join('')}</select>
          ${state.chart === 'dist'
            ? `<div class="wk-toggle" role="group" aria-label="Show"><button data-dopt="dpct" aria-pressed="${state.dpct}">Percentiles</button><button data-dopt="dmed" aria-pressed="${state.dmed}">Median</button><button data-dopt="dall" aria-pressed="${state.dall}" title="Overlay every start 2006–2025">All-time</button></div>`
            : `<div class="wk-toggle" role="group" aria-label="Compare against"><button data-xm="pr" aria-pressed="${state.xm !== 'qbr'}">Passer rating</button><button data-xm="qbr" aria-pressed="${state.xm === 'qbr'}">QBR</button></div>`}</div></div>
        <p>${typeof state.sm === 'number' ? `${state.season} ${weekName(state.sm)} starts only.` : state.sm === 'all' ? `Every ${state.season} start${state.chart === 'dist' ? '' : `; ${weekName(W).toLowerCase()} is highlighted`}.` : `Every ${state.season} start through ${weekName(W).toLowerCase()}${state.chart === 'dist' ? '' : `; ${weekName(W).toLowerCase()} is highlighted`}.`} <span id="scatter-r"></span></p><div id="scatter"></div></div>
      <div class="panel chart-panel"><h3>Where they disagree</h3><p>${weekName(W)} starts where QER differs most from passer rating (rescaled to 0–100: rating ÷ 158.3 × 100) and QBR.</p>${disagree(wk)}</div>
    </div>`;
  state.chart === 'dist' ? drawDist(W) : drawScatter(W);
}
function disagree(wk) {
  const rows = wk.map(g => {
    const dpr = g.qer - g.passer_rating / 158.3 * 100, dq = qbrOf(g) == null ? null : g.qer - qbrOf(g);
    return { g, dpr, dq, d: dq == null ? dpr : (dpr + dq) / 2 };
  }).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 6);
  const gap = v => v == null ? '<span class="dim">–</span>' : `<span class="chip ${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${f1(v)}</span>`;
  return `<div class="tbl-wrap"><table><thead><tr><th class="l">QB</th><th>QER</th><th>PR</th><th>QBR</th><th>vs PR</th><th>vs QBR</th><th class="l">Why</th></tr></thead><tbody>${rows.map(({ g, dpr, dq, d }) => `
    <tr data-qb="${g.qb_id}"><td class="l"><div class="who" style="min-width:0">${avatar(g.qb_id, g.team, 28)}<b>${esc(nameOf(g.qb_id))}</b></div></td>
    <td class="num"><b>${f1(g.qer)}</b></td><td class="num">${f1(g.passer_rating)}</td><td class="num">${f1(qbrOf(g))}</td>
    <td>${gap(dpr)}</td><td>${gap(dq)}</td>
    <td class="l dim" style="white-space:normal;min-width:190px;font-size:12.5px;line-height:1.4">${why(g, d)}</td></tr>`).join('')}</tbody></table></div>`;
}
function why(g, d) {
  // Name the QER part that is furthest from (or closest to) its maximum
  const parts = [
    ['a', g.qer_a / 2, `accuracy (CPOE ${g.cpoe > 0 ? '+' : ''}${f1(g.cpoe)})`],
    ['b', g.qer_b / 3, `yards created (${f2(g.epy_per_db)} EPY/DB)`],
    ['c', g.qer_c / 3, `credit on scoring drives`],
    ['d', g.qer_d / 2, `ball security (${g.sacks} sk, ${g.ints} INT)`]];
  parts.sort((x, y) => d < 0 ? x[1] - y[1] : y[1] - x[1]);
  const [, share, label] = parts[0];
  return (d < 0 ? 'Weakest: ' : 'Strongest: ') + label + ` · ${Math.round(share * 100)}% of max`;
}
// share of all starts in the baseline seasons that scored below v (0-100), from the exported percentiles
function pctBelow(v) {
  const q = MANIFEST.qer_baseline?.quantiles; if (!q || v == null) return null;
  if (v <= q[0]) return 0; if (v >= q[100]) return 100;
  let i = 0; while (i < 100 && q[i + 1] <= v) i++;
  const span = q[i + 1] - q[i];
  return Math.min(100, i + (span > 0 ? (v - q[i]) / span : 0));
}
function pctText(v) {
  const p = pctBelow(v); if (p == null) return '';
  if (p >= 99) return 'top 1% of all starts';
  if (p < 1) return 'bottom 1% of all starts';
  return p >= 50 ? `better than ${Math.round(p)}% of starts` : `bottom ${Math.round(p)}% of starts`;
}
function inScope(g, W) { return typeof state.sm === 'number' ? g.week === state.sm : state.sm === 'all' ? true : g.week <= W; }
function drawDist(W) {
  const all = GAMES.filter(g => inScope(g, W) && g.dropbacks >= 14).sort((a, b) => a.qer - b.qer);
  const w = 560, h = 300, m = { l: 14, r: 14, t: 34, b: 62 }, step = 5, nb = 100 / step;
  const x = v => m.l + v / 100 * (w - m.l - m.r);
  const counts = Array(nb).fill(0); for (const g of all) counts[Math.min(nb - 1, Math.floor(g.qer / step))]++;
  const share = counts.map(c => c / Math.max(all.length, 1));
  const base = state.dall ? MANIFEST.qer_baseline : null;   // all starts 2006-2025, shown when toggled on
  const bshare = Array.from({ length: nb }, (_, i) => base ? (pctBelow((i + 1) * step - 1e-9) - pctBelow(i * step)) / 100 : 0);
  const top = Math.max(...share, ...bshare) * 1.12 || 1, y = v => h - m.b - v / top * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Distribution of QER scores">`;
  for (const v of [0, 20, 40, 60, 80, 100]) s += `<text x="${x(v)}" y="${h - m.b + 16}" text-anchor="middle">${v}</text>`;
  s += `<text x="${w - m.r}" y="${h - m.b + 30}" text-anchor="end">QER →</text>`;
  share.forEach((v, i) => { const x0 = x(i * step) + 1, x1 = x((i + 1) * step) - 1;
    s += `<rect data-bin="${i}" x="${x0}" y="${y(v)}" width="${x1 - x0}" height="${h - m.b - y(v)}" rx="2" fill="#4d9bff" fill-opacity=".75"/>`; });
  if (base) {
    let d = `M${x(0)},${y(0)}`; bshare.forEach((v, i) => { d += `L${x(i * step)},${y(v)}L${x((i + 1) * step)},${y(v)}`; }); d += `L${x(100)},${y(0)}`;
    s += `<path d="${d}" fill="none" stroke="#e2672f" stroke-width="2"/>`;
    if (state.dmed) s += `<line x1="${x(base.median)}" x2="${x(base.median)}" y1="${m.t - 16}" y2="${h - m.b}" stroke="#e2672f" stroke-width="2" stroke-dasharray="6 3"/><text x="${x(base.median)}" y="${m.t - 20}" text-anchor="${base.median <= (all.length ? all[Math.floor(all.length / 2)].qer : 50) ? 'end' : 'start'}" dx="${base.median <= (all.length ? all[Math.floor(all.length / 2)].qer : 50) ? -6 : 6}" fill="#e2672f">all-time ${f1(base.median)}</text>`;
  }
  // percentiles and median of the starts in this view (linear interpolation, like numpy)
  const qv = p => { if (!all.length) return null; const r = p / 100 * (all.length - 1), lo = Math.floor(r), hi = Math.ceil(r);
    return all[lo].qer + (all[hi].qer - all[lo].qer) * (r - lo); };
  if (state.dpct && all.length >= 5) for (const [p, lab] of [[10, '10th'], [25, '25th'], [75, '75th'], [90, '90th']]) {
    const v = qv(p); s += `<line x1="${x(v)}" x2="${x(v)}" y1="${m.t - 4}" y2="${h - m.b}" stroke="#5b6b7d" stroke-dasharray="3 4"/><text x="${x(v)}" y="${m.t - 8}" text-anchor="middle">${lab} ${Math.round(v)}</text>`;
  }
  const mSel = qv(50);
  if (state.dmed && mSel != null) s += `<line x1="${x(mSel)}" x2="${x(mSel)}" y1="${m.t + 6}" y2="${h - m.b}" stroke="#f2f5f8" stroke-width="2.5"/><text x="${x(mSel)}" y="${m.t + 18}" text-anchor="${(base ? mSel < base.median : mSel > 50) ? 'end' : 'start'}" dx="${(base ? mSel < base.median : mSel > 50) ? -6 : 6}" fill="#f2f5f8">median ${f1(mSel)}</text>`;
  // every start in view as a dot under the axis; the best and worst are labeled
  const ry = h - m.b + 44;
  all.forEach((g, i) => { s += `<circle data-g="${i}" cx="${x(g.qer)}" cy="${ry}" r="${all.length > 80 ? 3 : 4.5}" fill="#4d9bff" fill-opacity="${all.length > 80 ? .35 : .7}"/>`; });
  if (all.length) {
    const lo = all[0], hi = all[all.length - 1];
    for (const [g, anchor] of [[lo, 'start'], [hi, 'end']]) s += `<circle cx="${x(g.qer)}" cy="${ry}" r="6" fill="none" stroke="${g === hi ? 'var(--gold)' : '#ff6b6b'}" stroke-width="2"/>`;
  }
  s += '</svg>';
  const host = $('#scatter'); host.innerHTML = s;
  const lo = all[0], hi = all[all.length - 1];
  const nm = g => `${esc(nameOf(g.qb_id))} ${f1(g.qer)}`;
  $('#scatter-r').innerHTML = all.length ? `${all.length} starts. Lines = this view's percentiles and median${base ? `; orange = all ${base.starts.toLocaleString()} starts ${base.seasons[0]}–${base.seasons[1]}` : ''}. High: <b>${nm(hi)}</b> (${pctText(hi.qer)}). Low: <b>${nm(lo)}</b> (${pctText(lo.qer)}).` : 'No starts.';
  const svg = host.querySelector('svg'), panel = $('#scatter-panel');
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; panel.appendChild(tip);
  svg.addEventListener('pointermove', ev => {
    const t = ev.target, pr = panel.getBoundingClientRect(); let html = null;
    if (t.dataset.bin != null) { const i = +t.dataset.bin;
      html = `<b>QER ${i * step}–${(i + 1) * step}</b><br>${counts[i]} start${counts[i] === 1 ? '' : 's'} here (${Math.round(share[i] * 100)}% of this view)${base ? `<br>${(bshare[i] * 100).toFixed(1)}% of all starts ${base.seasons[0]}–${base.seasons[1]}` : ''}`; }
    else if (t.dataset.g != null) { const g = all[+t.dataset.g];
      html = `<b>${esc(nameOf(g.qb_id))}</b> · ${weekName(g.week)} ${g.home ? 'vs' : '@'} ${g.opp}<br>QER ${f1(g.qer)} · ${pctText(g.qer)}`; }
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html; tip.hidden = false;
    tip.style.left = Math.min(ev.clientX - pr.left + 12, pr.width - tip.offsetWidth - 8) + 'px'; tip.style.top = (ev.clientY - pr.top - 54) + 'px';
  });
  svg.addEventListener('pointerleave', () => tip.hidden = true);
}
function drawScatter(W) {
  const qbr = state.xm === 'qbr';
  const xv = g => qbr ? qbrOf(g) : g.passer_rating;
  const pick = g => typeof state.sm === 'number' ? g.week === state.sm : state.sm === 'all' ? true : g.week <= W;
  const all = GAMES.filter(g => pick(g) && g.dropbacks >= 14 && xv(g) != null);
  const w = 560, h = 300, m = { l: 36, r: 12, t: 10, b: 32 };
  const [x0, x1] = qbr ? [0, 100] : [20, 160];
  const x = v => m.l + (v - x0) / (x1 - x0) * (w - m.l - m.r), y = v => h - m.b - v / 100 * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Scatter of QER against passer rating">`;
  for (const v of [0, 25, 50, 75, 100]) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#1c2633"/><text x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`;
  for (const v of (qbr ? [0, 25, 50, 75, 100] : [40, 80, 120, 158.3])) s += `<text x="${x(v)}" y="${h - 12}" text-anchor="middle">${v === 158.3 ? '158' : v}</text>`;
  s += `<text x="${w - m.r}" y="${h - 1}" text-anchor="end">${qbr ? 'ESPN QBR' : 'passer rating'} →</text><text x="${m.l + 4}" y="${m.t + 8}">QER</text>`;
  const pts = all.map(g => ({ g, cx: x(Math.max(x0, xv(g))), cy: y(g.qer), hi: typeof state.sm === 'number' || g.week === W }));
  const n = all.length, mx = all.reduce((a, g) => a + xv(g), 0) / n, my = all.reduce((a, g) => a + g.qer, 0) / n;
  const r = all.reduce((a, g) => a + (xv(g) - mx) * (g.qer - my), 0) / Math.sqrt(all.reduce((a, g) => a + (xv(g) - mx) ** 2, 0) * all.reduce((a, g) => a + (g.qer - my) ** 2, 0));
  $('#scatter-r').textContent = `Correlation ${r.toFixed(2)} across ${n} starts.`;
  for (const p of pts.filter(p => !p.hi)) s += `<circle cx="${p.cx}" cy="${p.cy}" r="4" fill="#4d9bff" fill-opacity=".22" stroke="none"/>`;
  for (const p of pts.filter(p => p.hi)) s += `<circle cx="${p.cx}" cy="${p.cy}" r="5.5" fill="#4d9bff" stroke="#0a0e14" stroke-width="2"/>`;
  s += '</svg>';
  const host = $('#scatter'); host.innerHTML = s;
  const svg = host.querySelector('svg'), panel = $('#scatter-panel');
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; panel.appendChild(tip);
  svg.addEventListener('pointermove', ev => {
    const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) / r.width * w, sy = (ev.clientY - r.top) / r.height * h;
    let best = null, bd = 18 * 18;
    for (const p of pts) { const dd = (p.cx - sx) ** 2 + (p.cy - sy) ** 2; if (dd < bd) { bd = dd; best = p; } }
    if (!best) { tip.hidden = true; return; }
    const g = best.g, pr = panel.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(nameOf(g.qb_id))}</b> · Wk ${g.week} ${g.home ? 'vs' : '@'} ${g.opp}<br>QER ${f1(g.qer)} · Passer ${f1(g.passer_rating)} · QBR ${f1(qbrOf(g))}`;
    tip.hidden = false;
    const left = Math.min(ev.clientX - pr.left + 12, pr.width - tip.offsetWidth - 8);
    tip.style.left = left + 'px'; tip.style.top = (ev.clientY - pr.top - 44) + 'px';
  });
  svg.addEventListener('pointerleave', () => tip.hidden = true);
}

// ---------- matchups
function qbForName(name, team) {
  if (!name) return null;
  const norm = s => (s || '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\.?$/, '').replace(/[^a-z]/g, '');
  const n = norm(name);
  const teamQbs = [...new Set(GAMES.filter(g => g.team === team).map(g => g.qb_id))];
  return teamQbs.find(id => norm(nameOf(id)) === n)
    || teamQbs.find(id => norm(nameOf(id)).endsWith(n.slice(-6)))
    || Object.keys(PL).find(id => norm(nameOf(id)) === n) || null;
}
function latestSnap(id) { const lim = Math.max(1, (state.mweek ?? state.week) - 1); const s = POWER.filter(p => p.qb_id === id && p.week <= lim); return s[s.length - 1]; }
const MMETRIC = {
  power: { label: 'Power rating', short: 'PWR', span: 15, rankLabel: 'Power', key: 'power' },
  qer: { label: 'QER', short: 'QER', span: 15, rankLabel: 'QER', key: 'season_qer' },
  pr: { label: 'Passer rating', short: 'RTG', span: 25, rankLabel: 'Passer', key: 'season_passer_rating' },
  qbr: { label: 'QBR', short: 'QBR', span: 15, rankLabel: 'QBR', key: 'season_qbr' },
};
// his rank by the selected metric among ranked QBs that week (power: the power rank)
function mRank(sn, mm) {
  if (!sn || !sn.ranked) return null;
  if (mm === 'power') return sn.power_rank || null;
  const k = MMETRIC[mm].key; if (sn[k] == null) return null;
  return 1 + POWER.filter(p => p.week === sn.week && p.ranked && p[k] != null && p[k] > sn[k]).length;
}
function renderMatchups() {
  const allWeeks = [...new Set(SCHED.map(g => g.week))].sort((a, b) => a - b);
  const open = SCHED.filter(g => g.home_score == null).map(g => g.week);
  if (state.mweek == null || !allWeeks.includes(state.mweek)) state.mweek = open.length ? Math.min(...open) : state.week;
  const W = state.mweek, i = allWeeks.indexOf(W), mm = state.mmetric || 'power';
  ensureEstimates(W);
  const games = SCHED.filter(g => g.week === W).sort((a, b) => (a.gameday + a.gametime).localeCompare(b.gameday + b.gametime));
  const explain = mm === 'power'
    ? `Each QB's power rating going into the game${INJ_WEEK ? `, with injury status (week ${INJ_WEEK} report)` : ''}.`
    : `Played games show each QB's ${MMETRIC[mm].label} <b>in that game</b> (marked <i>est.</i> until the official numbers post, usually the same night). Upcoming games show his season ${MMETRIC[mm].label} going in.`;
  $('#view-matchups').innerHTML = `
    <div class="sec-head"><div><div class="eyebrow">${state.season} · week ${W}</div><h2>QB matchups</h2><p>${explain}</p></div>
      <div class="wk-toggle" role="group" aria-label="Matchup week"><button data-mweek="${allWeeks[i - 1] ?? ''}" ${i <= 0 ? 'disabled' : ''}>‹ Week ${allWeeks[i - 1] ?? ''}</button><button aria-pressed="true">Week ${W}</button><button data-mweek="${allWeeks[i + 1] ?? ''}" ${i >= allWeeks.length - 1 ? 'disabled' : ''}>Week ${allWeeks[i + 1] ?? ''} ›</button></div></div>
    <div class="wk-toggle" role="group" aria-label="Show" style="margin:0 0 16px">${Object.entries(MMETRIC).map(([k, m]) => `<button data-mmetric="${k}" aria-pressed="${k === mm}">${m.label}</button>`).join('')}</div>
    <div class="mgrid">${games.map(g => matchCard(g, mm)).join('')}</div>`;
}
// value shown for one side of a matchup
function sideValue(mm, row, sn) {
  if (mm === 'power') return { v: sn ? sn.power : null, sub: 'PWR' };
  if (row) {   // the game has been played: this game's number
    const v = mm === 'qer' ? row.qer : mm === 'pr' ? row.passer_rating : qbrOf(row);
    return { v, sub: `${MMETRIC[mm].short}${row.estimate ? ' est.' : ''}`, game: true, est: !!row.estimate };
  }
  const v = !sn ? null : mm === 'qer' ? sn.season_qer : mm === 'pr' ? sn.season_passer_rating : sn.season_qbr;
  return { v, sub: `${MMETRIC[mm].short} season` };
}
function matchCard(g, mm = 'power') {
  const lv = LIVE[`${g.away_team}@${g.home_team}`];
  const liveNow = g.home_score == null && lv && lv.state === 'in', postNow = g.home_score == null && lv && lv.state === 'post';
  const fin = g.home_score != null || postNow;
  const sa = g.home_score != null ? g.away_score : lv?.as, sh = g.home_score != null ? g.home_score : lv?.hs;
  const played = fin || liveNow;
  // who actually played (official or estimated row), else the projected starter
  const ar = played ? gameRow(g.game_id, g.away_team) : null, hr = played ? gameRow(g.game_id, g.home_team) : null;
  const aid = ar?.qb_id || qbForName(g.away_qb_name, g.away_team), hid = hr?.qb_id || qbForName(g.home_qb_name, g.home_team);
  const as = aid && latestSnap(aid), hs = hid && latestSnap(hid);
  const av = sideValue(mm, ar, as), hv = sideValue(mm, hr, hs);
  const d = new Date(g.gameday + 'T12:00:00');
  const side = (id, name, team, sn, val) => `<div class="mside" ${id && !String(id).startsWith('espn:') ? `data-qb="${id}"` : ''}>${avatar(id || name, team, 56)}
    <b>${esc(id ? nameOf(id) : name || 'TBD')}</b><span>${team}${mRank(sn, mm) ? ` · ${MMETRIC[mm].rankLabel} No. ${mRank(sn, mm)}` : ''}</span>
    <div class="pw num ${val.est ? 'is-est' : ''}">${val.v == null ? '–' : f1(val.v)}<small>${val.sub}</small></div>${id && mm === 'power' && !played ? injPill(id) : ''}</div>`;
  let edge = '';
  if (av.v != null && hv.v != null) {
    const diff = av.v - hv.v, wv = Math.min(100, Math.abs(diff) / MMETRIC[mm].span * 100);
    const fav = diff > 0 ? g.away_team : g.home_team;
    const lbl = mm === 'power' ? 'QB edge' : av.game ? `${MMETRIC[mm].label} in game` : `Season ${MMETRIC[mm].label}`;
    const line = g.spread_line == null ? '' : (g.spread_line > 0 ? `${g.home_team} −${g.spread_line}` : g.spread_line < 0 ? `${g.away_team} −${-g.spread_line}` : 'Pick');
    edge = `<div class="edge"><div class="edge-bar"><i style="--w:${diff > 0 ? wv : 0}%"></i><i style="--w:${diff < 0 ? wv : 0}%"></i></div>
      <div class="edge-txt"><span>${lbl} <b>${Math.abs(diff) < .5 ? 'Even' : fav + ' +' + f1(Math.abs(diff))}</b></span><span>${line ? 'Line <b>' + line + '</b>' : ''}${g.total_line ? ` · O/U <b>${g.total_line}</b>` : ''}</span></div></div>`;
  }
  const status = liveNow ? `<span class="final" style="color:var(--live,#ff6b6b)">${esc(lv.detail)}</span>` : fin ? '<span class="final">Final</span>' : fmtTime(g.gametime) + ' ET';
  return `<article class="panel mcard">
    <div class="mhead"><span>${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${status}</span><span>${esc(g.stadium || '')}</span></div>
    <div class="mvs">${side(aid, g.away_qb_name, g.away_team, as, av)}
      ${played && sa != null ? `<div class="vs score num">${sa}–${sh}</div>` : '<div class="vs">@</div>'}
      ${side(hid, g.home_qb_name, g.home_team, hs, hv)}</div>${edge}</article>`;
}

// ---------- QB detail
function qbOptions() {
  const s = snap(state.week).sort((a, b) => (a.power_rank ?? 99) - (b.power_rank ?? 99) || b.power - a.power);
  return s;
}
function renderQB() {
  const W = state.week, opts = qbOptions();
  if (!state.qb || !opts.some(o => o.qb_id === state.qb)) state.qb = opts[0].qb_id;
  const id = state.qb, sn = opts.find(o => o.qb_id === id), p = PL[id] || {}, gl = gamesThrough(id, W);
  const N = Math.max(1, +state.qbN || 3), glN = lastTeamGames(id, sn.team, W, N, false);   // his team's last N games this season; QB page's own setting
  const team = sn.team, t = TEAM[team] || {};
  const asOf = state.season === MANIFEST.current_season ? new Date() : new Date(`${state.season}-12-31`);
  const age = p.birth_date ? Math.floor((asOf - new Date(p.birth_date)) / 3.15576e10) : null;
  const ht = p.height ? `${Math.floor(p.height / 12)}'${p.height % 12}"` : null;
  const draft = p.draft_round ? `${p.draft_year} R${p.draft_round} #${p.draft_pick} (${p.draft_team})` : (p.draft_year ? '' : 'Undrafted');
  const inj = INJ[id];
  $('#view-qb').innerHTML = `
    <div class="sec-head"><div><div class="eyebrow">Quarterback · through week ${W}</div></div>
      <div class="qb-pick"><label for="qb-select" class="eyebrow">Choose QB</label>
      <select id="qb-select">${opts.map(o => `<option value="${o.qb_id}" ${o.qb_id === id ? 'selected' : ''}>${o.power_rank ? o.power_rank + '. ' : ''}${esc(nameOf(o.qb_id))} (${o.team})</option>`).join('')}</select></div></div>
    <div class="panel qb-hero" style="--tc:${teamColor(team)}">
      ${avatar(id, team, 128, true)}
      <div><div class="hero-rank">${sn.power_rank ? 'Power rank No. ' + sn.power_rank : 'Provisional'} ${sn.power_rank ? moveChip(sn.rank_change, sn.rank_change == null && POWER.some(p => p.qb_id === id && p.week < W && p.ranked)) : ''}</div>
        <div class="hero-name">${esc(nameOf(id))}</div>
        <div class="hero-team">${p.jersey ? '#' + esc(p.jersey) + ' · ' : ''}${esc(t.team_name || team)} · ${sn.wins}-${sn.losses}${sn.ties ? '-' + sn.ties : ''} ${injPill(id)}</div>
        <div class="bio">${[age && `<span>Age <b>${age}</b></span>`, ht && `<span>Ht <b>${ht}</b></span>`, p.weight && `<span>Wt <b>${p.weight}</b></span>`, p.college && `<span>College <b>${esc(p.college)}</b></span>`, draft && `<span>Draft <b>${esc(draft)}</b></span>`, p.rookie_season && `<span>Season <b>${state.season - p.rookie_season + 1}</b></span>`].filter(Boolean).join('')}</div></div>
    </div>
    <div class="tiles2">
      <div class="panel tile hl" title="Power = his ${state.season} QER (${f1(sn.form_qer)}) blended with his starting point (${f1(sn.prior)}, from ${sn.prior_source}). With ${sn.dropbacks} dropbacks, his ${state.season} games count ${Math.round(sn.own_weight * 100)}%.">
        <small>Power rating</small><b class="num">${f1(sn.power)}</b>
        <span>${Math.round(sn.own_weight * 100)}% his ${state.season} QER (${f1(sn.form_qer)})<br>${Math.round((1 - sn.own_weight) * 100)}% ${sn.prior_source === 'last season' ? 'his adjusted ' + (state.season - 1) : 'league average'} (${f1(sn.prior)})</span></div>
      <div class="panel cmp"><div class="controls" style="margin:0 0 10px">${lastCtrl(N, 'qlast')}</div><div class="tbl-wrap"><table>
        <thead><tr><th class="l">Metric</th><th>Season</th><th>Last ${N}</th><th>Change</th><th>Best game</th><th class="hide-sm">By game</th></tr></thead>
        <tbody>${['qer', 'pr', 'qbr', ...(gl.some(g => g.qer_ctx != null) ? ['ctx'] : [])].map(k => {
          const mv = metricValues(sn, W, k, N, false, glN), M = METRICS[k];
          const best = Math.max(...gl.map(M.game).filter(v => v != null));
          const d = mv.recent == null || mv.season == null ? null : mv.recent - mv.season;
          const chg = sn.games <= N ? `<span class="dim">${sn.games} game${sn.games === 1 ? '' : 's'}</span>` : d == null ? '–' : Math.abs(d) < 1.5 ? '<span class="chip flat">steady</span>' : `<span class="chip ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${f1(Math.abs(d))}</span>`;
          return `<tr style="cursor:default" class="${k === 'qer' ? 'hl-row' : ''}"><td class="l"><b>${M.label}</b>${M.unit ? `<span class="dim" style="font-size:12px"> ${M.unit}</span>` : ''}</td><td class="num big">${f1(mv.season)}</td><td class="num big">${f1(mv.recent)}</td><td>${chg}</td><td class="num">${isFinite(best) ? f1(best) : '–'}</td><td class="hide-sm">${spark(mv.trend, 110, 26, k === 'qer' ? C.qer : k === 'pr' ? C.pr : C.qbr)}</td></tr>`;
        }).join('')}
          <tr style="cursor:default"><td class="l"><b>Record</b><span class="dim" style="font-size:12px"> his team, games he played</span></td><td class="num big">${recOf(gl)}</td><td class="num big">${recOf(glN)}</td><td></td><td></td><td class="hide-sm"></td></tr></tbody></table></div></div>
    </div>
    ${ctxNote(gl)}
    <div class="qb-grid">
      <div class="panel chart-panel" id="trend-panel"><h3>Game by game</h3><p>All three on a 0–100 scale (passer rating divided by 158.3).</p>
        <div class="legend" style="margin-bottom:6px"><span><i class="ln" style="--c:${C.qer}"></i>QER</span><span><i class="ln" style="--c:${C.pr}"></i>Passer rating</span><span><i class="ln" style="--c:${C.qbr}"></i>QBR</span></div>
        <div id="trend"></div></div>
      <div style="display:flex;flex-direction:column;gap:16px;min-width:0">
        <div class="panel chart-panel"><h3>What built each QER</h3><p>Points of 100, by component.</p>
          <div class="legend" style="margin-bottom:8px">${[['A', C.a], ['B', C.b], ['C', C.c], ['D', C.d], ['Win', C.bonus]].map(([l, c]) => `<span><i style="--c:${c}"></i>${l}</span>`).join('')}</div>
          <div style="display:flex;flex-direction:column;gap:8px">${gl.map(g => `<div style="display:grid;grid-template-columns:56px 1fr 40px;gap:10px;align-items:center;font-size:12px"><span class="dim">Wk ${g.week} ${g.opp}</span>${stackBar(g)}<b class="num" style="text-align:right">${f1(g.qer)}</b></div>`).join('')}</div>
          ${gl.some(g => g.dropbacks < 10) ? `<p class="note" style="margin-top:8px">Short games (${gl.filter(g => g.dropbacks < 10).map(g => `week ${g.week}: ${g.dropbacks} dropback${g.dropbacks === 1 ? '' : 's'}`).join(', ')}) are drawn hollow on the chart. They count in his season QER by their dropbacks, so they barely move it.</p>` : ''}</div>
        <div class="panel empty"><h3>Status &amp; news</h3>
          ${inj ? `<div class="status-card"><span>${injPill(id)}</span><span>Week ${inj.week} report: ${esc(inj.report_primary_injury || '')}. ${esc(inj.practice_status || '')}.</span></div>` : `<div class="status-card">${INJ_WEEK ? `Not on the week ${INJ_WEEK} injury report.` : 'No injury reports for this season.'}</div>`}
          <div class="ph"><i></i><span>Latest headlines for ${esc(nameOf(id))} will appear here once the news feed is connected.</span></div></div>
      </div>
    </div>
    <div class="panel"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">Wk</th><th class="l">Opp</th><th class="l">Result</th><th>QER</th><th>Passer</th><th>QBR</th><th>C/Att</th><th>Yds</th><th>TD</th><th>INT</th><th title="Fumbles charged to him (lost to the defense)">Fum</th><th title="Sacks taken and yards lost">Sacks (yds)</th><th title="Rushing attempts and yards">Rush (att–yds)</th><th>CPOE</th><th>EPY/DB</th><th>EPA/DB</th></tr></thead>
      <tbody>${gl.slice().reverse().map(g => `<tr style="cursor:default"><td class="l num">${g.week}</td><td class="l">${g.home ? 'vs' : '@'} ${g.opp}</td><td class="l">${g.result} ${g.pf}-${g.pa}</td>
        <td class="num"><b>${f1(g.qer)}</b></td><td class="num">${f1(g.passer_rating)}</td><td class="num">${f1(g.qbr)}</td><td class="num">${g.comp}/${g.att + (g.spikes || 0)}</td><td class="num">${g.yds}</td><td class="num">${g.td}</td><td class="num">${g.ints}</td><td class="num">${g.fumbles ? `${g.fumbles}${g.fumbles_lost ? ` <span class="dim">(${g.fumbles_lost} lost)</span>` : ''}` : ''}</td><td class="num">${g.sacks}${g.sacks && g.sack_yds != null ? ` <span class="dim">(${g.sack_yds > 0 ? '−' : ''}${g.sack_yds})</span>` : ''}</td><td class="num">${g.rush_att}–${g.rush_yds}${g.rush_td ? `, ${g.rush_td} TD` : ''}</td><td class="num">${f1(g.cpoe)}</td><td class="num">${f2(g.epy_per_db)}</td><td class="num">${f2(g.epa_per_db)}</td></tr>`).join('')}</tbody></table></div></div>
    <div id="career"></div>`;
  drawTrend(gl);
  renderCareer(id);
  $('#qb-select').addEventListener('change', e => { state.qb = e.target.value; NAV_PUSH = true; renderQB(); syncUrl(); });
}
function drawTrend(gl) {
  const w = 620, h = 270, m = { l: 34, r: 14, t: 12, b: 30 };
  const weeks = gl.map(g => g.week); if (!weeks.length) { $('#trend').innerHTML = '<p class="dim">No games yet.</p>'; return; }
  const lo = Math.min(...weeks), hi = Math.max(...weeks);
  const x = v => hi === lo ? (m.l + w - m.r) / 2 : m.l + (v - lo) / (hi - lo) * (w - m.l - m.r), y = v => h - m.b - v / 100 * (h - m.t - m.b);
  const series = [['qer', g => g.qer, C.qer, 'QER'], ['pr', g => g.passer_rating / 158.3 * 100, C.pr, 'Passer rating'], ['qbr', g => g.qbr, C.qbr, 'QBR']];
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="QER, passer rating and QBR by week">`;
  for (const v of [0, 25, 50, 75, 100]) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#1c2633"/><text x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`;
  for (const g of gl) s += `<text x="${x(g.week)}" y="${h - 10}" text-anchor="middle">W${g.week}</text>`;
  s += `<line id="xh" x1="0" x2="0" y1="${m.t}" y2="${h - m.b}" stroke="#3a4757" visibility="hidden"/>`;
  for (const [k, f, c] of series) {
    const pts = gl.filter(g => f(g) != null).map(g => [x(g.week), y(f(g)), g]);
    if (pts.length > 1) s += `<polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="${c}" stroke-width="${k === 'qer' ? 2.5 : 2}" stroke-linejoin="round" ${k === 'qer' ? '' : 'opacity=".8"'}/>`;
    // a short game (under 10 dropbacks) is drawn hollow: it counts, but only by its few plays
    for (const p of pts) s += `<circle cx="${p[0]}" cy="${p[1]}" r="${k === 'qer' ? 4.5 : 3.5}" fill="${p[2].dropbacks < 10 ? '#111821' : c}" stroke="${p[2].dropbacks < 10 ? c : '#111821'}" stroke-width="2"/>`;
  }
  s += '</svg>';
  const host = $('#trend'); host.innerHTML = s;
  const svg = host.querySelector('svg'), panel = $('#trend-panel'), xh = svg.querySelector('#xh');
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; panel.appendChild(tip);
  svg.addEventListener('pointermove', ev => {
    const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) / r.width * w;
    const g = gl.reduce((b, g) => Math.abs(x(g.week) - sx) < Math.abs(x(b.week) - sx) ? g : b, gl[0]);
    xh.setAttribute('x1', x(g.week)); xh.setAttribute('x2', x(g.week)); xh.setAttribute('visibility', 'visible');
    tip.innerHTML = `<b>Week ${g.week}</b> ${g.home ? 'vs' : '@'} ${g.opp} · ${g.result} ${g.pf}-${g.pa}${g.dropbacks < 10 ? ` · <i>${g.dropbacks} dropback${g.dropbacks === 1 ? '' : 's'}</i>` : ''}<br>` +
      series.map(([k, f, c, l]) => `<span class="k" style="--c:${c}"></span>${l} ${k === 'pr' ? f1(g.passer_rating) : f1(f(g))}`).join('<br>');
    tip.hidden = false;
    const pr = panel.getBoundingClientRect();
    tip.style.left = Math.min(ev.clientX - pr.left + 14, pr.width - tip.offsetWidth - 8) + 'px';
    tip.style.top = (ev.clientY - pr.top - 20) + 'px';
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); });
}

// ---------- method
function renderMethod() {
  const p = P(), W = state.week;
  const aSlope = p.a_slope ?? p.a_max / (p.a_offset + p.a_full_cpoe);
  const dStart = p.d_start ?? p.d_max;
  const cPivotZ = p.c_pivot / p.c_slope, cUpper = (p.c_max - p.c_pivot) / (p.c_ceiling_z - cPivotZ);
  const bands = p.bonus_bands, vals = p.bonus_values;
  // worked example: any QB, any season, any game (its own pickers, independent of the header)
  const ex = state.ex ||= { season: null, qb: null, game: null };
  if (!ex.season) ex.season = state.season;
  const exData = cache[ex.season];
  if (!exData) { loadSeason(ex.season).then(renderMethod); }
  const exGames = exData ? exData.games : [];
  const byQb = {}; for (const g of exGames) (byQb[g.qb_id] ||= []).push(g);
  const qbIds = Object.keys(byQb).sort((a, b) => byQb[b].reduce((t, g) => t + g.dropbacks, 0) - byQb[a].reduce((t, g) => t + g.dropbacks, 0));
  if (!ex.qb || !byQb[ex.qb]) {   // default: the top-ranked QB this week, else the busiest passer
    const top = ex.season === state.season ? snap(W).filter(o => o.ranked).sort((a, b) => a.power_rank - b.power_rank)[0]?.qb_id : null;
    ex.qb = top && byQb[top] ? top : qbIds[0];
  }
  const qbGames = (byQb[ex.qb] || []).slice().sort((a, b) => a.week - b.week);
  if (!ex.game || !qbGames.some(g => g.game_id === ex.game)) {
    const upTo = ex.season === state.season ? qbGames.filter(g => g.week <= W) : qbGames;
    ex.game = (upTo.at(-1) || qbGames.at(-1))?.game_id;
  }
  const g = qbGames.find(x => x.game_id === ex.game);
  const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // "40 dropbacks" or, with garbage time counted at half, "40 dropbacks (34.5 counted)"
  const dbText = g => g.qer_db != null && Math.abs(g.qer_db - g.dropbacks) > 0.01 ? `${g.dropbacks} dropbacks (${f1(g.qer_db)} counted)` : `${g.dropbacks} dropbacks`;
  const bfmt = v => String(Math.round(v * 10) / 10);   // 4 -> "4", 2.69 -> "2.7"
  const fl1 = r => Math.min(r.band, p.bonus_floor ?? 0);
  const work = g => {   // the whole formula, step by step, for one game
    const A = clip(aSlope * (g.cpoe + p.a_offset), 0, p.a_max);
    const t = clip((g.epy_per_db - p.b_floor) / (p.b_ceiling - p.b_floor), 0, 1), B = p.b_max * t ** p.b_exponent;
    const z = g.credit_z, Cc = z <= cPivotZ ? p.c_slope * z : z < p.c_ceiling_z ? p.c_pivot + cUpper * (z - cPivotZ) : p.c_max;
    const cdb = g.qer_db ?? g.dropbacks;   // dropbacks as counted (garbage time at its weight)
    const cost = (p.d_w_int * g.int_cost + p.d_w_fumble * g.fumble_cost + p.d_w_sack * g.sack_cost) / cdb;
    const D = clip(dStart * (1 - clip(cost / p.d_zero_cost, 0, 1)), 0, p.d_max);
    const pa = p.w_a * A / p.a_max, pb = p.w_b * B / p.b_max, pc = p.w_c * Cc / p.c_max, pd = p.w_d * D / p.d_max, raw = pa + pb + pc + pd;
    const bi = bands.findIndex(b => raw <= b);
    const band = g.result === 'W' ? vals[bi === -1 ? vals.length - 1 : bi] : 0;
    // v2.12: every win keeps the floor; the rest scales with his share of the team's points
    const scaled = band > 0 && p.bonus_share_ref != null && g.win_share != null;
    const sc = scaled ? clip(g.win_share / p.bonus_share_ref, 0, 1) : 1, fl = Math.min(band, p.bonus_floor ?? 0);
    const bonus = scaled ? fl + (band - fl) * sc : band;
    return { A, B, z, Cc, cost, D, pa, pb, pc, pd, raw, band, sc, scaled, bonus, total: Math.min(p.final_cap, raw + bonus) };
  };
  const seasons = MANIFEST.seasons.map(x => x.season).sort((a, b) => b - a);
  const pickers = `
    <div class="ex-pickers">
      <label class="ex-pick"><span class="eyebrow">Season</span><select id="ex-season">${seasons.map(x => `<option value="${x}" ${x === ex.season ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="ex-pick"><span class="eyebrow">Quarterback</span><select id="ex-qb">${qbIds.map(id => `<option value="${id}" ${id === ex.qb ? 'selected' : ''}>${esc(nameOf(id))}</option>`).join('')}</select></label>
      <label class="ex-pick"><span class="eyebrow">Game</span><select id="ex-game">${qbGames.map(x => `<option value="${x.game_id}" ${x.game_id === ex.game ? 'selected' : ''}>${weekName(x.week)} ${x.home ? 'vs' : '@'} ${x.opp} · ${x.result} ${x.pf}-${x.pa} · ${f1(x.qer)}</option>`).join('')}</select></label>
    </div>`;
  let exHtml = '';
  if (g) {
    const r = work(g);
    const step = (k, name, c, inputs, math, ptsV, max) => `<tr><td class="l"><span class="dotkey" style="--c:${c}"></span><b>${k} · ${name}</b></td><td class="l">${inputs}</td><td class="l mono">${math}</td><td class="num"><b>${f1(ptsV)}</b> <span class="dim">/ ${max}</span></td></tr>`;
    const season = qbGames.map(x => ({ x, r: work(x) }));
    const bar = (v, max, c) => `<span class="mini" style="--c:${c}"><i style="width:${Math.max(0, v / max * 100)}%"></i></span>`;
    exHtml = `
    <div class="panel ex">
      <div class="ex-head">${avatar(g.qb_id, g.team, 48)}<div><b>${esc(nameOf(g.qb_id))}</b><span>${ex.season} ${weekName(g.week)} ${g.home ? 'vs' : '@'} ${g.opp} · ${g.result} ${g.pf}-${g.pa} · ${g.comp}/${g.att + (g.spikes || 0)}, ${g.yds} yds, ${g.td} TD, ${g.ints} INT${g.fumbles ? `, ${g.fumbles} fum${g.fumbles_lost ? ` (${g.fumbles_lost} lost)` : ''}` : ''}, ${g.sacks} sk</span></div></div>
      ${pickers}
      <div class="tbl-wrap"><table class="ex-table"><thead><tr><th class="l">Component</th><th class="l">His numbers</th><th class="l">Math</th><th>Points</th></tr></thead><tbody>
        ${step('A', 'Accuracy', C.a, `CPOE ${g.cpoe > 0 ? '+' : ''}${f1(g.cpoe)}`, `${aSlope.toFixed(3)} × (${f1(g.cpoe)} + ${p.a_offset}) = ${r.A.toFixed(2)} of ${p.a_max}`, r.pa, p.w_a)}
        ${step('B', 'Efficiency', C.b, `${f1(g.epy)} EPY on ${dbText(g)} = ${f2(g.epy_per_db)} EPY/DB`, `${p.b_max} × ((${f2(g.epy_per_db)} − ${p.b_floor}) ÷ (${p.b_ceiling} − ${p.b_floor}))<sup>${p.b_exponent}</sup> = ${r.B.toFixed(2)} of ${p.b_max}`, r.pb, p.w_b)}
        ${step('C', 'Scoring', C.c, `${g.scoring_drives} scoring drive${g.scoring_drives === 1 ? '' : 's'}, z = ${r.z.toFixed(3)} credit per dropback`, r.z <= cPivotZ ? `${p.c_slope} × ${r.z.toFixed(3)} = ${r.Cc.toFixed(2)} of ${p.c_max} (steep part)` : `past the pivot: ${p.c_pivot} + ${cUpper.toFixed(2)} × (${r.z.toFixed(3)} − ${cPivotZ.toFixed(3)}) = ${r.Cc.toFixed(2)} of ${p.c_max}`, r.pc, p.w_c)}
        ${step('D', 'Security', C.d, `cost ${f2(g.int_cost)} INT + ${f2(g.fumble_cost)} fumble + ${f2(g.sack_cost)} sack EPA`, `(${p.d_w_int}×INT + ${p.d_w_fumble}×fum + ${p.d_w_sack}×sack) ÷ ${f1(g.qer_db ?? g.dropbacks)} DB = ${r.cost.toFixed(3)} per DB → ${dStart} × (1 − ${r.cost.toFixed(3)} ÷ ${p.d_zero_cost}) = ${r.D.toFixed(2)} of ${p.d_max}`, r.pd, p.w_d)}
        <tr><td class="l"><span class="dotkey" style="--c:${C.bonus}"></span><b>Win bonus</b></td><td class="l">${g.result === 'W' ? 'Won' : 'Did not win'}</td><td class="l mono">${g.result === 'W' ? `raw ${f1(r.raw)} falls in the +${r.band} band${r.scaled && r.sc < 1 ? `; his drives scored ${Math.round(g.win_share * 100)}% of the team's points (typical winner ${Math.round(p.bonus_share_ref * 100)}%): ${r.band > fl1(r) ? `${fl1(r)} + (${r.band} − ${fl1(r)}) × ${r.sc.toFixed(2)} = +${f1(r.bonus)}` : `+${f1(r.bonus)}`}` : ''}` : 'no bonus'}</td><td class="num"><b>+${bfmt(r.bonus)}</b></td></tr>
        <tr class="total"><td class="l"><b>QER</b></td><td class="l dim">${tierOf(r.total)?.label} game · ${pctText(r.total)}</td><td class="l mono">${f1(r.raw)} + ${bfmt(r.bonus)}${r.raw + r.bonus > p.final_cap ? `, capped at ${p.final_cap}` : ''}</td><td class="num"><b class="big">${f1(r.total)}</b></td></tr>
      </tbody></table></div>
      ${g.qer_db != null && g.dropbacks - g.qer_db > 0.01 ? `<p class="note">Some of his dropbacks came with the game already decided (his team's win probability under ${Math.round((p.garbage_wp_lo ?? .05) * 100)}% or over ${Math.round((p.garbage_wp_hi ?? .95) * 100)}%), so ${f1(g.qer_db)} of his ${g.dropbacks} dropbacks count. ${gtWeights(p)}</p>` : ''}
      <p class="note">${Math.abs(r.total - g.qer) < 0.15 ? `Matches his stored QER of ${f1(g.qer)}: this table recomputes it live from the formula settings.` : `Stored QER is ${f1(g.qer)}; small differences come from rounding the inputs shown here.`}</p>
      <h3 style="margin:22px 0 4px">His ${ex.season} season, game by game</h3>
      <p class="note" style="margin-top:0">Points from each part (A of ${p.w_a}, B of ${p.w_b}, C of ${p.w_c}, D of ${p.w_d}). Click a game to break it down above.</p>
      <div class="tbl-wrap"><table class="ex-season"><thead><tr><th class="l">Week</th><th class="l">Game</th><th class="l">A · Accuracy</th><th class="l">B · Efficiency</th><th class="l">C · Scoring</th><th class="l">D · Security</th><th>Win</th><th>QER</th></tr></thead><tbody>
        ${season.map(({ x, r }) => `<tr data-exgame="${x.game_id}" class="${x.game_id === ex.game ? 'sel' : ''}"><td class="l">${weekName(x.week).replace('Week ', '')}</td><td class="l">${x.home ? 'vs' : '@'} ${x.opp} · ${x.result} ${x.pf}-${x.pa}</td>
          <td class="l">${bar(r.pa, p.w_a, C.a)}<span class="num">${f1(r.pa)}</span></td><td class="l">${bar(r.pb, p.w_b, C.b)}<span class="num">${f1(r.pb)}</span></td>
          <td class="l">${bar(r.pc, p.w_c, C.c)}<span class="num">${f1(r.pc)}</span></td><td class="l">${bar(r.pd, p.w_d, C.d)}<span class="num">${f1(r.pd)}</span></td>
          <td class="num">${r.bonus ? '+' + bfmt(r.bonus) : '–'}</td><td class="num"><b>${f1(x.qer)}</b></td></tr>`).join('')}
        <tr class="total"><td class="l" colspan="2"><b>Season</b> (${season.length} games, weighted by dropbacks)</td>${['pa', 'pb', 'pc', 'pd'].map(k => `<td class="l num"><b>${f1(avgQER(season.map(s => ({ v: s.r[k], dropbacks: s.x.dropbacks })), 'v'))}</b></td>`).join('')}<td></td><td class="num"><b>${f1(avgQER(season.map(s => s.x)))}</b></td></tr>
      </tbody></table></div>
    </div>`;
  }
  const ex_ = exHtml || (exData ? `<div class="panel ex">${pickers}<p class="note">No games for this pick.</p></div>` : '<p class="note">Loading…</p>');
  const comps = [
    ['A', 'Accuracy', p.w_a, C.a, `CPOE (completion % over expected). Starts earning at CPOE −${p.a_offset}; full ${p.w_a} points at CPOE +${p.a_full_cpoe}, a straight line in between.`],
    ['B', 'Efficiency', p.w_b, C.b, `Earned passing yards (EPY) per dropback: air yards plus half the normal YAC his throw sets up. Zero at ${p.b_floor} or below (about the worst 5% of games), full ${p.w_b} at ${p.b_ceiling} (the top 0.1%), on a curve that rewards getting from bad to average most.`],
    ['C', 'Scoring', p.w_c, C.c, `His share of each TD (${p.td_points} pts) and FG (${p.fg_points} pts) drive, per dropback. Long runs by others and receivers' extra YAC lower his share; drawn pass interference and roughing-the-passer yards don't. Climbs steeply until ${f2(p.c_pivot)} of ${p.c_max}, then gently up to the top 0.1% of games.`],
    ['D', 'Security', p.w_d, C.d, `Expected points lost per dropback to interceptions (×${p.d_w_int}), fumbles (×${p.d_w_fumble}) and sacks (×${p.d_w_sack}). Full ${p.w_d} for a clean game; zero only in the worst 3% of games.`]];
  const terms = [
    ['Play-by-play', 'A record of every snap of every game: who threw, ran or caught, the yards, the result, and model outputs like EPA. Everything QER uses comes from it (nflverse, 2006 onward).'],
    ['Dropback', 'A pass attempt or a sack: every play where the QB went back to pass. QER divides most things by dropbacks so long and short games compare fairly.'],
    ['EP · Expected points', 'How many points the offense is expected to score from this spot on the field, given down, distance, field position and time. 1st-and-10 at your own 25 is worth about +0.5; 1st-and-goal at the 2 about +5.'],
    ['EPA · Expected points added', 'EP after a play minus EP before it. A 3rd-and-8 completion for 9 yards might be +2; a sack on the same play might be −1.5; an interception often −4 or worse. The building block of C and D.'],
    ['EPA/DB · EPA per dropback', 'All the EPA from a QB\'s dropbacks and runs, divided by his dropbacks. The most widely used single number for QB efficiency in NFL analytics: for a starter\'s season (2006–2025), about +0.06 is typical, +0.15 is top quarter, and +0.22 or more is top 10%. Shown on this site as a benchmark next to QER.'],
    ['Completion probability', 'The chance an average QB completes a given throw, based on how far downfield it went, where, the down and distance, and pressure.'],
    ['CPOE · Completion % over expected', 'His actual completion rate minus the average of those probabilities. +5 means he completed 5 more passes per 100 than an average QB would have on the same throws. Input to A.'],
    ['Air yards', 'How far the ball travels past the line of scrimmage before it is caught.'],
    ['YAC · Yards after catch', 'Yards the receiver gains after the catch. Partly the QB (placement, timing), mostly the receiver and blocking, so QER only shares the normal part of it.'],
    ['Expected YAC', 'nflverse\'s estimate of how many yards after the catch a throw usually produces, from where it was caught, down, distance and field position. A screen expects a lot; a sideline catch at the marker expects little.'],
    ['EPY · Earned passing yards', p.yac_rule === 'expected' ? `Per completion: the air yards (${p.screen_air_floor ? 'a catch behind the line counts 0, not negative' : 'negative for a catch behind the line'}), plus ${Math.round((p.yac_share ?? .5) * 100)}% of the actual or the expected YAC, whichever is smaller. The QB shares the normal YAC his throw sets up; anything beyond normal is the receiver's, and he's never credited YAC that didn't happen.` : `Per completion: the air yards, plus ${Math.round(p.deep_yac_share * 100)}% of the YAC when the throw went ${p.deep_air_yards}+ air yards. Short-throw YAC earns nothing.`],
    ['EPY/DB', 'Earned passing yards per dropback (sacks count as dropbacks with zero yards). Input to B, and QER\'s most consistent ingredient.'],
    ['Scoring drive · drive EPA', 'A drive that ended in a TD or FG, and the total EPA of every play on it.'],
    ['Garbage time', `Plays run after the game is effectively decided: his team's chance of winning is under ${Math.round((p.garbage_wp_lo ?? .05) * 100)}% or over ${Math.round((p.garbage_wp_hi ?? .95) * 100)}% before the snap. ${gtWeights(p)} Late padding against a soft defense counts least; mistakes still count most of their cost; plays that built the lead count in full.`],
    ['Drawn pass interference', 'A defensive pass interference flag is logged with no passer, so it is left out of the drive totals used for scoring credit: it neither lowers nor raises the QB\'s share.'],
    ['Context QER', 'QER with the luck taken out. Using FTN\'s review of every play (2022 on), dropped passes count as catches, only the sacks that were the QB\'s fault count against him, and interception-worthy throws the defense dropped count as interceptions. It appears a few days after each game, once FTN\'s data arrives.'],
    ['Goal-line plays', 'Inside the 5, a designed QB run (sneak, push) or a shovel or flip pass caught behind the line counts like a handoff for scoring credit: it stays in the drive, not in his share. A scramble still counts as his.'],
    ['Roughing the passer', 'The defender\'s mistake, so only the throw\'s own value counts toward scoring credit. On a completion, the 15 penalty yards are taken out of the play\'s value for both the QB and the drive; a flag that wipes out the play is left out of the drive, like drawn pass interference.'],
    ['Scoring credit · z', `On each scoring drive, the QB's share = (his pass EPA, with YAC filtered out like EPY, + ${p.rush_lambda} × his positive rush EPA) ÷ drive EPA, capped 0–1. Credit = share × points. z = total credit ÷ dropbacks. Input to C.`],
    ['Fumble cost', `Every fumble charged to the QB costs ${p.fumble_expected_cost} EPA (the average cost of a QB fumble), whoever recovers; a lost one adds ${Math.round(p.fumble_lost_extra * 100)}% of its actual cost. Center-charged bad snaps don't count.`],
    ['Raw score · win bonus', `A + B + C + D is the raw score (0–100). A win adds +${vals.join('/+')} for raw scores up to ${bands.join(' / ')} and above${p.bonus_share_ref != null ? `, in full when his scoring drives produced at least ${Math.round(p.bonus_share_ref * 100)}% of the team's points (a typical winner's share). Below that, every win still earns +${p.bonus_floor ?? 0} and the rest shrinks in proportion, so a win carried by the defense or the run game earns less` : ''}. Capped at ${p.final_cap}.`],
    ['Power rating', `A season rating built only from QER: his current-season QER blended with his own adjusted last season (league average for rookies). His dropbacks count against ${250} "starting point" dropbacks, and each week back counts 5% less.`],
    ['Percentile', 'Where a value ranks among all starts: the 5th percentile is lower than 95% of games; the top 0.1% is about 11 games since 2006.'],
    ['Passer rating', 'The NFL\'s official formula from completion %, yards, TDs and INTs per attempt. Runs 0–158.3. Doesn\'t count sacks, fumbles, rushing or game situation.'],
    ['ESPN QBR', 'ESPN\'s 0–100 rating built on EPA, weighted toward high-pressure moments, with rushing included. Published for each team\'s main QB in a game.']];
  $('#view-method').innerHTML = `
    <div class="sec-head"><div><div class="eyebrow">QER v${esc(MANIFEST.qer_version)}</div><h2>How QER works</h2>
      <p>Every start gets a 0–100 score from four parts: accuracy (${p.w_a}), efficiency (${p.w_b}), scoring (${p.w_c}) and ball security (${p.w_d}). A win adds up to 5 more, scaled by how much of the scoring was his. Plays after the game is decided count less.</p></div></div>
    <div class="comp-grid">${comps.map(([k, n, w, c, d]) => `<div class="panel comp" style="--c:${c}"><b>${w}<small>pts</small></b><h4>${k} · ${n}</h4><p>${d}</p></div>`).join('')}</div>

    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Reading a score</div><h2>What's a good QER?</h2>
      <p>Every start from ${MANIFEST.qer_baseline?.seasons?.[0] ?? 2006} to ${MANIFEST.qer_baseline?.seasons?.[1] ?? 2025} with 14+ dropbacks, scored with the current version. Average ${f1(MANIFEST.qer_baseline?.mean)}, median ${f1(MANIFEST.qer_baseline?.median)}.</p></div></div>
    <div class="panel"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">QER</th><th class="l">Game</th><th>Share of starts</th><th>Team won</th><th>Avg EPA / dropback</th></tr></thead>
      <tbody>${QER_TIERS.map(t => `<tr style="cursor:default"><td class="l num"><b>${t.lo}${t.hi < 100 ? '–' + t.hi : '+'}</b></td><td class="l"><b style="color:${t.c}">${t.label}</b></td><td class="num">${tierStat(t).share}</td><td class="num">${tierStat(t).win}</td><td class="num">${tierStat(t).epa}</td></tr>`).join('')}</tbody></table></div></div>

    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Worked example</div><h2>Any game, step by step</h2>
      <p>Pick a season, a quarterback and a game. Every number below is computed in your browser from the same settings the pipeline used.</p></div></div>
    ${ex_}

    ${estimateSection()}

    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Changelog</div><h2>QER versions</h2>
      <p>Every season is recomputed with the current version, so any two games on the site are always compared on the same formula. Each change was backtested on every start since 2006 before it was adopted.</p></div></div>
    <div class="panel"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">Version</th><th class="l">What changed</th><th class="l">Why</th></tr></thead>
      <tbody>${QER_VERSIONS.map(([v, what, why]) => `<tr style="cursor:default" class="${v === 'v' + MANIFEST.qer_version ? 'hl-row' : ''}"><td class="l num"><b>${v}</b></td><td class="l">${what}</td><td class="l dim">${why}</td></tr>`).join('')}</tbody></table></div></div>

    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Glossary</div><h2>Terms</h2></div></div>
    <dl class="glossary">${terms.map(([t, d]) => `<div class="panel"><dt>${t}</dt><dd>${esc(d)}</dd></div>`).join('')}</dl>

    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Behind the numbers</div><h2>Where the data comes from</h2>
      <p>Everything runs on free, public NFL data.</p></div></div>
    <div class="flow">
      <div class="panel"><div class="step">1 · SOURCE</div><h4>nflverse</h4><p>Free play-by-play for every NFL game, with EPA and CPOE already calculated. Updated overnight after games. Also schedules, injury reports, ESPN QBR and player photos.</p></div>
      <div class="panel"><div class="step">2 · DATABASE</div><h4>SQL database</h4><p>The pipeline stores every play in a <code>plays</code> table, in Postgres online or a SQLite file locally.</p></div>
      <div class="panel"><div class="step">3 · COMPUTE</div><h4>QER + power</h4><p>Python reads the plays back out of the database, scores each game, and writes <code>qb_games</code> and <code>power_ratings</code>.</p></div>
      <div class="panel"><div class="step">4 · DISPLAY</div><h4>This page</h4><p>Reads the computed results. A scheduled job repeats steps 1–3 every morning; live scores come from ESPN during games.</p></div>
    </div>
    <div class="prose" style="margin-top:28px">
    <p><b>Calibration.</b> Each component's scale is set from all 11,048 starts from 2006–2025: B earns nothing only in the worst 5% of games, D hits zero only in the worst 3%, and ceilings sit at the top 0.1% of games, so no single fluke game sets the scale.</p>
    <p><b>Sacks and groundings.</b> A sack counts against the QB who was on the field for it. An intentional grounding counts once, as the incomplete pass it is. A strip-sack counts as both a sack and a fumble.</p>
    <p><b>Power rating.</b> After 2 games a QB's current season counts about 20%; after 6, about 40%; after a full season, about 70%. Backtested on 2006–2025: starting from his own adjusted last season predicted rest-of-season QER about 4% better than starting everyone at the league average.</p></div>`;
  const on = (id, f) => { const el = $(id); if (el) el.addEventListener('change', e => { f(e.target.value); renderMethod(); }); };
  on('#ex-season', v => { state.ex.season = +v; state.ex.qb = state.ex.qb; state.ex.game = null; });
  on('#ex-qb', v => { state.ex.qb = v; state.ex.game = null; });
  on('#ex-game', v => { state.ex.game = v; });
  document.querySelectorAll('[data-exgame]').forEach(tr => tr.addEventListener('click', () => { state.ex.game = tr.dataset.exgame; renderMethod(); }));
}

// performance bands, from 2006-2025 starts under v2.9 (win % and EPA per dropback per band)
const QER_TIERS = [
  { lo: 80, hi: 100, label: 'Elite', c: 'var(--gold)', win: 96, epa: 0.65 },
  { lo: 65, hi: 79, label: 'Great', c: '#3ccf8e', win: 86, epa: 0.38 },
  { lo: 55, hi: 64, label: 'Good', c: '#7fd6a8', win: 71, epa: 0.21 },
  { lo: 45, hi: 54, label: 'Average', c: 'var(--ink)', win: 50, epa: 0.06 },
  { lo: 35, hi: 44, label: 'Below average', c: '#e0a35a', win: 32, epa: -0.09 },
  { lo: 20, hi: 34, label: 'Bad', c: '#e2672f', win: 13, epa: -0.29 },
  { lo: 0, hi: 19, label: 'Awful', c: '#ff6b6b', win: 7, epa: -0.59 },
];
// share of starts, team win % and EPA/dropback for a band, from the export (falls back to the stored values)
const tierStat = t => { const d = MANIFEST.qer_baseline?.tiers?.[String(t.lo)], pc = v => Math.round(v * 100) + '%', sg = v => (v > 0 ? '+' : '') + v.toFixed(2);
  return d ? { share: pc(d.share), win: d.win == null ? '–' : pc(d.win), epa: d.epa == null ? '–' : sg(d.epa) } : { share: pctShare(t), win: t.win + '%', epa: sg(t.epa) }; };
const pctShare = t => { const a = pctBelow(t.lo), b = t.hi >= 100 ? 100 : pctBelow(t.hi + 1); return a == null ? '–' : Math.round(b - a) + '%'; };
const tierOf = v => v == null ? null : QER_TIERS.find(t => v >= t.lo) || QER_TIERS[QER_TIERS.length - 1];

// garbage-time weights in words, from the live settings
const gtWeights = p => `Way behind, good plays count ${p.garbage_weight ?? .5}× and mistakes ${p.garbage_mistake_weight_behind ?? p.garbage_weight ?? .5}×; way ahead, his plays count ${p.garbage_weight_leading ?? p.garbage_weight ?? .5}× and mistakes ${p.garbage_mistake_weight_leading ?? p.garbage_weight ?? .5}×.`;

// fumbles, only when there were any: " · 2 fum (1 lost)"
const fumText = g => g.fumbles ? ` · ${g.fumbles} fum${g.fumbles_lost ? ` (${g.fumbles_lost} lost)` : ''}` : '';

// ---------- QER version history (newest first); details in docs/METHOD_NOTES.md
const QER_VERSIONS = [
  ['v2.13', 'Goal-line QB runs and shovel passes (inside the 5) count like a handoff for scoring credit.', 'A sneak or push from the 1 is a play call most teams hand to a running back; it shouldn\'t pad the QB\'s credit, and a failed one shouldn\'t cost him.'],
  ['v2.12', 'Roughing-the-passer yards no longer count toward scoring credit. The win bonus scales with his share of the team\'s points: every win keeps +1, and the rest is full once his drives produced a typical winner\'s share (38%).', 'Roughing is the defender\'s mistake, like pass interference. A win carried by the defense or run game (Rudolph 2026 wk 12: defense scored 14 of 27) shouldn\'t earn the same bonus as a win he carried.'],
  ['v2.11', 'Garbage time depends on the side: trailing big, good plays count 0.5× and mistakes 0.75×; leading big, everything counts 0.75×.', 'Padding only helps the trailing QB; a leading QB\'s late mistakes are still mistakes and his late good plays are still earned.'],
  ['v2.10', 'Designed screens no longer cost the QB yards: a catch behind the line counts 0 air yards, not negative (he still gets half the normal YAC).', 'Screen-heavy games were graded about 1 point low for their EPA; with the fix they match EPA and winning better.'],
  ['v2.9', 'Garbage time counts half: plays with the game decided (win probability under 5% or over 95%) count 0.5× in all four components.', 'Late stat-padding in blowouts, and late mistakes with the game in hand, said little about the QB. QER now tracks winning and predicts future games better.'],
  ['v2.8', 'Drawn pass interference no longer lowers the QB\'s share of a scoring drive.', 'A DPI is logged with no passer, so its value counted against his share. 7.8% of scoring drives have one.'],
  ['v2.7', 'Expected YAC replaces the 13-air-yard rule: on every catch the QB gets air yards + half of the lesser of actual and expected YAC.', 'One yard of depth used to swing his credit by 15+ yards. More consistent and more predictive across 2006–2025.'],
  ['v2.6', 'Accuracy (A) runs from CPOE −23 to +21 instead of −10 to +10.', '27% of games sat at A\'s floor or cap; EPA keeps rising with CPOE well past both.'],
  ['v2.5', 'Scale recalibrated on all 11,048 starts from 2006–2025 (floors at the 5th percentile, ceilings at the top 0.1%).', 'The original scale came from a 140-game sample.'],
  ['v2.4', 'Every fumble costs a league-average amount; a lost fumble costs extra.', 'Who recovers a fumble is mostly luck.'],
  ['v2.3', 'A clean game earns full D; CPOE +10 earned full A.', 'Fixed two values left over from older component maximums.'],
  ['v2.2', 'Original workbook formula.', '—'],
];

// ---------- Live estimate: how it's built and how it has done this season (data/estimate_log.json)
let ELOG;   // undefined = not loaded yet, null = unavailable
function estimateSection() {
  if (ELOG === undefined) { ELOG = null; getJSON('data/estimate_log.json').then(d => { ELOG = d; if (state.view === 'method') renderMethod(); }).catch(() => {}); }
  const L = ELOG, M = LIVE_MODEL;
  const head = `<div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">Live estimate</div><h2>Estimating QER during a game</h2>
    <p>The official QER needs play-by-play data, which usually posts the same night. Until then the site estimates it from the box score.</p></div></div>
    <div class="prose"><p>A linear model fitted on ${M?.n_games?.toLocaleString() ?? 'past'} starts since 2006 maps box-score rates (completion %, yards per attempt, TD, INT and sack rates, rushing, fumbles, score) to QER. Once ESPN's QBR posts, a second version adds it. The model is refit every morning.</p>
    <p>To check it, each week below was estimated with a model fitted only on earlier games, then compared with the official QER.</p></div>`;
  if (!L || !L.box) return head;
  const rows = L.log.rows.map(r => Object.fromEntries(L.log.cols.map((c, i) => [c, r[i]])));
  const worst = rows.slice().sort((a, b) => Math.abs(b.miss_box) - Math.abs(a.miss_box)).slice(0, 8);
  const pct = v => v == null ? '–' : Math.round(v * 100) + '%';
  return `${head}
    <div class="panel" style="margin-top:12px"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">${L.season}</th><th>Starts</th><th>Avg miss</th><th>Within 6</th><th>Within 10</th><th>Avg miss with QBR</th></tr></thead>
      <tbody>${L.weeks.map(w => `<tr style="cursor:default"><td class="l">${weekName(w.week)}</td><td class="num">${w.starts}</td><td class="num">${f1(w.avg_miss)}</td><td class="num">${pct(w.within_6)}</td><td class="num">${pct(w.within_10)}</td><td class="num">${w.avg_miss_qbr == null ? '–' : f1(w.avg_miss_qbr)}</td></tr>`).join('')}
        <tr class="total"><td class="l"><b>Season</b></td><td class="num"><b>${L.box.starts}</b></td><td class="num"><b>${f1(L.box.avg_miss)}</b></td><td class="num"><b>${pct(L.box.within_6)}</b></td><td class="num"><b>${pct(L.box.within_10)}</b></td><td class="num"><b>${L.with_qbr ? f1(L.with_qbr.avg_miss) : '–'}</b></td></tr></tbody></table></div></div>
    <p class="note">Starts with 14+ dropbacks. Miss = points between the estimate and the official QER.</p>
    <div class="sec-head" style="margin-top:16px"><div><h3>Biggest misses this season</h3><p>Where the box score and the play-by-play told different stories.</p></div></div>
    <div class="panel"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">QB</th><th class="l">Game</th><th>Estimate</th><th>Official</th><th>Miss</th></tr></thead>
      <tbody>${worst.map(r => `<tr data-qb="${r.qb_id}"><td class="l"><b>${esc(nameOf(r.qb_id))}</b></td><td class="l dim">${weekName(r.week)} · ${r.team} vs ${r.opp}</td><td class="num">${f1(r.est_box)}</td><td class="num"><b>${f1(r.qer)}</b></td><td class="num">${r.miss_box > 0 ? '+' : ''}${f1(r.miss_box)}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// ---------- QB career (all seasons, from career.json)
async function renderCareer(id) {
  const host = $('#career'); if (!host) return;
  host.innerHTML = '<p class="note">Loading career…</p>';
  const rows = (await loadCareer()).filter(g => g.qb_id === id);
  if (state.qb !== id || !$('#career')) return;          // the visitor moved on while loading
  const by = {};
  for (const g of rows) (by[g.season] ||= []).push(g);
  const seasons = Object.keys(by).map(Number).sort((a, b) => b - a);
  const line = s => {
    const gs = by[s], q = gs.filter(g => g.qbr != null);
    const sum = k => gs.reduce((a, g) => a + (g[k] || 0), 0);
    const teams = [...new Set(gs.map(g => g.team))].join('/');
    const w = gs.filter(g => g.result === 'W').length, l = gs.filter(g => g.result === 'L').length;
    const st = gs.filter(g => g.dropbacks >= START_DB);
    return { s, teams, gp: gs.length, rec: `${w}-${l}`, qer: avgQER(gs),
      best: st.length ? Math.max(...st.map(g => g.qer)) : null, pr: passerRating(sum('comp'), sum('att') + sum('spikes'), sum('yds'), sum('td'), sum('ints')),
      qbr: q.length ? q.reduce((a, g) => a + g.qbr, 0) / q.length : null, yds: sum('yds'), td: sum('td'), ints: sum('ints') };
  };
  const L = seasons.map(line);
  host.innerHTML = `
    <div class="sec-head" style="margin-top:28px"><div><div class="eyebrow">All seasons since 2006 · regular season and playoffs</div><h3>Career by season</h3></div>
      <button class="btn" data-compare="${id}">Compare with another QB ›</button></div>
    <div class="panel"><div class="tbl-wrap"><table>
      <thead><tr><th class="l">Season</th><th class="l">Team</th><th>GP</th><th>Rec</th><th>Avg QER</th><th>Best</th><th>Passer</th><th>QBR</th><th>Yds</th><th>TD</th><th>INT</th></tr></thead>
      <tbody>${L.map(r => `<tr data-season-go="${r.s}" class="${r.s === state.season ? 'hl-row' : ''}"><td class="l num"><b>${r.s}</b></td><td class="l">${r.teams}</td><td class="num">${r.gp}</td><td class="num dim">${r.rec}</td>
        <td><div class="pbar"><i style="--w:${Math.max(4, r.qer)}%"></i><b class="num">${f1(r.qer)}</b></div></td><td class="num">${f1(r.best)}</td><td class="num">${f1(r.pr)}</td><td class="num">${f1(r.qbr)}</td>
        <td class="num">${r.yds}</td><td class="num">${r.td}</td><td class="num">${r.ints}</td></tr>`).join('')}</tbody></table></div></div>
    <p class="note">Click a season to open it.</p>`;
}

// ---------- Compare: any two QBs, any seasons, any opponent (from career.json)
const CMP_COLORS = ['#4d9bff', '#e2672f'];
const CM = {
  qer: { label: 'QER', get: g => g.qer, max: 100, bins: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90], step: 10 },
  pr: { label: 'Passer rating', get: g => g.passer_rating, max: 158.3, bins: [0, 20, 40, 60, 80, 100, 120, 140], step: 20 },
  qbr: { label: 'ESPN QBR', get: g => g.qbr, max: 100, bins: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90], step: 10 },
};
function qbList() {
  // QBs with at least 8 career starts, most career games first
  const n = {};
  for (const g of CAREER) n[g.qb_id] = (n[g.qb_id] || 0) + 1;
  return Object.keys(n).filter(id => n[id] >= 8).sort((a, b) => n[b] - n[a] || nameOf(a).localeCompare(nameOf(b)));
}
function cmpRows(id) {
  const c = state.cmp;
  return CAREER.filter(g => g.qb_id === id && (!c.opp || g.opp === c.opp) && g.season >= c.from && g.season <= c.to
    && (c.type === 'all' || (c.type === 'reg' ? g.season_type === 'REG' : g.season_type === 'POST')));
}
function cmpSummary(gs) {
  if (!gs.length) return null;
  const sum = k => gs.reduce((a, g) => a + (g[k] || 0), 0), q = gs.filter(g => g.qbr != null);
  const db = sum('dropbacks'), st = gs.filter(g => g.dropbacks >= START_DB), qs = st.map(g => g.qer).sort((a, b) => a - b);
  return { gp: gs.length, w: gs.filter(g => g.result === 'W').length, l: gs.filter(g => g.result === 'L').length,
    qer: avgQER(gs), med: qs.length ? qs[Math.floor(qs.length / 2)] : null,
    elite: st.filter(g => g.qer >= 80).length, poor: st.filter(g => g.qer < 30).length,
    pr: passerRating(sum('comp'), sum('att') + sum('spikes'), sum('yds'), sum('td'), sum('ints')),
    qbr: q.length ? q.reduce((a, g) => a + g.qbr, 0) / q.length : null,
    epa: gs.reduce((a, g) => a + g.epa_per_db * g.dropbacks, 0) / db, yds: sum('yds') / gs.length,
    td: sum('td'), ints: sum('ints'), tdpg: sum('td') / gs.length, intpg: sum('ints') / gs.length };
}
// "Tale of the tape": each stat as two bars growing out from the middle, one per QB
function tapeRow(label, a, b, fmt = f1, higher = true) {
  if (a == null && b == null) return '';
  const lo = Math.min(0, a ?? 0, b ?? 0), hi = Math.max(a ?? 0, b ?? 0) || 1;
  const w = v => v == null ? 0 : Math.max(3, (v - lo) / (hi - lo) * 100);
  const win = a == null || b == null || a === b ? 0 : ((a > b) === higher ? 1 : 2);
  return `<div class="tape-row">
    <div class="tape-side l ${win === 1 ? 'won' : ''}"><span class="v num">${win === 1 ? '▲ ' : ''}${fmt(a)}</span><i style="width:${w(a)}%;background:${CMP_COLORS[0]}"></i></div>
    <div class="tape-label">${label}</div>
    <div class="tape-side r ${win === 2 ? 'won' : ''}"><i style="width:${w(b)}%;background:${CMP_COLORS[1]}"></i><span class="v num">${fmt(b)}${win === 2 ? ' ▲' : ''}</span></div></div>`;
}
async function renderCompare() {
  const host = $('#view-compare');
  if (!CAREER) { host.innerHTML = '<p class="note">Loading every QB game since 2006…</p>'; await loadCareer(); if (state.view !== 'compare') return; }
  const c = state.cmp, list = qbList(), seasons = MANIFEST.seasons.map(s => s.season);
  const byName = n => list.find(id => nameOf(id) === n);
  c.a ||= byName('Tom Brady') || list[0];
  c.b ||= byName('Peyton Manning') || list[1];
  c.from ??= seasons[0]; c.to ??= seasons[seasons.length - 1];
  c.metric ||= 'qer';
  const M = CM[c.metric];
  const A = cmpRows(c.a), B = cmpRows(c.b), sa = cmpSummary(A), sb = cmpSummary(B);
  const teams = Object.keys(TEAM).filter(t => !['LAR', 'OAK', 'SD', 'STL'].includes(t)).sort();
  const opt = (v, cur, label = v) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
  const int = v => v == null ? '–' : String(Math.round(v));
  // same game = same season, week and type, with each QB's team being the other's opponent
  const sameGame = (g, h) => g.season === h.season && g.week === h.week && g.season_type === h.season_type
    && g.team === h.opp && g.opp === h.team;
  const shared = A.filter(g => B.some(h => sameGame(g, h)));
  const head = (id, gs, i) => `<div class="cmp-qb ${i ? 'right' : ''}" data-qb-career="${id}" style="--qc:${CMP_COLORS[i]}">
      ${i ? '' : avatar(id, gs.at(-1)?.team, 72)}<div><b>${esc(nameOf(id))}</b><span>${gs.length} games${c.opp ? ' vs ' + c.opp : ''} · ${c.from === c.to ? c.from : c.from + '–' + c.to}</span></div>${i ? avatar(id, gs.at(-1)?.team, 72) : ''}</div>`;
  host.innerHTML = `
    <div class="sec-head"><div><div class="eyebrow">Compare · every QB start since 2006</div><h2>Head to head</h2>
      <p>Pick two QBs and narrow it down by opponent, seasons or playoffs. Example: Brady vs Peyton, only against Baltimore.</p></div>
      <div class="controls"><div><span class="eyebrow">Charts and logs show</span>${seg('cmetric', { qer: 'QER', pr: 'Passer rating', qbr: 'QBR' }, c.metric)}</div></div></div>
    <div class="panel cmp-controls">
      <label>QB 1<input id="cmp-a" list="qb-names" value="${esc(nameOf(c.a))}" autocomplete="off"></label>
      <label>QB 2<input id="cmp-b" list="qb-names" value="${esc(nameOf(c.b))}" autocomplete="off"></label>
      <datalist id="qb-names">${list.map(id => `<option value="${esc(nameOf(id))}">`).join('')}</datalist>
      <label>Opponent<select id="cmp-opp">${opt('', c.opp, 'Any team')}${teams.map(t => opt(t, c.opp, `vs ${t}`)).join('')}</select></label>
      <label>From<select id="cmp-from">${seasons.map(s => opt(s, c.from)).join('')}</select></label>
      <label>To<select id="cmp-to">${seasons.map(s => opt(s, c.to)).join('')}</select></label>
      <label>Games<select id="cmp-type">${opt('all', c.type, 'All')}${opt('reg', c.type, 'Regular season')}${opt('post', c.type, 'Playoffs')}</select></label>
    </div>
    <div class="cmp-head">${head(c.a, A, 0)}<div class="vs">vs</div>${head(c.b, B, 1)}</div>
    ${!sa || !sb ? `<div class="panel empty"><p>${!sa ? esc(nameOf(c.a)) : esc(nameOf(c.b))} has no games that match these filters. Try a wider season range or another opponent.</p></div>` : `
    <div class="split" style="margin-top:0">
      <div class="panel tape">
        ${tapeRow('Avg QER', sa.qer, sb.qer)}${tapeRow('Median QER', sa.med, sb.med)}
        ${tapeRow('Games 80+ QER', sa.elite, sb.elite, int)}${tapeRow('Games under 30', sa.poor, sb.poor, int, false)}
        ${tapeRow('Passer rating', sa.pr, sb.pr)}${tapeRow('ESPN QBR', sa.qbr, sb.qbr)}${tapeRow('EPA / dropback', sa.epa, sb.epa, f2)}
        ${tapeRow('Yards / game', sa.yds, sb.yds, int)}${tapeRow('TD / game', sa.tdpg, sb.tdpg, f2)}${tapeRow('INT / game', sa.intpg, sb.intpg, f2, false)}
        <div class="tape-row"><div class="tape-side l"><span class="v num">${sa.w}-${sa.l}</span></div><div class="tape-label">Record</div><div class="tape-side r"><span class="v num">${sb.w}-${sb.l}</span></div></div>
        <p class="note">▲ marks the better number. Totals: ${sa.td} TD / ${sa.ints} INT vs ${sb.td} TD / ${sb.ints} INT.</p>
      </div>
      <div class="panel chart-panel"><h3>${M.label} by game</h3><p>Share of each QB's games in each range.</p>
        <div class="legend" style="margin-bottom:6px"><span><i style="--c:${CMP_COLORS[0]}"></i>${esc(nameOf(c.a))}</span><span><i style="--c:${CMP_COLORS[1]}"></i>${esc(nameOf(c.b))}</span></div>
        ${histogram(A, B, M)}</div>
    </div>
    <div class="panel chart-panel" style="margin-top:16px">${trendChart(A, B, M)}</div>
    ${shared.length ? `<div class="panel h2h"><h3>When they faced each other</h3><div class="tbl-wrap"><table>
      <thead><tr><th class="l">Season</th><th class="l">Wk</th><th class="l">Game</th><th>${esc(nameOf(c.a))}</th><th>${esc(nameOf(c.b))}</th><th class="l">Winner</th></tr></thead>
      <tbody>${shared.map(g => { const h = B.find(x => sameGame(g, x)); return `<tr style="cursor:default"><td class="l num">${g.season}</td><td class="l num">${g.season_type === 'POST' ? 'PO' : g.week}</td>
        <td class="l">${g.team} ${g.home ? 'vs' : '@'} ${g.opp} · ${g.pf}-${g.pa}</td><td class="num"><b style="color:${CMP_COLORS[0]}">${f1(M.get(g))}</b></td><td class="num"><b style="color:${CMP_COLORS[1]}">${f1(M.get(h))}</b></td>
        <td class="l">${g.result === 'W' ? esc(nameOf(c.a)) : h.result === 'W' ? esc(nameOf(c.b)) : 'Tie'}</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}
    <div class="cmp-logs">${gameLog(c.a, A, 0, M)}${gameLog(c.b, B, 1, M)}</div>`}`;
  const pick = (el, key) => el.addEventListener('change', () => { const id = byName(el.value); if (id) { c[key] = id; renderCompare(); } });
  pick($('#cmp-a'), 'a'); pick($('#cmp-b'), 'b');
  $('#cmp-opp').addEventListener('change', e => { c.opp = e.target.value; renderCompare(); });
  $('#cmp-from').addEventListener('change', e => { c.from = +e.target.value; if (c.to < c.from) c.to = c.from; renderCompare(); });
  $('#cmp-to').addEventListener('change', e => { c.to = +e.target.value; if (c.from > c.to) c.from = c.to; renderCompare(); });
  $('#cmp-type').addEventListener('change', e => { c.type = e.target.value; renderCompare(); });
}
function gameLog(id, gs, i, M) {
  const rows = [...gs].sort((x, y) => y.season - x.season || y.week - x.week);
  return `<div class="panel cmp-log" style="--qc:${CMP_COLORS[i]}">
    <div class="cmp-log-head">${avatar(id, gs.at(-1)?.team, 32)}<b>${esc(nameOf(id))}</b><span>${gs.length} games</span></div>
    <div class="tbl-wrap"><table><thead><tr><th class="l">Season</th><th class="l">Wk</th><th class="l">Opp</th><th class="l">Result</th><th>${M === CM.pr ? 'Passer' : M.label}</th><th>C/Att</th><th>Yds</th><th>TD-INT</th></tr></thead>
    <tbody>${rows.map(g => { const v = M.get(g); return `<tr style="cursor:default"><td class="l num">${g.season}</td><td class="l num">${g.season_type === 'POST' ? 'PO' : g.week}</td>
      <td class="l">${g.home ? 'vs' : '@'} ${g.opp}</td><td class="l ${g.result === 'W' ? 'res-w' : g.result === 'L' ? 'res-l' : ''}">${g.result} ${g.pf}-${g.pa}</td>
      <td><div class="pbar"><i style="--w:${v == null ? 0 : Math.max(3, v / M.max * 100)}%;--bc:${CMP_COLORS[i]}"></i><b class="num">${f1(v)}</b></div></td>
      <td class="num">${g.comp}/${g.att + (g.spikes || 0)}</td><td class="num">${g.yds}</td><td class="num">${g.td}-${g.ints}</td></tr>`; }).join('')}</tbody></table></div></div>`;
}
function histogram(A, B, M) {
  const bins = M.bins, w = 560, h = 230, m = { l: 34, r: 8, t: 8, b: 28 };
  const inBin = (v, lo, i) => v != null && v >= lo && (i === bins.length - 1 ? v <= M.max + .01 : v < bins[i + 1]);
  const share = gs => { const n = gs.filter(g => M.get(g) != null).length || 1; return bins.map((lo, i) => gs.filter(g => inBin(M.get(g), lo, i)).length / n * 100); };
  const a = share(A), b = share(B), top = Math.max(10, ...a, ...b);
  const bw = (w - m.l - m.r) / bins.length, y = v => h - m.b - v / top * (h - m.t - m.b);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Share of games in each ${M.label} range">`;
  for (const v of [0, top / 2, top]) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#1c2633"/><text x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${Math.round(v)}%</text>`;
  bins.forEach((lo, i) => {
    const x = m.l + i * bw, bar = (bw - 8) / 2, hiLab = i === bins.length - 1 ? (M.max === 100 ? 100 : 158) : bins[i + 1];
    s += `<rect x="${x + 3}" y="${y(a[i])}" width="${bar}" height="${h - m.b - y(a[i])}" rx="2" fill="${CMP_COLORS[0]}"><title>${lo}–${hiLab}: ${a[i].toFixed(0)}% of games</title></rect>`;
    s += `<rect x="${x + 5 + bar}" y="${y(b[i])}" width="${bar}" height="${h - m.b - y(b[i])}" rx="2" fill="${CMP_COLORS[1]}"><title>${lo}–${hiLab}: ${b[i].toFixed(0)}% of games</title></rect>`;
    s += `<text x="${x + bw / 2}" y="${h - 10}" text-anchor="middle">${lo}</text>`;
  });
  return s + '</svg>';
}
// One season selected: game-by-game lines. Several seasons: season averages.
function trendChart(A, B, M) {
  const seasonsIn = new Set([...A, ...B].map(g => g.season));
  const w = 900, h = 250, m = { l: 38, r: 14, t: 10, b: 30 };
  const y = v => h - m.b - v / M.max * (h - m.t - m.b);
  const ticks = M.max === 100 ? [0, 25, 50, 75, 100] : [0, 40, 80, 120, 158.3];
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${M.label} trend">`;
  for (const v of ticks) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#1c2633"/><text x="${m.l - 6}" y="${y(v) + 3}" text-anchor="end">${Math.round(v)}</text>`;
  let title, sub, series;
  if (seasonsIn.size <= 1) {
    title = `${M.label} game by game`; sub = 'In order, regular season then playoffs.';
    const ord = gs => [...gs].sort((x, z) => x.week - z.week).filter(g => M.get(g) != null);
    const a = ord(A), b = ord(B), n = Math.max(a.length, b.length, 2);
    const x = i => m.l + i / (n - 1) * (w - m.l - m.r);
    series = [a, b].map(gs => gs.map((g, i) => [x(i), M.get(g), `${g.season_type === 'POST' ? 'Playoffs' : 'Wk ' + g.week} ${g.home ? 'vs' : '@'} ${g.opp}`]));
    for (let i = 0; i < n; i += Math.ceil(n / 12)) s += `<text x="${x(i)}" y="${h - 9}" text-anchor="middle">G${i + 1}</text>`;
  } else {
    title = `Average ${M.label} by season`; sub = 'Seasons with at least 2 matching games.';
    const avg = gs => { const by = {}; for (const g of gs) if (M.get(g) != null) (by[g.season] ||= []).push(M.get(g));
      return Object.entries(by).filter(([, v]) => v.length >= 2).map(([se, v]) => [+se, v.reduce((p, q) => p + q, 0) / v.length]); };
    const pa = avg(A), pb = avg(B), all = [...pa, ...pb].map(p => p[0]);
    if (!all.length) return `<h3>${title}</h3><p class="dim">Not enough games per season with these filters.</p>`;
    const lo = Math.min(...all), hi = Math.max(...all);
    const x = v => hi === lo ? w / 2 : m.l + (v - lo) / (hi - lo) * (w - m.l - m.r);
    series = [pa, pb].map(ps => ps.map(([se, v]) => [x(se), v, String(se)]));
    for (let yr = lo; yr <= hi; yr++) if (hi - lo < 12 || yr % 2 === 0) s += `<text x="${x(yr)}" y="${h - 9}" text-anchor="middle">${yr}</text>`;
  }
  series.forEach((pts, i) => {
    if (pts.length > 1) s += `<polyline points="${pts.map(p => `${p[0]},${y(p[1])}`).join(' ')}" fill="none" stroke="${CMP_COLORS[i]}" stroke-width="2.2" stroke-linejoin="round" opacity=".9"/>`;
    for (const p of pts) s += `<circle cx="${p[0]}" cy="${y(p[1])}" r="4" fill="${CMP_COLORS[i]}" stroke="#111821" stroke-width="2"><title>${p[2]}: ${f1(p[1])}</title></circle>`;
  });
  const c = state.cmp;
  return `<h3>${title}</h3><p>${sub}</p><div class="legend" style="margin-bottom:6px"><span><i class="ln" style="--c:${CMP_COLORS[0]}"></i>${esc(nameOf(c.a))}</span><span><i class="ln" style="--c:${CMP_COLORS[1]}"></i>${esc(nameOf(c.b))}</span></div>${s}</svg>`;
}

// ---------- Live game panel: click a game on the scoreboard
// ESPN's live box score + live passer rating + ESPN's live QBR + an estimated QER.
// Real QER needs EPA and CPOE, which arrive overnight, so during a game we estimate it
// from per-dropback rates with the model in data/live_model.json (qer/live_model.py).
let LIVE_MODEL = null, liveGameTimer = null;
// Uses the QBR model when ESPN has a real live QBR for this QB (misses by ~6.3 in backtests),
// otherwise the box-score model (~6.6). Same features as features() in qer/live_model.py.
function estimateQER(s) {
  const M = LIVE_MODEL, db = s.att + s.sacks;
  if (!M || !s.att || db < M.min_dropbacks) return null;
  const m = s.qbr != null && M.qbr_model ? M.qbr_model : M;
  const cp = s.comp / s.att, ypa = Math.max(-5, Math.min(20, s.yds / s.att)), y15 = Math.max(0, Math.min(15, ypa));
  const f = { comp_pct: cp, ypa, td_rate: s.td / db, int_rate: s.ints / db,
    sack_rate: s.sacks / db, sack_yds_db: s.sack_yds / db, rush_yds_db: s.rush_yds / db, rush_td_db: s.rush_td / db,
    margin: Math.max(-28, Math.min(28, s.pf - s.pa)), lead: s.pf > s.pa ? 1 : 0,
    passer_rating: passerRatingRaw(s.comp, s.att, s.yds, s.td, s.ints), ypa_sq: y15 * y15, comp_pct_sq: cp * cp,
    fum_lost_db: (s.fum_lost || 0) / db, rush_att_db: (s.rush_att || 0) / db, qbr: s.qbr ?? 0 };
  const v = m.intercept + Object.entries(m.coef).reduce((a, [k, c]) => a + c * (f[k] ?? 0), 0);
  return { v: Math.max(0, Math.min(100, v)), mae: m.mae, usesQbr: m !== M };
}
function passerRatingRaw(c, a, y, t, i) {
  const cl = v => Math.max(0, Math.min(2.375, v));
  return (cl((c / a - .3) * 5) + cl((y / a - 3) * .25) + cl(t / a * 20) + cl(2.375 - i / a * 25)) / 6 * 100;
}
function espnCol(group, keyNames, labelNames = []) {
  // find a stat column by ESPN key, falling back to its label
  let i = (group.keys || []).findIndex(k => keyNames.includes(k));
  if (i < 0 && labelNames.length) i = (group.labels || []).findIndex(l => labelNames.includes(String(l).toUpperCase()));
  return i;
}
// A live QBR is only trusted if it comes from ESPN's adjusted-QBR field, sits on the 0-100
// scale, and isn't just the passer rating repeated (ESPN's box score labels passer rating
// "QBR"/"RTG", which is how passer rating ended up in the QBR box before).
function cleanQBR(v, pr) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!isFinite(n) || n < 0 || n > 100) return null;
  if (pr != null && Math.abs(n - pr) < 0.05) return null;
  return n;
}
function parseQBs(summary) {
  const comp = summary.header?.competitions?.[0] || {};
  const score = {};
  for (const t of comp.competitors || []) score[ESPN_FIX[t.team.abbreviation] || t.team.abbreviation] = +t.score || 0;
  const out = [];
  for (const block of summary.boxscore?.players || []) {
    const team = ESPN_FIX[block.team.abbreviation] || block.team.abbreviation;
    const opp = Object.keys(score).find(t => t !== team);
    const cat = n => block.statistics.find(s => s.name === n);
    const pass = cat('passing'), rush = cat('rushing'), fum = cat('fumbles');
    if (!pass) continue;
    const ca = espnCol(pass, ['completions/passingAttempts'], ['C/ATT']), yd = espnCol(pass, ['passingYards'], ['YDS']);
    const td = espnCol(pass, ['passingTouchdowns'], ['TD']), it = espnCol(pass, ['interceptions'], ['INT']);
    const sk = espnCol(pass, ['sacks-sackYardsLost'], ['SACKS']);
    const qb = espnCol(pass, ['adjQBR', 'totalQBR']);           // key only: never a label match
    const rt = espnCol(pass, ['QBRating', 'passerRating']);    // ESPN's passer rating, to cross-check ours
    const fl = fum ? espnCol(fum, ['fumblesLost'], ['LOST']) : -1, ff = fum ? espnCol(fum, ['fumbles'], ['FUM']) : -1;
    for (const a of pass.athletes || []) {
      const st = a.stats || [];
      const [c, at] = String(st[ca] || '0/0').split('/').map(Number);
      if (!at) continue;
      const [sks, sky] = String(st[sk] || '0-0').split('-').map(Number);
      const r = rush?.athletes?.find(x => x.athlete?.id === a.athlete?.id);
      const fa = fum?.athletes?.find(x => x.athlete?.id === a.athlete?.id);
      const rc = rush ? espnCol(rush, ['rushingAttempts'], ['CAR']) : -1, ry = rush ? espnCol(rush, ['rushingYards'], ['YDS']) : -1, rtd = rush ? espnCol(rush, ['rushingTouchdowns'], ['TD']) : -1;
      const s = { id: a.athlete?.id, name: a.athlete?.displayName || '?', photo: a.athlete?.headshot?.href, team, comp: c, att: at,
        yds: +st[yd] || 0, td: +st[td] || 0, ints: +st[it] || 0, sacks: sks || 0, sack_yds: sky || 0,
        rush_att: r ? +r.stats[rc] || 0 : 0, rush_yds: r ? +r.stats[ry] || 0 : 0, rush_td: r ? +r.stats[rtd] || 0 : 0,
        fum_lost: fa && fl >= 0 ? +fa.stats[fl] || 0 : 0, fum: fa && ff >= 0 ? +fa.stats[ff] || 0 : 0, pf: score[team] || 0, pa: score[opp] || 0 };
      s.pr = passerRating(s.comp, s.att, s.yds, s.td, s.ints);
      s.pr_espn = rt >= 0 ? parseFloat(st[rt]) : null;
      s.qbr = qb >= 0 ? cleanQBR(st[qb], s.pr) : null;
      out.push(s);
    }
  }
  const h = summary.header || {};
  return { qbs: out.sort((x, y) => y.att - x.att), status: comp.status?.type, score,
    meta: { season: h.season?.year, type: h.season?.type, week: h.week } };
}
// Second source for live QBR: ESPN's weekly Total QBR table, which includes games in progress.
// Returns {athleteId: qbr}; empty if ESPN doesn't answer or blocks the request.
async function fetchWeekQBR(meta) {
  if (!meta?.season || !meta?.week) return {};
  try {
    const u = `https://site.web.api.espn.com/apis/fitt/v3/sports/football/nfl/qbr?region=us&lang=en&qbrType=weeks&seasontype=${meta.type || 2}&isqualified=false&season=${meta.season}&week=${meta.week}&limit=200`;
    const j = await (await fetch(u)).json();
    const names = (j.categories?.[0]?.names || []).map(String);
    const k = ['schedAdjQBR', 'adjQBR', 'qbr', 'totalQBR'].map(n => names.indexOf(n)).find(i => i >= 0);
    const out = {};
    if (k == null) return out;
    for (const a of j.athletes || []) { const v = parseFloat(a.categories?.[0]?.totals?.[k]); if (a.athlete?.id && isFinite(v)) out[a.athlete.id] = v; }
    return out;
  } catch { return {}; }
}
// Official QER rows (from the overnight pipeline) for an ESPN event, if they're posted.
// The schedule carries ESPN's event id, which links ESPN's game to nflverse's game_id.
// ---------- Estimated QER for games that are final or in progress but not yet in the official
// data (the data run hasn't posted them yet). Built from ESPN's box score with the live model;
// shown as estimates and replaced by the official QER once it posts.
const EST = {};          // ESPN event id -> { at, state, detail, rows }
const WEEK_QBR = {};     // season-type-week -> { at, map }
let estBusy = false;
async function weekQBRCached(meta) {
  const k = `${meta?.season}-${meta?.type}-${meta?.week}`, c = WEEK_QBR[k];
  if (c && Date.now() - c.at < 300000) return c.map;
  const map = await fetchWeekQBR(meta); WEEK_QBR[k] = { at: Date.now(), map }; return map;
}
function estCandidates(week) {
  if (!CURRENT || state.season !== CURRENT.season) return [];
  const have = new Set(GAMES.map(g => g.game_id));
  // official games whose QBR nflverse hasn't published yet: ESPN usually has it already
  const needQBR = new Set(GAMES.filter(g => g.week === week && g.dropbacks >= 14 && g.qbr == null).map(g => g.game_id));
  return SCHED.filter(g => g.week === week && g.espn && (!have.has(g.game_id) || needQBR.has(g.game_id)))
    .map(g => ({ g, lv: LIVE[`${g.away_team}@${g.home_team}`] })).filter(x => x.lv && x.lv.state !== 'pre');
}
function estRow(q, g, st) {
  const est = estimateQER(q);
  let id = qbForName(q.name, q.team);
  if (!id) { id = `espn:${q.id}`; if (!PL[id]) PL[id] = { name: q.name, photo_espn: q.photo, seasons: [] }; }
  const home = q.team === g.home_team;
  return { estimate: true, live: st === 'in', game_id: g.game_id, week: g.week, season_type: g.game_type === 'REG' ? 'REG' : 'POST',
    qb_id: id, team: q.team, opp: home ? g.away_team : g.home_team, home, pf: q.pf, pa: q.pa,
    result: st === 'post' ? (q.pf > q.pa ? 'W' : q.pf < q.pa ? 'L' : 'T') : 'Live', qer: est ? est.v : null, est_mae: est?.mae,
    comp: q.comp, att: q.att, spikes: 0, yds: q.yds, td: q.td, ints: q.ints, sacks: q.sacks, sack_yds: q.sack_yds,
    rush_att: q.rush_att, rush_yds: q.rush_yds, fumbles: q.fum || 0, fumbles_lost: q.fum_lost || 0, passer_rating: q.pr, qbr: q.qbr, dropbacks: q.att + q.sacks };
}
async function ensureEstimates(week) {
  if (estBusy) return;
  const todo = estCandidates(week).filter(({ lv }) => { const e = EST[lv.id];
    return !e || e.state !== lv.state || (e.state === 'in' && Date.now() - e.at > 60000); });
  if (!todo.length) return;
  estBusy = true; let changed = false;
  try {
    for (const { g, lv } of todo) {
      try {
        const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${encodeURIComponent(lv.id)}`);
        if (!r.ok) continue;
        const { qbs, status, meta } = parseQBs(await r.json());
        if (qbs.some(q => q.qbr == null)) {
          const wq = await weekQBRCached(meta);
          for (const q of qbs) if (q.qbr == null && wq[q.id] != null) q.qbr = cleanQBR(wq[q.id], q.pr);
        }
        const st = status?.state || lv.state;
        EST[lv.id] = { at: Date.now(), state: st, detail: status?.shortDetail || lv.detail, rows: qbs.map(q => estRow(q, g, st)) };
        changed = true;
      } catch (e) { /* one game failing shouldn't stop the rest */ }
    }
  } finally { estBusy = false; }
  if (changed && (state.view === 'week' || state.view === 'matchups')) render();
}
function estRowsFor(week) {
  if (!CURRENT || state.season !== CURRENT.season) return [];
  const have = new Set(GAMES.map(g => g.game_id));
  return Object.values(EST).flatMap(e => e.rows).filter(r => r.week === week && !have.has(r.game_id));
}
// ESPN's QBR for a QB in a game, used while nflverse's weekly QBR hasn't posted yet
function espnQBR(g) {
  if (g.qbr != null) return null;
  const e = Object.values(EST).find(x => x.rows.some(r => r.game_id === g.game_id));
  if (!e) return null;
  const rows = e.rows.filter(r => r.team === g.team && r.qbr != null);
  const r = rows.find(r => r.qb_id === g.qb_id) || (rows.length === 1 ? rows[0] : null);
  return r ? r.qbr : null;
}
const qbrOf = g => g.qbr ?? espnQBR(g);
// the QB who played most for a team in a game: official row first, else the estimate
function gameRow(gameId, team) {
  const rows = GAMES.filter(g => g.game_id === gameId && g.team === team);
  const pool = rows.length ? rows : estRowsFor(state.mweek ?? state.week).filter(r => r.game_id === gameId && r.team === team);
  return pool.sort((a, b) => b.dropbacks - a.dropbacks)[0] || null;
}
// one line of context from FTN's play review (2022 on); empty until FTN's data arrives
const ctxBits = g => `${g.drops} drop${g.drops === 1 ? '' : 's'}${g.drops ? ` (${g.drop_yds} yds)` : ''} · ${g.int_worthy_unpicked} INT-worthy not picked · ${g.qb_fault_sacks} of ${g.sacks_charted} sacks his fault`;
function ctxNote(gl) {
  const c = gl.filter(g => g.qer_ctx != null); if (!c.length) return '';
  const t = k => c.reduce((a, g) => a + (g[k] || 0), 0);
  const sum = { drops: t('drops'), drop_yds: t('drop_yds'), int_worthy_unpicked: t('int_worthy_unpicked'), qb_fault_sacks: t('qb_fault_sacks'), sacks_charted: t('sacks_charted') };
  return `<p class="note ctx-note" title="Context QER: the same formula with dropped passes counted as catches, only the sacks that were his fault, and interception-worthy throws counted as picks (FTN data). The official QER doesn't use it.">Context QER ${f1(metricOver('ctx', c))} over ${c.length} game${c.length === 1 ? '' : 's'} · ${ctxBits(sum)}.</p>`;
}
async function officialRows(espnId, season) {
  try {
    const d = await loadSeason(season);
    const sg = d.schedule.find(x => String(x.espn) === String(espnId));
    return sg ? d.games.filter(g => g.game_id === sg.game_id) : [];
  } catch { return []; }
}
function matchOfficial(q, rows) {
  const team = rows.filter(g => g.team === q.team);
  if (team.length <= 1) return team[0] || null;
  const last = q.name.split(' ').slice(-1)[0].toLowerCase();
  return team.find(g => (PL[g.qb_id]?.name || '').toLowerCase() === q.name.toLowerCase())
    || team.find(g => (PL[g.qb_id]?.name || '').toLowerCase().endsWith(last))
    || team.slice().sort((a, b) => b.dropbacks - a.dropbacks)[0];
}
async function openLiveGame(id, away, home) {
  const modal = $('#live-modal');
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  $('#live-body').innerHTML = `<p class="note">Loading ${away} @ ${home}…</p>`;
  clearTimeout(liveGameTimer);
  const load = async () => {
    try {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${encodeURIComponent(id)}`);
      if (!r.ok) throw new Error(`ESPN returned ${r.status}`);
      const { qbs, status, score, meta } = parseQBs(await r.json());
      if (qbs.some(q => q.qbr == null)) {
        const wk = await fetchWeekQBR(meta);
        for (const q of qbs) if (q.qbr == null && wk[q.id] != null) q.qbr = cleanQBR(wk[q.id], q.pr);
      }
      for (const q of qbs) q.est = estimateQER(q);
      // once the game is final and the pipeline has run, show the real numbers instead
      const official = status?.state === 'post' && meta.season ? await officialRows(id, meta.season) : [];
      for (const q of qbs) q.off = official.length ? matchOfficial(q, official) : null;
      if (modal.hidden) return;
      const isLive = status?.state === 'in';
      const main = [away, home].map(t => qbs.find(q => q.team === t)).filter(Boolean);
      const others = qbs.filter(q => !main.includes(q));
      $('#live-title').innerHTML = `${away} ${score[away] ?? ''} <span class="dim">@</span> ${home} ${score[home] ?? ''} <span class="live-status ${isLive ? 'on' : ''}">${isLive ? '<span class="live-dot"></span>' : ''}${esc(status?.shortDetail || '')}</span>`;
      $('#live-body').innerHTML = !main.length ? '<p class="note">No passing stats yet. Check back after kickoff.</p>' : `
        <div class="live-grid">${main.map(q => {
          const id = Object.keys(PL).find(k => PL[k].name === q.name);
          const av = id ? avatar(id, q.team, 64) : `<span class="av" style="--s:64px;--tc:${teamColor(q.team)}"><b>${esc(initials(q.name))}</b>${q.photo ? `<img src="${esc(q.photo)}" alt="" onerror="this.remove()">` : ''}</span>`;
          return `<div class="panel live-qb" style="--tc:${teamColor(q.team)}">
            <div class="live-qb-head">${av}<div><b>${esc(q.name)}</b><span>${q.team} · ${q.comp}/${q.att}, ${q.yds} yds, ${q.td} TD, ${q.ints} INT${q.fum ? `, ${q.fum} fum${q.fum_lost ? ` (${q.fum_lost} lost)` : ''}` : ''}, ${q.sacks} sk${q.rush_att ? ` · ${q.rush_att} rush, ${q.rush_yds} yds${q.rush_td ? `, ${q.rush_td} TD` : ''}` : ''}</span></div></div>
            <div class="live-nums">
              ${q.off ? `<div><small>QER</small><b class="num qer">${f1(q.off.qer)}</b><span>official${q.est ? ` · estimate was ${f1(q.est.v)}` : ''}</span></div>`
                : `<div><small>QER estimate</small><b class="num qer">${q.est == null ? '–' : f1(q.est.v)}</b><span>${q.est == null ? `needs ${LIVE_MODEL?.min_dropbacks ?? 10}+ dropbacks` : `avg miss ±${Math.round(q.est.mae)} · 1 in 5 off by 10+${q.est.usesQbr ? ' · uses QBR' : ''}`}</span></div>`}
              ${q.off ? `<div><small>Passer rating</small><b class="num">${f1(q.off.passer_rating)}</b><span>official, of 158.3</span></div>`
                : `<div><small>Passer rating</small><b class="num">${f1(q.pr)}</b><span>of 158.3${q.pr_espn != null && isFinite(q.pr_espn) && Math.abs(q.pr_espn - q.pr) > 0.15 ? ` · ESPN ${f1(q.pr_espn)}` : ''}</span></div>`}
              ${q.off?.qbr != null ? `<div><small>ESPN QBR</small><b class="num">${f1(q.off.qbr)}</b><span>official, 0–100</span></div>`
                : `<div><small>ESPN QBR</small><b class="num">${q.qbr == null ? '–' : f1(q.qbr)}</b><span>${q.qbr == null ? 'not posted yet' : isLive ? 'live, 0–100' : 'ESPN final, 0–100'}</span></div>`}
            </div>${q.off?.qer_ctx != null ? `<p class="ctx-line" title="Same formula with drops caught, only his sacks, and INT-worthy throws picked (FTN data). The official QER doesn't use it.">Context QER <b>${f1(q.off.qer_ctx)}</b> · ${ctxBits(q.off)}</p>` : ''}</div>`; }).join('')}</div>
        ${others.length ? `<p class="note">Also threw: ${others.map(q => `${esc(q.name)} (${q.team}) ${q.comp}/${q.att}, ${q.yds} yds`).join(' · ')}</p>` : ''}
        ${isLive ? '<p class="note">Updates every 30 seconds.</p>' : ''}`;
      if (isLive) liveGameTimer = setTimeout(load, 30000);
    } catch (e) {
      $('#live-body').innerHTML = `<p class="note">Couldn't reach ESPN's live feed (${esc(e.message)}). Try again in a moment.</p>`;
    }
  };
  $('#live-title').textContent = `${away} @ ${home}`;
  load();
}
function closeLiveGame() {
  $('#live-modal').hidden = true; document.body.style.overflow = ''; clearTimeout(liveGameTimer);
}

// ---------- shell: views, season switching, routing
const VIEWS = ['rankings', 'week', 'matchups', 'qb', 'compare', 'method'];
function render() {
  const i = WEEKS.indexOf(state.week);
  refreshInjuries();
  $('#wk-lbl').innerHTML = state.view === 'week' ? `${weekName(state.week)}<small>games of</small>` : `${weekName(state.week)}<small>through</small>`;
  $('#wk-prev').disabled = i <= 0; $('#wk-next').disabled = i >= WEEKS.length - 1;
  $('#season-select').value = state.season;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === state.view));
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'view-' + state.view);
  $('.stepper').style.visibility = state.view === 'compare' || state.view === 'method' ? 'hidden' : 'visible';
  ({ rankings: renderRankings, week: renderWeek, matchups: renderMatchups, qb: renderQB, compare: renderCompare, method: renderMethod })[state.view]();
  syncUrl();
}
// ---------- URL + browser history: #view?s=season&w=week&id=qb, so Back/Forward and shared links work
let NAV_PUSH = false;   // the next render adds a history entry (a page change), instead of replacing the current one
function urlFor() {
  const q = new URLSearchParams();
  if (state.season) q.set('s', state.season);
  if (state.week && !['compare', 'method'].includes(state.view)) q.set('w', state.week);
  if (state.view === 'qb' && state.qb) q.set('id', state.qb);
  return '#' + state.view + (q.toString() ? '?' + q : '');
}
function syncUrl() {
  const h = urlFor();
  if (location.hash === h) { NAV_PUSH = false; return; }
  try { history[NAV_PUSH ? 'pushState' : 'replaceState'](null, '', h); } catch (e) {}
  NAV_PUSH = false;
}
function parseUrl(hash = location.hash) {
  const [v, qs] = hash.slice(1).split('?'); const q = new URLSearchParams(qs || '');
  return { view: VIEWS.includes(v) ? v : null, season: +q.get('s') || null, week: +q.get('w') || null, qb: q.get('id') };
}
async function applyUrl(u) {
  if (u.view) state.view = u.view;
  if (u.qb) state.qb = u.qb;
  if (u.season && u.season !== state.season && MANIFEST.seasons.some(x => x.season === u.season)) await setSeason(u.season, u.week, false);
  else { if (u.week && WEEKS.includes(u.week)) state.week = u.week; render(); }
}
window.addEventListener('popstate', () => { NAV_PUSH = false; applyUrl(parseUrl()); });
function go(view, qb) {
  state.view = VIEWS.includes(view) ? view : 'rankings'; if (qb) state.qb = qb;
  try { localStorage.setItem('qer.view', state.view); } catch (e) {}
  NAV_PUSH = true;
  render(); window.scrollTo({ top: 0 });
}
function goHome() {   // the logo: rankings for the current season and week
  const cur = MANIFEST.current_season;
  if (state.season !== cur) { state.view = 'rankings'; setSeason(cur).then(() => window.scrollTo({ top: 0 })); }   // one history entry
  else { state.week = S.default_week; go('rankings'); }
}
async function setSeason(season, week, push = true) {
  $('#loading').hidden = false;
  if (push) NAV_PUSH = true;
  try {
    useSeason(await loadSeason(season));
    state.season = season;
    state.week = week && WEEKS.includes(week) ? week : S.default_week;
    state.mweek = null;
    if (typeof state.sm === 'number') state.sm = 'season';
    render();
  } catch (e) {
    $('#view-' + state.view).innerHTML = `<div class="panel empty"><h3>Couldn't load ${season}</h3><p>${esc(e.message)}. Check that site/data was built with <code>python -m qer.export</code>.</p></div>`;
  } finally { $('#loading').hidden = true; }
}
document.querySelector('.brand').addEventListener('click', goHome);
document.querySelector('.brand').addEventListener('keydown', e => { if (e.key === 'Enter') goHome(); });
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(b.dataset.view); });
$('#wk-prev').addEventListener('click', () => { state.week = WEEKS[Math.max(0, WEEKS.indexOf(state.week) - 1)]; render(); });
$('#wk-next').addEventListener('click', () => { state.week = WEEKS[Math.min(WEEKS.length - 1, WEEKS.indexOf(state.week) + 1)]; render(); });
$('#season-select').addEventListener('change', e => setSeason(+e.target.value));
document.querySelector('main').addEventListener('click', e => {
  const sg = e.target.closest('[data-season-go]'); if (sg) { setSeason(+sg.dataset.seasonGo); return; }
  const cp = e.target.closest('[data-compare]'); if (cp) { state.cmp.a = cp.dataset.compare; state.cmp.opp = ''; go('compare'); return; }
  const qc = e.target.closest('[data-qb-career]'); if (qc) { const id = qc.dataset.qbCareer; const last = Math.max(...PL[id].seasons);
    state.view = 'qb'; state.qb = id; setSeason(last).then(() => window.scrollTo({ top: 0 })); return; }
  const mw = e.target.closest('[data-mweek]'); if (mw) { if (mw.dataset.mweek) { state.mweek = +mw.dataset.mweek; renderMatchups(); } return; }
  const rb = e.target.closest('[data-rby]'), rm = e.target.closest('[data-rmetric]'), rmin = e.target.closest('[data-rmin]'), rinj = e.target.closest('[data-rinj]'), rlast = e.target.closest('[data-rlast]');
  const up = e.target.closest('[data-unpin]'); if (up) { PINS.clear(); renderRankings(); return; }
  const pin = e.target.closest('tr[data-pin]');
  if (pin && !e.target.closest('[data-qb]')) {   // row click (not the name): toggle the highlight on both sides
    const id = pin.dataset.pin, on = !PINS.has(id); on ? PINS.add(id) : PINS.delete(id);
    document.querySelectorAll(`#view-rankings tr[data-pin="${id}"]`).forEach(tr => tr.classList.toggle('pin-row', on));
    const cl = document.querySelector('#view-rankings [data-unpin]');
    if (cl) cl.textContent = `Clear highlights (${PINS.size})`; else if (PINS.size) renderRankings();
    if (!PINS.size) renderRankings();
    return;
  }
  const ql = e.target.closest('[data-qlast]'); if (ql) { state.qbN = +ql.dataset.qlast; saveQbN(); renderQB(); return; }
  const sw = e.target.closest('[data-rswap]'); if (sw) { const a = state.rmetric; state.rmetric = state.rcmp; state.rcmp = a; if (state.rtie === state.rmetric) state.rtie = a; saveRank(); renderRankings(); return; }
  if (rb || rm || rmin || rinj || rlast) {
    if (rb && !rb.disabled) state.rby = rb.dataset.rby;
    if (rm) { state.rmetric = rm.dataset.rmetric; if (state.rmetric !== 'qer' && state.rby === 'power') state.rby = 'season'; }
    if (rmin) state.rf.minGames = rmin.dataset.rmin === 'auto' ? 'auto' : +rmin.dataset.rmin;
    if (rinj) state.rf.hideInjured = !state.rf.hideInjured;
    if (rlast) { state.rf.lastN = +rlast.dataset.rlast; state.rby = 'last3'; }   // picking a number ranks by it
    saveRank(); renderRankings(); return;
  }
  const cm = e.target.closest('[data-cmetric]'); if (cm) { state.cmp.metric = cm.dataset.cmetric; renderCompare(); return; }
  const mmb = e.target.closest('[data-mmetric]'); if (mmb) { state.mmetric = mmb.dataset.mmetric; renderMatchups(); return; }
  const xm = e.target.closest('[data-xm]'); if (xm) { state.xm = xm.dataset.xm; renderWeek(); return; }
  const ch = e.target.closest('[data-chart]'); if (ch) { state.chart = ch.dataset.chart; renderWeek(); return; }
  const dop = e.target.closest('[data-dopt]'); if (dop) { state[dop.dataset.dopt] = !state[dop.dataset.dopt]; renderWeek(); return; }
  const wb = e.target.closest('[data-wk]'); if (wb) { state.week = +wb.dataset.wk; render(); return; }
  const q = e.target.closest('[data-qb]'); if (q && state.view !== 'qb') go('qb', q.dataset.qb);
});
document.querySelector('main').addEventListener('change', e => {
  if (e.target.id === 'rlast-custom') { state.rf.lastN = Math.max(1, Math.min(40, +e.target.value || 3)); state.rby = 'last3'; saveRank(); renderRankings(); return; }
  if (e.target.id === 'qlast-custom') { state.qbN = Math.max(1, Math.min(22, +e.target.value || 3)); saveQbN(); renderQB(); return; }
  if (e.target.id === 'rtie') { state.rtie = e.target.value; saveRank(); renderRankings(); return; }
  if (e.target.id === 'rcmp') { state.rcmp = e.target.value; saveRank(); renderRankings(); return; }
  if (e.target.id === 'rmin-custom') { state.rf.minGames = Math.max(0, Math.min(22, +e.target.value || 0)); saveRank(); renderRankings(); return; }
  if (e.target.matches('[data-sw]')) { const v = e.target.value; state.sm = /^\d+$/.test(v) ? +v : v; renderWeek(); }
});
document.querySelector('main').addEventListener('keydown', e => { if (e.key === 'Enter') { const q = e.target.closest('[data-qb]'); if (q) go('qb', q.dataset.qb); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });
const openFromStrip = e => { const g = e.target.closest('[data-live-game]'); if (g) openLiveGame(g.dataset.liveGame, g.dataset.away, g.dataset.home); };
$('#scores').addEventListener('click', openFromStrip);
$('#strip-title').addEventListener('click', e => { const b = e.target.closest('[data-strip]'); if (b && b.dataset.strip !== '') { STRIP_WK = +b.dataset.strip; renderStrip(); } });
$('#scores').addEventListener('keydown', e => { if (e.key === 'Enter') openFromStrip(e); });
$('#live-modal').addEventListener('click', e => { if (e.target.id === 'live-modal' || e.target.closest('#live-close')) closeLiveGame(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#live-modal').hidden) closeLiveGame(); });

// ---------- start
(async function boot() {
  try {
    [MANIFEST, PL] = await Promise.all([getJSON('data/manifest.json'), getJSON('data/players.json')]);
    LIVE_MODEL = await getJSON('data/live_model.json').catch(() => null);
    TEAM = Object.fromEntries((await getJSON('data/teams.json')).map(t => [t.team_abbr, t]));
    TEAM.LA ||= TEAM.LAR; TEAM.LAR ||= TEAM.LA;
  } catch (e) {
    $('main').innerHTML = `<div class="panel empty"><h3>No data yet</h3><p>${esc(e.message)}. Build it with <code>python -m qer.pipeline run</code> then <code>python -m qer.export</code>, and serve the site folder (for example <code>python -m http.server -d site</code>).</p></div>`;
    return;
  }
  const seasons = MANIFEST.seasons.map(s => s.season).sort((a, b) => b - a);
  $('#season-select').innerHTML = seasons.map(s => `<option value="${s}">${s}</option>`).join('');
  $('#foot').innerHTML = `Data: nflverse play-by-play, schedules, injury reports and ESPN QBR · QER v${esc(MANIFEST.qer_version)} · updated ${esc(MANIFEST.generated.replace('T', ' '))} UTC · Player photos from NFL.com and ESPN.`;
  const u = parseUrl();
  if (u.view) state.view = u.view;
  if (u.qb) state.qb = u.qb;
  CURRENT = await loadSeason(MANIFEST.current_season);
  const startSeason = u.season && MANIFEST.seasons.some(x => x.season === u.season) ? u.season : MANIFEST.current_season;
  await setSeason(startSeason, u.week, false);
  pollLive();
})();
})();
