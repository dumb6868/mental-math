"use strict";
/* 게임 엔진: 공통 진행, 침략자 모드, 결과 화면 */

/* ---------- 내 최고 기록 (브라우저 저장) ---------- */
const bestKey = () =>
  cfg.mode === "daily" ? `mm_best_daily_${dateSeed()}` :
  cfg.mode === "ladder" ? "mm_best_ladder" :
  cfg.mode === "tricks" ? `mm_best_tricks_${cfg.trick}` :
  `mm_best_${cfg.mode}_${cfg.digits}_${cfg.type}_${[...cfg.ops].sort().join("")}`;
const loadBest = () => { try { return Number(localStorage.getItem(bestKey())) || 0; } catch { return 0; } };
const saveBest = v => { try { localStorage.setItem(bestKey(), v); } catch {} };

/* ---------- 상태 ---------- */
let S = null, tick = null, sessionQueue = null, duel = null;
const inv = { list: [], last: 0, spawnAcc: 0, raf: 0 };
const now = () => performance.now();
const multiplier = combo => Math.min(5, 1 + Math.floor(combo / 3));    // 3연속마다 +1, 최대 x5
const totalQ = () => MODES[cfg.mode].total || Infinity;
const qLimit = () => Math.max(SURV_MIN, SURV_START - S.right * SURV_STEP);

function generate() {
  if (cfg.mode === "tricks") return makeTrickQuestion(cfg.trick);
  if (cfg.mode === "ladder") {
    const L = S.level, pos = L % 3;
    const ops = pos === 1 ? ["+", "-"] : pos === 2 ? ["+", "-", "×"] : ALL_OPS;
    return makeQuestion(Math.ceil(L / 3), L >= 5 ? "random" : "basic", ops);
  }
  return makeQuestion(cfg.digits, cfg.type, cfg.ops);
}

/* ---------- 시작 ---------- */
function beginSession() {
  sessionQueue = null; stopAi(); duel = null;
  if (cfg.mode === "duel") return beginDuel();      // 대결은 duel.js가 상대 종류에 맞게 시작
  if (cfg.mode === "daily") sessionQueue = buildQueue(10, dateSeed(), 2, "random", ALL_OPS);
  startRound();
}

// 대결 시작 전 3, 2, 1 카운트다운 (입력 잠금)
function countdown(n, done) {
  const q = $("q"), ans = $("ans");
  ans.disabled = true;
  const step = () => {
    if (!S || S.finished) return;
    if (n === 0) { ans.disabled = false; done(); ans.focus(); return; }
    q.textContent = n; q.style.fontSize = "52px"; q.className = "q pop"; beep(520, 0.08);
    n--; S.cd = setTimeout(step, 1000);
  };
  step();
}

function startRound() {
  const m = cfg.mode, isInv = m === "invaders";
  S = { score: 0, combo: 0, bestCombo: 0, asked: 0, right: 0, lives: LIVES, level: 1, maxLevel: 1, lvlProg: 0, bonus: 0,
        times: [], wrong: [], cur: null, qStart: 0, gameStart: now(), qLimit: 0, queue: sessionQueue, finished: false };
  go("game");
  $("arena").classList.toggle("hidden", !isInv);
  $("q").classList.toggle("hidden", isInv);
  $("bar").classList.toggle("hidden", isInv);
  $("lQ").textContent = isInv ? "처치" : "문제";
  $("lT").textContent = isInv ? "레벨" : "시간";
  const versus = m === "duel" && duel && duel.kind !== "local";
  $("tag").textContent = m === "duel" ? (versus ? `vs ${duel.opp}` : `플레이어 ${duel.p}`)
    : m === "daily" ? `오늘의 문제 ${dateSeed()}` : m === "ladder" ? "레벨 1" : MODES[m].name;
  $("oppBox").classList.toggle("hidden", !versus);
  if (versus) renderOpp();
  $("hintBtn").classList.toggle("hidden", m !== "tricks");
  showSteps(null);
  $("fb").textContent = ""; $("combo").textContent = ""; $("hScore").textContent = 0; $("hQ").textContent = 0;
  $("arena").innerHTML = ""; $("ans").value = "";
  renderLives();
  clearInterval(tick); cancelAnimationFrame(inv.raf);
  $("q").textContent = ""; $("hTime").textContent = "-"; $("barFill").style.width = "100%";
  const begin = () => { S.gameStart = now(); tick = setInterval(onTick, 100); nextQuestion(); if (versus) duelStarted(); };
  if (isInv) startInvaders();
  else if (versus) countdown(3, begin);
  else begin();
  $("ans").focus();
}

function nextQuestion() {
  S.asked++;
  S.cur = S.queue ? S.queue[S.asked - 1] : generate();
  S.qStart = now(); S.hinted = false;
  showSteps(null);
  if (cfg.mode === "survival") S.qLimit = qLimit();
  const q = $("q"), len = S.cur.text.length;
  q.textContent = S.cur.text; q.className = "q";
  q.style.fontSize = len > 16 ? "30px" : len > 12 ? "38px" : len > 9 ? "44px" : "52px";
  $("hQ").textContent = totalQ() < Infinity ? `${S.asked}/${totalQ()}` : S.asked;
  $("ans").value = ""; $("ans").focus();
  onTick();
}

function onTick() {
  if (!S || S.finished) return;
  const eq = (now() - S.qStart) / 1000, eg = (now() - S.gameStart) / 1000;
  let frac = 1, label = "-";
  if (cfg.mode === "attack" || cfg.mode === "ladder") {
    const base = cfg.mode === "attack" ? ATTACK_SEC : LADDER_SEC;
    const t = base + S.bonus - eg; if (t <= 0) return finish();
    frac = Math.min(1, t / base); label = Math.ceil(t) + "초";
  } else if (cfg.mode === "survival") {
    const t = S.qLimit - eq; if (t <= 0) return submit("timeout");
    frac = t / S.qLimit; label = Math.ceil(t) + "초";
  } else {
    frac = 1 - (S.asked - 1) / totalQ(); label = Math.floor(eg) + "초";
  }
  $("hTime").textContent = label;
  $("barFill").style.width = Math.max(0, frac * 100) + "%";
  $("bar").classList.toggle("low", ["attack", "ladder", "survival"].includes(cfg.mode) && frac < 0.25);
}

function renderLives() {
  const on = cfg.mode === "survival" || cfg.mode === "invaders";
  $("lives").textContent = on ? "♥".repeat(Math.max(0, S.lives)) + "♡".repeat(LIVES - Math.max(0, S.lives)) : "";
}

// kind: "auto"(정답 자동 인식) | "enter"(Enter: 입력값 제출, 비었으면 건너뛰기) | "timeout"
function submit(kind) {
  if (!S || S.finished || !S.cur || cfg.mode === "invaders") return;
  const raw = $("ans").value.trim();
  const elapsed = (now() - S.qStart) / 1000;
  const ok = kind === "auto" || (kind === "enter" && raw !== "" && Number(raw) === S.cur.ans);
  const fb = $("fb"), q = $("q");
  S.times.push(elapsed);
  let explain = null;                                                 // 틀린 트릭 문제는 다음 문제 아래에 풀이 표시

  if (ok) {
    S.right++; S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo);
    const speed = Math.max(0, Math.round((8 - elapsed) * 10));        // 빨리 풀수록 보너스
    let gained = Math.round((100 * S.cur.digits + speed) * S.cur.factor * multiplier(S.combo));
    if (cfg.mode === "ladder") gained += S.level * 10;
    if (S.hinted) gained = Math.round(gained / 2);                    // 힌트를 본 문제는 절반
    S.score += gained;
    let msg = `+${gained}${S.hinted ? " (힌트)" : ""}`;
    if (cfg.mode === "attack" && S.combo % 5 === 0) { S.bonus += 3; msg += " · 시간 +3초"; }
    if (cfg.mode === "ladder" && ++S.lvlProg >= 3 && S.level < 9) {
      S.level++; S.lvlProg = 0; S.maxLevel = Math.max(S.maxLevel, S.level); msg += ` · 레벨 ${S.level}`; beep(1000, 0.15);
    }
    fb.innerHTML = `<span class="ok">${msg}</span>`;
    q.className = "q pop"; beep(660 + Math.min(S.combo, 10) * 40);
  } else {
    S.combo = 0;
    const mine = kind === "timeout" ? "시간 초과" : raw === "" ? "건너뜀" : raw;
    S.wrong.push({ full: S.cur.full, mine, steps: S.cur.steps });
    if (S.cur.steps) explain = S.cur;
    fb.innerHTML = `<span class="no">정답: ${S.cur.ans}${kind === "timeout" ? " (시간 초과)" : ""}</span>`;
    q.className = "q shake"; beep(180, 0.2, "sawtooth");
    if (cfg.mode === "survival") { S.lives--; renderLives(); }
    if (cfg.mode === "ladder") { S.level = Math.max(1, S.level - 1); S.lvlProg = 0; }
  }
  $("hScore").textContent = S.score;
  $("combo").textContent = S.combo >= 2 ? `${S.combo}연속 · x${multiplier(S.combo)}` : "";
  if (cfg.mode === "ladder") $("tag").textContent = `레벨 ${S.level}`;
  if (cfg.mode === "duel" && S.asked < totalQ()) duelProgress(S.asked, S.score);

  if (S.asked >= totalQ()) return finish();
  if (cfg.mode === "survival" && S.lives <= 0) return finish();
  nextQuestion();
  if (explain) showSteps(explain.steps, `방금 문제 풀이 · ${explain.full}`);
}

/* ---------- 침략자 모드 ---------- */
function startInvaders() {
  inv.list = []; inv.last = now(); inv.spawnAcc = 99;
  inv.raf = requestAnimationFrame(loopInv);
}
function spawnInvader() {
  let q, tries = 0;
  do { q = makeQuestion(cfg.digits, cfg.type, cfg.ops); tries++; }       // 한 답이 다른 답의 앞부분이면 다시 뽑기
  while (tries < 30 && inv.list.some(i => String(i.q.ans).startsWith(String(q.ans)) || String(q.ans).startsWith(String(i.q.ans))));
  const el = document.createElement("div");
  el.className = "inv";
  el.textContent = q.text.endsWith("= ?") ? q.text.slice(0, -4) : q.text;
  $("arena").appendChild(el);
  const w = el.offsetWidth, W = $("arena").clientWidth;
  el.style.left = Math.floor(Math.random() * Math.max(1, W - w)) + "px";
  inv.list.push({ q, el, y: 0 });
}
function loopInv(t) {
  if (!S || S.finished) return;
  const dt = Math.min(0.1, (t - inv.last) / 1000); inv.last = t;
  const level = 1 + Math.floor(S.right / 8);
  const speed = 22 + level * 7, every = Math.max(1.2, 3.2 - level * 0.25);
  inv.spawnAcc += dt;
  if (inv.spawnAcc >= every || (!inv.list.length && inv.spawnAcc > 0.4)) { spawnInvader(); inv.spawnAcc = 0; }

  for (const i of [...inv.list]) {
    i.y += speed * dt; i.el.style.top = i.y + "px";
    i.el.classList.toggle("danger", i.y > ARENA_H * 0.65);
    if (i.y >= ARENA_H - INV_H) {                                       // 바닥 도달
      inv.list.splice(inv.list.indexOf(i), 1); i.el.remove();
      S.combo = 0; S.lives--; S.wrong.push({ full: i.q.full, mine: "놓침" });
      renderLives(); beep(180, 0.2, "sawtooth");
      $("fb").innerHTML = `<span class="no">놓침 · 정답 ${i.q.ans}</span>`;
      $("combo").textContent = "";
      if (S.lives <= 0) return finish();
    }
  }
  $("hQ").textContent = S.right; $("hTime").textContent = level;
  inv.raf = requestAnimationFrame(loopInv);
}
function tryHit(val) {
  const n = Number(val);
  const hits = inv.list.filter(i => i.q.ans === n).sort((a, b) => b.y - a.y);
  if (!hits.length) return;
  const i = hits[0];
  inv.list.splice(inv.list.indexOf(i), 1);
  i.el.classList.add("boom"); setTimeout(() => i.el.remove(), 220);
  S.right++; S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo);
  const high = Math.round((1 - i.y / ARENA_H) * 50);                    // 높은 곳에서 맞힐수록 보너스
  const gained = Math.round((100 * i.q.digits + high) * i.q.factor * multiplier(S.combo));
  S.score += gained;
  $("hScore").textContent = S.score;
  $("fb").innerHTML = `<span class="ok">+${gained}</span>`;
  $("combo").textContent = S.combo >= 2 ? `${S.combo}연속 · x${multiplier(S.combo)}` : "";
  beep(660 + Math.min(S.combo, 10) * 40);
  $("ans").value = "";
}

/* ---------- 종료 / 결과 ---------- */
function gradeOf(acc, count) {
  if (!count) return "";
  if (acc === 100 && count >= 10) return "완벽해요";
  if (acc >= 90) return "훌륭해요";
  if (acc >= 70) return "좋아요, 조금만 더";
  return "연습하면 늘어요";
}

// reason: undefined(정상 종료) | "quit"(그만하기) | "disconnect"(대결 중 연결 끊김) | "oppLeft"(상대가 나감)
function finish(reason) {
  if (!S || S.finished) return;
  S.finished = true; clearInterval(tick); cancelAnimationFrame(inv.raf); clearTimeout(S.cd);
  $("ans").disabled = false;
  $("arena").innerHTML = "";
  const count = S.right + S.wrong.length;
  const acc = count ? Math.round(S.right / count * 100) : 0;
  const avg = S.times.length ? S.times.reduce((a, b) => a + b, 0) / S.times.length : 0;
  const m = cfg.mode, board = rankBoard(), score = S.score;
  lastResult = { board, score };
  go("result");

  $("rTitle").textContent =
    m === "attack" || m === "ladder" ? "시간 종료" :
    (m === "survival" || m === "invaders") && S.lives <= 0 ? "게임 오버" : "완료";
  $("rScore").textContent = score;
  $("rGrade").textContent = gradeOf(acc, count);
  $("again").textContent = "다시 하기";
  $("toRank").classList.toggle("hidden", !MODES[m].ranked);
  $("rAcc").textContent = count ? acc + "%" : "-";
  $("rAvg").textContent = avg ? avg.toFixed(1) + "초" : "-";
  $("rStreak").textContent = S.bestCombo;
  $("rCount").textContent = `${S.right} / ${count}`;
  $("rRank").textContent = "";

  if (m === "duel") {                                                  // 대결: 기록 저장 대신 승패 표시
    $("rNew").textContent = "";
    duelFinished(score, reason);
  } else {
    const prev = loadBest();
    if (score > prev && score > 0) { saveBest(score); $("rNew").textContent = "내 최고 기록 갱신"; }
    else $("rNew").textContent = prev ? `내 최고 기록: ${prev}` : "";
    submitRank(board, score);
  }

  const badges = [];
  if (S.bestCombo >= 10) badges.push("10연속 정답");
  if (avg && avg < 3 && S.right >= 5) badges.push("번개손");
  if (acc === 100 && count >= 10) badges.push("퍼펙트");
  if (m === "ladder" && S.maxLevel >= 7) badges.push("사다리 정복");
  if (m === "invaders" && S.right >= 30) badges.push("침략자 사냥꾼");
  if (score >= 5000) badges.push("5천점 돌파");
  $("rBadges").innerHTML = badges.map(b => `<span>${b}</span>`).join("");

  $("rReview").innerHTML = S.wrong.length
    ? S.wrong.map(w => `<div class="rv"><p><span>${esc(w.full)}</span><span class="no">내 답: ${esc(w.mine)}</span></p>${
        w.steps ? `<small>${w.steps.map(s => esc(s.replace(/^→\s*/, ""))).join(" → ")}</small>` : ""}</div>`).join("")
    : `<div><span class="ok">틀린 문제가 없어요.</span></div>`;
  beep(880, 0.25);
}
