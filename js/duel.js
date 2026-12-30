"use strict";
/* 대결: 상대 선택(AI / 같은 기기 / 랜덤 매칭 / 친구 초대), 실시간 연결, 진행 상황, 결과 */

/* ---------- 실시간 연결 (SSE) ---------- */
const online = { es: null, connected: false, replaced: false, count: 0, others: [], queued: 0 };

function connectOnline() {
  if (!hasServer || !auth.token || online.es || online.replaced) return;
  const es = new EventSource("/api/stream?t=" + encodeURIComponent(auth.token));
  online.es = es;
  es.addEventListener("hello", () => { online.connected = true; onlineChanged(); });
  es.addEventListener("presence", e => {
    const d = JSON.parse(e.data);
    online.count = d.online; online.others = d.others; online.queued = d.queued; onlineChanged();
  });
  es.addEventListener("replaced", () => {           // 같은 계정으로 다른 탭에서 접속함
    online.replaced = true; es.close(); online.es = null; online.connected = false; onlineChanged();
  });
  for (const ev of ["match", "invite", "invite_cancel", "invite_result", "opp", "opp_done", "opp_left"])
    es.addEventListener(ev, e => onlineEvent(ev, JSON.parse(e.data)));
  es.onerror = () => {                               // 브라우저가 자동 재연결. 완전히 닫혔으면(인증 실패 등) 정리
    online.connected = false;
    if (es.readyState === EventSource.CLOSED) online.es = null;
    onlineChanged();
  };
}
function disconnectOnline() {
  if (online.es) online.es.close();
  Object.assign(online, { es: null, connected: false, count: 0, others: [], queued: 0 });
  onlineChanged();
}
function onAuthChanged() { auth.name ? connectOnline() : (online.replaced = false, disconnectOnline()); }

function onlineChanged() {
  $("onlineLine").textContent = online.connected ? `· 접속 중 ${online.count}명` : "";
  if (current === "setup" && cfg.mode === "duel") renderDuelSetup();
  if (!online.connected) {
    if (current === "wait") { go("setup"); $("suMsg").textContent = "서버와 연결이 끊겼어요."; }
    if (duel && duel.kind === "online" && !duel.over) {
      duel.disconnected = true;
      if (current === "game") finish("disconnect"); else renderDuelResult();
    }
  }
}

/* ---------- 사람 대결 가능 여부 ---------- */
function personBlock() {                             // 사람 옵션을 막는 이유 (없으면 "")
  if (!hasServer) return "사람과 대결하려면 start.bat으로 서버를 실행하세요.";
  if (!auth.online) return "서버에 연결할 수 없어요.";
  if (!auth.name) return "login";
  if (online.replaced) return "다른 탭에서 접속 중이에요. 이 탭을 새로고침하면 여기서 접속합니다.";
  if (!online.connected) return "실시간 서버에 연결하는 중...";
  return "";
}
function oppAvailable(kind) {
  if (kind === "ai" || kind === "local") return true;
  if (personBlock()) return false;
  return kind === "random" ? online.others.length + online.queued > 0 : online.others.length > 0;
}

/* ---------- 설정 화면 (대결 부분) ---------- */
function renderDuelSetup() {
  const isDuel = cfg.mode === "duel";
  ["gOpp"].forEach(id => $(id).classList.toggle("hidden", !isDuel));
  if (!isDuel) {
    ["gAi", "gFriends", "randomNote"].forEach(id => $(id).classList.add("hidden"));
    $("go").classList.remove("hidden"); $("go").textContent = "시작";
    return;
  }
  if (!oppAvailable(cfg.opp)) cfg.opp = "ai";        // 고른 사람이 나가면 AI로 되돌림

  [...$("optOpp").children].forEach(c => {
    const k = c.dataset.v, off = !oppAvailable(k);
    c.classList.toggle("off", off);
    c.classList.toggle("on", cfg.opp === k);
    const sub = k === "random" ? (personBlock() ? "" : `대기 ${online.queued}명`)
              : k === "invite" ? (personBlock() ? "" : `접속 ${online.others.length}명`) : "";
    c.innerHTML = `${OPP_ITEMS.find(x => x[0] === k)[1]}${sub ? `<small>${sub}</small>` : ""}`;
  });

  const block = personBlock(), msg = $("oppMsg");
  if (block === "login") { msg.innerHTML = `사람과 대결하려면 <button class="link" id="oppLogin">로그인</button>하세요.`; $("oppLogin").onclick = openAuth; }
  else if (block) msg.textContent = block;
  else if (!online.others.length && !online.queued) msg.textContent = "지금 대결할 수 있는 사람이 없어요. 누군가 접속하면 사람 옵션이 열립니다.";
  else msg.textContent = "";

  const o = cfg.opp;
  $("gAi").classList.toggle("hidden", o !== "ai");
  syncChips("optAi", cfg, "aiLevel", false);
  $("gFriends").classList.toggle("hidden", o !== "invite");
  $("friendList").innerHTML = online.others.map(n =>
    `<div class="friend"><span>${esc(n)}</span><button class="btn" data-invite="${esc(n)}">초대</button></div>`).join("");
  $("randomNote").classList.toggle("hidden", o !== "random");
  const fixed = o === "random";                      // 랜덤 매칭은 설정 고정
  $("gDigits").classList.toggle("hidden", fixed);
  $("gOps").classList.toggle("hidden", fixed);
  $("gType").classList.toggle("hidden", fixed);
  $("go").classList.toggle("hidden", o === "invite");
  $("go").textContent = o === "ai" ? "AI와 대결 시작" : o === "random" ? "상대 찾기" : "시작";
}

/* ---------- 시작 ---------- */
function newQueue(seed, c) { return buildQueue(10, seed, c.digits, c.type, c.ops); }

function beginDuel() {
  $("suMsg").textContent = "";
  const seed = Math.floor(Math.random() * 1e9);
  if (cfg.opp === "local") {
    sessionQueue = newQueue(seed, cfg);
    duel = { kind: "local", p: 1, next: false, scores: [] };
    return startRound();
  }
  if (cfg.opp === "ai") {
    sessionQueue = newQueue(seed, cfg);
    const L = AI_LEVELS[cfg.aiLevel];
    duel = { kind: "ai", opp: `AI (${L.name})`, level: cfg.aiLevel, queue: sessionQueue, oppProg: 0, oppScore: 0, oppDone: false };
    return startRound();
  }
  if (cfg.opp === "random") return findRandom();
}

async function findRandom() {
  if (!oppAvailable("random")) return renderDuelSetup();
  try { await api("/api/duel/queue", {}); }
  catch (e) { $("suMsg").textContent = e.message; return; }
  showWait("상대를 찾는 중", "랜덤 매칭에 들어온 사람과 바로 연결됩니다.");
}
async function sendInvite(name) {
  $("suMsg").textContent = "";
  try { await api("/api/duel/invite", { to: name, cfg: { digits: cfg.digits, type: cfg.type, ops: cfg.ops } }); }
  catch (e) { $("suMsg").textContent = e.message; return; }
  showWait(`${name}님의 응답을 기다리는 중`, "30초 안에 수락하지 않으면 초대가 취소됩니다.");
}

let waitTimer = null;
function showWait(title, desc) {
  $("waitTitle").textContent = title;
  const t0 = Date.now();
  const upd = () => { $("waitDesc").textContent = `${desc} (${Math.floor((Date.now() - t0) / 1000)}초)`; };
  upd(); clearInterval(waitTimer); waitTimer = setInterval(upd, 1000);
  go("wait");
}
async function cancelWait() {
  clearInterval(waitTimer);
  try { await api("/api/duel/cancel", {}); } catch {}
  go("setup");
}

/* ---------- 서버 이벤트 ---------- */
let pendingInvite = null;

function onlineEvent(ev, d) {
  switch (ev) {
    case "match": {
      clearInterval(waitTimer); hideInvite();
      cfg.mode = "duel";
      stopAi();
      sessionQueue = newQueue(d.seed, d.cfg);
      duel = { kind: "online", id: d.id, opp: d.opponent, oppProg: 0, oppScore: 0, oppDone: false, oppLeft: false };
      return startRound();
    }
    case "invite": {
      const busy = current === "game" || current === "wait" || pendingInvite;
      if (busy) return api("/api/duel/respond", { id: d.id, accept: false, reason: "busy" }).catch(() => {});
      pendingInvite = d;
      $("inviteText").textContent =
        `${d.from}님의 대결 신청 · ${d.cfg.digits}자리 · ${TYPE_NAME[d.cfg.type]} · ${d.cfg.ops.join(" ")}`;
      $("inviteBar").classList.remove("hidden");
      beep(880, 0.12);
      return;
    }
    case "invite_cancel":
      if (pendingInvite && pendingInvite.id === d.id) hideInvite();
      return;
    case "invite_result":
      if (current === "wait") { clearInterval(waitTimer); go("setup"); $("suMsg").textContent = d.reason; }
      return;
    case "opp":
    case "opp_done":
      if (!duel || duel.kind !== "online") return;
      duel.oppProg = d.progress; duel.oppScore = d.score;
      if (ev === "opp_done") duel.oppDone = true;
      renderOpp(); renderDuelResult();
      return;
    case "opp_left":
      if (!duel || duel.kind !== "online" || duel.oppDone) return;
      duel.oppLeft = true; renderOpp();
      if (current === "game" && S && !S.finished) finish("oppLeft"); else renderDuelResult();
      return;
  }
}

function hideInvite() { pendingInvite = null; $("inviteBar").classList.add("hidden"); }
async function respondInvite(accept) {
  const inv = pendingInvite; hideInvite();
  if (!inv) return;
  try { await api("/api/duel/respond", { id: inv.id, accept }); }
  catch (e) { if (accept) alert(e.message); }
}

/* ---------- AI 상대 ---------- */
let aiTimer = null;
function stopAi() { clearTimeout(aiTimer); aiTimer = null; }
function runAi() {
  const L = AI_LEVELS[duel.level];
  let i = 0, combo = 0;
  const step = () => {
    if (!duel || duel.kind !== "ai" || duel.forfeit) return;
    const q = duel.queue[i];
    const scale = (q.digits === 1 ? 0.6 : q.digits === 2 ? 1 : 1.8) * q.factor;   // 어려운 문제는 오래 걸림
    const t = (L.t[0] + Math.random() * (L.t[1] - L.t[0])) * scale;
    aiTimer = setTimeout(() => {
      if (!duel || duel.kind !== "ai") return;
      if (Math.random() < L.acc) {
        combo++;
        const speed = Math.max(0, Math.round((8 - t) * 10));
        duel.oppScore += Math.round((100 * q.digits + speed) * q.factor * multiplier(combo));
      } else combo = 0;
      duel.oppProg = ++i;
      if (i >= duel.queue.length) duel.oppDone = true;
      renderOpp(); renderDuelResult();
      if (!duel.oppDone) step();
    }, t * 1000);
  };
  step();
}

/* ---------- 게임 엔진에서 부르는 함수 ---------- */
function duelStarted() { if (duel.kind === "ai") runAi(); }

function duelProgress(progress, score) {
  if (!duel || duel.kind !== "online" || duel.oppLeft) return;
  api("/api/duel/progress", { id: duel.id, progress, score }).catch(() => {});
}

function renderOpp() {
  if (!duel || duel.kind === "local") return;
  $("oppName").textContent = duel.opp;
  $("oppFill").style.width = duel.oppProg * 10 + "%";
  $("oppInfo").textContent = duel.oppLeft ? "나감" : duel.oppDone ? `완료 · ${duel.oppScore}점` : `${duel.oppProg}/10 · ${duel.oppScore}점`;
}

function duelFinished(score, reason) {
  if (duel.kind === "local") {
    duel.scores[duel.p - 1] = score;
    if (duel.p === 1) {
      duel.next = true;
      $("rTitle").textContent = "플레이어 1 완료";
      $("rGrade").textContent = "다음은 플레이어 2 차례입니다. 같은 문제를 풉니다.";
      $("again").textContent = "플레이어 2 시작";
    } else {
      const [a, b] = duel.scores;
      $("rTitle").textContent = a === b ? "무승부" : `플레이어 ${a > b ? 1 : 2} 승리`;
      $("rGrade").textContent = `1P ${a}점 · 2P ${b}점`;
      $("again").textContent = "새 대결";
    }
    return;
  }
  duel.over = true; duel.myScore = score;
  if (reason === "quit") duel.forfeit = true;
  if (duel.kind === "ai") { if (duel.forfeit) stopAi(); $("again").textContent = "다시 대결"; }
  if (duel.kind === "online") {
    $("again").textContent = "대결 설정으로";
    if (duel.forfeit) api("/api/duel/leave", { id: duel.id }).catch(() => {});
    else if (!duel.oppLeft && !duel.disconnected) api("/api/duel/finish", { id: duel.id, score: Math.min(score, 30000) }).catch(() => {});
  }
  renderDuelResult();
}

function renderDuelResult() {
  if (!duel || duel.kind === "local" || !duel.over || current !== "result") return;
  const me = duel.myScore, title = $("rTitle"), grade = $("rGrade");
  if (duel.forfeit) { title.textContent = "기권"; grade.textContent = `대결을 그만뒀어요. ${duel.opp}의 승리입니다.`; return; }
  if (duel.disconnected) { title.textContent = "연결 끊김"; grade.textContent = "서버와 연결이 끊겨 대결이 중단됐어요."; return; }
  if (duel.oppLeft) { title.textContent = "승리"; grade.textContent = `${duel.opp}님이 대결에서 나갔어요.`; return; }
  if (!duel.oppDone) { title.textContent = "완료"; grade.textContent = `${duel.opp}의 결과를 기다리는 중 (${duel.oppProg}/10)`; return; }
  const opp = duel.oppScore;
  title.textContent = me === opp ? "무승부" : me > opp ? "승리" : "패배";
  grade.textContent = `나 ${me}점 · ${duel.opp} ${opp}점`;
  if (me > opp) beep(1040, 0.2);
}

function duelAgain() {
  if (duel && duel.kind === "local" && duel.next) { duel.next = false; duel.p = 2; return startRound(); }
  if (duel && duel.kind === "online") return go("setup");
  beginSession();
}

/* ---------- 초기화 ---------- */
fillChips("optOpp", OPP_ITEMS);
fillChips("optAi", AI_ITEMS);
bindChips("optOpp", cfg, "opp", false, renderDuelSetup);
bindChips("optAi", cfg, "aiLevel", false);
$("friendList").addEventListener("click", e => { const b = e.target.closest("[data-invite]"); if (b) sendInvite(b.dataset.invite); });
$("waitCancel").onclick = cancelWait;
$("inviteYes").onclick = () => respondInvite(true);
$("inviteNo").onclick = () => respondInvite(false);
