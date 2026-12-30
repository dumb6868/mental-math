"use strict";
/* 암산 트릭: 트릭별 원리, 문제 생성, 단계별 풀이(힌트) */

const pad2 = n => String(n).padStart(2, "0");

// 각 트릭의 gen()은 { text, ans, steps } 를 돌려줍니다. steps는 이 문제를 트릭으로 푸는 과정입니다.
const TRICKS = [
  {
    id: "x11", name: "11 곱하기",
    rule: "두 자리 수 × 11은 두 숫자 사이에 두 숫자의 합을 넣으면 됩니다. 합이 10 이상이면 앞자리에 1을 올립니다.",
    gen() {
      let a; do { a = rand(12, 98); } while (a % 10 === 0);
      const t = Math.floor(a / 10), u = a % 10, s = t + u;
      const steps = s < 10
        ? [`양 끝은 그대로: ${t} _ ${u}`, `가운데 = ${t} + ${u} = ${s}`, `→ ${t}${s}${u}`]
        : [`양 끝은 그대로: ${t} _ ${u}`, `가운데 = ${t} + ${u} = ${s} (10 이상)`, `1을 앞으로 올림: ${t} + 1 = ${t + 1}, 가운데 ${s - 10}`, `→ ${t + 1}${s - 10}${u}`];
      return { text: `${a} × 11`, ans: a * 11, steps };
    },
  },
  {
    id: "sq5", name: "5로 끝나는 수의 제곱",
    rule: "□5 × □5는 앞부분 n에 (n + 1)을 곱하고 뒤에 25를 붙입니다.",
    gen() {
      const n = rand(1, 15), x = n * 10 + 5;
      return { text: `${x} × ${x}`, ans: x * x, steps: [`앞부분 ${n} × (${n} + 1) = ${n} × ${n + 1} = ${n * (n + 1)}`, `뒤에 25를 붙임`, `→ ${n * (n + 1)}25`] };
    },
  },
  {
    id: "x5", name: "5 곱하기",
    rule: "× 5는 × 10을 한 뒤 반으로 나누는 것과 같습니다.",
    gen() {
      const a = rand(12, 998);
      return { text: `${a} × 5`, ans: a * 5, steps: [`${a} × 10 = ${a * 10}`, `반으로: ${a * 10} ÷ 2 = ${a * 5}`] };
    },
  },
  {
    id: "x25", name: "25 곱하기",
    rule: "× 25는 × 100을 한 뒤 4로 나눕니다. 4로 나누기는 반으로 두 번 나누면 쉽습니다.",
    gen() {
      const a = rand(4, 96);
      return { text: `${a} × 25`, ans: a * 25, steps: [`${a} × 100 = ${a * 100}`, `반으로: ${a * 50}`, `한 번 더 반으로: ${a * 25}`] };
    },
  },
  {
    id: "x9", name: "9 · 99 곱하기",
    rule: "× 9는 × 10 − 자기 자신, × 99는 × 100 − 자기 자신입니다.",
    gen() {
      const a = rand(12, 99), big = rand(0, 1) === 1, m = big ? 99 : 9, base = big ? 100 : 10;
      return { text: `${a} × ${m}`, ans: a * m, steps: [`${a} × ${base} = ${a * base}`, `자기 자신을 뺌: ${a * base} − ${a} = ${a * m}`] };
    },
  },
  {
    id: "near100", name: "100에 가까운 두 수 곱하기",
    rule: "두 수가 100보다 얼마나 모자란지 구합니다. 앞 두 자리는 '한 수 − 다른 수의 모자란 값', 뒤 두 자리는 '모자란 값끼리의 곱'입니다.",
    gen() {
      const a = rand(91, 99), b = rand(91, 99), da = 100 - a, db = 100 - b;
      return { text: `${a} × ${b}`, ans: a * b, steps: [`100에서 모자란 값: ${da}, ${db}`, `앞 두 자리: ${a} − ${db} = ${a - db}`, `뒤 두 자리: ${da} × ${db} = ${pad2(da * db)}`, `→ ${a - db}${pad2(da * db)}`] };
    },
  },
  {
    id: "sameTen", name: "십의 자리 같고 일의 자리 합 10",
    rule: "43 × 47처럼 십의 자리가 같고 일의 자리 합이 10이면, 앞은 '십의 자리 × (십의 자리 + 1)', 뒤 두 자리는 '일의 자리끼리의 곱'입니다.",
    gen() {
      const t = rand(1, 9), u = rand(1, 9), a = t * 10 + u, b = t * 10 + 10 - u;
      return { text: `${a} × ${b}`, ans: a * b, steps: [`앞: ${t} × ${t + 1} = ${t * (t + 1)}`, `뒤: ${u} × ${10 - u} = ${pad2(u * (10 - u))}`, `→ ${t * (t + 1)}${pad2(u * (10 - u))}`] };
    },
  },
  {
    id: "diffSq", name: "합차 공식",
    rule: "38 × 42처럼 두 수가 어떤 수(40)에서 같은 만큼 떨어져 있으면, (가운데)² − (떨어진 만큼)² 입니다.",
    gen() {
      const m = rand(2, 9) * 10, d = rand(1, 5);
      return { text: `${m - d} × ${m + d}`, ans: m * m - d * d, steps: [`가운데 ${m}, 떨어진 만큼 ${d}`, `${m}² = ${m * m}`, `${d}² = ${d * d}`, `${m * m} − ${d * d} = ${m * m - d * d}`] };
    },
  },
  {
    id: "from1000", name: "1000에서 빼기",
    rule: "1000 − □□□는 백·십의 자리 숫자를 9에서 빼고, 일의 자리 숫자만 10에서 뺍니다. 받아내림 계산이 필요 없어요.",
    gen() {
      let x; do { x = rand(101, 999); } while (x % 10 === 0);
      const h = Math.floor(x / 100), t = Math.floor(x / 10) % 10, u = x % 10;
      return { text: `1000 − ${x}`, ans: 1000 - x, steps: [`백: 9 − ${h} = ${9 - h}`, `십: 9 − ${t} = ${9 - t}`, `일: 10 − ${u} = ${10 - u}`, `→ ${1000 - x}`] };
    },
  },
  {
    id: "round", name: "어림수로 바꿔 더하기",
    rule: "398 + 247처럼 한 수가 딱 떨어지는 수에 가까우면, 그 수로 바꿔 더한 뒤 차이만큼 뺍니다.",
    gen() {
      const r = rand(2, 9) * 100, d = rand(1, 4), a = r - d, b = rand(101, 899);
      return { text: `${a} + ${b}`, ans: a + b, steps: [`${a} = ${r} − ${d}`, `${r} + ${b} = ${r + b}`, `${d}을(를) 뺌: ${r + b} − ${d} = ${a + b}`] };
    },
  },
];
const TRICK_ITEMS = [...TRICKS.map(t => [t.id, t.name, ""]), ["all", "전체 섞기", ""]];

let lastTrickText = "";
function makeTrickQuestion(id) {
  for (;;) {
    const t = id === "all" ? pick(TRICKS) : TRICKS.find(x => x.id === id) || TRICKS[0];
    const g = t.gen();
    if (g.text === lastTrickText) continue;          // 같은 문제 연속 방지
    lastTrickText = g.text;
    return { text: `${g.text} = ?`, ans: g.ans, full: `${g.text} = ${g.ans}`, steps: g.steps, trick: t.name, factor: 1, digits: 2 };
  }
}

/* ---------- 설정 화면: 트릭 고르기 + 원리 + 예시 ---------- */
function renderTrickSetup() {
  const on = cfg.mode === "tricks";
  $("gTrick").classList.toggle("hidden", !on);
  if (!on) return;
  syncChips("optTrick", cfg, "trick", false);
  const box = $("trickCard");
  if (cfg.trick === "all") {
    box.innerHTML = `<b>전체 섞기</b><p>${TRICKS.length}가지 트릭이 섞여 나옵니다. 문제마다 어떤 트릭을 쓸지 먼저 떠올려 보세요.</p>`;
    return;
  }
  const t = TRICKS.find(x => x.id === cfg.trick), ex = t.gen();
  box.innerHTML = `<b>${esc(t.name)}</b><p>${esc(t.rule)}</p>
    <div class="ex"><span>예) ${esc(ex.text)} = ${ex.ans}</span><ol>${ex.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol></div>
    <button class="link" id="trickMore">다른 예시</button>`;
  $("trickMore").onclick = renderTrickSetup;
}

/* ---------- 게임 화면: 힌트 / 방금 문제 풀이 ---------- */
function showSteps(steps, title) {
  const box = $("hintBox");
  if (!steps) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.innerHTML = `<b>${esc(title)}</b><ol>${steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>`;
  box.classList.remove("hidden");
}
function useHint() {
  if (!S || S.finished || !S.cur || !S.cur.steps) return;
  S.hinted = true;
  showSteps(S.cur.steps, `힌트 · ${S.cur.trick} (이 문제 점수 절반)`);
  $("ans").focus();
}

fillChips("optTrick", TRICK_ITEMS);
bindChips("optTrick", cfg, "trick", false, () => { renderTrickSetup(); refreshSetupInfo(); });
$("hintBtn").onclick = useHint;
