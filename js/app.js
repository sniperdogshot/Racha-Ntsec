'use strict';

/* =========================================================
   Racha NTSEC FC — app em JS puro. Dados no navegador (localStorage)
   e, se js/config.js estiver preenchido, no Supabase (js/cloud.js)
   ========================================================= */

/* Cada racha (grupo) tem seus próprios dados no navegador.
   O NTSEC FC continua usando a chave antiga, então nada do que já existe se perde. */
const GROUPS_KEY = 'racha-groups';
const groupKey = id => id === 'ntsec' ? 'racha-ntsec-v1' : `racha-g-${id}`;
function loadGroups() {
  try {
    const g = JSON.parse(localStorage.getItem(GROUPS_KEY));
    if (Array.isArray(g) && g.length) return g;
  } catch { /* lista vazia ou corrompida: recria abaixo */ }
  const g = [{ id: 'ntsec', name: 'NTSEC FC', badge: 'NTSEC FC', seed: true, createdAt: Date.now() }];
  localStorage.setItem(GROUPS_KEY, JSON.stringify(g));
  return g;
}
const saveGroupsLocal = () => localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
const saveGroups = () => { saveGroupsLocal(); cloudSaveGroups(); };
let groups = loadGroups();
let group = null;   // racha aberto (null = página inicial)

const POSITIONS = ['Goleiro', 'Zagueiro', 'Meia', 'Atacante'];
const POS_SHORT = { Goleiro: 'GOL', Zagueiro: 'ZAG', Meia: 'MEI', Atacante: 'ATA' };
const POS_LINE = { Goleiro: 'gol', Zagueiro: 'def', Meia: 'mei', Atacante: 'ata' };
// posições que deixaram de existir: Lateral vira Zagueiro, Volante vira Meia
const POS_RENAME = { Lateral: 'Zagueiro', Volante: 'Meia' };
function fixPositions(p) {
  if (!p) return false;
  const a = POS_RENAME[p.position] || p.position || '', b = POS_RENAME[p.position2] || p.position2 || '';
  const b2 = b === a ? '' : b;
  if (a === (p.position || '') && b2 === (p.position2 || '')) return false;
  p.position = a; p.position2 = b2;
  return true;
}

const ATTRS = [
  { k: 'forca', l: 'Força' },
  { k: 'velocidade', l: 'Velocidade' },
  { k: 'habilidade', l: 'Habilidade' },
  { k: 'defesa', l: 'Defesa' },
  { k: 'passe', l: 'Passe' },
  { k: 'finalizacao', l: 'Finalização' },
  { k: 'resistencia', l: 'Resistência' },
  { k: 'garra', l: 'Garra' },
];

const TEAM_COLORS = [
  { name: 'Azul', hex: '#3b82f6', emoji: '🔵' },
  { name: 'Vermelho', hex: '#ef4444', emoji: '🔴' },
  { name: 'Verde', hex: '#22c55e', emoji: '🟢' },
  { name: 'Amarelo', hex: '#eab308', emoji: '🟡' },
  { name: 'Roxo', hex: '#a855f7', emoji: '🟣' },
  { name: 'Laranja', hex: '#f97316', emoji: '🟠' },
];

const DEFAULT_NOTA = 5; // usado no sorteio para quem ainda não tem nota

/* ---------------- utilidades ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const uid = () => Math.random().toString(36).slice(2, 10);
const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
const fmt = (n, d = 1) => (n == null || isNaN(n)) ? '—' : Number(n).toFixed(d);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = iso => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtMonth = ym => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1]}/${y}`; };
const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ---------------- estado ---------------- */

function defaultState() {
  return {
    version: 1,
    players: [],            // {id, name, position, position2, photo, active}
    votes: {},              // votes[voterKey][playerId] = {nota, attrs:{k:v}, at}
    matches: [],            // rachas salvos: {id, date, title, teams:[[id]]|null, stats:{playerId:{g,a,played}}, createdAt}
    presence: [],           // ids marcados para o sorteio
    lastDraw: null,         // {teams:[[id]], out, gk, espera, at}
    game: null,             // lista importada do WhatsApp: {title, date, time, local, valor, pix, players, goleiros, espera, paid}
    ui: { tab: 'jogadores', voter: '', profile: '', matchId: '', period: 'all', nTeams: 2, perTeam: 0, balPos: true, balAttr: true },
  };
}

function applySeed(s, seed) {
  const byName = {};
  for (const p of seed.players || []) {
    const player = { id: uid(), name: p.name, position: '', position2: '', photo: p.photo || '', active: true };
    s.players.push(player);
    byName[normName(p.name)] = player.id;
  }
  for (const v of seed.votes || []) {
    const bucket = s.votes[v.voter] = {};
    for (const [name, nota] of Object.entries(v.notas)) {
      const pid = byName[normName(name)];
      if (pid) bucket[pid] = { nota, attrs: {}, at: 0 };
    }
  }
}

function load() {
  try {
    const raw = localStorage.getItem(groupKey(group.id));
    if (raw) {
      const s = JSON.parse(raw);
      const d = defaultState();
      return migrate({ ...d, ...s, ui: { ...d.ui, ...(s.ui || {}) } });
    }
  } catch (e) { console.error(e); }
  const s = defaultState();
  // só o NTSEC FC começa com os jogadores e votos do formulário; rachas novos começam vazios
  if (group.seed && window.SEED) applySeed(s, window.SEED);
  return s;
}

// versões antigas guardavam a súmula por data (stats[date]); vira um racha salvo por data
function migrate(s) {
  if (!Array.isArray(s.matches)) s.matches = [];
  if (s.stats && typeof s.stats === 'object') {
    for (const [date, rows] of Object.entries(s.stats)) {
      if (Object.keys(rows).length) s.matches.push({ id: uid(), date, title: `Racha ${fmtDate(date).slice(0, 5)}`, teams: null, stats: rows, createdAt: Date.now() });
    }
    delete s.stats;
  }
  if (s.ui && s.ui.tab === 'partidas') s.ui.tab = 'rachas';
  for (const p of s.players || []) fixPositions(p);
  return s;
}

let state = null;

function saveLocal() {
  if (!group || !state) return;
  try { localStorage.setItem(groupKey(group.id), JSON.stringify(state)); }
  catch (e) { if (!cloud.on) alert('Não foi possível salvar (armazenamento cheio?). Exporte um backup.'); }
}
function save() { saveLocal(); cloudSave(); }

const player = id => state.players.find(p => p.id === id);
const match = id => state.matches.find(m => m.id === id);
const sortedMatches = () => [...state.matches].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
const playedIn = r => !!(r && (r.played || r.g || r.a));
const matchLabel = m => `${m.title} · ${fmtDate(m.date)}`;
const activePlayers = () => state.players.filter(p => p.active !== false);
const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');

/* ---------------- cálculos ---------------- */

function computeRatings() {
  const acc = {};
  for (const p of state.players) acc[p.id] = { notas: [], attrs: Object.fromEntries(ATTRS.map(a => [a.k, []])) };
  // As notas são definidas na mão (Jogadores → ✏️). Votos de versões antigas ficam guardados, mas não contam.
  const out = {};
  for (const [pid, r] of Object.entries(acc)) {
    const attrs = {}, attrsVotes = {}, attrSrc = {};
    const manual = player(pid)?.attrsManual || {};
    let attrVotes = 0;
    for (const a of ATTRS) {
      attrsVotes[a.k] = r.attrs[a.k].length ? avg(r.attrs[a.k]) : null;
      attrVotes = Math.max(attrVotes, r.attrs[a.k].length);
      // valor ajustado na mão (em Jogadores → ✏️) tem prioridade sobre a média dos votos
      if (manual[a.k] != null) { attrs[a.k] = manual[a.k]; attrSrc[a.k] = 'manual'; }
      else { attrs[a.k] = attrsVotes[a.k]; attrSrc[a.k] = attrs[a.k] != null ? 'votos' : null; }
    }
    const notaVotes = r.notas.length ? avg(r.notas) : null;
    const notaManual = player(pid)?.notaManual;
    out[pid] = {
      nota: notaManual ?? notaVotes, notaVotes, notaSrc: notaManual != null ? 'manual' : notaVotes != null ? 'votos' : null,
      n: r.notas.length, attrs, attrsVotes, attrSrc, attrVotes,
    };
  }
  return out;
}

function notaClass(n) {
  if (n == null) return '';
  if (n >= 8) return 't4';
  if (n >= 6) return 't3';
  if (n >= 4) return 't2';
  return 't1';
}

function computeTotals(period = 'all') {
  const tot = {};
  for (const m of state.matches) {
    if (period.startsWith('m:') ? m.id !== period.slice(2) : (period !== 'all' && !m.date.startsWith(period))) continue;
    for (const [pid, s] of Object.entries(m.stats)) {
      const t = tot[pid] || (tot[pid] = { g: 0, a: 0, j: 0 });
      t.g += s.g || 0;
      t.a += s.a || 0;
      if (s.played || s.g || s.a) t.j += 1;
    }
  }
  return tot;
}

/* ---------------- componentes ---------------- */

function avatar(p, cls = '') {
  const initials = p.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  if (p.photo) return `<div class="avatar ${cls}" style="background-image:url('${esc(p.photo)}')"></div>`;
  return `<div class="avatar ${cls}">${esc(initials)}</div>`;
}

function posTags(p) {
  const tags = [p.position, p.position2].filter(Boolean)
    .map(pos => `<span class="pos ${POS_LINE[pos]}">${POS_SHORT[pos]}</span>`).join('');
  return tags || '<span class="pos none">S/ POS</span>';
}

function notaBadge(n) {
  return `<span class="nota ${notaClass(n)}">${fmt(n)}</span>`;
}

/* ---------------- views ---------------- */

const views = {};

views.jogadores = () => {
  const R = computeRatings();
  const list = [...state.players].sort((a, b) => (R[b.id].nota ?? -1) - (R[a.id].nota ?? -1) || byName(a, b));
  const semPos = state.players.filter(p => !p.position).length;
  return `
  <div class="card">
    <div class="row wrap">
      <h2 style="margin:0">Jogadores <span class="muted">(${state.players.length})</span></h2>
      <div class="spacer"></div>
      <button class="btn primary" data-action="new-player">+ Novo jogador</button>
    </div>
    ${semPos ? `<p class="muted small">${semPos} jogador(es) sem posição — toque em ✏️ para definir. A posição ajuda o sorteio a equilibrar os times.</p>` : ''}
  </div>
  <input type="search" class="search" placeholder="Buscar jogador..." data-filter=".plist .prow">
  <div class="plist">
    ${list.map((p, i) => `
      <div class="prow clickable ${p.active === false ? 'off' : ''}" data-name="${esc(normName(p.name))}" data-action="open-profile" data-id="${p.id}">
        <span class="muted small" style="width:22px;text-align:right">${R[p.id].nota != null ? i + 1 : ''}</span>
        ${avatar(p)}
        <div class="info">
          <div class="name">${esc(p.name)}</div>
          <div>${posTags(p)}${R[p.id].nota == null ? ' <span class="muted small">sem nota</span>' : ''}</div>
        </div>
        ${notaBadge(R[p.id].nota)}
        <button class="btn icon" data-action="edit-player" data-id="${p.id}" title="Editar">✏️</button>
      </div>`).join('') || '<div class="empty">Nenhum jogador ainda.</div>'}
  </div>

  <div class="card" style="margin-top:18px">
    <h3>Exportar e cópia de segurança</h3>
    <p class="muted small">${cloud.on
      ? 'Tudo fica salvo na nuvem: quem abrir o link vê e edita as mesmas notas, jogadores e rachas.'
      : 'Tudo fica salvo neste navegador. Faça uma cópia de segurança para guardar ou levar para outro aparelho.'}
      Para mandar a lista para alguém, use <b>Exportar</b>: sai em PDF, planilha ou texto para o WhatsApp.</p>
    ${localStorage.getItem(bkpKey(group.id)) ? `
    <div class="notice">
      <b>Este aparelho tinha dados diferentes dos da nuvem.</b> Eles foram guardados aqui.
      Se as notas certas eram as deste aparelho, use <b>Recuperar</b>: elas substituem as da nuvem para todo mundo.
      <div class="row wrap" style="margin-top:8px">
        <button class="btn sm primary" data-action="restore-local">Recuperar dados deste aparelho</button>
        <button class="btn sm" data-action="discard-local">Descartar</button>
      </div>
    </div>` : ''}
    <div class="row wrap">
      <button class="btn primary" data-action="export-menu">📤 Exportar / compartilhar</button>
      <button class="btn" data-action="import-json">📥 Restaurar cópia de segurança</button>
    </div>
    <div class="row wrap" style="margin-top:10px">
      <button class="btn sm danger" data-action="reset-notes">Zerar notas</button>
      <button class="btn sm danger" data-action="reset">Apagar tudo</button>
    </div>
  </div>`;
};

views.sorteio = () => {
  const R = computeRatings();
  const list = activePlayers().sort(byName);
  const sel = new Set(state.presence);
  const n = state.ui.nTeams, k = state.ui.perTeam || 0;
  const order = drawPool();
  const gkSet = new Set(gameGoalies());
  const game = state.game;
  const paid = new Set(game?.paid || []);
  const gks = new Set(game?.goleiros || []);
  return `
  <div class="card">
    <div class="row wrap">
      <h2 style="margin:0">Sorteio de times</h2><div class="spacer"></div>
      <button class="btn primary" data-action="import-list">📋 Colar lista do WhatsApp</button>
    </div>
  </div>
  ${game ? gameCard(game) : ''}
  <div class="card">
    <div class="row wrap">
      <label class="field" style="margin:0"><span>Nº de times</span>
        <select data-change="nTeams">
          <option value="0" ${!n ? 'selected' : ''}>Automático</option>
          ${[2, 3, 4, 5, 6, 7, 8].map(x => `<option value="${x}" ${x === n ? 'selected' : ''}>${x} times</option>`).join('')}
        </select>
      </label>
      <label class="field" style="margin:0"><span>Jogadores por time</span>
        <select data-change="perTeam">
          <option value="0" ${!k ? 'selected' : ''}>Automático</option>
          ${[3, 4, 5, 6, 7, 8, 9, 10, 11].map(x => `<option value="${x}" ${x === k ? 'selected' : ''}>${x} por time</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="row wrap" style="margin-top:10px">
      <label class="check"><input type="checkbox" data-change="balPos" ${state.ui.balPos ? 'checked' : ''}> Equilibrar posições</label>
      <label class="check"><input type="checkbox" data-change="balAttr" ${state.ui.balAttr ? 'checked' : ''}> Equilibrar habilidades</label>
    </div>
    <p class="muted small"><b id="presence-count">${drawPool().length}</b> de linha${gameGoalies().length ? ` + ${gameGoalies().length} goleiro(s) fixo(s)` : ''} · <span id="per-team">${perTeamTxt(drawPool().length)}</span></p>
    <button class="btn primary big" data-action="draw">⚽ Sortear times</button>
  </div>

  <div id="draw-result">${renderDraw()}</div>

  <div class="card">
    <div class="row"><h3 style="margin:0">Quem vai jogar?</h3><div class="spacer"></div>
      <button class="btn sm" data-action="presence-all">Todos</button>
      <button class="btn sm" data-action="presence-none">Nenhum</button>
    </div>
    <p class="muted small" style="margin:6px 0 0">Toque no jogador para marcar. O número é a ordem de chegada.</p>
    <input type="search" class="search" style="margin-top:10px" placeholder="Buscar jogador..." data-filter=".presence-list .prow">
    <div class="plist presence-list">
      ${list.map(p => `
        <label class="prow clickable" data-name="${esc(normName(p.name))}">
          <input type="checkbox" data-change="presence" data-id="${p.id}" ${sel.has(p.id) ? 'checked' : ''}>
          <span class="arrival muted small" data-arrival="${p.id}">${gkSet.has(p.id) ? '🧤' : sel.has(p.id) ? order.indexOf(p.id) + 1 + 'º' : ''}</span>
          ${avatar(p)}
          <div class="info"><div class="name">${esc(p.name)}${paid.has(p.id) ? ' <span title="Pagou">✅</span>' : ''}</div><div>${gks.has(p.id) ? '<span class="pos gol">GOL</span>' : posTags(p)}</div></div>
          ${notaBadge(R[p.id].nota)}
        </label>`).join('')}
    </div>
  </div>
  <div class="draw-bar">
    <span><b id="bar-count">${drawPool().length}</b> de linha<br><span class="muted small" id="bar-per-team">${perTeamTxt(drawPool().length)}</span></span>
    <button class="btn primary" data-action="draw">⚽ Sortear</button>
  </div>`;
};

/**
 * Calcula o formato do sorteio a partir de nº de times e jogadores por time.
 *  - só nº de times: divide todos os confirmados
 *  - só jogadores por time: times completos + 1 time incompleto com quem sobrar
 *  - os dois: monta os times completos; quem passar do limite fica de fora (ordem de chegada)
 */
function drawPlan(count) {
  let n = state.ui.nTeams || 0;
  const k = state.ui.perTeam || 0;
  if (!n && !k) n = 2;
  if (!count) return null;
  if (n && !k) {
    n = Math.min(n, count);
    return { sizes: Array.from({ length: n }, (_, i) => Math.floor(count / n) + (i < count % n ? 1 : 0)), out: 0 };
  }
  if (!n) {
    const sizes = Array(Math.floor(count / k)).fill(k);
    if (count % k) sizes.push(count % k);
    return { sizes, out: 0 };
  }
  if (count >= n * k) return { sizes: Array(n).fill(k), out: count - n * k };
  // não tem gente para completar todos: divide igualmente entre os times
  n = Math.min(n, count);
  return { sizes: Array.from({ length: n }, (_, i) => Math.floor(count / n) + (i < count % n ? 1 : 0)), out: 0, short: true };
}

function perTeamTxt(count) {
  const plan = drawPlan(count);
  if (!plan) return 'marque quem vai jogar abaixo';
  const sizes = plan.sizes;
  const groups = {};
  sizes.forEach(s => groups[s] = (groups[s] || 0) + 1);
  let txt = Object.entries(groups).sort((a, b) => b[0] - a[0]).map(([s, q]) => `${q} time${q > 1 ? 's' : ''} de ${s}`).join(' + ');
  if (plan.out) txt += ` · ${plan.out} fica${plan.out > 1 ? 'm' : ''} de fora (últimos a chegar)`;
  if (plan.short) txt += ' · faltam jogadores para completar os times';
  return txt;
}

/* ---------------- lista do WhatsApp ---------------- */

const MONTHS_FULL = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const fmtGameDate = g => {
  if (!g.date) return '';
  const [y, m, d] = g.date.split('-').map(Number);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}${g.time ? ' às ' + g.time : ''}`;
};

/**
 * Lê a lista no formato do grupo:
 *   Título / data por extenso "14 de dezembro de 2026 às 19:00" / local / *Valor: ...* / *Pix ...: ...*
 *   "Lista:"  "1 Nome ✅" ...   (✅ = pagou)
 *   "Goleiros:"  "1- Nome"
 *   "Lista de Espera:"  "1 - Nome"
 */
function parseWhatsList(text) {
  const out = { title: '', date: '', time: '', local: '', valor: '', pix: '', players: [], goleiros: [], espera: [] };
  let section = 'head';
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const raw = line.replace(/\*/g, '').trim();
    if (!raw) continue;
    const n = normName(raw).replace(/[:\s]+$/, '');
    if (/^(lista de )?espera$/.test(n)) { section = 'espera'; continue; }
    if (/^goleiros?$/.test(n)) { section = 'goleiros'; continue; }
    if (/^(lista|lista de jogadores|confirmados|jogadores)$/.test(n)) { section = 'players'; continue; }

    if (section === 'head') {
      const dm = n.match(/(\d{1,2}) de ([a-z]+)(?: de (\d{4}))?/);
      const dn = n.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
      if ((dm && MONTHS_FULL.includes(dm[2])) || dn) {
        const now = new Date();
        let d, m, y;
        if (dm && MONTHS_FULL.includes(dm[2])) { d = +dm[1]; m = MONTHS_FULL.indexOf(dm[2]) + 1; y = dm[3] ? +dm[3] : now.getFullYear(); }
        else { d = +dn[1]; m = +dn[2]; y = dn[3] ? (+dn[3] < 100 ? 2000 + +dn[3] : +dn[3]) : now.getFullYear(); }
        out.date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const tm = n.match(/(\d{1,2})\s*(?::|h)\s*(\d{2})?/g);
        const t = tm && tm.map(x => x.match(/(\d{1,2})\s*(?::|h)\s*(\d{2})?/)).find(x => x && +x[1] < 24 && (x[2] || /h/.test(x[0])));
        if (t) out.time = `${t[1].padStart(2, '0')}:${t[2] || '00'}`;
        continue;
      }
      if (/^valor/.test(n)) { out.valor = raw.replace(/^[^:]*:\s*/, ''); continue; }
      if (/^pix/.test(n)) { out.pix = raw.replace(/^pix\s*/i, '').trim(); continue; }
      if (!out.title) out.title = raw;
      else if (!out.local) out.local = raw;
      continue;
    }
    const m = raw.match(/^(\d+)\s*[-.)º°:]?\s*(.*)$/);
    let name = m ? m[2] : raw.replace(/^[-•]\s*/, '');
    const paid = /[✅✔☑✓]/u.test(name);
    name = name.replace(/[✅✔☑✓\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
    if (name) out[section].push({ name, paid });
  }
  out.goleiros = out.goleiros.slice(0, 2);
  return out;
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Acha o jogador cadastrado para um nome da lista. how: exato | nome | parecido | novo */
function matchListName(name, used, fuzzy = true) {
  const n = normName(name);
  const pool = state.players.filter(p => !used.has(p.id));
  const exact = pool.find(p => normName(p.name) === n || (p.aliases || []).includes(n));
  if (exact) return { id: exact.id, how: 'exato' };
  const toks = n.replace(/[()]/g, '').split(' ');
  const byTokens = pool.filter(p => {
    const pt = normName(p.name).replace(/[()]/g, '').split(' ');
    return pt[0] === toks[0] && toks.every(t => pt.includes(t));
  });
  if (byTokens.length === 1) return { id: byTokens[0].id, how: 'nome' };
  if (byTokens.length > 1) return { id: byTokens[0].id, how: 'parecido' };
  if (fuzzy && toks[0].length >= 4) {
    const close = pool.filter(p => levenshtein(normName(p.name).split(' ')[0], toks[0]) <= 1 && toks.length === 1);
    if (close.length) return { id: close[0].id, how: 'parecido' };
  }
  return { id: '', how: 'novo' };
}

let importDraft = null;

function openImportModal() {
  $('#modal').innerHTML = `
  <div class="box">
    <h2>Colar lista do WhatsApp</h2>
    <p class="muted small">Cole a mensagem do grupo do jeito que ela vem: título, data, local, valor, Pix, “Lista:”, “Goleiros:” e “Lista de Espera:”. O ✅ marca quem já pagou.</p>
    <textarea id="imp-text" rows="14" placeholder="Racha NTsec&#10;segunda-feira, 14 de dezembro de 2026 às 19:00&#10;No Alvo Society&#10;...&#10;Lista:&#10;1 Lucas ✅&#10;2 Gustavo&#10;&#10;Goleiros:&#10;1- Pedao&#10;&#10;Lista de Espera:&#10;1 - Wil"></textarea>
    <div class="row modal-foot" style="margin-top:12px">
      <div class="spacer"></div>
      <button class="btn" data-action="close-modal">Cancelar</button>
      <button class="btn primary" data-action="import-parse">Ler lista</button>
    </div>
  </div>`;
  $('#modal').classList.remove('hidden');
  setTimeout(() => $('#imp-text')?.focus(), 50);
}

function renderImportPreview() {
  const g = importDraft;
  const opts = sel => `<option value="__new" ${!sel ? 'selected' : ''}>➕ Cadastrar como novo</option>` +
    [...state.players].sort(byName).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const tag = { exato: '<span class="imp-tag ok">✓</span>', nome: '<span class="imp-tag ok">✓</span>', parecido: '<span class="imp-tag warn" title="Confira">≈</span>', novo: '<span class="imp-tag new">novo</span>' };
  const section = (key, title) => g[key].length ? `
    <h3 style="margin:14px 0 6px">${title} <span class="muted">(${g[key].length})</span></h3>
    ${g[key].map((it, i) => `
      <div class="imp-row">
        <span class="muted small" style="width:22px;text-align:right">${i + 1}</span>
        <span class="imp-name">${esc(it.name)}${it.paid ? ' ✅' : ''}</span>
        ${tag[it.how]}
        <select data-imp="${key}:${i}">${opts(it.id)}</select>
      </div>`).join('')}` : '';
  const news = ['players', 'goleiros', 'espera'].reduce((s, k) => s + g[k].filter(x => !x.id).length, 0);
  $('#modal').innerHTML = `
  <div class="box">
    <h2>Conferir lista</h2>
    <div class="game-info">
      <b>${esc(g.title || 'Racha')}</b>
      <span>${fmtGameDate(g) || 'sem data'}${g.local ? ' · ' + esc(g.local) : ''}</span>
      ${g.valor || g.pix ? `<span class="muted small">${g.valor ? 'Valor: ' + esc(g.valor) : ''}${g.valor && g.pix ? ' · ' : ''}${g.pix ? 'Pix ' + esc(g.pix) : ''}</span>` : ''}
    </div>
    <p class="muted small">✓ encontrado · ≈ parecido, confira · novo = será cadastrado. Troque no seletor se o app ligou o nome à pessoa errada. Da próxima vez ele lembra.</p>
    ${section('players', 'Lista')}
    ${section('goleiros', 'Goleiros')}
    ${section('espera', 'Lista de espera')}
    <div class="row modal-foot" style="margin-top:16px">
      <span class="muted small">${news ? `${news} novo(s) jogador(es)` : ''}</span>
      <div class="spacer"></div>
      <button class="btn" data-action="import-list">Voltar</button>
      <button class="btn primary" data-action="import-confirm">Confirmar presença</button>
    </div>
  </div>`;
}

function confirmImport() {
  const g = importDraft;
  const ids = { players: [], goleiros: [], espera: [] }, paid = [];
  for (const key of ['players', 'goleiros', 'espera']) {
    g[key].forEach((it, i) => {
      const val = $(`[data-imp="${key}:${i}"]`).value;
      let p;
      if (val === '__new') {
        const name = it.name.replace(/\b\p{Ll}/gu, c => c.toUpperCase());
        p = state.players.find(x => normName(x.name) === normName(name));
        if (!p) { p = { id: uid(), name, position: key === 'goleiros' ? 'Goleiro' : '', position2: '', photo: '', active: true }; state.players.push(p); }
      } else {
        p = player(val);
        // lembra o apelido da lista para as próximas vezes
        const alias = normName(it.name);
        if (normName(p.name) !== alias) p.aliases = [...new Set([...(p.aliases || []), alias])];
      }
      p.active = true;
      if (!ids[key].includes(p.id)) ids[key].push(p.id);
      if (it.paid) paid.push(p.id);
    });
  }
  // goleiro não entra duas vezes como jogador de linha
  ids.players = ids.players.filter(id => !ids.goleiros.includes(id));
  ids.espera = ids.espera.filter(id => !ids.goleiros.includes(id) && !ids.players.includes(id));
  state.game = {
    title: g.title, date: g.date, time: g.time, local: g.local, valor: g.valor, pix: g.pix,
    players: ids.players, goleiros: ids.goleiros, espera: ids.espera, paid, at: Date.now(),
  };
  // presença = só jogadores de linha, na ordem da lista (goleiros ficam fixos, fora do sorteio)
  state.presence = [...ids.players];
  state.lastDraw = null;
  save(); closeModal(); render();
  toast(`${ids.players.length} de linha · ${ids.goleiros.length} goleiro(s)${ids.espera.length ? ` · ${ids.espera.length} na espera` : ''}`);
}

function gameCard(g) {
  const nPaid = (g.paid || []).filter(id => player(id)).length;
  const total = (g.players || []).length + (g.goleiros || []).length;
  const espera = (g.espera || []).map(player).filter(Boolean);
  return `
  <div class="card game-card">
    <div class="row">
      <div style="flex:1;min-width:0">
        <div class="game-title">${esc(g.title || 'Racha')}</div>
        <div class="muted small">📅 ${fmtGameDate(g) || 'sem data'}${g.local ? ` · 📍 ${esc(g.local)}` : ''}</div>
        ${g.valor || g.pix ? `<div class="muted small">💰 ${g.valor ? esc(g.valor) : ''}${g.valor && g.pix ? ' · ' : ''}${g.pix ? 'Pix ' + esc(g.pix) : ''}</div>` : ''}
      </div>
      <button class="btn sm" data-action="clear-game" title="Limpar lista">✕</button>
    </div>
    <div class="game-nums">
      <div><b>${(g.players || []).length}</b><span>na lista</span></div>
      <div><b>${(g.goleiros || []).length}</b><span>goleiro(s)</span></div>
      <div><b>${nPaid}/${total}</b><span>pagaram</span></div>
      <div><b>${espera.length}</b><span>na espera</span></div>
    </div>
    ${espera.length ? `<div class="chips" style="margin-top:8px">${espera.map((p, i) => `<span class="chip">${i + 1}. ${esc(p.name)}</span>`).join('')}</div>` : ''}
  </div>`;
}

/**
 * Goleiros são fixos (no máximo 2) e NUNCA entram no sorteio: só os jogadores de linha são divididos.
 * Com lista importada, são os de "Goleiros:"; sem lista, quem está na presença com posição principal Goleiro.
 */
function gameGoalies() {
  if (state.game) return (state.game.goleiros || []).filter(id => player(id)).slice(0, 2);
  return state.presence.filter(id => player(id)?.position === 'Goleiro').slice(0, 2);
}
function drawPool() {
  const gk = new Set(gameGoalies());
  return state.presence.filter(id => player(id) && player(id).active !== false && !gk.has(id));
}

/** posição usada no jogo: quem veio em "Goleiros:" é goleiro naquele racha */
const gamePos = (p, gk) => gk && gk.includes(p.id) ? 'Goleiro' : p.position;
const posTagsGame = (p, gk) => gk && gk.includes(p.id) ? '<span class="pos gol">GOL</span>' : posTags(p);

function renderDraw() {
  const d = state.lastDraw;
  if (!d) return '';
  const R = computeRatings();
  const teams = d.teams.map(ids => ids.map(player).filter(Boolean));
  const means = teams.map(t => avg(t.map(p => R[p.id].nota ?? DEFAULT_NOTA)));
  const diff = Math.max(...means) - Math.min(...means);
  const maxSize = Math.max(...teams.map(t => t.length));
  const out = (d.out || []).map(player).filter(Boolean);
  const attrOf = (p, k) => R[p.id].attrs[k] ?? R[p.id].nota ?? DEFAULT_NOTA;
  const gk = d.gk || [];
  const espera = (d.espera || []).map(player).filter(Boolean);
  const goleiros = (d.goleiros || []).map(player).filter(Boolean);
  return `
  ${goleiros.length ? `
  <div class="card row wrap">
    <h3 style="margin:0">🧤 Goleiros fixos</h3>
    <div class="chips">${goleiros.map(p => `<span class="chip">${esc(p.name)}</span>`).join('')}</div>
    <span class="muted small">não entram no sorteio</span>
  </div>` : ''}
  <div class="teams">
    ${teams.map((t, i) => {
      const c = TEAM_COLORS[i % TEAM_COLORS.length];
      const sorted = [...t].sort((a, b) => POSITIONS.indexOf(gamePos(a, gk)) - POSITIONS.indexOf(gamePos(b, gk)));
      const total = t.reduce((s, p) => s + (R[p.id].nota ?? DEFAULT_NOTA), 0);
      const lines = { gol: 0, def: 0, mei: 0, ata: 0 };
      t.forEach(p => { const pos = gamePos(p, gk); if (pos) lines[POS_LINE[pos]]++; });
      return `
      <div class="card team" style="border-top-color:${c.hex}">
        <h3><span style="color:${c.hex}">Time ${c.name}</span><span class="muted small">${t.length} jog.${d.perTeam && t.length < d.perTeam ? ' · incompleto' : ''}</span></h3>
        <ul>${sorted.map(p => `<li>${avatar(p)}<span style="flex:1">${esc(p.name)}<br>${posTagsGame(p, gk)}</span>${notaBadge(R[p.id].nota)}</li>`).join('')}</ul>
        <div class="foot">
          <div>Média <b>${fmt(means[i], 2)}</b> · Soma ${fmt(total, 1)}</div>
          <div class="team-lines">
            ${lines.gol ? `<span class="pos gol">GOL ${lines.gol}</span>` : ''}
            <span class="pos def">DEF ${lines.def}</span><span class="pos mei">MEI ${lines.mei}</span><span class="pos ata">ATA ${lines.ata}</span>
          </div>
          <div class="team-attrs">${ATTRS.map(a => `<span title="${a.l}">${a.l.slice(0, 3).toUpperCase()} <b>${fmt(avg(t.map(p => attrOf(p, a.k))))}</b></span>`).join('')}</div>
        </div>
      </div>`;
    }).join('')}
  </div>
  ${out.length ? `
  <div class="card">
    <h3>⏳ De fora / próximos (${out.length})</h3>
    <div class="chips">${out.map(p => `<span class="chip">${esc(p.name)}</span>`).join('')}</div>
    <p class="muted small" style="margin-bottom:0">Entraram por último na lista de presença.</p>
  </div>` : ''}
  ${espera.length ? `
  <div class="card">
    <h3>📝 Lista de espera (${espera.length})</h3>
    <div class="chips">${espera.map((p, i) => `<span class="chip">${i + 1}. ${esc(p.name)}</span>`).join('')}</div>
  </div>` : ''}
  <div class="card row wrap">
    <span>Diferença entre médias: <b>${fmt(diff, 2)}</b></span>
    <div class="spacer"></div>
    <button class="btn" data-action="draw">🔄 Outra opção</button>
    <button class="btn" data-action="copy-teams">📋 Copiar p/ WhatsApp</button>
    <button class="btn" data-action="draw-to-match">📝 Criar racha com esses times</button>
  </div>`;
}

views.rachas = () => {
  const m = match(state.ui.matchId);
  return m ? matchEditor(m) : matchList();
};

function matchTotals(m) {
  const vals = Object.values(m.stats);
  return {
    played: vals.filter(playedIn).length,
    g: vals.reduce((s, r) => s + (r.g || 0), 0),
    a: vals.reduce((s, r) => s + (r.a || 0), 0),
  };
}

function matchList() {
  const list = sortedMatches();
  return `
  <div class="card">
    <div class="row wrap">
      <h2 style="margin:0">Rachas <span class="muted">(${list.length})</span></h2>
      <div class="spacer"></div>
      <button class="btn primary" data-action="new-match">+ Novo racha</button>
    </div>
    <p class="muted small" style="margin-bottom:0">Cada racha fica salvo com data, times, gols e assistências. Dá para criar quantos quiser, inclusive vários no mesmo dia. Também dá para criar direto do Sorteio.</p>
  </div>
  <div class="plist">
    ${list.map(m => {
      const t = matchTotals(m);
      const top = Object.entries(m.stats).filter(([, r]) => r.g).sort((a, b) => b[1].g - a[1].g)[0];
      const topP = top && player(top[0]);
      return `
      <div class="prow clickable match-card" data-action="open-match" data-id="${m.id}">
        <div class="match-date"><b>${m.date.slice(8, 10)}</b><span>${MONTHS[+m.date.slice(5, 7) - 1]}</span></div>
        <div class="info">
          <div class="name">${esc(m.title)}</div>
          <div class="muted small">${m.local ? `📍 ${esc(m.local)} · ` : ''}${t.played} jogaram · ${t.g} gols · ${t.a} assist.${m.teams ? ` · ${m.teams.length} times` : ''}</div>
          ${topP ? `<div class="small">⚽ ${esc(topP.name)} (${top[1].g})</div>` : ''}
        </div>
        <span class="muted">›</span>
      </div>`;
    }).join('') || '<div class="empty">Nenhum racha salvo ainda.<br>Toque em “+ Novo racha” ou sorteie os times e use “Criar racha com esses times”.</div>'}
  </div>`;
}

function statRow(p, r = {}) {
  return `
  <div class="prow" data-name="${esc(normName(p.name))}" data-id="${p.id}">
    <input type="checkbox" title="Jogou" data-change="played" data-id="${p.id}" ${playedIn(r) ? 'checked' : ''}>
    ${avatar(p)}
    <div class="info"><div class="name">${esc(p.name)}</div><div>${posTags(p)}</div></div>
    <div class="counters">
    <div class="counter"><span class="lbl">⚽</span>
      <button class="btn icon" data-action="stat" data-id="${p.id}" data-k="g" data-d="-1">−</button>
      <span class="n" data-n="g">${r.g || 0}</span>
      <button class="btn icon" data-action="stat" data-id="${p.id}" data-k="g" data-d="1">+</button>
    </div>
    <div class="counter"><span class="lbl">🅰️</span>
      <button class="btn icon" data-action="stat" data-id="${p.id}" data-k="a" data-d="-1">−</button>
      <span class="n" data-n="a">${r.a || 0}</span>
      <button class="btn icon" data-action="stat" data-id="${p.id}" data-k="a" data-d="1">+</button>
    </div>
    </div>
  </div>`;
}

function matchEditor(m) {
  const t = matchTotals(m);
  const inTeams = new Set([...(m.teams || []).flat(), ...(m.goleiros || [])]);
  const goleiros = (m.goleiros || []).map(player).filter(Boolean);
  const others = activePlayers()
    .filter(p => !inTeams.has(p.id))
    .sort((a, b) => (playedIn(m.stats[b.id]) - playedIn(m.stats[a.id])) || byName(a, b));
  const teamGoals = ids => ids.reduce((s, id) => s + (m.stats[id]?.g || 0), 0);
  return `
  <div class="card">
    <div class="row" style="margin-bottom:10px">
      <button class="btn sm" data-action="close-match">← Rachas</button>
      <div class="spacer"></div>
      <button class="btn sm danger" data-action="delete-match">🗑️ Excluir</button>
    </div>
    <div class="row wrap">
      <input type="text" value="${esc(m.title)}" data-change="matchTitle" maxlength="50" style="flex:1;min-width:160px;font-weight:700">
      <input type="date" value="${m.date}" data-change="matchDate">
    </div>
    <p class="muted small" id="match-summary">${t.played} jogaram · ${t.g} gols · ${t.a} assist.</p>
    <p class="muted small" style="margin:0">Use + e − para lançar gols e assistências. Marcar gol/assistência já conta presença. Tudo é salvo automaticamente.</p>
  </div>
  <input type="search" class="search" placeholder="Buscar jogador..." data-filter=".match-list .prow">
  <div class="match-list">
    ${goleiros.length ? `
      <div class="card team" style="border-top-color:var(--gold)">
        <h3><span>🧤 Goleiros</span></h3>
        <div class="plist">${goleiros.map(p => statRow(p, m.stats[p.id])).join('')}</div>
      </div>` : ''}
    ${(m.teams || []).map((ids, i) => {
      const c = TEAM_COLORS[i % TEAM_COLORS.length];
      return `
      <div class="card team" style="border-top-color:${c.hex}">
        <h3><span style="color:${c.hex}">Time ${c.name}</span><span>⚽ <b data-team-goals="${i}">${teamGoals(ids)}</b></span></h3>
        <div class="plist">${ids.map(player).filter(Boolean).map(p => statRow(p, m.stats[p.id])).join('')}</div>
      </div>`;
    }).join('')}
    ${m.teams ? `
      <details class="card" ${others.some(p => playedIn(m.stats[p.id])) ? 'open' : ''}>
        <summary>Outros jogadores (quem entrou depois)</summary>
        <div class="plist" style="margin-top:10px">${others.map(p => statRow(p, m.stats[p.id])).join('')}</div>
      </details>`
      : `<div class="plist">${others.map(p => statRow(p, m.stats[p.id])).join('')}</div>`}
  </div>
  <div class="card row" style="margin-top:14px">
    <div class="spacer"></div>
    <button class="btn primary big" data-action="save-match">💾 Salvar racha</button>
  </div>`;
}

// rankings por setor: entra quem tem a posição como principal OU secundária
const SECTOR_RANKINGS = [
  { emoji: '🛡️', title: 'Melhores zagueiros', positions: ['Zagueiro'], attrs: ['defesa'],
    desc: 'Zagueiros, pela nota de Defesa.' },
  { emoji: '🎯', title: 'Melhores meias', positions: ['Meia'], attrs: ['passe', 'habilidade'],
    desc: 'Meias, pela média de Passe e Habilidade.' },
  { emoji: '⚡', title: 'Melhores atacantes', positions: ['Atacante'], attrs: ['finalizacao', 'velocidade'],
    desc: 'Atacantes, pela média de Finalização e Velocidade.' },
];
const hasPos = (p, list) => list.includes(p.position) || list.includes(p.position2);

/** Lista ranqueada com medalhas e empates (mesmo valor = mesma colocação). Mostra 10 e o resto em "ver todos". */
function rankList(rows, { value, display = v => v, sub, empty }) {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  let lastVal = null, lastRank = 0;
  const html = rows.map((e, i) => {
    const v = value(e);
    const rank = v === lastVal ? lastRank : i + 1;
    lastVal = v; lastRank = rank;
    const medal = ['🥇', '🥈', '🥉'][rank - 1];
    return `
    <div class="rank-row clickable" data-action="open-profile" data-id="${e.p.id}" style="cursor:pointer">
      <span class="pos-n">${medal ? `<span class="medal">${medal}</span>` : rank + 'º'}</span>
      ${avatar(e.p)}
      <div style="flex:1;min-width:0"><b>${esc(e.p.name)}</b><div class="muted small">${sub(e)}</div></div>
      <span class="val">${display(v, e)}</span>
    </div>`;
  });
  return html.slice(0, 10).join('') + (html.length > 10
    ? `<details><summary>Ver todos (${html.length})</summary>${html.slice(10).join('')}</details>` : '');
}

views.artilharia = () => {
  const R = computeRatings();
  const period = state.ui.period;
  const dates = [...new Set(state.matches.map(m => m.date))].sort().reverse();
  const months = [...new Set(dates.map(d => d.slice(0, 7)))];
  const years = [...new Set(dates.map(d => d.slice(0, 4)))];
  const tot = computeTotals(period);
  const entries = Object.entries(tot).map(([pid, t]) => ({ p: player(pid), ...t })).filter(e => e.p);

  // ⭐ melhores notas (definidas em Jogadores → ✏️)
  const notas = activePlayers().filter(p => R[p.id].nota != null)
    .map(p => ({ p, nota: R[p.id].nota, n: R[p.id].n }))
    .sort((a, b) => b.nota - a.nota || b.n - a.n || byName(a.p, b.p));

  const semPos = activePlayers().filter(p => !p.position && !p.position2).length;
  const sectorCard = cfg => {
    const rows = activePlayers().filter(p => hasPos(p, cfg.positions))
      .map(p => {
        const vals = cfg.attrs.map(k => R[p.id].attrs[k]).filter(v => v != null);
        return { p, score: vals.length ? avg(vals) : R[p.id].nota, fromAttr: vals.length > 0 };
      })
      .filter(e => e.score != null)
      .sort((a, b) => b.score - a.score || b.fromAttr - a.fromAttr || byName(a.p, b.p));
    return `
    <div class="card">
      <h3>${cfg.emoji} ${cfg.title}</h3>
      <p class="muted small" style="margin-top:-4px">${cfg.desc} Conta a posição principal e a secundária. Sem esses atributos, vale a nota geral.</p>
      ${rankList(rows, {
        value: e => Math.round(e.score * 10) / 10,
        display: v => notaBadge(v),
        sub: e => `${posTags(e.p)} ${e.fromAttr ? 'atributos' : 'nota geral'}`,
        empty: 'Ninguém cadastrado nessas posições.<br>Defina as posições em Jogadores (✏️).',
      })}
    </div>`;
  };

  const statTable = (key, title, emoji) => {
    const rows = entries.filter(e => e[key] > 0)
      .sort((a, b) => b[key] - a[key] || (key === 'g' ? b.a - a.a : b.g - a.g) || a.j - b.j || byName(a.p, b.p));
    return `
    <div class="card">
      <h3>${emoji} ${title}</h3>
      ${rankList(rows, {
        value: e => e[key],
        sub: e => `${e.j} jogo(s) · ${fmt(e[key] / Math.max(e.j, 1), 2)} por jogo`,
        empty: 'Nada lançado neste período.',
      })}
    </div>`;
  };

  return `
  <div class="card"><h2 style="margin:0">Destaques</h2>
    ${semPos ? `<p class="muted small" style="margin-bottom:0">${semPos} jogador(es) sem posição ficam fora dos rankings de defensores, meias e atacantes.</p>` : ''}
  </div>
  <div class="grid2">
    <div class="card">
      <h3>⭐ Melhores notas</h3>
      ${rankList(notas, {
        value: e => Math.round(e.nota * 10) / 10,
        display: v => notaBadge(v),
        sub: e => posTags(e.p),
        empty: 'Ninguém tem nota ainda.<br>Defina a nota em Jogadores (✏️).',
      })}
    </div>
    ${SECTOR_RANKINGS.map(sectorCard).join('')}
  </div>

  <div class="card">
    <div class="row wrap">
      <h3 style="margin:0">Gols e assistências</h3><div class="spacer"></div>
      <select data-change="period">
        <option value="all">Geral</option>
        ${years.map(y => `<option value="${y}" ${period === y ? 'selected' : ''}>Ano ${y}</option>`).join('')}
        ${months.map(m => `<option value="${m}" ${period === m ? 'selected' : ''}>${fmtMonth(m)}</option>`).join('')}
        ${sortedMatches().map(m => `<option value="m:${m.id}" ${period === 'm:' + m.id ? 'selected' : ''}>${esc(matchLabel(m))}</option>`).join('')}
      </select>
    </div>
  </div>
  <div class="grid2">
    ${statTable('g', 'Artilheiros', '⚽')}
    ${statTable('a', 'Garçons', '🅰️')}
  </div>`;
};

/* ---------------- card do jogador ---------------- */

// bandeira desenhada (o emoji 🇧🇷 vira "BR" no Windows)
const FLAG_SVG = `<svg viewBox="0 0 30 21" width="30" height="21"><rect width="30" height="21" rx="2" fill="#009b3a"/>
  <path d="M15 2.5 27 10.5 15 18.5 3 10.5z" fill="#fedf00"/><circle cx="15" cy="10.5" r="4.6" fill="#002776"/>
  <path d="M10.6 9.6q4.4-1 8.8 1.6" stroke="#fff" stroke-width=".9" fill="none"/></svg>`;
function drawFlag(ctx, x, y, w, h) {
  ctx.fillStyle = '#009b3a'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#fedf00'; ctx.beginPath();
  ctx.moveTo(x + w / 2, y + h * .12); ctx.lineTo(x + w * .9, y + h / 2); ctx.lineTo(x + w / 2, y + h * .88); ctx.lineTo(x + w * .1, y + h / 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#002776'; ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, h * .22, 0, Math.PI * 2); ctx.fill();
}
// formato do card (escudo): mesmo polígono no CSS (clip-path) e no canvas do compartilhamento
const CARD_SHAPE = [[0, 11], [9, 9], [21, 6.5], [33, 4], [42, 1.5], [50, 0], [58, 1.5], [67, 4], [79, 6.5], [91, 9], [100, 11],
  [100, 84], [88, 89], [70, 94], [50, 100], [30, 94], [12, 89], [0, 84]];
const CARD_CLIP = `polygon(${CARD_SHAPE.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;

const CARD_ABBR = { forca: 'FOR', velocidade: 'VEL', habilidade: 'HAB', defesa: 'DEF', passe: 'PAS', finalizacao: 'FIN', resistencia: 'RES', garra: 'GAR' };

/** Números do card na escala 0–99 (nota 1–10 × 10). Sem atributo, usa a nota geral. */
function cardData(p, R) {
  const r = R[p.id];
  const to99 = v => v == null ? null : Math.min(99, Math.round(v * 10));
  const pick = keys => {
    const vals = keys.map(k => r.attrs[k]).filter(v => v != null);
    return to99(vals.length ? avg(vals) : r.nota);
  };
  const ovr = to99(r.nota);
  return {
    ovr,
    tier: ovr == null ? 'bronze' : ovr >= 80 ? 'gold' : ovr >= 65 ? 'silver' : 'bronze',
    pos: p.position ? POS_SHORT[p.position] : '—',
    // todas as habilidades, na mesma ordem do cadastro: FOR VEL HAB DEF / PAS FIN RES
    stats: ATTRS.map(a => ({ l: CARD_ABBR[a.k], name: a.l, v: pick([a.k]) })),
  };
}

function playerCard(p, R) {
  const d = cardData(p, R);
  const initials = p.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return `
  <div class="pcard tier-${d.tier}" style="clip-path:${CARD_CLIP}">
    <div class="pcard-inner" style="clip-path:${CARD_CLIP}">
      <div class="pcard-side">
        <div class="ovr">${d.ovr ?? '--'}</div>
        <div class="side-pos">${d.pos}</div>
        <div class="side-flag">${FLAG_SVG}</div>
        <div class="side-brand">${esc(group.badge || group.name)}</div>
      </div>
      <div class="pcard-main">
        <div class="pcard-photo" ${p.photo ? `style="background-image:url('${esc(p.photo)}')"` : ''}>${p.photo ? '' : `<span>${esc(initials)}</span>`}</div>
        <div class="pcard-panel">
          <div class="pcard-name">${esc(p.name)}</div>
          <div class="pcard-divider"></div>
          <div class="pcard-stats">${d.stats.map(x => `<div title="${x.name}"><span>${x.l}</span><b>${x.v ?? '--'}</b></div>`).join('')}</div>
        </div>
      </div>
    </div>
  </div>`;
}

const ICONS = {
  gol: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 18V7h16v11"/><circle cx="12" cy="14" r="1.8" fill="currentColor" stroke="none"/></svg>`,
  assist: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l6 6-6 6M13 6l6 6-6 6"/></svg>`,
  jogos: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M12 6v12"/><circle cx="12" cy="12" r="2.5"/></svg>`,
  part: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 5.5 6 .8-4.4 4.1 1.1 6L12 16.6 6.7 19.4l1.1-6L3.4 9.3l6-.8z"/></svg>`,
  media: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19l5-6 4 3 7-9"/></svg>`,
  voto: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l4 4 10-10"/></svg>`,
};

function statItem(icon, label, value) {
  return `<div class="pstat"><div class="pstat-ic">${ICONS[icon]}</div><div><span>${label}</span><b>${value}</b></div></div>`;
}

views.perfil = () => {
  const R = computeRatings();
  const sorted = [...state.players].sort(byName);
  if (!state.ui.profile || !player(state.ui.profile)) state.ui.profile = sorted[0]?.id || '';
  const p = player(state.ui.profile);
  const select = `<select data-change="profile" class="profile-select">${sorted.map(x => `<option value="${x.id}" ${x.id === state.ui.profile ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
  if (!p) return `<div class="card">${select}</div><div class="empty">Cadastre jogadores primeiro.</div>`;

  const r = R[p.id];
  const period = state.ui.profilePeriod || 'all';
  const years = [...new Set(state.matches.map(m => m.date.slice(0, 4)))].sort().reverse();
  const tot = computeTotals(period)[p.id] || { g: 0, a: 0, j: 0 };
  const ranked = state.players.filter(x => R[x.id].nota != null).sort((a, b) => R[b.id].nota - R[a.id].nota);
  const rankPos = ranked.findIndex(x => x.id === p.id) + 1;
  const history = sortedMatches().filter(m => playedIn(m.stats[p.id])).slice(0, 10);
  const hasAttrs = ATTRS.some(a => r.attrs[a.k] != null);

  return `
  <div class="profile-top">
    ${select}
    <button class="link-btn" data-action="edit-player" data-id="${p.id}">Editar</button>
  </div>
  <h1 class="page-title">${esc(p.name)}</h1>
  <div class="muted small" style="margin:-6px 0 4px">${[p.position, p.position2].filter(Boolean).join(' · ') || 'Sem posição'}${rankPos ? ` · ${rankPos}º no ranking de notas` : ''}${r.nota == null ? ' · sem nota' : ''}${p.active === false ? ' · inativo' : ''}</div>

  <div class="card-stage">${playerCard(p, R)}</div>
  <div style="text-align:center;margin-bottom:22px">
    <button class="pill-btn" data-action="share-card" data-id="${p.id}">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5l6 6-6 6M20 11H10a6 6 0 0 0-6 6v1"/></svg>
      Compartilhar card
    </button>
  </div>

  <div class="card">
    <div class="row">
      <h3 style="margin:0;font-size:1.25rem">Estatísticas</h3><div class="spacer"></div>
      <select data-change="profilePeriod" class="ghost-select">
        <option value="all">Geral</option>
        ${years.map(y => `<option value="${y}" ${period === y ? 'selected' : ''}>${y}</option>`).join('')}
      </select>
    </div>
    <div class="pstats">
      ${statItem('gol', 'Gols', tot.g)}
      ${statItem('assist', 'Assists.', tot.a)}
      ${statItem('jogos', 'Jogos', tot.j)}
      ${statItem('part', 'Particip.', tot.g + tot.a)}
      ${statItem('media', 'Gols/jogo', fmt(tot.j ? tot.g / tot.j : 0, 2))}
      ${statItem('voto', 'Nota', fmt(r.nota))}
    </div>
  </div>

  <div class="grid2">
    <div class="card">
      <h3>Atributos</h3>
      ${hasAttrs ? `${radar(r.attrs)}
        ${ATTRS.map(a => `<div class="bar"><span>${a.l}</span><div class="track"><div class="fill" style="width:${(r.attrs[a.k] || 0) * 10}%"></div></div><b>${fmt(r.attrs[a.k])}</b></div>`).join('')}
        `
        : '<div class="empty">Ainda sem habilidades.<br>Defina a nota e distribua os pontos em Jogadores (✏️).</div>'}
    </div>
    <div class="card">
      <h3>Últimos rachas</h3>
      ${history.length ? history.map(m => `
        <div class="rank-row clickable" data-action="open-match" data-id="${m.id}" style="cursor:pointer"><span style="flex:1">${esc(m.title)}<br><span class="muted small">${fmtDate(m.date)}</span></span>
          <span>⚽ <b>${m.stats[p.id].g || 0}</b></span><span>🅰️ <b>${m.stats[p.id].a || 0}</b></span></div>`).join('')
        : '<div class="empty">Nenhum racha registrado.</div>'}
    </div>
  </div>`;
};

/* ---------------- compartilhar card (gera PNG no canvas) ---------------- */

const TIER_COLORS = {
  gold: { a: '#f6dd8a', b: '#b98b2e', panel: ['#a8853a', '#6e5320'], text: '#2a1d05' },
  silver: { a: '#f2f2f2', b: '#9c9c9c', panel: ['#8d8d8d', '#5c5c5c'], text: '#ffffff' },
  bronze: { a: '#e8b184', b: '#8a5631', panel: ['#94603a', '#5e3a20'], text: '#ffffff' },
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function renderCardCanvas(p, R, withPhoto = true) {
  const d = cardData(p, R);
  const T = TIER_COLORS[d.tier];
  const W = 600, H = 860, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, 420);
  glow.addColorStop(0, '#2a2a2a'); glow.addColorStop(1, '#000');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  const cx = 90, cy = 70, cw = 420, ch = 640, inset = 9;
  const shape = (x, y, w, h) => {
    ctx.beginPath();
    CARD_SHAPE.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](x + w * px / 100, y + h * py / 100));
    ctx.closePath();
  };
  // borda metálica
  const border = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  border.addColorStop(0, T.a); border.addColorStop(.5, T.b); border.addColorStop(1, T.a);
  shape(cx, cy, cw, ch); ctx.fillStyle = border; ctx.fill();
  // interior
  const ix = cx + inset, iy = cy + inset, iw = cw - inset * 2, ih = ch - inset * 2;
  ctx.save(); shape(ix, iy, iw, ih); ctx.clip();
  const sideW = iw * .26;
  // painel inferior
  const panelY = iy + ih * .54;
  const pg = ctx.createLinearGradient(0, panelY, 0, iy + ih);
  pg.addColorStop(0, T.panel[0]); pg.addColorStop(1, T.panel[1]);
  ctx.fillStyle = pg; ctx.fillRect(ix, iy, iw, ih);
  // foto
  const photoX = ix + sideW, photoW = iw - sideW, photoH = panelY - iy;
  let drewPhoto = false;
  if (withPhoto && p.photo) {
    try {
      const img = await loadImage(p.photo);
      const s = Math.max(photoW / img.width, photoH / img.height);
      const w = img.width * s, h = img.height * s;
      ctx.save(); ctx.beginPath(); ctx.rect(photoX, iy, photoW, photoH); ctx.clip();
      ctx.drawImage(img, photoX + (photoW - w) / 2, iy + (photoH - h) / 2, w, h);
      ctx.restore();
      drewPhoto = true;
    } catch { /* sem foto */ }
  }
  if (!drewPhoto) {
    ctx.fillStyle = '#3a3a3a'; ctx.fillRect(photoX, iy, photoW, photoH);
    ctx.fillStyle = '#bbb'; ctx.font = 'bold 90px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(p.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase(), photoX + photoW / 2, iy + photoH / 2 + 30);
  }
  // faixa lateral
  ctx.fillStyle = '#161616'; ctx.fillRect(ix, iy, sideW, ih);
  ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, sideW, ih); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.04)'; ctx.lineWidth = 6;
  for (let k = 0; k < sideW + ih; k += 16) { ctx.beginPath(); ctx.moveTo(ix + k, iy); ctx.lineTo(ix + k - ih, iy + ih); ctx.stroke(); }
  ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
  ctx.font = 'italic 900 58px system-ui, sans-serif'; ctx.fillText(String(d.ovr ?? '--'), ix + sideW / 2, iy + 120);
  ctx.font = '600 24px system-ui, sans-serif'; ctx.fillStyle = '#ddd'; ctx.fillText(d.pos, ix + sideW / 2, iy + 162);
  drawFlag(ctx, ix + sideW / 2 - 22, iy + 182, 44, 30);
  ctx.save(); ctx.translate(ix + sideW / 2 + 12, iy + ih * .66); ctx.rotate(-Math.PI / 2);
  ctx.font = '800 34px system-ui, sans-serif'; ctx.fillStyle = '#e5e5e5'; ctx.fillText(group.badge || group.name, 0, 0); ctx.restore();
  // nome e atributos
  const mx = photoX + photoW / 2;
  ctx.fillStyle = T.text; ctx.font = '800 38px system-ui, sans-serif';
  let name = p.name; while (ctx.measureText(name).width > photoW - 30 && name.length > 3) name = name.slice(0, -2) + '…';
  ctx.fillText(name, mx, panelY + 48);
  // linha fina separando nome e números
  ctx.globalAlpha = .35; ctx.fillStyle = T.text; ctx.fillRect(photoX + photoW * .1, panelY + 64, photoW * .8, 2); ctx.globalAlpha = 1;
  // 8 habilidades: 2 linhas de 4
  const colW = (photoW - 24) / 4;
  d.stats.forEach((x, i) => {
    const sx = photoX + 12 + colW * (i % 4) + colW / 2;
    const y0 = panelY + 96 + Math.floor(i / 4) * 70;
    ctx.globalAlpha = .75; ctx.font = '600 19px system-ui, sans-serif'; ctx.fillText(x.l, sx, y0);
    ctx.globalAlpha = 1; ctx.font = '500 34px system-ui, sans-serif'; ctx.fillText(String(x.v ?? '--'), sx, y0 + 34);
  });
  ctx.restore();
  // rodapé
  ctx.fillStyle = '#c6f432'; ctx.font = '700 26px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`⚽ Racha ${group.name}`, W / 2, H - 50);
  return cv;
}

async function shareCard(id) {
  const p = player(id), R = computeRatings();
  let blob;
  try {
    const cv = await renderCardCanvas(p, R, true);
    blob = await new Promise((res, rej) => { try { cv.toBlob(res, 'image/png'); } catch (e) { rej(e); } });
  } catch {
    // aberto como arquivo local, o navegador bloqueia ler a foto da pasta: gera sem foto
    const cv = await renderCardCanvas(p, R, false);
    blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  }
  const file = new File([blob], `card-${normName(p.name).replace(/\W+/g, '-')}.png`, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `Card de ${p.name}` }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Card baixado');
}

function radar(attrs) {
  const size = 280, c = size / 2, R = 100, n = ATTRS.length;
  const pt = (i, v) => {
    const ang = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [c + Math.cos(ang) * R * v / 10, c + Math.sin(ang) * R * v / 10];
  };
  const rings = [2.5, 5, 7.5, 10].map(v =>
    `<polygon points="${ATTRS.map((_, i) => pt(i, v).join(',')).join(' ')}" fill="none" stroke="#2c2c2e"/>`).join('');
  const axes = ATTRS.map((a, i) => {
    const [x, y] = pt(i, 10), [lx, ly] = pt(i, 12.6);
    return `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="#2c2c2e"/>
      <text x="${lx}" y="${ly}" fill="#8e8e93" font-size="11" text-anchor="middle" dominant-baseline="middle">${a.l}</text>`;
  }).join('');
  const poly = ATTRS.map((a, i) => pt(i, attrs[a.k] || 0).join(',')).join(' ');
  return `<svg class="radar" viewBox="-40 0 ${size + 80} ${size}">${rings}${axes}
    <polygon points="${poly}" fill="rgba(198,244,50,.25)" stroke="#c6f432" stroke-width="2"/></svg>`;
}

/* ---------------- sorteio equilibrado ---------------- */

/**
 * Distribui jogadores em N times minimizando um custo que combina:
 *  - diferença de nota média entre os times (peso principal)
 *  - diferença na quantidade de cada posição/setor entre os times
 *  - diferença na média de cada atributo entre os times
 * Faz vários recomeços aleatórios + busca local por trocas, e escolhe
 * aleatoriamente entre as melhores soluções (para "Outra opção" variar).
 */
function balanceTeams(players, sizes, opts) {
  const N = players.length;
  const nTeams = sizes.length;
  const maxSize = Math.max(...sizes);
  const posKeys = POSITIONS.filter(pos => players.some(p => p.position === pos));
  const lineKeys = ['def', 'mei', 'ata'];
  // posição secundária conta meio jogador naquele setor
  const lineWeight = (p, line) => (POS_LINE[p.position] === line ? 1 : 0) + (p.position2 && POS_LINE[p.position2] === line ? 0.5 : 0);

  // Cada jogador vira um vetor de "dimensões" a equilibrar. Cada time guarda a soma
  // desses vetores; o valor do time numa dimensão é soma/tamanho × escala.
  // Assim, testar uma troca custa pouco (só atualiza duas somas).
  const dims = [{ w: 40, varW: 20, scale: 1, get: p => p.nota }]; // 1) nota média
  if (opts.balPos) {
    // 2) posições e setores; a escala por maxSize ajusta times incompletos proporcionalmente
    for (const pos of posKeys) dims.push({ w: pos === 'Goleiro' ? 6 : 1.2, scale: maxSize, get: p => p.position === pos ? 1 : 0 });
    for (const line of lineKeys) dims.push({ w: 0.8, scale: maxSize, get: p => lineWeight(p, line) });
  }
  if (opts.balAttr) {
    // 3) habilidades (quem não tem a habilidade definida usa a nota geral)
    for (const a of ATTRS) dims.push({ w: 12 / ATTRS.length, scale: 1, get: p => p.attrs[a.k] ?? p.nota });
  }
  const D = dims.length;
  const feat = new Map(players.map(p => [p, dims.map(d => d.get(p))]));

  const cost = sums => {
    let c = 0;
    for (let d = 0; d < D; d++) {
      let mn = Infinity, mx = -Infinity, tot = 0;
      for (let t = 0; t < nTeams; t++) {
        const v = sums[t][d] / sizes[t] * dims[d].scale;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
        tot += v;
      }
      c += dims[d].w * (mx - mn) ** 2;
      if (dims[d].varW) {
        const mu = tot / nTeams;
        for (let t = 0; t < nTeams; t++) c += dims[d].varW * (sums[t][d] / sizes[t] - mu) ** 2;
      }
    }
    return c;
  };
  const addTo = (sum, f, sign) => { for (let d = 0; d < D; d++) sum[d] += sign * f[d]; };

  const solutions = new Map();
  // vários recomeços, com limite de tempo para não travar no celular
  const restarts = 80, deadline = performance.now() + 500;
  for (let r = 0; r < restarts && (r < 10 || performance.now() < deadline); r++) {
    // ordem com ruído, para gerar pontos de partida diferentes
    const order = shuffle(players).map(p => ({ p, k: p.nota + (Math.random() - 0.5) * 2 }))
      .sort((a, b) => b.k - a.k).map(x => x.p);
    const teams = sizes.map(() => []);
    const notaSum = sizes.map(() => 0);
    for (const p of order) {
      let best = -1;
      for (let i = 0; i < nTeams; i++) {
        if (teams[i].length >= sizes[i]) continue;
        if (best < 0 || notaSum[i] < notaSum[best] || (notaSum[i] === notaSum[best] && Math.random() < .5)) best = i;
      }
      teams[best].push(p); notaSum[best] += p.nota;
    }
    const sums = teams.map(t => { const s = new Array(D).fill(0); t.forEach(p => addTo(s, feat.get(p), 1)); return s; });
    // busca local: troca pares entre times enquanto melhorar
    let cur = cost(sums), improved = true, guard = 0;
    while (improved && guard++ < 50) {
      improved = false;
      for (let a = 0; a < nTeams; a++) for (let b = a + 1; b < nTeams; b++) {
        for (let i = 0; i < teams[a].length; i++) for (let j = 0; j < teams[b].length; j++) {
          const fi = feat.get(teams[a][i]), fj = feat.get(teams[b][j]);
          addTo(sums[a], fi, -1); addTo(sums[a], fj, 1);
          addTo(sums[b], fj, -1); addTo(sums[b], fi, 1);
          const c = cost(sums);
          if (c < cur - 1e-9) {
            cur = c; improved = true;
            [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]];
          } else {
            addTo(sums[a], fj, -1); addTo(sums[a], fi, 1);
            addTo(sums[b], fi, -1); addTo(sums[b], fj, 1);
          }
        }
      }
    }
    const ids = teams.map(t => t.map(p => p.id));
    const key = ids.map(t => [...t].sort().join(',')).sort().join('|');
    if (!solutions.has(key)) solutions.set(key, { ids, cost: cur, key });
  }

  const all = [...solutions.values()].sort((a, b) => a.cost - b.cost);
  const best = all[0].cost;
  let pool = all.filter(s => s.cost <= best * 1.25 + 0.05).slice(0, 8);
  const prevKey = state.lastDraw?.key;
  if (pool.length > 1) pool = pool.filter(s => s.key !== prevKey);
  return pool[Math.floor(Math.random() * pool.length)];
}

/* ---------------- modal de jogador ---------------- */

let editingPhoto = null;
let editingAttrs = {};
let editingNota = null;   // nota geral definida na mão (null = sem nota)
let editingR = null;      // valores calculados do jogador, para referência no modal

function openPlayerModal(id) {
  const p = id ? player(id) : { id: '', name: '', position: '', position2: '', photo: '', active: true };
  editingPhoto = p.photo || '';
  editingAttrs = { ...(p.attrsManual || {}) };
  editingNota = p.notaManual ?? null;
  const R = editingR = id ? computeRatings()[id] : null;
  const posOpts = sel => `<option value="">—</option>` + POSITIONS.map(x => `<option ${x === sel ? 'selected' : ''}>${x}</option>`).join('');
  const images = window.IMAGES || [];
  $('#modal').innerHTML = `
  <div class="box">
    <h2>${id ? 'Editar jogador' : 'Novo jogador'}</h2>
    <label class="field"><span>Nome</span><input type="text" id="f-name" value="${esc(p.name)}" maxlength="40"></label>
    <div class="row">
      <label class="field" style="flex:1"><span>Posição principal</span><select id="f-pos">${posOpts(p.position)}</select></label>
      <label class="field" style="flex:1"><span>Posição secundária</span><select id="f-pos2">${posOpts(p.position2)}</select></label>
    </div>
    <div class="field"><span>Foto</span>
      <div class="row" style="margin-bottom:8px">
        <div id="f-photo-preview">${avatar({ ...p, photo: editingPhoto }, '')}</div>
        <button class="btn sm" data-action="upload-photo">Enviar foto</button>
        <button class="btn sm" data-action="clear-photo">Sem foto</button>
      </div>
      ${images.length ? `<div class="photo-grid">${images.map(src => `<div class="avatar ${src === editingPhoto ? 'on' : ''}" style="background-image:url('${esc(src)}')" data-action="pick-photo" data-src="${esc(src)}" title="${esc(src)}"></div>`).join('')}</div>` : ''}
    </div>
    <div class="field skills-box ${editingNota != null ? 'budget-on' : ''}" id="skills-box">
      <span>Nota geral e habilidades</span>
      <div class="attr-edit nota-edit">
        <span><b>Nota geral</b></span>
        <input type="range" min="1" max="10" step="0.5" value="${editingNota ?? R?.notaVotes ?? 5}" data-nota-input class="${editingNota != null ? '' : 'unset'}">
        <b id="nota-val">${fmt(editingNota ?? R?.notaVotes)}</b>
        <span class="attr-src muted small" id="nota-src">${editingNota != null ? 'definida' : R?.notaVotes != null ? 'votos' : '—'}</span>
        <button class="btn icon" data-action="nota-reset" title="Tirar a nota (fica sem nota)">↺</button>
      </div>
      <p class="muted small free-hint" style="margin:2px 0 6px">Mexa na nota geral para definir a nota do jogador. Ela vira os pontos que você distribui entre as ${ATTRS.length} habilidades (nota × ${ATTRS.length}).</p>
      <div class="budget">
        <div>Pontos: <b id="pts-used">${fmt(attrSum(), 1)}</b> de <b id="pts-total">${fmt(editingNota != null ? editingNota * ATTRS.length : 0, 1)}</b> · <span id="pts-left"></span></div>
        <div class="row" style="margin-top:6px">
          <button class="btn sm" data-action="pts-fill">Distribuir o que sobra</button>
          <button class="btn sm" data-action="pts-even">Igualar tudo</button>
        </div>
      </div>
      ${ATTRS.map(a => attrEditRow(a, R)).join('')}
    </div>
    <label class="check" style="margin-bottom:14px"><input type="checkbox" id="f-active" ${p.active !== false ? 'checked' : ''}> Ativo (aparece no sorteio e nos rachas)</label>
    <div class="row modal-foot">
      ${id ? `<button class="btn danger" data-action="delete-player" data-id="${id}">Excluir</button>` : ''}
      <div class="spacer"></div>
      <button class="btn" data-action="close-modal">Cancelar</button>
      <button class="btn primary" data-action="save-player" data-id="${id || ''}">Salvar</button>
    </div>
  </div>`;
  $('#modal').classList.remove('hidden');
  updateBudgetUI();
  if (!id && !matchMedia('(pointer: coarse)').matches) setTimeout(() => $('#f-name')?.focus(), 50);
}

/* ---- pontos de habilidade: nota geral × 8 = total para distribuir ---- */
const r05 = v => Math.round(v * 2) / 2;
const clampAttr = v => Math.max(1, Math.min(10, v));
const attrSum = () => ATTRS.reduce((s, a) => s + (editingAttrs[a.k] ?? 0), 0);
const budgetTotal = () => editingNota * ATTRS.length;

/** Ajusta de 0,5 em 0,5 até a soma bater exatamente com o total de pontos. */
function fitBudget() {
  let diff = r05(budgetTotal() - attrSum());
  for (let guard = 0; Math.abs(diff) >= 0.5 && guard < 400; guard++) {
    const step = diff > 0 ? 0.5 : -0.5;
    // tira de quem tem mais / dá para quem tem menos, para manter o perfil do jogador
    const order = [...ATTRS].sort((a, b) => step > 0 ? editingAttrs[a.k] - editingAttrs[b.k] : editingAttrs[b.k] - editingAttrs[a.k]);
    const t = order.find(a => clampAttr(editingAttrs[a.k] + step) !== editingAttrs[a.k]);
    if (!t) break;
    editingAttrs[t.k] += step;
    diff -= step;
  }
}

/** Escala as habilidades atuais para o total de pontos da nota (mantém os pontos fortes e fracos). */
function rescaleToBudget() {
  for (const a of ATTRS) editingAttrs[a.k] = editingAttrs[a.k] ?? editingR?.attrsVotes[a.k] ?? editingNota;
  const sum = attrSum();
  const f = sum ? budgetTotal() / sum : 1;
  for (const a of ATTRS) editingAttrs[a.k] = clampAttr(r05(editingAttrs[a.k] * f));
  fitBudget();
}

function updateBudgetUI() {
  const box = $('#skills-box');
  if (!box) return;
  const on = editingNota != null;
  box.classList.toggle('budget-on', on);
  for (const a of ATTRS) {
    const row = $(`[data-attr-row="${a.k}"]`, box);
    const manual = editingAttrs[a.k];
    const voted = editingR?.attrsVotes[a.k] ?? null;
    const val = manual ?? voted;
    const input = $('[data-attr-input]', row);
    if (document.activeElement !== input) input.value = val ?? 5;
    input.classList.toggle('unset', manual == null);
    $('[data-attr-val]', row).textContent = fmt(val);
    $('[data-attr-src]', row).textContent = on ? '' : manual != null ? 'manual' : voted != null ? 'votos' : '—';
  }
  if (!on) return;
  const left = r05(budgetTotal() - attrSum());
  $('#pts-used').textContent = fmt(attrSum(), 1);
  $('#pts-total').textContent = fmt(budgetTotal(), 1);
  const el = $('#pts-left');
  el.textContent = left > 0 ? `sobram ${fmt(left, 1)}` : left < 0 ? `passou ${fmt(-left, 1)}` : 'tudo distribuído ✓';
  el.className = left === 0 ? 'ok' : 'warn';
}

function attrEditRow(a, R) {
  const voted = R ? R.attrsVotes[a.k] : null;
  const manual = editingAttrs[a.k];
  const val = manual ?? voted;
  return `
  <div class="attr-edit" data-attr-row="${a.k}">
    <span>${a.l}</span>
    <input type="range" min="1" max="10" step="0.5" value="${val ?? 5}" data-attr-input="${a.k}" class="${manual != null ? '' : 'unset'}">
    <b data-attr-val>${fmt(val)}</b>
    <span class="attr-src muted small" data-attr-src>${manual != null ? 'manual' : voted != null ? 'votos' : '—'}</span>
    <button class="btn icon" data-action="attr-reset" data-k="${a.k}" data-voted="${voted ?? ''}" title="Limpar esta habilidade">↺</button>
  </div>`;
}

function refreshPhotoPreview() {
  $('#f-photo-preview').innerHTML = avatar({ name: $('#f-name').value || '?', photo: editingPhoto });
  $$('.photo-grid .avatar').forEach(el => el.classList.toggle('on', el.dataset.src === editingPhoto));
}

function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; flushDirtyView(); }

function resizeImage(file, max = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      resolve(cv.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/* ---------------- import / export ---------------- */

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------------- exportar: PDF, planilha, texto ---------------- */

function openExportModal() {
  const opt = (action, icon, title, desc) => `
    <button class="export-opt" data-action="${action}">
      <span class="ico">${icon}</span>
      <span class="txt"><b>${title}</b><span class="muted small">${desc}</span></span>
    </button>`;
  $('#modal').innerHTML = `
  <div class="box">
    <h2>Exportar</h2>
    <p class="muted small">Escolha como quer tirar a lista de jogadores de “${esc(group.name)}”.</p>
    <div class="export-list">
      ${opt('export-pdf', '📄', 'PDF', 'Lista com nota, posição e as 8 habilidades de cada um. Boa para ver, imprimir ou mandar no grupo.')}
      ${opt('export-sheet', '📊', 'Planilha (Excel ou Google Planilhas)', 'Uma linha por jogador, com nota, habilidades, jogos, gols e assistências. Dá para ordenar e fazer contas.')}
      ${opt('export-text', '💬', 'Texto para o WhatsApp', 'Ranking das notas pronto para colar no grupo.')}
      ${opt('export-json', '💾', 'Cópia de segurança', 'Guarda tudo: jogadores, fotos, notas e rachas. Serve só para restaurar depois aqui no app.')}
    </div>
    <div class="row modal-foot"><div class="spacer"></div><button class="btn" data-action="close-modal">Fechar</button></div>
  </div>`;
  $('#modal').classList.remove('hidden');
}

const posText = p => [...new Set([p.position, p.position2].filter(Boolean))].join(' / ') || 'Sem posição';
const numBR = (n, d = 1) => n == null || isNaN(n) ? '' : Number(n).toFixed(d).replace('.', ',');

// jogadores ativos, das maiores notas para as menores (sem nota no fim, por nome)
function exportRows() {
  const R = computeRatings(), T = computeTotals();
  return activePlayers()
    .map(p => ({ p, r: R[p.id] || { nota: null, attrs: {} }, t: T[p.id] || { g: 0, a: 0, j: 0 } }))
    .sort((a, b) => (b.r.nota ?? -1) - (a.r.nota ?? -1) || byName(a.p, b.p));
}

function exportSheet() {
  const rows = exportRows();
  const head = ['#', 'Jogador', 'Posição', 'Posição secundária', 'Nota (0-10)', 'Overall (0-99)', ...ATTRS.map(a => a.l), 'Jogos', 'Gols', 'Assistências'];
  const lines = rows.map(({ p, r, t }, i) => [
    r.nota != null ? i + 1 : '', p.name, p.position || '', p.position2 || '',
    numBR(r.nota), r.nota != null ? Math.round(Math.min(99, r.nota * 10)) : '',
    ...ATTRS.map(a => numBR(r.attrs?.[a.k])), t.j, t.g, t.a,
  ]);
  // ";" e vírgula decimal: é o que o Excel em português espera; o BOM faz os acentos saírem certos
  const cell = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '\uFEFF' + [head, ...lines].map(l => l.map(cell).join(';')).join('\r\n');
  download(`jogadores-${group.id}-${today()}.csv`, csv, 'text/csv;charset=utf-8');
  toast('Planilha baixada');
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ($(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('sem internet?'));
    document.head.appendChild(s);
  });
}

async function exportPDF() {
  toast('Gerando PDF…');
  try {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
  } catch (e) { return toast('Não foi possível gerar o PDF (sem internet?)'); }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const rows = exportRows();
  const withNota = rows.filter(x => x.r.nota != null);
  const avgNota = withNota.length ? withNota.reduce((s, x) => s + x.r.nota, 0) / withNota.length : null;

  doc.setFillColor(0, 0, 0); doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(198, 244, 50); doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.text(`${group.name} · Jogadores`, 12, 15);
  doc.setTextColor(200, 200, 200); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`${new Date().toLocaleDateString('pt-BR')} · ${rows.length} jogadores · ${withNota.length} com nota${avgNota != null ? ` · média ${numBR(avgNota)}` : ''}`, 285, 15, { align: 'right' });

  const ABBR = ATTRS.map(a => CARD_ABBR[a.k] || a.l.slice(0, 3).toUpperCase());
  doc.autoTable({
    startY: 30,
    head: [['#', 'Jogador', 'Posição', 'Nota', ...ABBR, 'J', 'G', 'A']],
    body: rows.map(({ p, r, t }, i) => [
      r.nota != null ? i + 1 : '–', p.name, posText(p), r.nota != null ? numBR(r.nota) : 'sem nota',
      ...ATTRS.map(a => numBR(r.attrs?.[a.k]) || '–'), t.j, t.g, t.a,
    ]),
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.8, halign: 'center', valign: 'middle', lineColor: [225, 225, 225], lineWidth: .2 },
    headStyles: { fillColor: [198, 244, 50], textColor: 0, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [247, 247, 247] },
    columnStyles: { 1: { halign: 'left', fontStyle: 'bold', cellWidth: 52 }, 2: { halign: 'left', cellWidth: 40 }, 3: { fontStyle: 'bold' } },
    didParseCell: d => {
      if (d.section !== 'body' || d.column.index !== 3) return;
      const n = rows[d.row.index].r.nota;
      if (n == null) { d.cell.styles.textColor = [150, 150, 150]; d.cell.styles.fontStyle = 'normal'; return; }
      d.cell.styles.textColor = n >= 8 ? [190, 120, 0] : n >= 6 ? [70, 130, 20] : n >= 4 ? [200, 110, 30] : [200, 50, 50];
    },
    didDrawPage: () => {
      doc.setFontSize(8); doc.setTextColor(140, 140, 140);
      doc.text('Habilidades de 0 a 10 · FOR Força · VEL Velocidade · HAB Habilidade · DEF Defesa · PAS Passe · FIN Finalização · RES Resistência · GAR Garra · J jogos · G gols · A assistências',
        12, 203);
    },
    margin: { left: 12, right: 12, bottom: 12 },
  });
  const name = `jogadores-${group.id}-${today()}.pdf`;
  // no celular, abre o menu de compartilhar (WhatsApp, salvar em arquivos...); no computador, baixa
  const file = new File([doc.output('blob')], name, { type: 'application/pdf' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `${group.name} · Jogadores` }); closeModal(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  doc.save(name);
  closeModal();
  toast('PDF baixado');
}

async function exportText() {
  const rows = exportRows();
  const withNota = rows.filter(x => x.r.nota != null);
  const medal = i => ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;
  let txt = `⭐ *NOTAS — ${group.name.toUpperCase()}* (${new Date().toLocaleDateString('pt-BR')})\n\n`;
  // habilidades numa linha embaixo do nome: "FOR 8,5 · VEL 9 · ..." (sem ",0" para ficar curto)
  const sk = v => v == null ? '–' : Number.isInteger(+v) ? String(+v) : numBR(v);
  const skills = r => ATTRS.some(a => r.attrs?.[a.k] != null)
    ? `\n      ${ATTRS.map(a => `${CARD_ABBR[a.k]} ${sk(r.attrs?.[a.k])}`).join(' · ')}` : '';
  txt += withNota.map((x, i) => `${medal(i)} ${x.p.name} — *${numBR(x.r.nota)}*${x.p.position ? ` (${POS_SHORT[x.p.position] || x.p.position})` : ''}${skills(x.r)}`).join('\n\n');
  if (withNota.some(x => ATTRS.some(a => x.r.attrs?.[a.k] != null))) {
    txt += `\n\n_${ATTRS.map(a => `${CARD_ABBR[a.k]} ${a.l}`).join(' · ')}_`;
  }
  const sem = rows.filter(x => x.r.nota == null);
  if (sem.length) txt += `\n\n_Sem nota:_ ${sem.map(x => x.p.name).join(', ')}`;
  if (!withNota.length) txt = `⭐ *NOTAS — ${group.name.toUpperCase()}*\n\nNinguém tem nota ainda.`;
  if (matchMedia('(pointer: coarse)').matches && navigator.share) {
    try { await navigator.share({ text: txt }); closeModal(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(txt); closeModal(); toast('Copiado! Cole no WhatsApp'); }
  catch {
    // sem acesso à área de transferência: mostra o texto para copiar na mão
    $('#modal .export-list').outerHTML = `<textarea rows="14" readonly onfocus="this.select()">${esc(txt)}</textarea><p class="muted small">Segure no texto, selecione tudo e copie.</p>`;
  }
}

/* ---------------- ações (cliques) ---------------- */

const actions = {
  'open-group': el => { location.hash = `g=${el.dataset.id}`; },
  'go-home': () => { if (location.hash) location.hash = ''; else boot(); },
  'new-group': () => {
    const name = (prompt('Nome do novo racha (ex.: Racha do Trabalho):') || '').replace(/\s+/g, ' ').trim();
    if (!name) return;
    const slug = normName(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'racha';
    const g = { id: `${slug}-${uid().slice(0, 4)}`, name, badge: name.toUpperCase().slice(0, 12), createdAt: Date.now() };
    groups.push(g); saveGroups();
    location.hash = `g=${g.id}`;
  },
  'rename-group': (el, e) => {
    e.stopPropagation();
    const g = groups.find(x => x.id === el.dataset.id);
    const name = (prompt('Novo nome do racha:', g.name) || '').replace(/\s+/g, ' ').trim();
    if (!name) return;
    const badge = (prompt('Texto que aparece na lateral do card do jogador (curto):', g.badge || name.toUpperCase().slice(0, 12)) || '').trim();
    g.name = name; g.badge = (badge || name).toUpperCase().slice(0, 12);
    saveGroups(); render();
  },
  'delete-group': (el, e) => {
    e.stopPropagation();
    const g = groups.find(x => x.id === el.dataset.id);
    if (groups.length === 1) return toast('Precisa existir pelo menos um racha');
    if (!confirm(`Excluir o racha "${g.name}" e TODOS os dados dele neste aparelho?\n(Exporte um backup antes, se quiser guardar.)`)) return;
    if (prompt(`Para confirmar, digite o nome do racha: ${g.name}`)?.trim().toLowerCase() !== g.name.toLowerCase()) return toast('Nome não confere, nada foi excluído');
    localStorage.removeItem(groupKey(g.id));
    cloudDeleteGroup(g.id);
    groups = groups.filter(x => x.id !== g.id); saveGroups(); render();
  },
  tab: el => { state.ui.tab = el.dataset.tab; save(); render(); window.scrollTo(0, 0); },
  'open-profile': el => { state.ui.profile = el.dataset.id; state.ui.tab = 'perfil'; save(); render(); window.scrollTo(0, 0); },
  'new-player': () => openPlayerModal(null),
  'edit-player': (el, e) => { e.stopPropagation(); openPlayerModal(el.dataset.id); },
  'close-modal': closeModal,
  'nota-reset': () => {
    editingNota = null;
    const input = $('[data-nota-input]');
    input.value = editingR?.notaVotes ?? 5;
    input.classList.add('unset');
    $('#nota-val').textContent = fmt(editingR?.notaVotes);
    $('#nota-src').textContent = editingR?.notaVotes != null ? 'votos' : '—';
    updateBudgetUI();
  },
  'pts-fill': () => { if (editingNota != null) { for (const a of ATTRS) editingAttrs[a.k] = editingAttrs[a.k] ?? 1; fitBudget(); updateBudgetUI(); } },
  'pts-even': () => {
    if (editingNota == null) return;
    for (const a of ATTRS) editingAttrs[a.k] = clampAttr(r05(editingNota));
    fitBudget(); updateBudgetUI();
  },
  'attr-reset': el => {
    const k = el.dataset.k;
    delete editingAttrs[k];
    const row = el.closest('[data-attr-row]');
    const voted = el.dataset.voted === '' ? null : +el.dataset.voted;
    $('[data-attr-input]', row).value = voted ?? 5;
    $('[data-attr-input]', row).classList.add('unset');
    $('[data-attr-val]', row).textContent = fmt(voted);
    $('[data-attr-src]', row).textContent = voted != null ? 'votos' : '—';
  },
  'share-card': el => shareCard(el.dataset.id),
  'pick-photo': el => { editingPhoto = el.dataset.src; refreshPhotoPreview(); },
  'clear-photo': () => { editingPhoto = ''; refreshPhotoPreview(); },
  'upload-photo': () => $('#file-photo').click(),
  'save-player': el => {
    const name = $('#f-name').value.replace(/\s+/g, ' ').trim();
    if (!name) return toast('Digite o nome');
    const id = el.dataset.id;
    const dup = state.players.find(p => normName(p.name) === normName(name) && p.id !== id);
    if (dup) return toast('Já existe um jogador com esse nome');
    if (editingNota != null) {
      const left = r05(budgetTotal() - attrSum());
      if (left !== 0) return toast(left > 0 ? `Distribua os pontos: sobram ${fmt(left, 1)}` : `Passou ${fmt(-left, 1)} pontos do total`);
    }
    const data = { name, position: $('#f-pos').value, position2: $('#f-pos2').value, photo: editingPhoto, active: $('#f-active').checked, attrsManual: { ...editingAttrs }, notaManual: editingNota };
    if (data.position2 === data.position) data.position2 = '';
    if (id && !player(id)) { closeModal(); render(); return toast('Esse jogador foi excluído por outra pessoa'); }
    if (id) Object.assign(player(id), data);
    else state.players.push({ id: uid(), ...data });
    save(); closeModal(); render(); toast('Salvo');
  },
  'delete-player': el => {
    const p = player(el.dataset.id);
    if (!confirm(`Excluir ${p.name}? Nota, gols e assistências dele também serão apagados.\n(Dica: para só tirar das listas, desmarque “Ativo”.)`)) return;
    state.players = state.players.filter(x => x.id !== p.id);
    for (const b of Object.values(state.votes)) delete b[p.id];
    for (const m of state.matches) {
      delete m.stats[p.id];
      if (m.teams) m.teams = m.teams.map(t => t.filter(x => x !== p.id));
    }
    state.presence = state.presence.filter(x => x !== p.id);
    if (state.game) for (const k of ['players', 'goleiros', 'espera', 'paid']) state.game[k] = (state.game[k] || []).filter(x => x !== p.id);
    if (state.lastDraw) state.lastDraw.teams = state.lastDraw.teams.map(t => t.filter(x => x !== p.id));
    delete state.votes['p:' + p.id];
    save(); closeModal(); render();
  },

  'import-list': () => { const prev = $('#modal .box') && importDraft ? importDraft.text : ''; openImportModal(); if (prev) $('#imp-text').value = prev; },
  'import-parse': () => {
    const text = $('#imp-text').value;
    const g = parseWhatsList(text);
    if (!g.players.length && !g.goleiros.length) return toast('Não achei a “Lista:” com os nomes');
    // 1ª passada: nome exato, apelido salvo ou primeiro nome; 2ª passada: nomes parecidos para quem sobrou
    const used = new Set();
    const items = ['players', 'goleiros', 'espera'].flatMap(k => g[k]);
    for (const fuzzy of [false, true]) for (const it of items) {
      if (it.id) continue;
      const r = matchListName(it.name, used, fuzzy);
      if (r.id || fuzzy) Object.assign(it, r);
      if (r.id) used.add(r.id);
    }
    importDraft = { ...g, text };
    renderImportPreview();
  },
  'import-confirm': () => confirmImport(),
  'clear-game': () => {
    if (!confirm('Limpar a lista importada? (a presença marcada continua)')) return;
    state.game = null; save(); render();
  },
  'presence-all': () => { state.presence = activePlayers().map(p => p.id); save(); render(); },
  'presence-none': () => { state.presence = []; save(); render(); },
  draw: () => {
    const R = computeRatings();
    // só jogadores de linha entram; goleiros ficam fixos
    const all = drawPool();
    const plan = drawPlan(all.length);
    if (!plan || plan.sizes.length < 2) return toast('Marque jogadores de linha suficientes para pelo menos 2 times');
    const playing = all.slice(0, all.length - plan.out);
    const out = all.slice(all.length - plan.out);
    const list = playing.map(id => {
      const p = player(id);
      // goleiro cadastrado que veio na lista de linha joga na linha: vale a posição secundária
      const isGkReg = p.position === 'Goleiro';
      return { id, position: isGkReg ? p.position2 : p.position, position2: isGkReg ? '' : p.position2, nota: R[id].nota ?? DEFAULT_NOTA, attrs: R[id].attrs };
    });
    const sol = balanceTeams(list, plan.sizes, { balPos: state.ui.balPos, balAttr: state.ui.balAttr });
    state.lastDraw = { teams: sol.ids, out, gk: [], goleiros: gameGoalies(), espera: [...(state.game?.espera || [])], perTeam: state.ui.perTeam || 0, key: sol.key, at: Date.now() };
    save();
    $('#draw-result').innerHTML = renderDraw();
    $('#draw-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  'copy-teams': () => {
    const R = computeRatings();
    const d = new Date(state.lastDraw.at);
    const g = state.game, gk = state.lastDraw.gk || [];
    let txt = g ? `⚽ *${g.title || 'Racha'}* — ${fmtGameDate(g)}${g.local ? `\n📍 ${g.local}` : ''}\n`
      : `⚽ *RACHA ${group.name.toUpperCase()}* — ${d.toLocaleDateString('pt-BR')}\n`;
    const goleiros = (state.lastDraw.goleiros || []).map(player).filter(Boolean);
    if (goleiros.length) txt += `\n🧤 *Goleiros:* ${goleiros.map(p => p.name).join(' e ')}\n`;
    state.lastDraw.teams.forEach((ids, i) => {
      const c = TEAM_COLORS[i % TEAM_COLORS.length];
      const ps = ids.map(player).filter(Boolean).sort((a, b) => POSITIONS.indexOf(gamePos(a, gk)) - POSITIONS.indexOf(gamePos(b, gk)));
      txt += `\n${c.emoji} *Time ${c.name}* (média ${fmt(avg(ps.map(p => R[p.id].nota ?? DEFAULT_NOTA)), 1)})\n`;
      txt += ps.map(p => { const pos = gamePos(p, gk); return `• ${p.name}${pos ? ` (${POS_SHORT[pos]})` : ''}`; }).join('\n') + '\n';
    });
    const out = (state.lastDraw.out || []).map(player).filter(Boolean);
    if (out.length) txt += `\n⏳ *De fora / próximos*\n${out.map(p => `• ${p.name}`).join('\n')}\n`;
    const espera = (state.lastDraw.espera || []).map(player).filter(Boolean);
    if (espera.length) txt += `\n📝 *Lista de espera*\n${espera.map((p, i) => `${i + 1}. ${p.name}`).join('\n')}\n`;
    navigator.clipboard.writeText(txt).then(() => toast('Copiado!'), () => { prompt('Copie o texto:', txt); });
  },
  'draw-to-match': () => {
    const stats = {};
    const goleiros = (state.lastDraw.goleiros || []).filter(id => player(id));
    for (const id of [...state.lastDraw.teams.flat(), ...goleiros]) stats[id] = { g: 0, a: 0, played: true };
    const g = state.game;
    const extra = g ? { ...(g.title ? { title: g.title } : {}), ...(g.date ? { date: g.date } : {}), local: g.local || '', time: g.time || '' } : {};
    const m = newMatch({ teams: state.lastDraw.teams.map(t => [...t]), goleiros, stats, ...extra });
    state.ui.tab = 'rachas';
    save(); render(); window.scrollTo(0, 0);
    toast(`${m.title} criado`);
  },

  'new-match': () => { newMatch(); save(); render(); window.scrollTo(0, 0); },
  'open-match': el => { state.ui.matchId = el.dataset.id; state.ui.tab = 'rachas'; save(); render(); window.scrollTo(0, 0); },
  'close-match': () => { state.ui.matchId = ''; save(); render(); window.scrollTo(0, 0); },
  'save-match': () => { save(); state.ui.matchId = ''; save(); render(); window.scrollTo(0, 0); toast('Racha salvo'); },
  'delete-match': () => {
    const m = match(state.ui.matchId);
    if (!m || !confirm(`Excluir "${m.title}" (${fmtDate(m.date)})? Os gols e assistências dele saem da artilharia.`)) return;
    state.matches = state.matches.filter(x => x.id !== m.id);
    state.ui.matchId = '';
    if (state.ui.period === 'm:' + m.id) state.ui.period = 'all';
    save(); render();
  },
  stat: el => {
    const m = match(state.ui.matchId);
    if (!m) return;
    const { id, k } = el.dataset;
    const r = m.stats[id] = m.stats[id] || { g: 0, a: 0, played: false };
    r[k] = Math.max(0, (r[k] || 0) + +el.dataset.d);
    if (r[k] > 0) r.played = true;
    save();
    const row = el.closest('.prow');
    $(`[data-n="${k}"]`, row).textContent = r[k];
    $('input[type=checkbox]', row).checked = playedIn(r);
    updateMatchSummary();
  },

  'export-menu': openExportModal,
  'export-pdf': () => exportPDF(),
  'export-sheet': () => { exportSheet(); closeModal(); },
  'export-text': () => exportText(),
  'export-json': () => {
    const { ui, ...data } = state;
    download(`copia-de-seguranca-${group.id}-${today()}.json`, JSON.stringify(data, null, 1));
    closeModal();
    toast('Cópia de segurança baixada');
  },
  'import-json': () => $('#file-json').click(),
  'reset-notes': () => {
    const nManual = state.players.filter(p => p.notaManual != null || Object.keys(p.attrsManual || {}).length).length;
    if (!confirm(`Zerar as notas de todos os jogadores de "${group.name}"?\n\nApaga a nota e as habilidades de ${nManual} jogador(es). Jogadores, fotos, posições, rachas, gols e assistências continuam.`)) return;
    state.votes = {};
    for (const p of state.players) { delete p.notaManual; delete p.attrsManual; }
    save(); render(); toast('Notas zeradas');
  },
  'restore-local': () => {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(bkpKey(group.id))); } catch { /* corrompido */ }
    if (!data || !Array.isArray(data.players)) { localStorage.removeItem(bkpKey(group.id)); return render(); }
    const when = data.savedAt ? ` (guardados em ${new Date(data.savedAt).toLocaleString('pt-BR')})` : '';
    if (!confirm(`Trocar os dados da nuvem pelos deste aparelho${when}?\n\n${data.players.length} jogadores e ${(data.matches || []).length} racha(s). Isso vale para todo mundo.`)) return;
    const d = defaultState();
    state = migrate({ ...d, ...data, ui: state.ui });
    delete state.savedAt;
    localStorage.removeItem(bkpKey(group.id));
    save(); render(); toast('Dados recuperados');
  },
  'discard-local': () => {
    if (!confirm('Descartar os dados guardados deste aparelho? Fica valendo o que está na nuvem.')) return;
    localStorage.removeItem(bkpKey(group.id)); render();
  },
  reset: () => {
    if (!confirm(cloud.on ? `Apagar TODOS os dados de "${group.name}" para todo mundo? (Exporte um backup antes!)` : 'Apagar TODOS os dados deste navegador? (Exporte um backup antes!)')) return;
    const keepSeed = group.seed && confirm('Recarregar a lista inicial de jogadores?');
    state = defaultState();
    if (keepSeed && window.SEED) applySeed(state, window.SEED);
    save(); render();
  },
};

function updatePresenceInfo() {
  const order = drawPool();
  const gk = gameGoalies();
  $('#presence-count').textContent = order.length;
  $('#per-team').textContent = perTeamTxt(order.length);
  if ($('#bar-count')) { $('#bar-count').textContent = order.length; $('#bar-per-team').textContent = perTeamTxt(order.length); }
  $$('[data-arrival]').forEach(el => {
    const i = order.indexOf(el.dataset.arrival);
    el.textContent = gk.includes(el.dataset.arrival) ? '🧤' : i >= 0 ? `${i + 1}º` : '';
  });
}

function newMatch(extra = {}) {
  const date = today();
  const sameDay = state.matches.filter(m => m.date === date).length;
  const m = {
    id: uid(), date, title: `Racha ${fmtDate(date).slice(0, 5)}${sameDay ? ` (${sameDay + 1})` : ''}`,
    teams: null, stats: {}, createdAt: Date.now(), ...extra,
  };
  state.matches.push(m);
  state.ui.matchId = m.id;
  return m;
}

function updateMatchSummary() {
  const m = match(state.ui.matchId);
  if (!m) return;
  const t = matchTotals(m);
  $('#match-summary').textContent = `${t.played} jogaram · ${t.g} gols · ${t.a} assist.`;
  (m.teams || []).forEach((ids, i) => {
    const el = $(`[data-team-goals="${i}"]`);
    if (el) el.textContent = ids.reduce((s, id) => s + (m.stats[id]?.g || 0), 0);
  });
}

/* ---------------- ações (change) ---------------- */

const changes = {
  nTeams: el => { state.ui.nTeams = +el.value; save(); updatePresenceInfo(); },
  perTeam: el => { state.ui.perTeam = +el.value; save(); updatePresenceInfo(); },
  balPos: el => { state.ui.balPos = el.checked; save(); },
  balAttr: el => { state.ui.balAttr = el.checked; save(); },
  presence: el => {
    const id = el.dataset.id;
    state.presence = state.presence.filter(x => x !== id);
    if (el.checked) state.presence.push(id);
    save();
    updatePresenceInfo();
  },
  matchDate: el => { const m = match(state.ui.matchId); if (m && el.value) { m.date = el.value; save(); } },
  matchTitle: el => { const m = match(state.ui.matchId); if (m) { m.title = el.value.trim() || `Racha ${fmtDate(m.date)}`; el.value = m.title; save(); } },
  played: el => {
    const m = match(state.ui.matchId);
    if (!m) return;
    const r = m.stats[el.dataset.id] = m.stats[el.dataset.id] || { g: 0, a: 0, played: false };
    r.played = el.checked;
    if (!el.checked && (r.g || r.a)) { el.checked = true; r.played = true; toast('Zere gols/assistências antes'); }
    if (!playedIn(r)) delete m.stats[el.dataset.id];
    save(); updateMatchSummary();
  },
  period: el => { state.ui.period = el.value; save(); render(); },
  profile: el => { state.ui.profile = el.value; save(); render(); },
  profilePeriod: el => { state.ui.profilePeriod = el.value; save(); render(); },
};

/* ---------------- render / eventos ---------------- */

/* ---------------- página inicial: escolher ou criar um racha ---------------- */

function groupSummary(g) {
  if (cloud.summary && cloud.summary[g.id]) return cloud.summary[g.id];
  let data = null;
  try { data = JSON.parse(localStorage.getItem(groupKey(g.id))); } catch { /* sem dados */ }
  if (!data) return { players: g.seed && window.SEED ? window.SEED.players.length : 0, matches: 0, last: null };
  const matches = Array.isArray(data.matches) ? data.matches : [];
  const last = matches.map(m => m.date).sort().pop() || null;
  return { players: (data.players || []).length, matches: matches.length, last };
}

function homeView() {
  return `
  <h1 class="page-title" style="margin-top:6px">Escolha o racha</h1>
  <p class="muted" style="margin-top:-4px">Cada racha tem os próprios jogadores, notas, sorteios e jogos.</p>
  <div class="group-list">
    ${groups.map(g => {
      const sm = groupSummary(g);
      return `
      <div class="group-card" data-action="open-group" data-id="${g.id}">
        <div class="group-badge">${esc((g.badge || g.name).slice(0, 2).toUpperCase())}</div>
        <div class="info">
          <div class="group-name">${esc(g.name)}</div>
          <div class="muted small">${sm.players} jogadores · ${sm.matches} racha(s) salvos${sm.last ? ` · último ${fmtDate(sm.last)}` : ''}</div>
        </div>
        <button class="btn icon" data-action="rename-group" data-id="${g.id}" title="Renomear">✏️</button>
        <button class="btn icon" data-action="delete-group" data-id="${g.id}" title="Excluir">🗑️</button>
      </div>`;
    }).join('')}
    <button class="group-card new" data-action="new-group">
      <div class="group-badge">+</div>
      <div class="info"><div class="group-name">Criar novo racha</div><div class="muted small">começa vazio: cadastre jogadores ou cole a lista do WhatsApp</div></div>
    </button>
  </div>
  <p class="muted small" style="margin-top:18px">Dica: dentro de um racha, o endereço da página (com <b>#g=…</b>) abre direto nele. Salve nos favoritos ou mande no grupo.</p>`;
}

function boot() {
  const m = location.hash.match(/g=([\w-]+)/);
  group = m ? groups.find(g => g.id === m[1]) || null : null;
  state = group ? load() : null;
  document.body.classList.toggle('home', !group);
  $('#brand-name').textContent = group ? group.name : 'Rachas';
  document.title = group ? `Racha ${group.name}` : 'Rachas';
  closeModal();
  render();
  window.scrollTo(0, 0);
  if (group) cloudOpen();
  else if (cloud.on) loadSummary().then(() => { if (!group) render(); });
}
window.addEventListener('hashchange', boot);

function render() {
  if (!group) { $('#view').innerHTML = homeView(); return; }
  const tab = views[state.ui.tab] ? state.ui.tab : 'jogadores';
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#view').innerHTML = views[tab]();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) {
    if (e.target.id === 'modal') closeModal();
    return;
  }
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el && changes[el.dataset.change]) changes[el.dataset.change](el, e);
});

// filtro de busca sem redesenhar a tela (e sliders de habilidade no modal)
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.notaInput !== undefined) {
    const wasOn = editingNota != null;
    editingNota = +el.value;
    el.classList.remove('unset');
    $('#nota-val').textContent = fmt(editingNota);
    $('#nota-src').textContent = 'definida';
    // ao ligar ou mudar a nota, as habilidades acompanham proporcionalmente
    rescaleToBudget();
    if (!wasOn) $('#skills-box').classList.add('budget-on');
    updateBudgetUI();
    return;
  }
  if (el.dataset.attrInput) {
    const k = el.dataset.attrInput;
    let v = +el.value;
    if (editingNota != null) {
      // não deixa passar do total de pontos: para subir aqui, tire de outra habilidade
      const others = attrSum() - (editingAttrs[k] ?? 0);
      v = clampAttr(Math.min(v, r05(budgetTotal() - others)));
      el.value = v;
    }
    editingAttrs[k] = v;
    updateBudgetUI();
    return;
  }
  if (!el.dataset.filter) return;
  const q = normName(el.value);
  $$(el.dataset.filter).forEach(row => row.classList.toggle('hidden', !!q && !row.dataset.name.includes(q)));
});

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

$('#file-json').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.players)) throw new Error('formato inválido');
    if (!confirm(`Restaurar esta cópia de segurança (${data.players.length} jogadores)?\n\nOs dados atuais${cloud.on ? ', para todo mundo,' : ''} serão substituídos pelos do arquivo.`)) return;
    const d = defaultState();
    state = migrate({ ...d, ...data, ui: { ...d.ui, tab: state.ui.tab } });
    save(); render(); toast('Cópia de segurança restaurada');
  } catch (err) { alert('Arquivo inválido: ' + err.message); }
});

$('#file-photo').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { editingPhoto = await resizeImage(f); refreshPhotoPreview(); }
  catch { toast('Não foi possível ler a imagem'); }
});

boot();
cloudInit();
