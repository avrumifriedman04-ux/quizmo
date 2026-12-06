// All sounds are synthesised in the browser: no audio files needed.
let ctx = null, master = null, musicTimer = null, musicOn = false;
export let muted = false;

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx.state !== 'suspended';
}
export function isUnlocked() { return !!ctx && ctx.state === 'running'; }
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }

function tone(freq, start, dur, type = 'sine', vol = 0.3) {
  if (!ctx) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}
const N = n => 440 * Math.pow(2, (n - 69) / 12);

export const sfx = {
  tick: () => tone(1200, 0, 0.05, 'square', 0.08),
  tock: () => tone(800, 0, 0.06, 'square', 0.1),
  join: () => { tone(N(76), 0, 0.12, 'triangle', 0.25); tone(N(83), 0.08, 0.18, 'triangle', 0.25); },
  answer: () => tone(N(88), 0, 0.08, 'sine', 0.15),
  question: () => [72, 76, 79, 84].forEach((n, i) => tone(N(n), i * 0.07, 0.2, 'triangle', 0.22)),
  reveal: () => { [67, 72].forEach((n, i) => tone(N(n), i * 0.12, 0.25, 'sawtooth', 0.12)); tone(N(79), 0.24, 0.6, 'triangle', 0.25); },
  timeup: () => { tone(220, 0, 0.35, 'sawtooth', 0.15); tone(196, 0.2, 0.5, 'sawtooth', 0.15); },
  whoosh: () => [60, 64, 67, 72, 76].forEach((n, i) => tone(N(n), i * 0.04, 0.15, 'sine', 0.12)),
  drumroll: () => { for (let i = 0; i < 24; i++) tone(90 + Math.random() * 30, i * 0.05, 0.06, 'square', 0.06 + i * 0.004); },
  tada: () => {
    [[72, 0], [76, 0], [79, 0], [84, 0.18], [79, 0.3], [84, 0.42]].forEach(([n, s]) => tone(N(n), s, 0.5, 'triangle', 0.2));
    tone(N(48), 0, 0.9, 'sawtooth', 0.08);
  },
};

// light, bouncy lobby loop
const MEL = [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84, 83, 79, 76, 74];
const BASS = [48, 48, 53, 53, 48, 48, 55, 55];
export function music(on) {
  if (on === musicOn) return;
  musicOn = on;
  clearInterval(musicTimer);
  if (!on || !ctx) return;
  let step = 0;
  musicTimer = setInterval(() => {
    if (muted) return;
    tone(N(MEL[step % 16]), 0, 0.18, 'triangle', 0.07);
    if (step % 2 === 0) tone(N(BASS[(step / 2) % 8]), 0, 0.3, 'sine', 0.12);
    step++;
  }, 220);
}
