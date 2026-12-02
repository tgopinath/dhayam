/** All audio is synthesised in the browser (original, no licensed samples). Sound and music toggle separately. */
let ctx: AudioContext | null = null;
let sfxGain: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicTimer: ReturnType<typeof setInterval> | null = null;
let drone: OscillatorNode[] = [];
let soundOn = true;
let musicOn = false;

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.55;
    sfxGain.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.0;
    musicGain.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.3, at = 0, dest?: AudioNode) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest ?? sfxGain!);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur: number, freq: number, vol = 0.4, at = 0) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + at;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 3;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(sfxGain!);
  src.start(t);
}

export const sfx = {
  dice() {
    if (!soundOn) return;
    // brass dayakattai clattering on a wooden floor
    for (let i = 0; i < 7; i++) {
      noise(0.05, 2200 + Math.random() * 1800, 0.35, i * 0.07 + Math.random() * 0.03);
      tone(1800 + Math.random() * 900, 0.08, 'triangle', 0.06, i * 0.07);
    }
    tone(420, 0.25, 'triangle', 0.12, 0.5);
  },
  step() {
    if (!soundOn) return;
    tone(620, 0.07, 'sine', 0.18);
    noise(0.03, 900, 0.12);
  },
  enter() {
    if (!soundOn) return;
    tone(523, 0.15, 'triangle', 0.2);
    tone(784, 0.25, 'triangle', 0.2, 0.08);
  },
  capture() {
    if (!soundOn) return;
    tone(330, 0.12, 'square', 0.12);
    tone(220, 0.2, 'square', 0.12, 0.1);
    noise(0.25, 300, 0.5, 0.05);
  },
  finish() {
    if (!soundOn) return;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'sine', 0.18, i * 0.07));
  },
  click() {
    if (!soundOn) return;
    tone(880, 0.04, 'sine', 0.12);
  },
  turn() {
    if (!soundOn) return;
    // small temple bell
    tone(1318, 0.9, 'sine', 0.12);
    tone(1318 * 2.76, 0.5, 'sine', 0.03);
  },
  victory() {
    if (!soundOn) return;
    [392, 440, 523, 587, 659, 784, 880, 1047].forEach((f, i) => tone(f, 0.4, 'triangle', 0.16, i * 0.1));
  },
  defeat() {
    if (!soundOn) return;
    [523, 466, 415, 349].forEach((f, i) => tone(f, 0.5, 'sine', 0.15, i * 0.18));
  },
  chat() {
    if (!soundOn) return;
    tone(988, 0.08, 'sine', 0.1);
    tone(1318, 0.12, 'sine', 0.08, 0.06);
  },
};

// Mayamalavagowla (S r1 G3 M1 P d1 N3) around C — a classic first raga for learners.
const RAGA = [261.63, 277.18, 329.63, 349.23, 392.0, 415.3, 493.88, 523.25];

function startMusic() {
  const c = ac();
  if (!c || musicTimer) return;
  musicGain!.gain.cancelScheduledValues(c.currentTime);
  musicGain!.gain.linearRampToValueAtTime(0.12, c.currentTime + 2);
  // tanpura-like drone: Pa and Sa
  drone = [130.81 * 0.75, 130.81, 261.63].map((f) => {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 700;
    const g = c.createGain();
    g.gain.value = 0.05;
    o.connect(filt).connect(g).connect(musicGain!);
    o.start();
    return o;
  });
  let idx = 0;
  musicTimer = setInterval(() => {
    if (Math.random() < 0.35) return;
    idx = Math.max(0, Math.min(RAGA.length - 1, idx + Math.floor(Math.random() * 5) - 2));
    tone(RAGA[idx], 1.4, 'sine', 0.12, 0, musicGain!);
  }, 700);
}

function stopMusic() {
  if (musicTimer) clearInterval(musicTimer);
  musicTimer = null;
  for (const o of drone) o.stop();
  drone = [];
}

export function setAudio(opts: { sound: boolean; music: boolean }) {
  soundOn = opts.sound;
  if (opts.music !== musicOn) {
    musicOn = opts.music;
    if (musicOn) startMusic();
    else stopMusic();
  }
}

/** Browsers start audio only after a gesture. */
export function unlockAudio() {
  ac();
  if (musicOn) startMusic();
}

export function haptic(ms = 12) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}
