"use strict";
// mental health (암산 게임) 서버. 외부 패키지 없이 Node.js만으로 동작합니다.
// 실행: node server.js  →  http://localhost:3000
// 환경변수: PORT(포트), HOST(바인딩 주소), DATA_DIR(data.json 저장 폴더)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const duel = require("./duel");

const PORT = Number(process.env.PORT) || 3000;
// 호스팅 서비스는 PORT를 넣어주고 0.0.0.0 바인딩을 요구함. 로컬 실행(PORT 없음)은 이 PC에서만 접속.
const HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const DATA_DIR = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
const DATA = path.join(DATA_DIR, "data.json");
const INDEX = path.join(__dirname, "index.html");
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_USERS = 5000;

/* ---------- 저장소 (JSON 파일, 원자적 저장) ---------- */
let db = { users: {}, sessions: {}, boards: {} };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA, "utf8"))); } catch {}
function save() {
  const tmp = DATA + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA);
}

/* ---------- 유틸 ---------- */
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString("hex");
const USER_RE = /^[A-Za-z0-9가-힣_]{2,12}$/;
const today = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

function send(res, code, body, type = "application/json; charset=utf-8", cache = "no-store") {
  res.writeHead(code, {
    "Content-Type": type, "Cache-Control": cache, "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const fail = (res, code, msg) => send(res, code, { error: msg });

function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", c => { n += c.length; if (n > 10_000) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || "{}")); } catch { reject(new Error("bad json")); } });
    req.on("error", reject);
  });
}

/* ---------- 인증 ---------- */
function newSession(userKey) {
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[sha(token)] = { user: userKey, exp: Date.now() + SESSION_MS };
  return token;
}
function authUser(req, queryToken) {
  // EventSource는 헤더를 못 보내므로 /api/stream만 쿼리 토큰을 허용
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || "") || /^()([a-f0-9]{64})$/.exec(queryToken || "");
  if (!m) return null;
  const s = db.sessions[sha(m[m.length - 1])];
  if (!s || s.exp < Date.now()) return null;
  return db.users[s.user] ? { key: s.user, ...db.users[s.user] } : null;
}
const fails = new Map();   // 로그인 실패 제한: ip|user → {n, until}
function throttled(k) { const f = fails.get(k); return f && f.until > Date.now(); }
function noteFail(k) {
  const f = fails.get(k) || { n: 0, until: 0 };
  f.n++; if (f.n >= 5) { f.until = Date.now() + 60_000; f.n = 0; }
  fails.set(k, f);
}

/* ---------- 랭킹 ---------- */
const BOARD_RE = /^(?:(?:attack|survival|invaders):d[123]:(?:basic|blank|mixed|random)|ladder|daily:\d{8})$/;
function boardOk(b) {
  if (typeof b !== "string" || !BOARD_RE.test(b)) return false;
  if (b.startsWith("daily:")) {                       // 어제~내일 사이 날짜만 허용 (시간대 차이 고려)
    const n = Number(b.slice(6)), t = today();
    const toDate = v => new Date(Math.floor(v / 10000), Math.floor(v / 100) % 100 - 1, v % 100).getTime();
    return Math.abs(toDate(n) - toDate(t)) <= 86_400_000;
  }
  return true;
}
const maxScore = b => b.startsWith("daily:") ? 30_000 : 100_000;
function sorted(board) {
  return Object.entries(db.boards[board] || {})
    .map(([k, v]) => ({ key: k, ...v }))
    .sort((a, b) => b.score - a.score || a.at - b.at);
}
const lastSubmit = new Map();

async function api(req, res, url) {
  const p = url.pathname, ip = req.socket.remoteAddress;

  if (p === "/api/stream" || p.startsWith("/api/duel/"))
    return duel.handle(req, res, url, authUser(req, p === "/api/stream" ? url.searchParams.get("t") : null), { readBody, send, fail });

  if (req.method === "POST" && (p === "/api/signup" || p === "/api/login")) {
    const { username, password } = await readBody(req);
    if (typeof username !== "string" || typeof password !== "string") return fail(res, 400, "입력이 올바르지 않습니다.");
    const key = username.toLowerCase();
    if (p === "/api/signup") {
      if (!USER_RE.test(username)) return fail(res, 400, "아이디는 2~12자의 한글, 영문, 숫자, _ 만 쓸 수 있어요.");
      if (password.length < 6 || password.length > 64) return fail(res, 400, "비밀번호는 6~64자여야 해요.");
      if (db.users[key]) return fail(res, 409, "이미 사용 중인 아이디예요.");
      if (Object.keys(db.users).length >= MAX_USERS) return fail(res, 503, "가입 인원이 가득 찼어요.");
      const salt = crypto.randomBytes(16).toString("hex");
      db.users[key] = { name: username, salt, hash: hashPw(password, salt), created: Date.now() };
      const token = newSession(key); save();
      return send(res, 200, { token, name: username });
    }
    const fk = `${ip}|${key}`;
    if (throttled(fk)) return fail(res, 429, "시도가 너무 많아요. 1분 뒤에 다시 해주세요.");
    const u = db.users[key];
    const okPw = u && crypto.timingSafeEqual(Buffer.from(hashPw(password, u.salt), "hex"), Buffer.from(u.hash, "hex"));
    if (!okPw) { noteFail(fk); return fail(res, 401, "아이디 또는 비밀번호가 맞지 않아요."); }
    fails.delete(fk);
    const token = newSession(key); save();
    return send(res, 200, { token, name: u.name });
  }

  if (req.method === "GET" && p === "/api/me") {
    const u = authUser(req);
    return u ? send(res, 200, { name: u.name }) : fail(res, 401, "로그인이 필요해요.");
  }

  if (req.method === "POST" && p === "/api/logout") {
    const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || "");
    if (m && db.sessions[sha(m[1])]) { delete db.sessions[sha(m[1])]; save(); }
    return send(res, 200, { ok: true });
  }

  if (req.method === "POST" && p === "/api/score") {
    const u = authUser(req);
    if (!u) return fail(res, 401, "로그인이 필요해요.");
    const { board, score } = await readBody(req);
    if (!boardOk(board)) return fail(res, 400, "잘못된 랭킹 종류예요.");
    if (!Number.isInteger(score) || score < 0 || score > maxScore(board)) return fail(res, 400, "점수가 올바르지 않아요.");
    const last = lastSubmit.get(u.key) || 0;
    if (Date.now() - last < 3000) return fail(res, 429, "너무 빠르게 기록을 보내고 있어요.");
    lastSubmit.set(u.key, Date.now());
    const b = (db.boards[board] ||= {});
    const prev = b[u.key];
    const improved = !prev || score > prev.score;
    if (improved) { b[u.key] = { name: u.name, score, at: Date.now() }; save(); }
    const list = sorted(board);
    return send(res, 200, { improved, best: b[u.key].score, rank: list.findIndex(x => x.key === u.key) + 1, total: list.length });
  }

  if (req.method === "GET" && p === "/api/ranking") {
    const board = url.searchParams.get("board");
    if (!boardOk(board)) return fail(res, 400, "잘못된 랭킹 종류예요.");
    const list = sorted(board), me = authUser(req);
    const i = me ? list.findIndex(x => x.key === me.key) : -1;
    return send(res, 200, {
      top: list.slice(0, 20).map((x, n) => ({ rank: n + 1, name: x.name, score: x.score, me: !!me && x.key === me.key })),
      me: i >= 0 ? { rank: i + 1, score: list[i].score } : null, total: list.length,
    });
  }
  return fail(res, 404, "없는 API예요.");
}

// 정해진 정적 파일만 제공 (경로 문자 제한으로 디렉터리 탈출 차단)
function staticFile(p) {
  if (p === "/" || p === "/index.html") return { path: INDEX, type: "text/html; charset=utf-8" };
  if (p === "/style.css") return { path: path.join(__dirname, "style.css"), type: "text/css; charset=utf-8" };
  const m = /^\/js\/([a-z]+\.js)$/.exec(p);
  if (m) {
    const f = path.join(__dirname, "js", m[1]);
    if (fs.existsSync(f)) return { path: f, type: "text/javascript; charset=utf-8" };
  }
  const fm = /^\/fonts\/(Pretendard-[A-Za-z]+\.subset\.woff2)$/.exec(p);
  if (fm) {
    const f = path.join(__dirname, "fonts", fm[1]);
    if (fs.existsSync(f)) return { path: f, type: "font/woff2", cache: "public, max-age=604800" };
  }
  return null;
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    if (req.method === "GET") {
      const file = staticFile(url.pathname);
      if (file) return send(res, 200, fs.readFileSync(file.path), file.type, file.cache);
    }
    return fail(res, 404, "Not found");
  } catch (e) {
    return fail(res, e.message === "too large" ? 413 : 400, e.message === "too large" ? "요청이 너무 커요." : "잘못된 요청이에요.");
  }
}).listen(PORT, HOST, () => console.log(`mental health 서버: http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`));
