/**
 * Houser's reel music, made as code (MKT-01 reels): a small drum machine and two synths in Web
 * Audio, rendered offline in Chromium to a WAV. Ours entirely (no samples, no licence), seeded so
 * the same spec gives the same file, and on the same BPM grid as the Star's "Lift & Land", so a
 * shape can land on the "one".
 *
 * Sections, one per bar:
 *  - `intro`: kick, clap, offbeat hats. The hook.
 *  - `deep`: + soft, jazzy electric-piano chords (Am9, Dm9) over a round sine bassline. The last
 *    deep bar before a `tech` bar ends with a noise riser (the lift).
 *  - `tech`: the chords drop out for a rubbery, filtered saw bass riff and busier percussion
 *    (16th hats, open hats, rim, shaker). The first tech bar opens with a crash (the land).
 * The words on screen come from the compare page ("Listen for chords"); the music only shows it.
 *
 * `beatInPage` runs inside the page (`page.evaluate`): it may use only browser globals.
 */
export type Section = 'intro' | 'deep' | 'tech';

export interface BeatSpec {
  bpm: number;
  sections: Section[];
  sampleRate: number;
  seed: number;
  /** Seconds of tail after the last bar (reverb, the last kick). */
  tail: number;
}

/** The 15-second sample: 1 bar hook, 3 bars deep, 4 bars tech, at 124 BPM. */
export const SAMPLE: BeatSpec = {
  bpm: 124,
  sections: ['intro', 'deep', 'deep', 'deep', 'tech', 'tech', 'tech', 'tech'],
  sampleRate: 44100,
  seed: 7,
  tail: 0.9,
};

/** Renders the beat and returns a 16-bit stereo WAV as base64. Browser only. */
export async function beatInPage(spec: BeatSpec): Promise<string> {
  const sr = spec.sampleRate;
  const step = 60 / spec.bpm / 4; // a 16th note
  const bars = spec.sections.length;
  const length = Math.ceil((bars * 16 * step + spec.tail) * sr);
  const ctx = new OfflineAudioContext(2, length, sr);
  const at = (bar: number, s: number) => (bar * 16 + s) * step;

  // Seeded noise (mulberry32), so a render is repeatable.
  let seed = spec.seed >>> 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const noise = ctx.createBuffer(1, sr * 2, sr);
  noise.getChannelData(0).forEach((_, i, d) => (d[i] = rand() * 2 - 1));

  // ---- buses: master (compressor), reverb, dotted-8th delay, and a ducked music bus (sidechain).
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.12;
  comp.connect(ctx.destination);
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(comp);

  const ir = ctx.createBuffer(2, Math.floor(sr * 1.6), sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (rand() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  const verb = ctx.createConvolver();
  verb.buffer = ir;
  const verbIn = ctx.createGain();
  verbIn.gain.value = 0.22;
  verbIn.connect(verb).connect(master);

  const delay = ctx.createDelay(2);
  delay.delayTime.value = step * 3;
  const fb = ctx.createGain();
  fb.gain.value = 0.32;
  const dTone = ctx.createBiquadFilter();
  dTone.type = 'lowpass';
  dTone.frequency.value = 2200;
  const delayIn = ctx.createGain();
  delayIn.gain.value = 0.2;
  delayIn.connect(delay).connect(dTone).connect(fb).connect(delay);
  dTone.connect(master);

  const duck = ctx.createGain();
  duck.connect(master);

  const env = (g: GainNode, t: number, peak: number, decay: number, attack = 0.002) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  const noiseHit = (
    t: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    peak: number,
    decay: number,
    out: AudioNode = master,
  ) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, decay);
    src.connect(f).connect(g).connect(out);
    src.start(t, rand() * 0.4);
    src.stop(t + decay + 0.05);
    return g;
  };

  // ---- drums
  const kick = (t: number) => {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(47, t + 0.11);
    const g = ctx.createGain();
    env(g, t, 1, 0.42);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.5);
    noiseHit(t, 'highpass', 2500, 0.7, 0.18, 0.006);
    // Sidechain: the music bus ducks on every kick and swells back.
    duck.gain.setValueAtTime(0.4, t);
    duck.gain.linearRampToValueAtTime(1, t + step * 2.4);
  };
  const clap = (t: number) => {
    for (const dt of [0, 0.011, 0.022]) noiseHit(t + dt, 'bandpass', 1400, 0.9, 0.32, 0.012);
    noiseHit(t + 0.03, 'bandpass', 1400, 0.9, 0.3, 0.19);
    noiseHit(t + 0.03, 'bandpass', 1600, 0.9, 0.25, 0.25, verbIn);
  };
  const hat = (t: number, vel: number, open = false) =>
    noiseHit(t, 'highpass', open ? 7000 : 8500, 0.8, 0.26 * vel, open ? 0.2 : 0.035);
  const shaker = (t: number, vel: number) => noiseHit(t, 'bandpass', 5200, 1.4, 0.09 * vel, 0.05);
  const rim = (t: number) => {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 1750;
    const g = ctx.createGain();
    env(g, t, 0.16, 0.03);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.06);
    noiseHit(t, 'bandpass', 3200, 2, 0.1, 0.025);
    noiseHit(t, 'bandpass', 3200, 2, 0.06, 0.03, delayIn);
  };
  const crash = (t: number) => {
    noiseHit(t, 'highpass', 3800, 0.5, 0.16, 1.5);
    noiseHit(t, 'highpass', 3800, 0.5, 0.12, 1.2, verbIn);
  };
  const riser = (t0: number, t1: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(500, t0);
    f.frequency.exponentialRampToValueAtTime(9000, t1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t1 - 0.01);
    g.gain.linearRampToValueAtTime(0, t1);
    src.connect(f).connect(g).connect(master);
    src.start(t0);
    src.stop(t1);
  };

  // ---- deep: electric piano (2-operator FM, a soft bell that mellows) and a round bass
  const ep = (t: number, freqs: number[], dur: number) => {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3000;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(lp);
    lp.connect(duck);
    lp.connect(verbIn);
    lp.connect(delayIn);
    for (const f of freqs) {
      const car = ctx.createOscillator();
      car.frequency.value = f * (1 + (rand() - 0.5) * 0.002);
      const mod = ctx.createOscillator();
      mod.frequency.value = f;
      const idx = ctx.createGain();
      idx.gain.setValueAtTime(f * 1.4, t);
      idx.gain.exponentialRampToValueAtTime(f * 0.12, t + 0.35);
      mod.connect(idx).connect(car.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.022, t + 0.5);
      g.gain.setValueAtTime(0.022, t + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
      car.connect(g).connect(bus);
      car.start(t);
      mod.start(t);
      car.stop(t + dur + 0.3);
      mod.stop(t + dur + 0.3);
    }
  };
  const roundBass = (t: number, f: number, dur: number) => {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.15;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.4, t + 0.012);
    g.gain.setValueAtTime(0.34, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp);
    o2.connect(g2).connect(lp);
    lp.connect(g).connect(duck);
    for (const x of [o, o2]) {
      x.start(t);
      x.stop(t + dur + 0.02);
    }
  };

  // ---- tech: a rubbery bass riff (two detuned saws through a resonant, enveloped low-pass)
  const rubber = (t: number, f: number, accent: boolean) => {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 9;
    lp.frequency.setValueAtTime(180, t);
    lp.frequency.linearRampToValueAtTime(accent ? 2100 : 1100, t + 0.006);
    lp.frequency.exponentialRampToValueAtTime(200, t + 0.17);
    const g = ctx.createGain();
    env(g, t, accent ? 0.62 : 0.46, step * 0.95, 0.004);
    lp.connect(g).connect(duck);
    for (const cents of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = cents;
      o.connect(lp);
      o.start(t);
      o.stop(t + step + 0.05);
    }
  };

  // ---- the arrangement
  const N = { A1: 55, C2: 65.41, D2: 73.42, E2: 82.41, G2: 98, A2: 110 };
  const AM9 = [196, 246.94, 261.63, 329.63]; // G3 B3 C4 E4 over A
  const DM9 = [174.61, 220, 261.63, 329.63]; // F3 A3 C4 E4 over D
  const RIFF: [number, number, boolean][] = [
    [2, N.A1, true],
    [3, N.A1, false],
    [6, N.A2, true],
    [7, N.A1, false],
    [10, N.A1, true],
    [11, N.C2, false],
    [13, N.A1, false],
    [14, N.G2, true],
    [15, N.A1, false],
  ];
  let deepBar = 0;
  spec.sections.forEach((sec, bar) => {
    const next = spec.sections[bar + 1];
    const prev = spec.sections[bar - 1];
    for (let b = 0; b < 4; b++) kick(at(bar, b * 4));
    clap(at(bar, 4));
    clap(at(bar, 12));
    if (sec === 'tech') {
      if (prev !== 'tech') crash(at(bar, 0));
      for (let s = 0; s < 16; s++) {
        hat(at(bar, s), [0.35, 0.5, 1, 0.5][s % 4] ?? 0.5, s % 4 === 2);
        shaker(at(bar, s) + 0.008, s % 2 ? 0.6 : 1);
      }
      for (const s of [3, 7, 11, 14]) rim(at(bar, s));
      for (const [s, f, acc] of RIFF) rubber(at(bar, s), f, acc);
      return;
    }
    for (const s of [2, 6, 10, 14]) hat(at(bar, s), 0.9);
    if (sec !== 'deep') return;
    for (let s = 0; s < 16; s++) shaker(at(bar, s) + 0.01, s % 4 === 2 ? 0.7 : 0.35);
    const minor = deepBar % 2 === 0;
    const chord = minor ? AM9 : DM9;
    const root = minor ? N.A1 : N.D2;
    const fifth = minor ? N.E2 : N.A1;
    for (const [s, d] of [
      [0, 5],
      [7, 3],
      [10, 5],
    ] as const)
      ep(at(bar, s), chord, d * step);
    for (const [s, f, d] of [
      [2, root, 2],
      [6, root, 1.5],
      [10, root, 2],
      [13, fifth, 2],
    ] as const)
      roundBass(at(bar, s), f, d * step);
    if (next === 'tech') riser(at(bar, 12), at(bar, 16));
    deepBar++;
  });

  // ---- render, normalise to -1 dBFS, 16-bit WAV
  const out = await ctx.startRendering();
  const L = out.getChannelData(0);
  const R = out.getChannelData(1);
  let peak = 0;
  for (let i = 0; i < L.length; i++)
    peak = Math.max(peak, Math.abs(L[i] ?? 0), Math.abs(R[i] ?? 0));
  const gain = peak > 0 ? 0.891 / peak : 1;
  const fade = Math.floor(sr * 0.25);
  const n = L.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const str = (o: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const f = i > n - fade ? (n - i) / fade : 1;
    for (const [c, ch] of [L, R].entries()) {
      const x = Math.max(-1, Math.min(1, (ch[i] ?? 0) * gain * f));
      v.setInt16(44 + i * 4 + c * 2, Math.round(x * 32767), true);
    }
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
