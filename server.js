'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('./engine');

// Durable room snapshots live in Supabase. Keep the service-role key server-side only.
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const PERSISTENCE_ENABLED = !!(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
const ROOM_TABLE = 'game_runtime_rooms';
let persistenceWarningShown = false;
async function dbRequest(method, query, payload) {
  if (!PERSISTENCE_ENABLED) return null;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${ROOM_TABLE}${query || ''}`, {
    method, headers: { apikey: SUPABASE_SERVICE_ROLE_KEY,
      ...(SUPABASE_SERVICE_ROLE_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } : {}),
      'Content-Type': 'application/json', Prefer: method === 'POST' ? 'resolution=merge-duplicates,return=minimal' : 'return=representation' },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Supabase room storage error (${response.status}): ${(await response.text()).slice(0, 300)}`);
  if (response.status === 204) return [];
  const text = await response.text(); return text ? JSON.parse(text) : [];
}
function serializeRoom(room) { return { code: room.code, mode: room.mode, pub: room.pub, used: room.used, match: room.match, rounds: room.rounds, seats: room.seats, state: room.state, log: room.log }; }
function restoreRoom(data) { const r = data.room_state; if (!r || !validCode(r.code) || !Array.isArray(r.seats)) return null; return r; }
async function hydrateRooms() {
  if (!PERSISTENCE_ENABLED) { if (!persistenceWarningShown) { console.warn('Room persistence disabled: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Render.'); persistenceWarningShown = true; } return; }
  const rows = await dbRequest('GET', '?select=room_code,room_state&expires_at=gt.' + encodeURIComponent(new Date().toISOString()) + '&limit=500');
  for (const row of rows || []) { const room = restoreRoom(row); if (room && !rooms.has(room.code)) {
    // A process restart must not consume players' turn clocks while nobody can reconnect.
    if (room.state && !room.state.over) { room.state.pausedAt = now(); for (const player of room.seats) if (player) { player.disconnectedAt = now(); player.seen = now() - OFFLINE_AFTER - 1; } }
    rooms.set(room.code, room);
  } }
}
async function persistRoom(room) {
  if (!PERSISTENCE_ENABLED || !room) return;
  const status = room.state ? (room.state.over ? 'finished' : 'playing') : 'waiting';
  await dbRequest('POST', '?on_conflict=room_code', [{ room_code: room.code, mode: room.mode, is_public: room.pub, status, room_state: serializeRoom(room), updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + ROOM_IDLE).toISOString() }]);
}
async function deletePersistedRoom(code) { if (PERSISTENCE_ENABLED && validCode(code)) await dbRequest('DELETE', '?room_code=eq.' + encodeURIComponent(code)); }

// Active rooms are cached in memory and durable snapshots are stored in Supabase.
// The snapshot layer is restored on startup and before matchmaking / room access.
const rooms = new Map();
const MAX_ROOMS = 500;
const BODY_LIMIT = 24 * 1024;
const OFFLINE_AFTER = 20_000;
const RECONNECT_GRACE = 180_000;
const ROOM_IDLE = 60 * 60 * 1000;
const MODES = new Set(['1v1', '2v2', 'classic', 'baazi']);
const now = () => Date.now();
const team = seat => seat % 2;
const cleanName = value => String(value || 'Player').replace(/[<>"'&]/g, '').trim().slice(0, 18) || 'Player';
const cleanPid = value => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
const cleanUid = value => String(value || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80);
const samePlayer = (player, pid, uid) => !!player && (uid ? player.uid === uid : (!!pid && !player.uid && player.pid === pid));
const validCode = value => /^[A-F0-9]{6}$/i.test(String(value || ''));

function moves(state, player) {
  return E.visible(state, player).flatMap(card => E.legal(state, player, card).map(move => ({ card, move })));
}
function total(room, side) {
  return room.rounds.reduce((sum, round) => sum + round[side], 0) +
    (room.state && !room.state.done ? E.score(room.state, side) : 0);
}
function finishRound(room) {
  const state = room.state;
  if (!state || !state.over || state.done) return;
  if (state.loser == null) {
    const failed = [0, 1].filter(side => E.seepCount(state, side) > 0 && E.cardScore(state, side) < 25);
    if (failed.length === 1) { state.loser = failed[0]; state.reason = 'seep'; }
  }
  room.rounds.push([E.score(state, 0), E.score(state, 1)]);
  state.done = true;
}
function matchEnded(room) {
  const state = room.state;
  if (!state || !state.over) return false;
  finishRound(room);
  return state.loser != null ||
    (room.mode === 'classic' ? room.rounds.length >= 5 :
      room.mode === 'baazi' ? Math.abs(total(room, 0) - total(room, 1)) >= 100 : true);
}
function deal(room) {
  finishRound(room);
  if (!room.state || matchEnded(room)) {
    room.rounds = [];
    room.match += 1;
  }
  room.state = E.newGame(undefined, undefined, room.seats.length);
  room.log = [];
  room.used = now();
}
function createRoom(mode, isPublic) {
  if (rooms.size >= MAX_ROOMS) prune();
  if (rooms.size >= MAX_ROOMS) throw new Error('सर्वर भरा हुआ है');
  let code;
  do { code = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
  const room = {
    code, mode, pub: !!isPublic, used: now(), match: 0, rounds: [],
    seats: Array(mode === '1v1' ? 2 : 4).fill(null), state: null, log: []
  };
  rooms.set(code, room);
  return room;
}
function seatPlayer(room, seat, name, pid, uid) {
  if (pid || uid) {
    if (room.seats.some(player => samePlayer(player, pid, uid))) throw new Error('आप पहले से इस रूम में बैठे हैं');
  }
  if (!Number.isInteger(seat) || seat < 0 || seat >= room.seats.length) throw new Error('गलत सीट');
  if (room.seats[seat]) throw new Error('यह सीट खाली नहीं है');
  if (room.state) throw new Error('गेम शुरू हो चुका है');
  const player = { name, pid, uid: uid || null, token: crypto.randomUUID(), seen: now(), disconnectedAt: null, mic: false, mail: [] };
  room.seats[seat] = player;
  room.used = now();
  if (room.pub && room.seats.every(Boolean)) deal(room);
  return { player, seat };
}
function snapshot(room, seat) {
  finishRound(room);
  const state = room.state;
  const timestamp = now();
  const base = {
    pub: room.pub, mode: room.mode, n: room.seats.length, match: room.match,
    code: room.code, me: seat,
    names: room.seats.map(player => player ? player.name : null),
    offline: room.seats.map(player => !!player && timestamp - player.seen > OFFLINE_AFTER),
    reconnectLeft: room.seats.map(player => {
      if (!player) return 0;
      const disconnectedAt = player.disconnectedAt || (timestamp - player.seen > OFFLINE_AFTER ? player.seen + OFFLINE_AFTER : 0);
      return disconnectedAt ? Math.max(0, Math.ceil((RECONNECT_GRACE - (timestamp - disconnectedAt)) / 1000)) : 0;
    }),
    log: room.log.map(entry => ({ p: entry.p, c: E.deck().find(card => card.id === entry.c) || null, type: entry.type, v: entry.v, text: entry.text })), mics: room.seats.map(player => !!(player && player.mic && timestamp - player.seen <= OFFLINE_AFTER)),
    mail: room.seats[seat] ? room.seats[seat].mail.splice(0, 12) : []
  };
  if (!state) return base;
  const ended = matchEnded(room);
  return {
    ...base, turn: state.turn, call: state.call, over: state.over, loser: state.loser, reason: state.reason || null,
    end: ended, rounds: room.rounds, winner: state.loser != null ? 1 - state.loser :
      total(room, 0) === total(room, 1) ? -1 : total(room, 0) > total(room, 1) ? 0 : 1,
    left: Math.max(0, Math.ceil((state.deadline - timestamp) / 1000)),
    score: [E.score(state, 0), E.score(state, 1)],
    cardPoints: [E.cardScore(state, 0), E.cardScore(state, 1)],
    seepCount: [E.seepCount(state, 0), E.seepCount(state, 1)],
    seepBonus: [E.seepBonus(state, 0), E.seepBonus(state, 1)],
    total: [total(room, 0), total(room, 1)], floor: state.call ? state.floor : [],
    houses: state.houses.map(house => ({ v: house.v, teams: house.teams, pakka: house.groups.length > 1, count: house.groups.reduce((n, group) => n + group.length, 0) })),
    counts: state.hands.map(hand => hand.length), hand: E.visible(state, seat),
    calls: seat === 0 && !state.call && !state.over ? E.calls(state) : [],
    moves: !state.over ? moves(state, seat).map(({ card, move }) => ({ c: card.id, type: move.type, text: move.text, v: move.v })) : []
  };
}
function prune() {
  const timestamp = now();
  for (const [code, room] of rooms) {
    if (room.state) continue;
    room.seats = room.seats.map(player => player && timestamp - player.seen > RECONNECT_GRACE ? null : player);
    if (room.pub ? room.seats.every(player => !player) : !room.seats[0]) rooms.delete(code);
  }
}
function touch(room, seat) {
  const player = room.seats[seat];
  player.seen = now();
  player.disconnectedAt = null;
  room.used = now();
}
async function verifiedUid(body) {
  const claimed = cleanUid(body.uid);
  const token = String(body.access_token || '');
  if (!claimed && !token) return '';
  if (!token || !SUPABASE_ANON_KEY || !SUPABASE_URL) throw new Error('Please sign in again to verify your account');
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('Account verification failed. Please sign in again.');
  const user = await response.json();
  const verified = cleanUid(user && user.id);
  if (!verified || (claimed && claimed !== verified)) throw new Error('Account identity verification failed');
  return verified;
}

function act(body) {
  const action = String(body.a || '');
  const name = cleanName(body.name);
  const pid = cleanPid(body.pid);
  const uid = cleanUid(body._verifiedUid || '');
  const mode = MODES.has(body.mode) ? body.mode : '2v2';

  if (action === 'create') {
    const room = createRoom(mode, false);
    const { player, seat } = seatPlayer(room, 0, name, pid, uid);
    return { token: player.token, ...snapshot(room, seat) };
  }
  if (action === 'find') {
    // Matchmaking is a single synchronous server operation: find an existing
    // public lobby first, then occupy its first free seat. Never create a new
    // lobby while a compatible waiting lobby still has capacity.
    // Reclaim the original seat before pruning stale lobby occupants. A player
    // returning within the reconnect grace must never be counted as a new seat.
    // Identity is global across rooms, not just within the selected mode.
    // A second tab/device must recover the existing seat instead of creating
    // another seat in a different public room. Google UID is the stable key
    // across devices; guest PID is the stable key on one browser.
    // A stable identity must not silently occupy seats in multiple public
    // lobbies (including a different game mode). Reuse its current seat only
    // when the requested mode matches; otherwise require the player to leave
    // the old waiting room / finish the active match first.
    const identityRoom = [...rooms.values()].find(item =>
      item.seats.some(player => samePlayer(player, pid, uid)) &&
      (now() - item.seats.find(player => samePlayer(player, pid, uid)).seen <= RECONNECT_GRACE ||
       (item.state && !matchEnded(item))));
    if (identityRoom) {
      if (identityRoom.mode !== mode) throw new Error('You are already in another room. Leave it before starting a different mode.');
      const seat = identityRoom.seats.findIndex(player => samePlayer(player, pid, uid));
      touch(identityRoom, seat);
      return { token: identityRoom.seats[seat].token, ...snapshot(identityRoom, seat) };
    }
    prune();

    // Fill the most-populated compatible lobby first. This prevents two
    // players who click Quick Match close together from being split into
    // separate waiting rooms, and also packs 2v2 lobbies before opening more.
    const candidates = [...rooms.values()]
      .filter(item => item.pub && item.mode === mode && !item.state &&
        item.seats.includes(null) && item.seats.some(Boolean))
      .sort((a, b) => {
        const occupiedA = a.seats.filter(Boolean).length;
        const occupiedB = b.seats.filter(Boolean).length;
        return occupiedB - occupiedA || a.used - b.used;
      });
    let room = candidates[0] || createRoom(mode, true);
    const seat = room.seats.indexOf(null);
    if (seat < 0) {
      // Defensive fallback: a full lobby must never accept another player.
      room = createRoom(mode, true);
      return (() => {
        const joined = seatPlayer(room, 0, name, pid, uid);
        return { token: joined.player.token, ...snapshot(room, joined.seat) };
      })();
    }
    const { player } = seatPlayer(room, seat, name, pid, uid);
    return { token: player.token, ...snapshot(room, seat) };
  }
  if (action === 'check') {
    const room = rooms.get(String(body.code || '').toUpperCase());
    return { alive: !!(room && room.state && !matchEnded(room) && room.seats.some(player => player && player.token === body.token)) };
  }

  const code = String(body.code || '').toUpperCase();
  if (!validCode(code)) throw new Error('गलत रूम कोड');
  const room = rooms.get(code);
  if (!room) throw new Error('रूम नहीं मिला');
  room.used = now();

  if (action === 'join') {
    if (room.pub) throw new Error('इस रूम में सीधे नहीं जुड़ सकते');
    if (room.state) throw new Error('गेम शुरू हो चुका है');
    const existingSeat = room.seats.findIndex(player => samePlayer(player, pid, uid));
    if (existingSeat >= 0) {
      const existing = room.seats[existingSeat];
      touch(room, existingSeat);
      return { token: existing.token, ...snapshot(room, existingSeat) };
    }
    let requestedSeat = Number(body.seat);
    if (!Number.isInteger(requestedSeat) || requestedSeat < 1 || requestedSeat >= room.seats.length) throw new Error('गलत सीट');
    if (room.seats[requestedSeat] && body.autoSeat === true) requestedSeat = room.seats.findIndex((player, index) => index > 0 && !player);
    if (requestedSeat < 1) throw new Error('यह सीट खाली नहीं है');
    const { player, seat } = seatPlayer(room, requestedSeat, name, pid, uid);
    return { token: player.token, ...snapshot(room, seat) };
  }

  const seat = room.seats.findIndex(player => player && player.token === body.token);
  if (seat < 0) throw new Error('आप इस रूम में नहीं हैं');
  touch(room, seat);
  const state = room.state;

  if (action === 'leave' && !state) {
    room.seats[seat] = null;
    if (!room.pub && seat === 0) rooms.delete(room.code);
    return { left: true };
  }
  if (action === 'mic') {
    room.seats[seat].mic = !!body.on;
    return { ok: true };
  }
  if (action === 'rtc') {
    const target = Number(body.to);
    const data = body.data;
    if (!Number.isInteger(target) || target < 0 || target >= room.seats.length || target === seat || !room.seats[target]) throw new Error('Voice recipient unavailable');
    if (!data || !['offer', 'answer', 'pranswer', 'rollback', 'candidate'].includes(data.type) || JSON.stringify(data).length > 16_000) throw new Error('Invalid voice signal');
    const inbox = room.seats[target].mail;
    if (inbox.length >= 12) inbox.shift();
    inbox.push({ from: seat, data });
    return { ok: true };
  }
  if (action === 'start') {
    if (seat !== 0) throw new Error('केवल होस्ट गेम शुरू कर सकता है');
    if (!room.seats.every(Boolean)) throw new Error('सभी खिलाड़ियों के आने का इंतज़ार करें');
    if (room.seats.some(player => now() - player.seen > OFFLINE_AFTER)) throw new Error('सभी खिलाड़ी ऑनलाइन होने चाहिए');
    if (!state || state.over) deal(room);
    return snapshot(room, seat);
  }
  if (room.pub && !room.state && room.seats.every(player => player && now() - player.seen <= 8_000)) deal(room);
  if (!room.state) return snapshot(room, seat);

  if (action === 'call') {
    if (seat !== 0 || state.over || state.call || !E.calls(state).includes(Number(body.v))) throw new Error('अमान्य कॉल');
    state.call = Number(body.v);
    state.deadline = now() + E.CFG.TURN * 1000;
    return snapshot(room, seat);
  }
  if (action === 'move') {
    if (state.over || state.turn !== seat) throw new Error('अभी आपकी चाल नहीं है');
    const available = moves(state, seat);
    const index = Number(body.n);
    const selected = Number.isInteger(index) ? available[index] : null;
    if (!selected || selected.card.id !== body.c) throw new Error('चाल बदल गई है, फिर से चुनें');
    E.apply(state, selected.card, selected.move);
    const captured = selected.move.type === 'collect' ? [...selected.move.groups.flat(), ...(selected.move.house ? selected.move.house.groups.flat() : [])] : [];
    room.log = [{ p: seat, c: selected.card.id, got: captured, type: selected.move.type, v: selected.move.v, text: selected.move.text }, ...room.log].slice(0, 6);
    return snapshot(room, seat);
  }
  if (action === 'state') return snapshot(room, seat);
  throw new Error('अज्ञात अनुरोध');
}

let lastPeriodicPersist = 0;
setInterval(() => {
  prune();
  const timestamp = now();
  if (PERSISTENCE_ENABLED && timestamp - lastPeriodicPersist >= 10_000) {
    lastPeriodicPersist = timestamp;
    for (const room of rooms.values()) {
      if (room.state && !room.state.over) {
        persistRoom(room).catch(error => console.error('Periodic room snapshot failed:', error.message));
      }
    }
  }
  for (const [code, room] of rooms) {
    if (timestamp - room.used > ROOM_IDLE) { rooms.delete(code); continue; }
    const state = room.state;
    if (!state || state.over) continue;
    const offlineSeats = [];
    room.seats.forEach((player, seat) => {
      if (!player) return;
      if (timestamp - player.seen > OFFLINE_AFTER) {
        if (!player.disconnectedAt) player.disconnectedAt = player.seen + OFFLINE_AFTER;
        offlineSeats.push({ player, seat });
      } else player.disconnectedAt = null;
    });
    const expired = offlineSeats.find(item => timestamp - item.player.disconnectedAt >= RECONNECT_GRACE);
    if (expired) {
      state.over = true;
      state.loser = team(expired.seat);
      state.reason = 'disconnect';
      continue;
    }
    if (offlineSeats.length) {
      if (!state.pausedAt) state.pausedAt = timestamp;
    } else if (state.pausedAt) {
      state.deadline += timestamp - state.pausedAt;
      delete state.pausedAt;
    }
    if (!state.pausedAt) E.tick(state, timestamp);
  }
}, 1000).unref();

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  }
  let body = '';
  req.on('data', chunk => {
    body += chunk;
    if (Buffer.byteLength(body) > BODY_LIMIT) {
      res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Request too large' }));
      req.destroy();
    }
  });
  req.on('end', async () => {
    if (res.writableEnded) return;
    try {
      const parsed = JSON.parse(body || '{}');
      parsed._verifiedUid = await verifiedUid(parsed);
      const output = act(parsed);
      if (parsed.a !== 'state' && parsed.a !== 'check' && output && output.code && rooms.has(output.code)) {
        persistRoom(rooms.get(output.code)).catch(error => console.error('Room save failed:', error.message));
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(output));
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: error && error.message ? error.message : 'Request failed' }));
    }
  });
});
// TURN credentials are supplied by the operator as short-lived provider credentials.
function publicIceConfig() {
  const urls = String(process.env.TURN_URLS || '').split(',').map(x => x.trim()).filter(Boolean);
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (urls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    iceServers.push({ urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  return { iceServers };
}
const originalHandler = server.listeners('request')[0];
server.removeAllListeners('request');
server.on('request', async (req, res) => {
  if (req.method !== 'POST') {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
        .replace('/*__SEEP_ICE_CONFIG__*/', `window.SEEP_ICE_CONFIG=${JSON.stringify(publicIceConfig())};`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(html);
    } catch (e) { res.writeHead(500); return res.end('Server error'); }
  }
  let body = '';
  req.on('data', chunk => { body += chunk; if (Buffer.byteLength(body) > BODY_LIMIT) { res.writeHead(413, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'Request too large' })); req.destroy(); } });
  req.on('end', async () => {
    if (res.writableEnded) return;
    let parsed;
    try {
      parsed = JSON.parse(body || '{}');
      parsed._verifiedUid = await verifiedUid(parsed);
      // Restore waiting public lobbies before matchmaking and a specific room before room actions.
      if (parsed.a === 'find' || parsed.a === 'check') await hydrateRooms();
      else if (validCode(String(parsed.code || '').toUpperCase()) && !rooms.has(String(parsed.code).toUpperCase())) {
        if (PERSISTENCE_ENABLED) {
          const rows = await dbRequest('GET', '?select=room_state&room_code=eq.' + encodeURIComponent(String(parsed.code).toUpperCase()) + '&limit=1');
          if (rows && rows[0]) { const room = restoreRoom(rows[0]); if (room) rooms.set(room.code, room); }
        }
      }
      const output = act(parsed);
      const code = String(output.code || parsed.code || '').toUpperCase();
      if (validCode(code) && rooms.has(code)) await persistRoom(rooms.get(code));
      if (output.left && validCode(String(parsed.code || '').toUpperCase())) {
        const remaining = rooms.get(String(parsed.code).toUpperCase());
        if (remaining) await persistRoom(remaining); else await deletePersistedRoom(String(parsed.code).toUpperCase());
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ...output, persistence: PERSISTENCE_ENABLED }));
    } catch (error) {
      const message = error && error.message ? error.message : 'Request failed';
      const english = { 'सर्वर भरा हुआ है':'Server is full', 'गलत रूम कोड':'Invalid room code', 'रूम नहीं मिला':'Room not found', 'गलत सीट':'Invalid seat', 'यह सीट खाली नहीं है':'That seat is not available', 'आप इस रूम में नहीं हैं':'You are not in this room', 'अभी आपकी चाल नहीं है':'It is not your turn', 'अमान्य कॉल':'Invalid call', 'केवल होस्ट गेम शुरू कर सकता है':'Only the host can start the game', 'सभी खिलाड़ियों के आने का इंतज़ार करें':'Waiting for all players', 'गेम शुरू हो चुका है':'The game has already started', 'आप पहले से इस रूम में बैठे हैं':'You are already in this room' };
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: parsed && parsed.lang === 'en' ? (english[message] || message) : message }));
    }
  });
});
// Bind the HTTP port immediately so Render's port scan succeeds.
// Supabase room restoration runs after the service is listening and must never
// prevent the web process from becoming healthy.
server.listen(Number(process.env.PORT) || 3000, '0.0.0.0', () => {
  console.log(`Seep King server listening on port ${process.env.PORT || 3000}`);
  hydrateRooms().catch(error => {
    console.error('Could not restore saved rooms:', error && error.message ? error.message : error);
  });
});
