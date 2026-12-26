// All sound is made here from oscillators and noise. The game only asks for sounds by name.
type Layer =
  | { osc: OscillatorType; from: number; to: number; at?: number; len: number; vol: number }
  | { noise: "low" | "band" | "high"; from: number; to: number; at?: number; len: number; vol: number; q?: number };

const tone = (osc: OscillatorType, from: number, to: number, len: number, vol: number, at = 0): Layer => ({ osc, from, to, len, vol, at });
const hiss = (noise: "low" | "band" | "high", from: number, to: number, len: number, vol: number, at = 0, q = 1): Layer => ({ noise, from, to, len, vol, at, q });
const arp = (notes: number[], step: number, len: number, vol: number, osc: OscillatorType = "triangle") => notes.map((n, i) => tone(osc, n, n, len, vol, i * step));

const SOUNDS: Record<string, Layer[]> = {
  swing: [hiss("band", 900, 2600, 0.13, 0.5, 0, 1.6)],
  swingbig: [hiss("band", 420, 1900, 0.2, 0.7, 0, 1.3), tone("sine", 170, 70, 0.16, 0.25)],
  hit: [tone("square", 210, 62, 0.09, 0.32), hiss("low", 2600, 500, 0.09, 0.6), hiss("high", 5200, 3500, 0.035, 0.22)],
  hitbig: [tone("square", 150, 38, 0.2, 0.42), hiss("low", 1900, 200, 0.2, 0.8), hiss("high", 4200, 2600, 0.05, 0.25)],
  crit: [tone("square", 260, 60, 0.13, 0.36), hiss("low", 3600, 400, 0.13, 0.7), tone("triangle", 1500, 2100, 0.14, 0.24), tone("triangle", 2250, 3000, 0.16, 0.14, 0.03)],
  kill: [hiss("low", 2300, 160, 0.34, 0.8), tone("triangle", 320, 48, 0.24, 0.45), hiss("band", 1500, 700, 0.09, 0.35, 0.09, 3), hiss("band", 1800, 900, 0.07, 0.25, 0.17, 3)],
  slam: [tone("sine", 125, 30, 0.42, 0.95), hiss("low", 1000, 70, 0.38, 0.8), hiss("band", 1300, 600, 0.12, 0.28, 0.07, 2)],
  roll: [hiss("low", 700, 1500, 0.11, 0.4), hiss("low", 1200, 380, 0.15, 0.4, 0.13)],
  hurt: [tone("sawtooth", 330, 88, 0.24, 0.3), hiss("low", 1700, 280, 0.17, 0.7)],
  death: [tone("sawtooth", 250, 32, 1.1, 0.35), tone("sine", 105, 26, 1.3, 0.8), hiss("low", 2400, 60, 1, 0.7)],
  gold: [tone("square", 988, 988, 0.045, 0.13), tone("square", 1319, 1319, 0.12, 0.13, 0.04)],
  tick: [tone("square", 640, 480, 0.045, 0.2), hiss("high", 3200, 2600, 0.03, 0.2)],
  arrow: [tone("triangle", 720, 170, 0.12, 0.38), hiss("high", 2600, 5200, 0.11, 0.3)],
  potion: [...arp([330, 440, 554, 740], 0.055, 0.16, 0.24, "sine"), hiss("band", 800, 1900, 0.28, 0.14)],
  equip: [tone("square", 196, 196, 0.07, 0.24), tone("square", 392, 392, 0.13, 0.24, 0.07), hiss("band", 3300, 2400, 0.1, 0.32, 0.07, 4)],
  drop: arp([440, 660, 880], 0.06, 0.18, 0.2),
  legend: [...arp([440, 554, 659, 880, 1109], 0.085, 0.42, 0.2), tone("sine", 110, 110, 0.9, 0.35)],
  windup: [tone("sawtooth", 130, 420, 0.32, 0.15), hiss("band", 700, 2200, 0.32, 0.1, 0, 5)],
  charge: [hiss("low", 420, 1500, 0.55, 0.6), tone("sawtooth", 74, 118, 0.5, 0.25)],
  lob: [tone("sine", 240, 640, 0.24, 0.34), hiss("band", 700, 1500, 0.18, 0.2)],
  burst: [hiss("low", 2900, 110, 0.46, 0.9), tone("sine", 165, 36, 0.36, 0.7)],
  bite: [tone("square", 320, 85, 0.06, 0.4), hiss("band", 2300, 1100, 0.05, 0.6, 0, 3), hiss("band", 1700, 900, 0.05, 0.4, 0.07, 3)],
  hop: [tone("sine", 180, 90, 0.07, 0.4), hiss("low", 900, 300, 0.06, 0.4)],
  crack: [hiss("band", 1500, 600, 0.12, 0.8, 0, 2), tone("square", 230, 80, 0.07, 0.26), hiss("band", 2300, 900, 0.07, 0.4, 0.06, 3)],
  smash: [hiss("high", 3000, 1900, 0.2, 0.5), tone("triangle", 1900, 700, 0.09, 0.18), tone("triangle", 2600, 1300, 0.07, 0.12, 0.05)],
  spawn: [tone("sine", 62, 210, 0.42, 0.4), hiss("low", 320, 1100, 0.42, 0.3)],
  wave: [tone("sawtooth", 98, 98, 0.55, 0.22), tone("sawtooth", 147, 147, 0.55, 0.16, 0.02), tone("sine", 49, 49, 0.7, 0.6)],
  clear: [...arp([392, 494, 587, 784], 0.11, 0.5, 0.2), tone("sine", 98, 98, 0.9, 0.35)],
  gate: [hiss("low", 240, 440, 0.95, 0.65), tone("sawtooth", 52, 74, 0.95, 0.16)],
  mutter: [0, 0.09, 0.17, 0.28, 0.36].map((at, i) => tone("sawtooth", [150, 128, 160, 118, 96][i]!, [120, 140, 118, 100, 80][i]!, 0.075, 0.13, at)),
  keys: [hiss("high", 5200, 3800, 0.2, 0.35, 0, 4), ...[0, 0.03, 0.07, 0.1].map((at, i) => tone("triangle", 2300 + i * 320, 1900 + i * 260, 0.13, 0.12, at))],
  bossup: [tone("sawtooth", 55, 55, 1.5, 0.34), tone("sawtooth", 82.4, 82.4, 1.5, 0.24, 0.02), tone("sawtooth", 116.5, 110, 1.4, 0.18, 0.05), tone("sine", 41, 30, 1.7, 0.9), hiss("low", 500, 90, 1.2, 0.5)],
  bossdown: [hiss("low", 3200, 50, 1.6, 0.9), tone("sawtooth", 220, 28, 1.5, 0.4), tone("sine", 90, 24, 1.8, 0.9), ...arp([392, 330, 262, 196], 0.16, 0.5, 0.14)],
  hotfix: [tone("square", 440, 440, 0.09, 0.16), tone("square", 330, 330, 0.09, 0.16, 0.11), tone("square", 220, 220, 0.22, 0.16, 0.22)],
};

export class GameAudio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private live = 0;
  private fight = 0; // 0 calm, 1 fighting, 2 boss
  muted = false;
  private soft = false;
  private top!: BiquadFilterNode;

  /** Must be called from a click or key press. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    const c = (this.ctx = new AudioContext());
    const squash = new DynamicsCompressorNode(c, { threshold: -16, ratio: 5, attack: 0.002, release: 0.14 });
    this.out = new GainNode(c, { gain: 0.6 });
    this.top = new BiquadFilterNode(c, { type: "lowpass", frequency: 20_000 });
    this.out.connect(this.top).connect(squash).connect(c.destination);
    this.level();
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.ambience();
  }
  toggle() {
    this.muted = !this.muted;
    this.level();
    return this.muted;
  }
  /** Calm mode: quieter, with the sharp edges taken off. */
  gentle(on: boolean) {
    this.soft = on;
    this.level();
  }
  private level() {
    if (!this.ctx) return;
    this.out.gain.setTargetAtTime(this.muted ? 0 : this.soft ? 0.36 : 0.6, this.ctx.currentTime, 0.03);
    this.top.frequency.setTargetAtTime(this.soft ? 2600 : 20_000, this.ctx.currentTime, 0.03);
  }
  mood(m: "calm" | "fight" | "boss") {
    this.fight = m === "calm" ? 0 : m === "fight" ? 1 : 2;
  }

  play(name: string, gain = 1, pitch = 1, pan = 0) {
    const c = this.ctx;
    const layers = SOUNDS[name];
    if (!c || !layers || this.live > 40 || this.muted) return;
    const bus = new StereoPannerNode(c, { pan });
    bus.connect(this.out);
    let end = 0;
    for (const l of layers) {
      const t = c.currentTime + (l.at ?? 0) / pitch;
      const len = l.len / Math.sqrt(pitch);
      end = Math.max(end, (l.at ?? 0) / pitch + len);
      const env = new GainNode(c, { gain: 0 });
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(l.vol * gain, t + Math.min(0.006, len * 0.2));
      env.gain.exponentialRampToValueAtTime(0.0008, t + len);
      env.connect(bus);
      if ("osc" in l) {
        const o = new OscillatorNode(c, { type: l.osc, frequency: l.from * pitch });
        o.frequency.exponentialRampToValueAtTime(Math.max(20, l.to * pitch), t + len);
        o.connect(env);
        o.start(t);
        o.stop(t + len + 0.02);
      } else {
        const s = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true });
        const f = new BiquadFilterNode(c, { type: `${l.noise}pass` as BiquadFilterType, frequency: l.from * pitch, Q: l.q ?? 1 });
        f.frequency.exponentialRampToValueAtTime(Math.max(30, l.to * pitch), t + len);
        s.connect(f).connect(env);
        s.start(t, Math.random() * 0.8);
        s.stop(t + len + 0.02);
      }
    }
    this.live++;
    setTimeout(() => {
      this.live--;
      bus.disconnect();
    }, end * 1000 + 120);
  }

  /** A low cave drone, slow plucked notes, and a pulse while enemies are up. */
  private ambience() {
    const c = this.ctx!;
    const bed = new GainNode(c, { gain: 0.05 });
    const dark = new BiquadFilterNode(c, { type: "lowpass", frequency: 240 });
    bed.connect(dark).connect(this.out);
    for (const f of [55, 55.4, 82.4]) {
      const o = new OscillatorNode(c, { type: "sawtooth", frequency: f });
      o.connect(bed);
      o.start();
    }
    const echo = new DelayNode(c, { delayTime: 0.42, maxDelayTime: 1 });
    const back = new GainNode(c, { gain: 0.5 });
    echo.connect(back).connect(echo);
    echo.connect(this.out);
    const scale = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
    let beat = 0;
    setInterval(() => {
      if (c.state !== "running" || this.muted || document.hidden) return;
      beat++;
      const t = c.currentTime + 0.02;
      if (beat % 8 === 1 || (this.fight && beat % 4 === 3 && Math.random() < 0.55)) {
        const f = scale[Math.floor(Math.random() * scale.length)]! / (this.fight ? 2 : 1);
        const g = new GainNode(c, { gain: 0 });
        g.gain.linearRampToValueAtTime(0.05, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 1.3);
        const o = new OscillatorNode(c, { type: "triangle", frequency: f });
        o.connect(g);
        g.connect(echo);
        g.connect(this.out);
        o.start(t);
        o.stop(t + 1.4);
      }
      if (this.fight === 2) {
        // The boss gets a marching bass line.
        const line = [55, 55, 65.4, 55, 49, 49, 58.3, 51.9];
        const f = line[Math.floor(beat / 2) % 8]!;
        const g = new GainNode(c, { gain: 0 });
        g.gain.linearRampToValueAtTime(beat % 2 ? 0.05 : 0.1, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
        const o = new OscillatorNode(c, { type: "square", frequency: beat % 2 ? f * 2 : f });
        const low = new BiquadFilterNode(c, { type: "lowpass", frequency: 480 });
        o.connect(low).connect(g).connect(this.out);
        o.start(t);
        o.stop(t + 0.26);
      }
      if (this.fight && beat % 2 === 0) {
        const g = new GainNode(c, { gain: 0 });
        g.gain.linearRampToValueAtTime(beat % 8 === 0 ? 0.34 : 0.2, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.22);
        const o = new OscillatorNode(c, { type: "sine", frequency: 92 });
        o.frequency.exponentialRampToValueAtTime(40, t + 0.14);
        o.connect(g).connect(this.out);
        o.start(t);
        o.stop(t + 0.25);
      }
    }, 250);
  }
}
