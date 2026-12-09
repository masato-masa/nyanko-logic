// 効果音と BGM。にゃんどくと同じ素材と鳴らし方（2026-12-08、ユーザー指定で にゃんどくの音を使う）。
//
// 効果音は録音（ElevenLabs で生成した音。src/assets/sfx/<名前>.wav、にゃんどくから写した）を鳴らし、
// 読み込めていない音だけ WebAudio の合成音で代わりに鳴らす。録音は再生速度で音程を変えて使い回す。
// BGM はにゃんどくの曲（Suno 有料プランで作成「Lilting Garden Path」、src/assets/bgm/main.mp3）を <audio> でループする。
// URL に ?mute を付けると、効果音も BGM も鳴らさない（確認用）。
import { settings } from './storage.ts';

const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();
let bgmOn = !forceMute && settings.bgm();

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let bgmBus: GainNode | null = null;

function audio(): AudioContext | null {
  if (forceMute || typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.5;
      const soften = ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 4200;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master.connect(soften).connect(comp).connect(ctx.destination);
      bgmBus = ctx.createGain();
      bgmBus.gain.value = BGM_GAIN;
      bgmBus.connect(ctx.destination);
      loadSamples(ctx);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number): void {
  const c = audio();
  if (!c || !master || !on) return;
  const t0 = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

// ---- 録音 ----
type SampleName = 'cat' | 'cross' | 'conflict' | 'win';
const sampleUrls = import.meta.glob('../assets/sfx/*.wav', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const buffers = new Map<SampleName, AudioBuffer>();
/** 録音はピーク 0.9 にそろえてあるので、役割に合わせて下げる（にゃんどくと同じ値） */
const SAMPLE_GAIN: Record<SampleName, number> = { cat: 0.42, cross: 0.22, conflict: 0.3, win: 0.7 };

function loadSamples(ac: AudioContext): void {
  for (const [path, url] of Object.entries(sampleUrls)) {
    const m = /\/(\w+)\.wav$/.exec(path);
    if (!m) continue;
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((d) => ac.decodeAudioData(d))
      .then((buf) => buffers.set(m[1] as SampleName, buf))
      .catch(() => undefined);
  }
}

const lastAt = new Map<SampleName, number>();
/** 録音を鳴らす。鳴らせたら true（音を切っているときも true にして合成音へ落とさない） */
function sample(name: SampleName, rate = 1, gainScale = 1): boolean {
  if (!on) return true;
  const ac = audio();
  if (!ac || !master) return true;
  const buf = buffers.get(name);
  if (!buf) return false;
  const now = performance.now();
  if (now - (lastAt.get(name) ?? -1e9) < 45) return true;
  lastAt.set(name, now);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ac.createGain();
  g.gain.value = SAMPLE_GAIN[name] * gainScale;
  src.connect(g).connect(master);
  src.start();
  return true;
}
const semis = (n: number): number => Math.pow(2, n / 12);

const buzz = (ms: number | number[]): void => {
  if (!on) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

// ---- BGM（にゃんどくと同じ: 約 −20dB、曲の端 2.5 秒で音量を上げ下げして継ぎ目を目立たせない） ----
const BGM_GAIN = 0.1;
const BGM_EDGE_FADE = 2.5;
const bgmUrl = Object.values(import.meta.glob('../assets/bgm/main.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[0];
let bgmEl: HTMLAudioElement | null = null;
let bgmNode: MediaElementAudioSourceNode | null = null;
let bgmTimer = 0;
let bgmPlayStart = 0;
let retryArmed = false;

function bgmElement(): HTMLAudioElement | null {
  if (!bgmUrl || typeof Audio === 'undefined' || forceMute) return null;
  if (!bgmEl) {
    bgmEl = new Audio(bgmUrl);
    bgmEl.preload = 'auto';
    bgmEl.loop = true;
    bgmEl.addEventListener('playing', () => (bgmPlayStart = performance.now()));
  }
  return bgmEl;
}
function bgmEnvelope(): void {
  const el = bgmEl;
  if (!el || !ctx || !bgmBus || el.paused) return;
  const d = el.duration;
  let k = Math.min(1, (performance.now() - bgmPlayStart) / 1200);
  if (Number.isFinite(d) && d > BGM_EDGE_FADE * 2) k = Math.min(k, el.currentTime / BGM_EDGE_FADE, (d - el.currentTime) / BGM_EDGE_FADE);
  k = Math.max(0, Math.min(1, k));
  bgmBus.gain.setTargetAtTime(BGM_GAIN * k * k, ctx.currentTime, 0.03);
}
function startBgm(): void {
  if (!bgmOn) return;
  const el = bgmElement();
  const ac = audio();
  if (!el || !ac || !bgmBus) return;
  if (!bgmNode) {
    bgmNode = ac.createMediaElementSource(el);
    bgmNode.connect(bgmBus);
  }
  if (!el.paused && ac.state === 'running') return;
  bgmBus.gain.cancelScheduledValues(ac.currentTime);
  bgmBus.gain.setValueAtTime(0.0001, ac.currentTime);
  if (!bgmTimer) bgmTimer = window.setInterval(bgmEnvelope, 50);
  bgmPlayStart = performance.now();
  if (el.paused) void el.play().catch(() => armRetry());
}
function armRetry(): void {
  if (retryArmed || typeof window === 'undefined') return;
  retryArmed = true;
  const events = ['pointerdown', 'keydown'];
  const go = (): void => {
    for (const ev of events) window.removeEventListener(ev, go, true);
    retryArmed = false;
    window.setTimeout(startBgm, 0);
  };
  for (const ev of events) window.addEventListener(ev, go, true);
}
if (typeof document !== 'undefined' && !forceMute) {
  // ブラウザは自動再生できないので、最初の操作で流し始める
  if (bgmOn) {
    bgmElement();
    armRetry();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) bgmEl?.pause();
    else if (bgmOn && bgmNode) {
      void ctx?.resume().catch(() => undefined);
      void bgmEl?.play().catch(() => armRetry());
    }
  });
}

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}
export const isBgmOn = (): boolean => bgmOn;
export function setBgmOn(v: boolean): void {
  bgmOn = v && !forceMute;
  settings.setBgm(v);
  if (bgmOn) startBgm();
  else bgmEl?.pause();
}

/** 猫が 1 マス進むたびに少しずつ高くなる（にゃんどくの「塗るほど上がる」と同じ考え方） */
let stepN = 0;
export const sfx = {
  /** 実行の始め。歩く音の高さを戻す */
  resetSteps(): void {
    stepN = 0;
  },
  /** 1 マス進む / カードを置く */
  step(): void {
    const n = stepN++ % 6;
    if (!sample('cross', semis(n * 1.5))) tone(292 + n * 17, 0.05, 'triangle', 0.03);
    buzz(6);
  },
  /** 向きを変える */
  turn(): void {
    if (!sample('cross', semis(5), 0.75)) tone(440, 0.05, 'triangle', 0.025);
  },
  /** 岩・段差・盤の端に当たった */
  bump(): void {
    buzz([0, 22, 45, 22]);
    if (sample('conflict', 1, 0.8)) return;
    tone(233, 0.09, 'triangle', 0.05);
    tone(196, 0.13, 'triangle', 0.05, 0.08);
  },
  /** ジャンプ */
  jump(): void {
    buzz(10);
    if (!sample('cat', semis(7), 0.7)) tone(300, 0.2, 'sine', 0.06, 0, 900);
  },
  /** 盤のカードを拾った */
  pick(): void {
    buzz(12);
    if (!sample('cat', semis(4), 0.8)) tone(660, 0.12, 'sine', 0.06);
  },
  /** 戻す・はずす */
  back(): void {
    if (!sample('cross', semis(-5), 0.9)) tone(420, 0.08, 'sine', 0.03, 0, 300);
  },
  hint(): void {
    buzz(10);
    if (!sample('cross', semis(8), 0.9)) tone(392, 0.07, 'sine', 0.03, 0, 523);
  },
  /** 体力が尽きた */
  empty(): void {
    [440, 392, 330, 262].forEach((f, i) => tone(f, 0.26, 'triangle', 0.05, i * 0.1));
    buzz([0, 40, 60, 80]);
  },
  /** おうちに着いた */
  clear(): void {
    buzz([0, 18, 60, 18, 60, 30]);
    if (sample('win')) return;
    [523.25, 587.33, 659.25, 880].forEach((f, i) => tone(f, 0.34, 'sine', 0.07, i * 0.085));
  },
};
