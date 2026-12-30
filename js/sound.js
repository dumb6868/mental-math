"use strict";
/* 효과음 */

let muted = false, actx = null;
function beep(freq, dur = 0.1, type = "sine") {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = 0.06;
    o.connect(g); g.connect(actx.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur); o.stop(actx.currentTime + dur);
  } catch {}
}
$("mute").onclick = () => { muted = !muted; $("mute").textContent = muted ? "소리 끔" : "소리 켬"; };
