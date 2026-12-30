"use strict";
/* 계정(로그인/가입)과 랭킹. server.js 없이 파일로 열면 비활성화됩니다. */

const hasServer = location.protocol.startsWith("http");
const auth = { token: "", name: "", online: false };
let lastResult = null;                              // 방금 끝난 게임 {board, score} (로그인 후 재등록용)
try { auth.token = localStorage.getItem("mm_token") || ""; } catch {}

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(auth.token ? { Authorization: "Bearer " + auth.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "오류가 발생했어요."), { status: r.status });
  return j;
}

/* ---------- 로그인 상태 ---------- */
function setSession(token, name) {
  auth.token = token; auth.name = name;
  try { token ? localStorage.setItem("mm_token", token) : localStorage.removeItem("mm_token"); } catch {}
  renderAcct();
  onAuthChanged();                                  // duel.js: 실시간 연결 열기/닫기
}
function renderAcct() {
  const a = $("acct");
  if (!hasServer) { a.textContent = "서버 없이 실행 중 (랭킹 불가)"; return; }
  if (!auth.online) { a.textContent = "서버에 연결할 수 없음"; return; }
  if (auth.name) { a.innerHTML = `<span>${esc(auth.name)}</span><button class="link" id="logout">로그아웃</button>`; $("logout").onclick = logout; }
  else { a.innerHTML = `<button class="link" id="openAuth">로그인 / 가입</button>`; $("openAuth").onclick = openAuth; }
}
async function initAuth() {
  if (!hasServer) return renderAcct();
  try { const me = await api("/api/me"); auth.online = true; auth.name = me.name; }
  catch (e) { if (e.status) { auth.online = true; if (auth.token) setSession("", ""); } }   // 서버는 살아있고 토큰만 무효
  renderAcct();
  onAuthChanged();
}
async function logout() { try { await api("/api/logout", {}); } catch {} setSession("", ""); }

function openAuth() { $("auErr").textContent = ""; go("auth"); $("auName").focus(); }
async function authSubmit(kind) {
  const username = $("auName").value.trim(), password = $("auPw").value;
  $("auErr").textContent = "";
  try {
    const r = await api(kind === "login" ? "/api/login" : "/api/signup", { username, password });
    setSession(r.token, r.name); $("auPw").value = "";
    const to = backTo.auth;
    goBack("auth");
    if (to === "result" && lastResult) submitRank(lastResult.board, lastResult.score);   // 방금 점수를 바로 등록
  } catch (e) { $("auErr").textContent = e.message; }
}

/* ---------- 랭킹 보드 ---------- */
const RK_MODES = Object.keys(MODES).filter(m => MODES[m].ranked);
const WITH_OPTS = ["attack", "survival", "invaders"];       // 자릿수/유형별로 보드가 나뉘는 모드
const boardFor = (m, d, t) => m === "ladder" ? "ladder" : m === "daily" ? "daily:" + dateSeed() : `${m}:d${d}:${t}`;

// 현재 플레이 설정이 랭킹 대상이면 보드 이름, 아니면 null (연산 4개를 모두 쓴 경우만)
function rankBoard() {
  const m = cfg.mode;
  if (!MODES[m].ranked) return null;
  if (WITH_OPTS.includes(m) && cfg.ops.length !== ALL_OPS.length) return null;
  return boardFor(m, cfg.digits, cfg.type);
}

const rk = { mode: "attack", digits: 2, type: "basic" };
let rkReq = 0;

function initRanking() {
  fillChips("rkMode", RK_MODES.map(m => [m, MODES[m].name, ""]));
  fillChips("rkDigits", DIGIT_ITEMS);
  fillChips("rkType", TYPE_ITEMS);
  bindChips("rkMode", rk, "mode", false, renderRanking);
  bindChips("rkDigits", rk, "digits", false, renderRanking);
  bindChips("rkType", rk, "type", false, renderRanking);
}
function openRanking(mode) {                        // 현재 설정을 기본 선택으로 열기
  if (mode && RK_MODES.includes(mode)) { rk.mode = mode; rk.digits = cfg.digits; rk.type = cfg.type; }
  go("ranking");
}
async function renderRanking() {
  syncChips("rkMode", rk, "mode", false);
  syncChips("rkDigits", rk, "digits", false);
  syncChips("rkType", rk, "type", false);
  const withOpts = WITH_OPTS.includes(rk.mode);
  $("rkDigitsBox").classList.toggle("hidden", !withOpts);
  $("rkTypeBox").classList.toggle("hidden", !withOpts);

  const body = $("rkBody"), my = ++rkReq;
  if (!hasServer || !auth.online) { body.textContent = "랭킹은 서버(start.bat)로 실행했을 때만 볼 수 있어요."; return; }
  body.textContent = "불러오는 중...";
  try {
    const r = await api("/api/ranking?board=" + encodeURIComponent(boardFor(rk.mode, rk.digits, rk.type)));
    if (my !== rkReq) return;                       // 그 사이 다른 보드를 선택했으면 무시
    const note = withOpts ? "연산 4개를 모두 선택한 기록만 등록됩니다." : "";
    body.innerHTML = (r.top.length
      ? `<table><tr><th>순위</th><th>이름</th><th>점수</th></tr>${r.top.map(x =>
          `<tr class="${x.me ? "me" : ""}"><td>${x.rank}</td><td>${esc(x.name)}</td><td>${x.score}</td></tr>`).join("")}</table>`
      : "아직 기록이 없어요. 첫 기록을 남겨보세요.")
      + (r.me && r.me.rank > 20 ? `<p class="hint">내 순위: ${r.me.rank}위 (${r.me.score}점)</p>` : "")
      + `<p class="hint">참가자 ${r.total}명${auth.name ? "" : " · 로그인하면 기록이 등록됩니다"}${note ? " · " + note : ""}</p>`;
  } catch (e) { if (my === rkReq) body.textContent = e.message; }
}

async function submitRank(board, score) {
  const box = $("rRank"); box.textContent = "";
  if (!board || !auth.online || score <= 0) return;
  if (!auth.name) {
    box.innerHTML = `랭킹에 기록하려면 <button class="link" id="rkLogin">로그인</button>하세요.`;
    $("rkLogin").onclick = openAuth; return;
  }
  try {
    const r = await api("/api/score", { board, score });
    box.textContent = `랭킹 ${r.rank}위 / ${r.total}명 · 내 최고 ${r.best}점${r.improved ? " (갱신)" : ""}`;
  } catch (e) {
    box.textContent = "랭킹 등록 실패: " + e.message;
    if (e.status === 401) setSession("", "");
  }
}
