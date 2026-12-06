// All sounds and music are synthesised live in the browser: no audio files needed.
let ctx = null, master = null, musicBus = null, sfxBus = null, comp = null;
export let muted = false;

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = 0.8;
    musicBus = ctx.createGain(); musicBus.gain.value = 0.55;
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9;
    musicBus.connect(comp); sfxBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx.state !== 'suspended';
}
export function isUnlocked() { return !!ctx && ctx.state === 'running'; }
export function setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05); }

let noiseBuf = null;
const N = n => 440 * Math.pow(2, (n - 69) / 12);

function osc(freq, t, dur, type = 'sine', vol = 0.3, bus = sfxBus, attack = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function noise(t, dur, vol, hp = 6000, bus = musicBus) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.02);
}
function kick(t, vol = 0.9) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.4);
}
const snare = (t, v = 0.35) => { noise(t, 0.18, v, 1500); osc(190, t, 0.1, 'triangle', v * 0.6, musicBus); };
const hat = (t, v = 0.12, open = false) => noise(t, open ? 0.18 : 0.04, v, 8000);
function bass(n, t, dur, vol = 0.32) {
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = N(n);
  f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g); g.connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
}
function stab(notes, t, dur = 0.18, vol = 0.07) {
  notes.forEach(n => { osc(N(n), t, dur, 'sawtooth', vol, musicBus); osc(N(n) * 1.005, t, dur, 'square', vol * 0.5, musicBus); });
}
const pluck = (n, t, vol = 0.09) => osc(N(n), t, 0.22, 'triangle', vol, musicBus);

// ---- songs: 16th-note grids over a 4-bar chord loop ----
const CHORDS = {
  lobby:  [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]],   // Am F G Em, party pop
  question: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [55, 59, 62]], // tense
  finale: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],   // C G Am F, anthem
  reveal: [[60, 64, 67], [53, 57, 60], [55, 59, 62], [60, 64, 67]],
};
const SONGS = {
  lobby: { bpm: 122, step(i, t, bar) {
    const c = CHORDS.lobby[bar % 4], s = i % 16;
    if (s % 4 === 0) kick(t);
    if (s === 4 || s === 12) snare(t);
    if (s % 2 === 1) hat(t, 0.1); if (s === 14) hat(t, 0.08, true);
    if ([0, 3, 6, 8, 11, 14].includes(s)) bass(c[0] - 12, t, 0.2);
    if ([2, 6, 10, 13].includes(s)) stab(c.map(n => n + 12), t, 0.14, 0.05);
    if (bar % 2 === 1 && s % 2 === 0) pluck([76, 79, 81, 84, 81, 79, 76, 74][s / 2], t, 0.06);
  } },
  question: { bpm: 140, step(i, t, bar) {
    const c = CHORDS.question[bar % 4], s = i % 16;
    if (s % 4 === 0) kick(t, 0.8);
    if (s === 4 || s === 12) snare(t, 0.25);
    hat(t, s % 2 ? 0.06 : 0.1);
    if (s % 2 === 0) bass(c[0] - 12 + (s % 8 === 6 ? 7 : 0), t, 0.12, 0.28);
    if (s % 4 === 2) pluck(c[(s / 4 | 0) % 3] + 24, t, 0.05);
  } },
  reveal: { bpm: 118, step(i, t, bar) {
    const c = CHORDS.reveal[bar % 4], s = i % 16;
    if (s === 0 || s === 10) kick(t, 0.7);
    if (s === 8) snare(t, 0.22);
    if (s % 4 === 2) hat(t, 0.08);
    if (s === 0 || s === 6) bass(c[0] - 12, t, 0.35, 0.25);
    if (s === 0) stab(c.map(n => n + 12), t, 0.5, 0.035);
  } },
  finale: { bpm: 128, step(i, t, bar) {
    const c = CHORDS.finale[bar % 4], s = i % 16;
    if (s % 4 === 0) kick(t);
    if (s === 4 || s === 12) { snare(t, 0.4); noise(t, 0.3, 0.06, 3000); }
    if (s % 2 === 1) hat(t, 0.1); else hat(t, 0.05, s === 6);
    if (s % 2 === 0) bass(c[0] - 12 + (s % 4 === 2 ? 12 : 0), t, 0.16, 0.28);
    if ([0, 3, 6, 10, 12].includes(s)) stab(c.map(n => n + 12), t, 0.16, 0.055);
    const mel = [84, 83, 79, 76, 79, 81, 79, 76];
    if (s % 2 === 0) pluck(mel[(s / 2 + bar * 2) % 8], t, 0.07);
  } },
};

let current = null, timer = null, nextT = 0, stepI = 0, songStart = 0;
export function music(name) {
  if (name === false) name = null;
  if (!ctx || name === current) return;
  current = name;
  // quick fade between songs
  musicBus.gain.cancelScheduledValues(ctx.currentTime);
  musicBus.gain.setValueAtTime(0.0001, ctx.currentTime);
  musicBus.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 0.4);
  clearInterval(timer); timer = null;
  if (!name) return;
  nextT = ctx.currentTime + 0.05; stepI = 0;
  timer = setInterval(() => {
    const song = SONGS[current]; if (!song) return;
    const dt = 60 / song.bpm / 4;
    while (nextT < ctx.currentTime + 0.15) {
      if (!muted) song.step(stepI, nextT, Math.floor(stepI / 16));
      nextT += dt; stepI++;
    }
  }, 30);
}
export function musicName() { return current; }

const now = () => ctx ? ctx.currentTime : 0;
export const sfx = {
  tick: () => ctx && osc(1400, now(), 0.05, 'square', 0.07),
  join: () => { if (!ctx) return; const t = now(); osc(N(79), t, 0.12, 'triangle', 0.25); osc(N(86), t + 0.07, 0.2, 'triangle', 0.25); },
  answer: () => ctx && osc(N(91), now(), 0.08, 'sine', 0.12),
  question: () => { if (!ctx) return; const t = now(); [72, 76, 79, 84].forEach((n, i) => osc(N(n), t + i * 0.06, 0.25, 'square', 0.08)); noise(t, 0.4, 0.15, 2000, sfxBus); },
  reveal: () => { if (!ctx) return; const t = now(); noise(t, 0.6, 0.2, 1200, sfxBus); [67, 72, 79].forEach((n, i) => osc(N(n), t + i * 0.09, 0.5, 'sawtooth', 0.09)); },
  timeup: () => { if (!ctx) return; const t = now(); osc(220, t, 0.35, 'sawtooth', 0.15); osc(196, t + 0.2, 0.5, 'sawtooth', 0.15); },
  whoosh: () => { if (!ctx) return; const t = now(); noise(t, 0.5, 0.25, 800, sfxBus); [60, 64, 67, 72, 76, 79].forEach((n, i) => osc(N(n), t + i * 0.035, 0.2, 'triangle', 0.1)); },
  drumroll: () => { if (!ctx) return; const t = now(); for (let i = 0; i < 36; i++) { noise(t + i * 0.045, 0.06, 0.05 + i * 0.006, 1200, sfxBus); } osc(N(48), t + 1.62, 0.6, 'sawtooth', 0.15); },
  tada: () => {
    if (!ctx) return; const t = now();
    [[72, 0], [76, 0], [79, 0], [84, 0.15], [88, 0.15], [91, 0.3]].forEach(([n, s]) => osc(N(n), t + s, 0.7, 'sawtooth', 0.07));
    noise(t, 0.8, 0.2, 3000, sfxBus); osc(N(36), t, 1, 'sine', 0.4);
  },
};
