"use strict";
// 실시간 대결: 접속자 목록(presence), 랜덤 매칭, 친구 초대, 진행 상황 중계.
// 서버→클라이언트는 SSE(/api/stream), 클라이언트→서버는 POST(/api/duel/*)를 씁니다. 모두 메모리에만 저장합니다.
const crypto = require("crypto");

const STD = { digits: 2, type: "random", ops: ["+", "-", "×", "÷"] };   // 랜덤 매칭 고정 설정
const TYPES = ["basic", "blank", "mixed", "random"];
const OPS = ["+", "-", "×", "÷"];
const INVITE_MS = 30_000, MAX_SCORE = 30_000, QUESTIONS = 10;

const clients = new Map();      // userKey → { key, name, res, status: idle|queue|match, match, hb }
const invites = new Map();      // id → { id, from, to, cfg, timer }
const matches = new Map();      // id → { id, players:[a,b], scores:{}, done:{} }
let queue = [];                 // 대기 중인 userKey

const sse = (c, event, data) => { try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch {} };
const byName = name => [...clients.values()].find(c => c.name.toLowerCase() === String(name).toLowerCase());

function broadcastPresence() {
  const all = [...clients.values()];
  for (const c of all) {
    sse(c, "presence", {
      online: all.length,                                                         // 전체 접속자 수 (나 포함)
      others: all.filter(o => o !== c && o.status === "idle").map(o => o.name),   // 초대 가능한 사람
      queued: queue.filter(k => k !== c.key).length,                              // 매칭 대기 중인 사람 수
    });
  }
}

function validCfg(cfg) {
  if (!cfg || ![1, 2, 3].includes(cfg.digits) || !TYPES.includes(cfg.type)) return null;
  if (!Array.isArray(cfg.ops) || !cfg.ops.length || !cfg.ops.every(o => OPS.includes(o))) return null;
  return { digits: cfg.digits, type: cfg.type, ops: OPS.filter(o => cfg.ops.includes(o)) };
}

/* ---------- 대기열 / 초대 ---------- */
function leaveQueue(key) { queue = queue.filter(k => k !== key); }
function dropInvites(key) {                          // 이 사용자와 얽힌 초대를 모두 취소
  for (const inv of [...invites.values()]) {
    if (inv.from !== key && inv.to !== key) continue;
    clearTimeout(inv.timer); invites.delete(inv.id);
    if (inv.from === key) { const t = clients.get(inv.to); if (t) sse(t, "invite_cancel", { id: inv.id }); }
    else { const f = clients.get(inv.from); if (f) sse(f, "invite_result", { ok: false, reason: "상대가 접속을 종료했어요." }); }
  }
}

/* ---------- 매치 ---------- */
function createMatch(aKey, bKey, cfg) {
  const a = clients.get(aKey), b = clients.get(bKey);
  const m = { id: crypto.randomBytes(8).toString("hex"), players: [aKey, bKey], scores: {}, done: {} };
  matches.set(m.id, m);
  const seed = crypto.randomInt(1, 1_000_000_000);
  for (const [me, op] of [[a, b], [b, a]]) {
    leaveQueue(me.key); dropInvites(me.key);
    me.status = "match"; me.match = m;
    sse(me, "match", { id: m.id, seed, cfg, opponent: op.name });
  }
  broadcastPresence();
}
const otherOf = (m, key) => clients.get(m.players.find(k => k !== key));
function finishMatch(m) {
  for (const k of m.players) { const c = clients.get(k); if (c) { c.status = "idle"; c.match = null; } }
  matches.delete(m.id);
  broadcastPresence();
}
function leaveMatch(c) {                             // 나가거나 연결이 끊김 → 상대에게 알림
  const m = c.match; if (!m) return;
  const other = otherOf(m, c.key);
  if (other) sse(other, "opp_left", {});
  finishMatch(m);
}

/* ---------- 연결 ---------- */
function drop(c) {
  clearInterval(c.hb);
  if (clients.get(c.key) === c) clients.delete(c.key);
  leaveQueue(c.key); dropInvites(c.key); leaveMatch(c);
  try { c.res.end(); } catch {}
  broadcastPresence();
}
function stream(req, res, user) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  });
  res.write("retry: 3000\n\n");
  const old = clients.get(user.key);
  if (old) { sse(old, "replaced", {}); drop(old); }  // 같은 계정의 새 연결이 이전 연결을 대체 (이전 탭은 재연결 중단)
  const c = { key: user.key, name: user.name, res, status: "idle", match: null, hb: null };
  c.hb = setInterval(() => { try { res.write(": hb\n\n"); } catch {} }, 20_000);
  clients.set(user.key, c);
  req.on("close", () => { if (clients.get(user.key) === c) drop(c); });
  sse(c, "hello", { name: c.name });
  broadcastPresence();
}

/* ---------- 요청 처리 ---------- */
async function handle(req, res, url, user, { readBody, send, fail }) {
  if (!user) return fail(res, 401, "로그인이 필요해요.");
  const p = url.pathname;
  if (p === "/api/stream" && req.method === "GET") return stream(req, res, user);
  if (req.method !== "POST") return fail(res, 405, "허용되지 않는 요청이에요.");
  const c = clients.get(user.key);
  if (!c) return fail(res, 409, "실시간 연결이 없어요. 페이지를 새로고침해 주세요.");
  const body = await readBody(req);
  const ok = () => send(res, 200, { ok: true });

  switch (p) {
    case "/api/duel/queue": {
      if (c.status !== "idle") return fail(res, 409, "이미 대기 중이거나 대결 중이에요.");
      const peer = queue.map(k => clients.get(k)).find(o => o && o.key !== c.key);
      if (peer) { createMatch(peer.key, c.key, STD); return ok(); }
      dropInvites(c.key); queue.push(c.key); c.status = "queue"; broadcastPresence();
      return ok();
    }
    case "/api/duel/cancel": {                       // 매칭 대기 + 내가 보낸 초대 취소
      if (c.status === "queue") { leaveQueue(c.key); c.status = "idle"; }
      for (const inv of [...invites.values()]) if (inv.from === c.key) {
        clearTimeout(inv.timer); invites.delete(inv.id);
        const t = clients.get(inv.to); if (t) sse(t, "invite_cancel", { id: inv.id });
      }
      broadcastPresence(); return ok();
    }
    case "/api/duel/invite": {
      const cfg = validCfg(body.cfg), t = byName(body.to);
      if (!cfg) return fail(res, 400, "설정이 올바르지 않아요.");
      if (!t || t.key === c.key) return fail(res, 404, "그 사용자는 접속 중이 아니에요.");
      if (c.status !== "idle" || t.status !== "idle") return fail(res, 409, "지금은 초대할 수 없는 상태예요.");
      if ([...invites.values()].some(i => i.from === c.key)) return fail(res, 409, "이미 초대를 보냈어요.");
      const id = crypto.randomBytes(6).toString("hex");
      const timer = setTimeout(() => {
        if (!invites.delete(id)) return;
        sse(c, "invite_result", { ok: false, reason: "응답이 없어 초대가 만료됐어요." });
        sse(t, "invite_cancel", { id });
      }, INVITE_MS);
      invites.set(id, { id, from: c.key, to: t.key, cfg, timer });
      sse(t, "invite", { id, from: c.name, cfg });
      return send(res, 200, { id });
    }
    case "/api/duel/respond": {
      const inv = invites.get(String(body.id));
      if (!inv || inv.to !== c.key) return fail(res, 404, "만료되었거나 없는 초대예요.");
      clearTimeout(inv.timer); invites.delete(inv.id);
      const from = clients.get(inv.from);
      if (!from) return fail(res, 409, "초대한 사람이 나갔어요.");
      if (body.accept !== true) {
        sse(from, "invite_result", { ok: false, reason: body.reason === "busy" ? "상대가 게임 중이에요." : "상대가 거절했어요." });
        return ok();
      }
      if (from.status !== "idle" || c.status !== "idle") return fail(res, 409, "지금은 시작할 수 없는 상태예요.");
      createMatch(inv.from, c.key, inv.cfg);
      return ok();
    }
    case "/api/duel/progress":
    case "/api/duel/finish": {
      const m = c.match;
      if (!m || m.id !== body.id) return fail(res, 404, "진행 중인 대결이 아니에요.");
      const score = body.score, final = p.endsWith("finish");
      if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) return fail(res, 400, "점수가 올바르지 않아요.");
      const progress = final ? QUESTIONS : body.progress;
      if (!Number.isInteger(progress) || progress < 0 || progress > QUESTIONS) return fail(res, 400, "진행도가 올바르지 않아요.");
      m.scores[c.key] = score;
      const other = otherOf(m, c.key);
      if (other) sse(other, final ? "opp_done" : "opp", { progress, score });
      if (final) { m.done[c.key] = true; if (m.players.every(k => m.done[k])) finishMatch(m); }
      return ok();
    }
    case "/api/duel/leave": {
      if (c.match && c.match.id === body.id) leaveMatch(c);
      return ok();
    }
  }
  return fail(res, 404, "없는 API예요.");
}

module.exports = { handle };
