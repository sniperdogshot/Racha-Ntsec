'use strict';

/* =========================================================
   Sincronização com o Supabase (opcional — veja js/config.js)

   Cada jogador, racha salvo e a lista do jogo é uma linha da tabela
   racha_items. O app só manda o que mudou, então duas pessoas mexendo
   em jogadores diferentes ao mesmo tempo não apagam o trabalho uma da
   outra. O navegador continua guardando uma cópia (abre rápido e
   funciona sem internet); a nuvem é quem manda.
   ========================================================= */

const CLOUD_TABLE = 'racha_items';
const GROUPS_GID = '_rachas';                       // linhas com a lista de rachas
const META_KEYS = ['presence', 'lastDraw', 'game']; // partes do estado que não são listas

const cloud = {
  on: false, db: null,
  gid: null, ready: false,   // racha aberto e se ele já veio da nuvem
  gready: false,             // lista de rachas já veio da nuvem
  synced: new Map(),         // "tipo:id" -> texto canônico do que está na nuvem (racha aberto)
  gsynced: new Map(),        // idem, lista de rachas
  summary: null,             // resumo de cada racha para a página inicial
  dirtyView: false,          // chegou mudança enquanto alguém digitava: redesenha depois
  subscribed: false,
};

(function setupCloud() {
  const c = window.RACHA_CLOUD || {};
  if (!c.url || !c.key || !window.supabase) return;
  try {
    cloud.db = window.supabase.createClient(c.url, c.key, { auth: { persistSession: false, autoRefreshToken: false } });
    cloud.on = true;
  } catch (e) { console.error('Supabase:', e); }
})();

// JSON com as chaves em ordem: o Postgres (jsonb) reordena as chaves, isso deixa a comparação estável
function canon(v) {
  if (v === undefined || v === null) return 'null';
  if (typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
}
const splitKey = key => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)]; };

function stateItems(s) {
  const m = new Map();
  for (const p of s.players) m.set(`player:${p.id}`, p);
  for (const x of s.matches) m.set(`match:${x.id}`, x);
  for (const k of META_KEYS) m.set(`meta:${k}`, s[k] ?? null);
  return m;
}
const groupItems = () => new Map(groups.map(g => [`group:${g.id}`, g]));

function applyItem(s, kind, id, data) {
  if (kind === 'player' || kind === 'match') {
    const arr = kind === 'player' ? s.players : s.matches;
    const i = arr.findIndex(x => x.id === id);
    if (data == null) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = data;
    else arr.push(data);
  } else if (kind === 'meta' && META_KEYS.includes(id)) s[id] = data ?? null;
}

function setSync(st) {
  cloud.status = st;
  const el = document.getElementById('sync');
  if (!el) return;
  el.className = `sync ${st}`;
  el.textContent = { sync: '⟳', ok: '☁️', err: '⚠️ offline' }[st] || '';
  el.title = {
    sync: 'Sincronizando…',
    ok: 'Online: todo mundo vê as mesmas notas e rachas',
    err: 'Sem conexão com a nuvem. O que você mudar fica neste aparelho e é enviado quando a conexão voltar.',
  }[st] || '';
}

/* ---------- envio (só o que mudou) ---------- */

async function pushItems(gid, items, synced) {
  const up = [], del = [], prev = new Map();
  const now = new Date().toISOString();
  for (const [key, val] of items) {
    const c = canon(val);
    if (synced.get(key) === c) continue;
    prev.set(key, synced.get(key)); synced.set(key, c);
    const [kind, item_id] = splitKey(key);
    up.push({ group_id: gid, kind, item_id, data: val ?? null, updated_at: now });
  }
  for (const key of [...synced.keys()]) {
    if (items.has(key)) continue;
    prev.set(key, synced.get(key)); synced.delete(key);
    del.push(splitKey(key));
  }
  if (!up.length && !del.length) return true;
  setSync('sync');
  try {
    for (let i = 0; i < up.length; i += 100) {
      const { error } = await cloud.db.from(CLOUD_TABLE).upsert(up.slice(i, i + 100));
      if (error) throw error;
    }
    const byKind = {};
    for (const [kind, id] of del) (byKind[kind] = byKind[kind] || []).push(id);
    for (const [kind, ids] of Object.entries(byKind)) {
      const { error } = await cloud.db.from(CLOUD_TABLE).delete().eq('group_id', gid).eq('kind', kind).in('item_id', ids);
      if (error) throw error;
    }
    setSync('ok');
    return true;
  } catch (e) {
    console.error('Supabase (envio):', e);
    for (const [k, v] of prev) { if (v === undefined) synced.delete(k); else synced.set(k, v); }
    setSync('err');
    return false;
  }
}

// uma fila para o racha aberto e outra para a lista de rachas; espera um pouco para juntar cliques seguidos
const queues = {
  state: {
    can: () => cloud.ready && group && state && group.id === cloud.gid,
    run: () => pushItems(cloud.gid, stateItems(state), cloud.synced),
  },
  groups: {
    can: () => cloud.gready,
    run: () => pushItems(GROUPS_GID, groupItems(), cloud.gsynced),
  },
};

function queuePush(name, delay = 400) {
  const q = queues[name];
  if (!cloud.on || !q.can()) return;
  clearTimeout(q.timer);
  q.timer = setTimeout(() => flushQueue(name), delay);
}

async function flushQueue(name) {
  const q = queues[name];
  clearTimeout(q.timer);
  if (!cloud.on || !q.can()) return;
  if (q.busy) { q.again = true; return; }
  q.busy = true;
  const ok = await q.run();
  q.busy = false;
  if (q.again) { q.again = false; queuePush(name, 0); }
  else if (!ok) queuePush(name, 5000); // tenta de novo daqui a pouco
}

const cloudSave = () => queuePush('state');
const cloudSaveGroups = () => queuePush('groups');

// ao fechar ou trocar de aba no celular, manda na hora o que estiver esperando
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { flushQueue('state'); flushQueue('groups'); }
});

/* ---------- leitura ---------- */

async function fetchRows(gid) {
  const { data, error } = await cloud.db.from(CLOUD_TABLE)
    .select('kind,item_id,data').eq('group_id', gid).order('created_at').range(0, 9999);
  if (error) throw error;
  return data || [];
}

const bkpKey = id => `racha-bkp-${id}`;
const cloudFlagKey = id => `racha-cloud-${id}`;

// abre o racha atual na nuvem: baixa tudo e passa a usar a versão de lá
async function cloudOpen() {
  if (!cloud.on || !group) return;
  const g = group;
  cloud.gid = g.id; cloud.ready = false; cloud.synced = new Map();
  setSync('sync');
  let rows;
  try { rows = await fetchRows(g.id); }
  catch (e) {
    console.error('Supabase (leitura):', e);
    setSync('err');
    setTimeout(() => { if (group && group.id === g.id && !cloud.ready) cloudOpen(); }, 8000);
    return;
  }
  if (!group || group.id !== g.id) return; // trocou de racha enquanto baixava
  const flag = cloudFlagKey(g.id);

  if (!rows.length) {
    // nuvem vazia: este aparelho é o primeiro, manda o que tem
    cloud.ready = true;
    localStorage.setItem(flag, '1');
    await flushQueue('state');
    return;
  }

  const s = defaultState();
  s.ui = state.ui;
  for (const r of rows) {
    applyItem(s, r.kind, r.item_id, r.data);
    cloud.synced.set(`${r.kind}:${r.item_id}`, canon(r.data));
  }

  // primeira vez deste aparelho na nuvem: se ele tinha notas/rachas diferentes, guarda para poder recuperar
  if (!localStorage.getItem(flag)) {
    const mine = stateItems(state);
    const hasWork = state.players.some(p => p.notaManual != null) || state.matches.length > 0;
    const differs = mine.size !== cloud.synced.size || [...mine].some(([k, v]) => cloud.synced.get(k) !== canon(v));
    if (hasWork && differs) {
      const { ui, ...data } = state;
      try { localStorage.setItem(bkpKey(g.id), JSON.stringify({ ...data, savedAt: Date.now() })); } catch { /* sem espaço */ }
    }
    localStorage.setItem(flag, '1');
  }

  state = migrate(s);
  cloud.ready = true;
  saveLocal();
  cloudSave(); // se a migração mudou algo (ex.: posições antigas), já grava na nuvem
  setSync('ok');
  viewChanged();
}

// lista de rachas e assinatura de mudanças em tempo real (uma vez, ao abrir o site)
async function cloudInit() {
  if (!cloud.on) return;
  subscribeCloud();
  let rows;
  try { rows = await fetchRows(GROUPS_GID); }
  catch (e) {
    console.error('Supabase (rachas):', e);
    setSync('err');
    setTimeout(cloudInit, 8000);
    return;
  }
  const remote = rows.map(r => r.data).filter(g => g && g.id);
  for (const r of rows) cloud.gsynced.set(`${r.kind}:${r.item_id}`, canon(r.data));
  if (remote.length) {
    // na primeira vez, rachas que só existiam neste aparelho sobem junto; depois disso a nuvem manda
    const first = !localStorage.getItem(cloudFlagKey(GROUPS_GID));
    const extra = first ? groups.filter(g => !remote.some(x => x.id === g.id)) : [];
    groups = [...remote, ...extra];
    saveGroupsLocal();
  }
  localStorage.setItem(cloudFlagKey(GROUPS_GID), '1');
  cloud.gready = true;
  flushQueue('groups');

  if (group) {
    const g = groups.find(x => x.id === group.id);
    if (g) { group = g; $('#brand-name').textContent = g.name; }
  } else if (/g=/.test(location.hash)) {
    boot(); // link de um racha criado em outro aparelho: agora ele existe
    return;
  }
  if (!group) { await loadSummary(); if (!group) render(); }
}

async function loadSummary() {
  if (!cloud.on) return;
  const { data, error } = await cloud.db.from(CLOUD_TABLE)
    .select('group_id,kind,date:data->>date').in('kind', ['player', 'match']).range(0, 49999);
  if (error) { console.error(error); return; }
  const sum = {};
  for (const r of data) {
    const s = sum[r.group_id] = sum[r.group_id] || { players: 0, matches: 0, last: null };
    if (r.kind === 'player') s.players++;
    else { s.matches++; if (r.date && (!s.last || r.date > s.last)) s.last = r.date; }
  }
  cloud.summary = sum;
}

async function cloudDeleteGroup(id) {
  if (!cloud.on) return;
  const { error } = await cloud.db.from(CLOUD_TABLE).delete().eq('group_id', id);
  if (error) { console.error(error); toast('Não foi possível apagar na nuvem'); }
  localStorage.removeItem(cloudFlagKey(id));
}

/* ---------- tempo real ---------- */

function subscribeCloud() {
  if (cloud.ch) return;
  const on = ev => ({ event: ev, schema: 'public', table: CLOUD_TABLE });
  cloud.ch = cloud.db.channel('racha-items')
    .on('postgres_changes', on('INSERT'), onRemote)
    .on('postgres_changes', on('UPDATE'), onRemote)
    .on('postgres_changes', on('DELETE'), onRemote)
    .subscribe(st => {
      if (st === 'SUBSCRIBED') {
        // reconectou: pode ter perdido avisos, então baixa de novo
        if (cloud.subscribed && group && cloud.ready) cloudOpen();
        cloud.subscribed = true;
        if (cloud.status === 'err') setSync('ok');
      } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setSync('err');
    });
}

function onRemote(p) {
  const del = p.eventType === 'DELETE';
  const r = del ? p.old : p.new;
  if (!r || !r.group_id || !r.kind) return;
  const key = `${r.kind}:${r.item_id}`;
  const c = del ? undefined : canon(r.data);

  if (r.group_id === GROUPS_GID) {
    if (!cloud.gready || cloud.gsynced.get(key) === c) return;
    if (del) cloud.gsynced.delete(key); else cloud.gsynced.set(key, c);
    const i = groups.findIndex(g => g.id === r.item_id);
    if (del) { if (i >= 0) groups.splice(i, 1); }
    else if (i >= 0) groups[i] = r.data;
    else groups.push(r.data);
    saveGroupsLocal();
    if (group && group.id === r.item_id) {
      if (del) { location.hash = ''; toast('Este racha foi excluído por outra pessoa'); return; }
      group = groups.find(g => g.id === r.item_id);
      $('#brand-name').textContent = group.name;
    }
    if (!group) viewChanged();
    return;
  }

  if (!group || r.group_id !== group.id) { cloud.summary = null; if (!group) loadSummary().then(() => !group && viewChanged()); return; }
  if (!cloud.ready || cloud.synced.get(key) === c) return; // eco do que este aparelho mesmo mandou
  if (del) cloud.synced.delete(key); else cloud.synced.set(key, c);
  applyItem(state, r.kind, r.item_id, del ? null : r.data);
  saveLocal();
  viewChanged();
}

// redesenha sem atrapalhar quem está digitando ou com uma janela aberta
function viewChanged() {
  const modalOpen = !$('#modal').classList.contains('hidden');
  const a = document.activeElement;
  const typing = a && a.closest && a.closest('#view') && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea');
  if (modalOpen || typing) { cloud.dirtyView = true; return; }
  cloud.dirtyView = false;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function flushDirtyView() {
  if (cloud.dirtyView) setTimeout(viewChanged, 0);
}
document.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('#view')) setTimeout(flushDirtyView, 50); });
