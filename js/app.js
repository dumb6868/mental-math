"use strict";
/* 앱 진입점: 홈/설정 화면 그리기, 버튼과 키보드 연결 */

/* ---------- 홈 ---------- */
function renderHome() {
  $("modeList").innerHTML = Object.entries(MODES).map(([k, m]) =>
    `<button class="mode" data-mode="${k}"><div><b>${m.name}</b><span>${m.blurb}</span></div>${m.ranked ? "<em>랭킹</em>" : ""}</button>`).join("");
}
$("modeList").addEventListener("click", e => {
  const b = e.target.closest(".mode"); if (!b) return;
  cfg.mode = b.dataset.mode; go("setup");
});

/* ---------- 모드 설정 ---------- */
function renderSetup() {
  const m = MODES[cfg.mode];
  $("suName").textContent = m.name;
  $("suDesc").textContent = m.desc;
  $("gDigits").classList.toggle("hidden", !m.uses.includes("digits"));
  $("gOps").classList.toggle("hidden", !m.uses.includes("ops"));
  $("gType").classList.toggle("hidden", !m.uses.includes("type"));
  syncChips("optDigits", cfg, "digits", false);
  syncChips("optOps", cfg, "ops", true);
  syncChips("optType", cfg, "type", false);
  $("suMsg").textContent = "";
  refreshSetupInfo();
  renderDuelSetup();                                 // duel.js: 대결일 때 상대 선택 등 표시
  renderTrickSetup();                                // tricks.js: 트릭 모드일 때 트릭 목록과 원리
}
function refreshSetupInfo() {
  const m = cfg.mode, board = rankBoard();
  $("suRank").textContent = board ? "이 설정은 랭킹에 기록됩니다."
    : WITH_OPTS.includes(m) ? "랭킹에 기록하려면 연산을 4개 모두 선택하세요."
    : MODES[m].ranked ? "" : "이 모드는 랭킹이 없습니다.";
  const b = m === "duel" ? 0 : loadBest();
  $("suBest").textContent = b ? `내 최고 점수: ${b}` : "";
}

/* ---------- 초기화 ---------- */
fillChips("optDigits", DIGIT_ITEMS);
fillChips("optOps", OP_ITEMS);
fillChips("optType", TYPE_ITEMS);
bindChips("optDigits", cfg, "digits", false, refreshSetupInfo);
bindChips("optOps", cfg, "ops", true, refreshSetupInfo);
bindChips("optType", cfg, "type", false, refreshSetupInfo);
initRanking();

screenHooks.home = renderHome;
screenHooks.setup = renderSetup;
screenHooks.ranking = renderRanking;

/* ---------- 버튼 ---------- */
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => go(b.dataset.go)));
document.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", () => goBack(b.dataset.back)));
$("go").onclick = beginSession;
$("homeRank").onclick = () => openRanking();
$("quit").onclick = () => finish("quit");
$("again").onclick = () => cfg.mode === "duel" ? duelAgain() : beginSession();
$("toSetup").onclick = () => go("setup");
$("toHome").onclick = () => go("home");
$("toRank").onclick = () => openRanking(cfg.mode);
$("auLogin").onclick = () => authSubmit("login");
$("auSignup").onclick = () => authSubmit("signup");
["auName", "auPw"].forEach(id => $(id).addEventListener("keydown", e => { if (e.key === "Enter") authSubmit("login"); }));

/* ---------- 입력 ---------- */
$("ans").addEventListener("keydown", e => {
  if ((e.key === "h" || e.key === "H" || e.key === "ㅗ") && cfg.mode === "tricks") { e.preventDefault(); return useHint(); }
  if (e.key !== "Enter") return;
  if (cfg.mode === "invaders") $("ans").value = ""; else submit("enter");
});
$("ans").addEventListener("input", e => {
  const v = e.target.value = e.target.value.replace(/[^0-9]/g, "");
  if (!S || S.finished || v === "") return;
  if (cfg.mode !== "invaders" && !S.cur) return;                       // 카운트다운 중
  if (cfg.mode === "invaders") tryHit(v);                              // 답을 입력하는 순간 제거
  else if (Number(v) === S.cur.ans) submit("auto");                    // 정답이면 바로 다음 문제
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    if (current === "game") finish("quit");
    else if (current === "wait") cancelWait();
    else if (current === "setup" || current === "result") go("home");
    else if (current === "ranking" || current === "auth") goBack(current);
  } else if (e.key === "Enter" && current === "setup" && e.target === document.body && !$("go").classList.contains("hidden")) beginSession();
});

go("home");
initAuth();
