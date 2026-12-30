"use strict";
/* 공통: DOM 헬퍼, 화면 전환, 모드/설정 정의 */

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dateSeed = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

/* ---------- 화면 전환 ---------- */
const SCREENS = ["home", "setup", "wait", "game", "result", "ranking", "auth"];
const screenHooks = {};          // 화면이 열릴 때 실행할 함수 (app.js에서 등록)
const backTo = {};               // 뒤로가기 목적지 (ranking, auth)
let current = "home";
function go(name) {
  if (name !== current) backTo[name] = current;
  current = name;
  SCREENS.forEach(s => $(s).classList.toggle("hidden", s !== name));
  window.scrollTo(0, 0);
  if (screenHooks[name]) screenHooks[name]();
}
function goBack(name) {          // 게임 화면으로는 돌아가지 않음
  const to = backTo[name];
  go(to && to !== "game" ? to : "home");
}

/* ---------- 모드 / 설정 ---------- */
const ALL_OPS = ["+", "-", "×", "÷"];
const ALL_OPT = ["digits", "ops", "type"];
const MODES = {
  practice: { name: "연습",     blurb: "20문제를 풀고 통계 확인",           total: 20, uses: ALL_OPT, ranked: false,
              desc: "20문제를 풀고 점수와 통계를 확인합니다." },
  tricks:   { name: "암산 트릭", blurb: "11 곱하기, 5로 끝나는 수의 제곱 같은 공식 배우기", total: 10, uses: [], ranked: false,
              desc: "트릭을 골라 원리와 예시를 보고 10문제를 연습합니다. 막히면 힌트(H)를 볼 수 있고, 그 문제는 점수가 절반이 됩니다." },
  attack:   { name: "타임어택", blurb: "60초 안에 최대한 많이",             uses: ALL_OPT, ranked: true,
              desc: "60초 동안 최대한 많이 맞히세요. 5연속 정답마다 3초가 추가됩니다." },
  survival: { name: "서바이벌", blurb: "목숨 3개, 점점 짧아지는 제한시간",   uses: ALL_OPT, ranked: true,
              desc: "목숨 3개. 문제당 제한시간이 10초에서 시작해 맞힐수록 줄어듭니다." },
  invaders: { name: "침략자",   blurb: "떨어지는 문제를 맞혀서 없애기",      uses: ALL_OPT, ranked: true,
              desc: "문제가 위에서 떨어집니다. 답을 입력하면 사라지고, 바닥에 닿으면 목숨이 줄어듭니다." },
  ladder:   { name: "사다리",   blurb: "맞히면 레벨 업, 틀리면 레벨 다운",    uses: [], ranked: true,
              desc: "90초. 3문제를 맞히면 레벨 업, 틀리면 레벨 다운. 레벨 9까지 점점 어려워집니다." },
  daily:    { name: "데일리",   blurb: "오늘의 고정 10문제",                total: 10, uses: [], ranked: true,
              desc: "오늘 날짜로 고정된 10문제. 모두에게 같은 문제라 점수를 비교할 수 있습니다." },
  duel:     { name: "대결",     blurb: "AI 또는 사람과 같은 10문제로 승부",   total: 10, uses: ALL_OPT, ranked: false,
              desc: "같은 10문제를 풀어 점수가 높은 쪽이 승리합니다." },
};
const DIGIT_ITEMS = [[1, "한 자리", "1~9"], [2, "두 자리", "10~99"], [3, "세 자리", "100~999"]];
const OP_ITEMS = [["+", "+", ""], ["-", "−", ""], ["×", "×", ""], ["÷", "÷", ""]];
const TYPE_ITEMS = [["basic", "기본", "7 × 8"], ["blank", "빈칸", "7 × ? = 56"], ["mixed", "혼합식", "5 + 3 × 4"], ["random", "랜덤", "섞어서"]];
const TYPE_NAME = { basic: "기본", blank: "빈칸", mixed: "혼합식", random: "랜덤" };

const ATTACK_SEC = 60, LADDER_SEC = 90, LIVES = 3;
const SURV_START = 10, SURV_MIN = 4, SURV_STEP = 0.3;
const ARENA_H = 300, INV_H = 36;

const cfg = { mode: "practice", digits: 2, ops: [...ALL_OPS], type: "basic", opp: "ai", aiLevel: "normal", trick: "x11" };

// 대결 상대 종류와 AI 난이도
const OPP_ITEMS = [["ai", "AI", ""], ["local", "같은 기기", ""], ["random", "랜덤 매칭", ""], ["invite", "친구 초대", ""]];
const AI_LEVELS = {
  easy:   { name: "쉬움",   t: [4, 7],     acc: 0.75 },   // t: 기본 풀이 시간 범위(초), acc: 정답 확률
  normal: { name: "보통",   t: [2.5, 4.5], acc: 0.88 },
  hard:   { name: "어려움", t: [1.4, 2.6], acc: 0.96 },
};
const AI_ITEMS = Object.entries(AI_LEVELS).map(([k, v]) => [k, v.name, ""]);
const RANDOM_CFG = { digits: 2, type: "random", ops: [...ALL_OPS] };   // 서버(duel.js)의 STD와 같아야 함

/* ---------- 선택 칩 ---------- */
function fillChips(id, items) {
  $(id).innerHTML = items.map(([v, label, sub]) =>
    `<div class="chip" data-v="${v}">${label}${sub ? `<small>${sub}</small>` : ""}</div>`).join("");
}
const chipVal = (c, key) => key === "digits" ? Number(c.dataset.v) : c.dataset.v;
function syncChips(id, state, key, multi) {
  [...$(id).children].forEach(c => {
    const v = chipVal(c, key);
    c.classList.toggle("on", multi ? state[key].includes(v) : state[key] === v);
  });
}
function bindChips(id, state, key, multi, after) {
  $(id).addEventListener("click", e => {
    const c = e.target.closest(".chip"); if (!c || c.classList.contains("off")) return;
    const v = chipVal(c, key);
    if (multi) {                                  // 다중 선택: 최소 1개는 유지
      const s = new Set(state[key]);
      if (s.has(v)) { if (s.size === 1) return; s.delete(v); } else s.add(v);
      state[key] = ALL_OPS.filter(o => s.has(o));
    } else state[key] = v;
    syncChips(id, state, key, multi);
    if (after) after();
  });
}
