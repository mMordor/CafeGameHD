// Tiny synthesized sound effects (Web Audio), so there are no audio files to download.
// The AudioContext is only created by unlock(), which the UI calls from a click: browsers forbid
// sound before the user has interacted with the page.
type AudioWindow = typeof window & { webkitAudioContext?: typeof AudioContext };

export type Sfx = {
  unlock: () => void;
  setMuted: (muted: boolean) => void;
  shoot: () => void;
  empty: () => void;
  reloadStart: () => void;
  reloadEnd: () => void;
  hit: () => void;
  hurt: () => void;
  zombieDie: () => void;
  waveStart: () => void;
  waveClear: () => void;
  purchase: () => void;
  denied: () => void;
  revive: () => void;
  groan: () => void;
  gameOver: () => void;
  dispose: () => void;
};

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  let muted = false;
  let lastGroan = -10;

  const ready = (): AudioContext | null => (muted || !ctx || ctx.state === "closed" ? null : ctx);

  function tone(freq: number, seconds: number, type: OscillatorType, gain: number, endFreq?: number, delay = 0) {
    const c = ready();
    if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + seconds);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  function burst(seconds: number, fromHz: number, toHz: number, gain: number) {
    const c = ready();
    if (!c || !noise) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noise;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(fromHz, t);
    f.frequency.exponentialRampToValueAtTime(toHz, t + seconds);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + seconds + 0.02);
  }

  return {
    unlock() {
      try {
        if (!ctx) {
          const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
          if (!Ctor) return;
          ctx = new Ctor();
          noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
          const data = noise.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        if (ctx.state === "suspended") void ctx.resume();
      } catch {
        ctx = null; // no audio: the game stays silent but fully playable
      }
    },
    setMuted(value) {
      muted = value;
    },
    shoot() {
      burst(0.14, 3200, 300, 0.45);
      tone(150, 0.1, "sine", 0.5, 50);
    },
    empty() {
      tone(900, 0.04, "square", 0.12);
    },
    reloadStart() {
      tone(500, 0.05, "square", 0.12);
      tone(350, 0.06, "square", 0.12, undefined, 0.25);
    },
    reloadEnd() {
      tone(300, 0.05, "square", 0.14);
      tone(650, 0.07, "square", 0.14, undefined, 0.08);
    },
    hit() {
      tone(1100, 0.05, "triangle", 0.18, 700);
    },
    hurt() {
      tone(110, 0.18, "sawtooth", 0.35, 55);
      burst(0.12, 900, 200, 0.3);
    },
    zombieDie() {
      tone(180, 0.35, "sawtooth", 0.2, 60);
    },
    waveStart() {
      tone(330, 0.12, "square", 0.14);
      tone(440, 0.12, "square", 0.14, undefined, 0.14);
      tone(660, 0.2, "square", 0.14, undefined, 0.28);
    },
    purchase() {
      tone(880, 0.07, "triangle", 0.2);
      tone(1320, 0.12, "triangle", 0.2, undefined, 0.07);
    },
    denied() {
      tone(180, 0.15, "square", 0.15, 120);
    },
    groan() {
      const c = ready();
      if (!c || c.currentTime - lastGroan < 1.5) return; // a wave spawning many zombies must not become a wall of noise
      lastGroan = c.currentTime;
      tone(95, 0.55, "sawtooth", 0.1, 55);
    },
    gameOver() {
      tone(330, 0.25, "sawtooth", 0.25, 220);
      tone(247, 0.25, "sawtooth", 0.25, 165, 0.25);
      tone(196, 0.7, "sawtooth", 0.25, 80, 0.5);
    },
    // frees the AudioContext when the player leaves the game page (unlock() creates a fresh one if they come back)
    dispose() {
      const c = ctx;
      ctx = null;
      noise = null;
      if (c && c.state !== "closed") c.close().catch(() => {});
    },
    revive() {
      tone(262, 0.15, "triangle", 0.25);
      tone(392, 0.15, "triangle", 0.25, undefined, 0.12);
      tone(523, 0.15, "triangle", 0.25, undefined, 0.24);
      tone(784, 0.4, "triangle", 0.25, undefined, 0.36);
    },
    waveClear() {
      tone(523, 0.15, "triangle", 0.2);
      tone(659, 0.15, "triangle", 0.2, undefined, 0.15);
      tone(784, 0.3, "triangle", 0.2, undefined, 0.3);
    },
  };
}
