"use strict";
/* 문제 생성: 난수(시드 지원), 기본/빈칸/혼합식 */

let rng = Math.random;
const rand = (a, b) => Math.floor(rng() * (b - a + 1)) + a;
const pick = arr => arr[rand(0, arr.length - 1)];
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

let lastText = "";
const lo = d => d === 1 ? 1 : 10 ** (d - 1);
const hi = d => 10 ** d - 1;

function basicParts(d, ops) {                      // a op b = c (항상 정수, 음수 없음)
  for (;;) {
    const op = pick(ops); let a, b, c;
    if (op === "÷") {
      a = rand(Math.max(lo(d), 4), hi(d));
      const divs = [];
      for (let k = 2; k <= a / 2; k++) if (a % k === 0) divs.push(k);
      if (!divs.length) continue;                  // 소수는 다시 뽑기
      b = pick(divs); c = a / b;
    } else {
      a = rand(lo(d), hi(d)); b = rand(lo(d), hi(d));
      if (op === "-" && b > a) [a, b] = [b, a];
      c = op === "+" ? a + b : op === "-" ? a - b : a * b;
    }
    return { a, op, b, c };
  }
}
function mixedParts(d, ops) {                      // 곱셈 우선 계산이 필요한 3항식
  let pool = ops.filter(o => o !== "÷");
  if (!pool.length) pool = ["+", "-", "×"];
  if (pool.length === 1 && pool[0] === "×") pool = ["+", "×"];
  for (;;) {
    const o1 = pick(pool), o2 = pick(pool);
    if (o1 === "×" && o2 === "×") continue;
    const a = rand(lo(d), hi(d));
    const b = o1 === "×" ? rand(2, 9) : rand(lo(d), hi(d));
    const c = o2 === "×" ? rand(2, 9) : rand(lo(d), hi(d));
    let v;
    if (o2 === "×") v = o1 === "+" ? a + b * c : a - b * c;
    else if (o1 === "×") v = o2 === "+" ? a * b + c : a * b - c;
    else { const t = o1 === "+" ? a + b : a - b; v = o2 === "+" ? t + c : t - c; }
    if (v < 0) continue;
    return { expr: `${a} ${o1} ${b} ${o2} ${c}`, v };
  }
}
function makeQuestion(d, type, ops) {
  const t = type === "random" ? pick(["basic", "blank", "mixed"]) : type;
  for (;;) {
    let q;
    if (t === "mixed") {
      const m = mixedParts(d, ops);
      q = { text: `${m.expr} = ?`, ans: m.v, full: `${m.expr} = ${m.v}`, factor: 1.5 };
    } else {
      const { a, op, b, c } = basicParts(d, ops);
      const full = `${a} ${op} ${b} = ${c}`;
      if (t === "blank") {
        q = rand(0, 1) ? { text: `? ${op} ${b} = ${c}`, ans: a, full, factor: 1.2 }
                       : { text: `${a} ${op} ? = ${c}`, ans: b, full, factor: 1.2 };
      } else q = { text: `${a} ${op} ${b} = ?`, ans: c, full, factor: 1 };
    }
    if (q.text === lastText) continue;             // 같은 문제 연속 방지
    lastText = q.text; q.digits = d; return q;
  }
}
function buildQueue(n, seed, d, type, ops) {       // 같은 시드 → 같은 문제 세트
  const saved = rng; rng = mulberry32(seed); lastText = "";
  try { return Array.from({ length: n }, () => makeQuestion(d, type, ops)); }
  finally { rng = saved; lastText = ""; }
}
