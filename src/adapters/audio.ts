import { midiToFreq } from '../core/music/pitch';

export type ClickAccent = 'strong' | 'medium' | 'weak';

export interface SequenceEvent {
  midis: number[];
  offsetSec: number;
  durationSec: number;
  velocity?: number;
}

export interface MetronomeConfig {
  bpm: number;
  beatsPerBar: number;
  accentPattern?: readonly ClickAccent[];
  onBeat?: (beatIndex: number, scheduledTimeSec: number) => void;
}

export interface AudioEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  getCurrentTime(): number;
  playNote(midi: number, options?: { durationSec?: number; velocity?: number; whenSec?: number }): void;
  playChord(
    midis: readonly number[],
    options?: { arpeggiateMs?: number; durationSec?: number; velocity?: number; whenSec?: number },
  ): void;
  playSequence(events: readonly SequenceEvent[]): () => void;
  playClick(accent: ClickAccent, whenSec?: number): void;
  startMetronome(config: MetronomeConfig): () => void;
  loadSparseSamples(baseUrl?: string): Promise<boolean>;
}

const SPARSE_SAMPLE_MIDIS = [36, 42, 48, 54, 60, 66, 72, 84] as const;

class WebAudioPianoEngine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private sampleBuffers = new Map<number, AudioBuffer>();
  private samplesAttempted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
          }
        });
      }
    }
    return this.ctx;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock edge cases on headless or restricted contexts.
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  getCurrentTime(): number {
    const ctx = this.ensureContext();
    return ctx ? ctx.currentTime : performance.now() / 1000;
  }

  async loadSparseSamples(baseUrl = '/samples'): Promise<boolean> {
    if (this.samplesAttempted) return this.sampleBuffers.size > 0;
    this.samplesAttempted = true;
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch === 'undefined') return false;
    try {
      const results = await Promise.allSettled(
        SPARSE_SAMPLE_MIDIS.map(async (midi) => {
          const res = await fetch(`${baseUrl}/piano-${midi}.mp3`);
          if (!res.ok) return;
          const ct = res.headers.get('content-type') ?? '';
          if (ct.includes('text/html')) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.sampleBuffers.set(midi, buf);
        }),
      );
      return results.some((r) => r.status === 'fulfilled') && this.sampleBuffers.size > 0;
    } catch {
      return false;
    }
  }

  private findNearestSample(midi: number): { sampleMidi: number; buffer: AudioBuffer } | null {
    if (this.sampleBuffers.size === 0) return null;
    let bestMidi = -1;
    let bestDist = Infinity;
    for (const sm of this.sampleBuffers.keys()) {
      const d = Math.abs(sm - midi);
      if (d < bestDist) {
        bestDist = d;
        bestMidi = sm;
      }
    }
    if (bestMidi === -1 || bestDist > 6) return null;
    const buffer = this.sampleBuffers.get(bestMidi);
    return buffer ? { sampleMidi: bestMidi, buffer } : null;
  }

  playNote(
    midi: number,
    options?: { durationSec?: number; velocity?: number; whenSec?: number },
  ): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = options?.whenSec ?? ctx.currentTime + 0.005;
    const duration = options?.durationSec ?? 0.9;
    const velocity = Math.min(1, Math.max(0.1, options?.velocity ?? 0.72));

    const sample = this.findNearestSample(midi);
    if (sample) {
      const src = ctx.createBufferSource();
      src.buffer = sample.buffer;
      src.playbackRate.value = Math.pow(2, (midi - sample.sampleMidi) / 12);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(velocity * 0.85, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + duration + 0.25);
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + duration + 0.3);
      return;
    }

    const freq = midiToFreq(midi);
    const master = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(6200, freq * 8), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 2.2), now + duration * 0.85);

    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(velocity * 0.34, now + 0.009);
    master.gain.exponentialRampToValueAtTime(velocity * 0.14, now + 0.18);
    master.gain.exponentialRampToValueAtTime(0.0005, now + duration);

    const partials: Array<[number, OscillatorType, number]> = [
      [1, 'triangle', 1.0],
      [2, 'sine', 0.42],
      [3, 'sine', 0.18],
      [4, 'sine', 0.08],
    ];

    filter.connect(master);
    master.connect(ctx.destination);

    for (const [mult, type, amp] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, now);
      g.gain.setValueAtTime(amp, now);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + duration + 0.04);
    }
  }

  playChord(
    midis: readonly number[],
    options?: { arpeggiateMs?: number; durationSec?: number; velocity?: number; whenSec?: number },
  ): void {
    const base = options?.whenSec ?? this.getCurrentTime() + 0.008;
    const arpSec = (options?.arpeggiateMs ?? 0) / 1000;
    const vel = (options?.velocity ?? 0.72) * (midis.length > 2 ? 0.78 : 0.9);
    midis.forEach((m, idx) => {
      this.playNote(m, {
        durationSec: options?.durationSec ?? 1.15,
        velocity: vel,
        whenSec: base + idx * arpSec,
      });
    });
  }

  playSequence(events: readonly SequenceEvent[]): () => void {
    const timers: number[] = [];
    const base = this.getCurrentTime() + 0.03;
    for (const ev of events) {
      const targetTime = base + ev.offsetSec;
      const delayMs = Math.max(0, (ev.offsetSec - 0.05) * 1000);
      const id = window.setTimeout(() => {
        this.playChord(ev.midis, {
          durationSec: ev.durationSec,
          velocity: ev.velocity ?? 0.72,
          whenSec: Math.max(this.getCurrentTime() + 0.005, targetTime),
        });
      }, delayMs);
      timers.push(id);
    }
    return () => {
      for (const t of timers) {
        window.clearTimeout(t);
      }
    };
  }

  playClick(accent: ClickAccent, whenSec?: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const t = whenSec ?? ctx.currentTime + 0.005;
    const freq = accent === 'strong' ? 1280 : accent === 'medium' ? 980 : 780;
    const peak = accent === 'strong' ? 0.42 : accent === 'medium' ? 0.28 : 0.2;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.035);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  startMetronome(config: MetronomeConfig): () => void {
    this.unlock();
    const beatSec = 60 / Math.max(30, Math.min(240, config.bpm));
    const lookaheadSec = 0.1;
    let nextBeatTime = this.getCurrentTime() + 0.04;
    let beatCount = 0;
    let stopped = false;

    const tick = () => {
      if (stopped) return;
      const now = this.getCurrentTime();
      while (nextBeatTime < now + lookaheadSec) {
        const beatInBar = beatCount % config.beatsPerBar;
        const accent: ClickAccent =
          config.accentPattern?.[beatInBar] ?? (beatInBar === 0 ? 'strong' : 'weak');
        this.playClick(accent, nextBeatTime);
        const scheduledIdx = beatCount;
        const scheduledTime = nextBeatTime;
        if (config.onBeat) {
          const waitMs = Math.max(0, (scheduledTime - now) * 1000);
          window.setTimeout(() => {
            if (!stopped) config.onBeat?.(scheduledIdx, scheduledTime);
          }, waitMs);
        }
        nextBeatTime += beatSec;
        beatCount++;
      }
    };

    tick();
    const timer = window.setInterval(tick, 25);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }
}

export const audioEngine: AudioEngine = new WebAudioPianoEngine();
