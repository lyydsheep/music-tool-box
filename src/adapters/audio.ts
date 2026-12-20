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
  playNote(midi: number, options?: { durationSec?: number; velocity?: number; whenSec?: number; mechanicalClick?: boolean }): () => void;
  playChord(
    midis: readonly number[],
    options?: { arpeggiateMs?: number; durationSec?: number; velocity?: number; whenSec?: number },
  ): () => void;
  playSequence(events: readonly SequenceEvent[]): () => void;
  playClick(accent: ClickAccent, whenSec?: number): void;
  playMechanicalClick(kind?: 'key' | 'switch' | 'cartridge'): void;
  playClearChime(): void;
  startMetronome(config: MetronomeConfig): () => void;
  loadSparseSamples(baseUrl?: string): Promise<boolean>;
}

const SPARSE_SAMPLE_MIDIS = [36, 42, 48, 54, 60, 66, 72, 84] as const;

type ContextFactory = () => AudioContext | null;

function defaultContextFactory(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext || g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

export class WebAudioPianoEngine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private muted = false;
  private sampleBuffers = new Map<number, AudioBuffer>();
  private samplesAttempted = false;
  private readonly createContext: ContextFactory;

  constructor(createContext: ContextFactory = defaultContextFactory) {
    this.createContext = createContext;
  }

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      this.ctx = this.createContext();
      if (!this.ctx) return null;
      const master = this.ctx.createGain();
      master.gain.value = 0.82;
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;
        master.connect(comp);
        comp.connect(this.ctx.destination);
      } else {
        master.connect(this.ctx.destination);
      }
      this.masterBus = master;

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

  private destinationNode(ctx: AudioContext): AudioNode {
    return this.masterBus ?? ctx.destination;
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
      src.connect(this.destinationNode(ctx));
      src.start(0);
    } catch {
      // Ignore unlock edge cases on restricted contexts.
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
    return ctx ? ctx.currentTime : Date.now() / 1000;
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
    options?: { durationSec?: number; velocity?: number; whenSec?: number; mechanicalClick?: boolean },
  ): () => void {
    if (this.muted) return () => {};
    const ctx = this.ensureContext();
    if (!ctx) return () => {};
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    if (options?.mechanicalClick) {
      this.playMechanicalClick('key');
    }

    const now = Math.max(ctx.currentTime + 0.004, options?.whenSec ?? ctx.currentTime + 0.005);
    const registerFactor = Math.max(0.55, Math.min(1.4, 1 - (midi - 60) * 0.015));
    const duration = Math.max(0.06, (options?.durationSec ?? 0.95) * registerFactor);
    const velocity = Math.min(1, Math.max(0.1, options?.velocity ?? 0.72));
    const dest = this.destinationNode(ctx);

    const sample = this.findNearestSample(midi);
    if (sample) {
      const src = ctx.createBufferSource();
      src.buffer = sample.buffer;
      src.playbackRate.value = Math.pow(2, (midi - sample.sampleMidi) / 12);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(velocity * 0.78, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration + 0.16);
      gain.gain.linearRampToValueAtTime(0, now + duration + 0.2);
      src.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.stop(now + duration + 0.22);
      return () => {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
        gain.gain.linearRampToValueAtTime(0, t + 0.018);
        try {
          src.stop(t + 0.025);
        } catch {
          // Ignore already-stopped source.
        }
      };
    }

    const freq = midiToFreq(midi);
    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const startCutoff = Math.min(5800, freq * (5.2 + velocity * 3.8));
    const endCutoff = Math.max(360, freq * 1.9);
    filter.frequency.setValueAtTime(startCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(endCutoff, now + duration * 0.85);

    const peak = velocity * 0.28;
    const attackEnd = now + 0.008;
    const kneeTime = now + Math.min(0.18, Math.max(0.03, duration * 0.32));
    const decayEnd = now + duration;
    const releaseEnd = decayEnd + 0.035;

    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peak, attackEnd);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.002, peak * 0.45), kneeTime);
    voiceGain.gain.exponentialRampToValueAtTime(0.001, decayEnd);
    voiceGain.gain.linearRampToValueAtTime(0, releaseEnd);

    const partials: Array<[number, OscillatorType, number, number]> = [
      [1, 'triangle', 0.9, 0],
      [2, 'sine', 0.36, 1.4],
      [3, 'sine', 0.14, -1.8],
      [4, 'sine', 0.06, 2.2],
    ];

    filter.connect(voiceGain);
    voiceGain.connect(dest);

    const oscs: OscillatorNode[] = [];
    for (const [mult, type, amp, detuneCents] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, now);
      osc.detune.setValueAtTime(detuneCents, now);
      g.gain.setValueAtTime(amp, now);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(releaseEnd + 0.015);
      oscs.push(osc);
    }

    // Subtle 7ms hammer transient for acoustic attack definition.
    const pingOsc = ctx.createOscillator();
    const pingGain = ctx.createGain();
    pingOsc.type = 'sine';
    pingOsc.frequency.setValueAtTime(Math.min(4200, freq * 5.5), now);
    pingGain.gain.setValueAtTime(0.0001, now);
    pingGain.gain.linearRampToValueAtTime(velocity * 0.055, now + 0.002);
    pingGain.gain.linearRampToValueAtTime(0, now + 0.012);
    pingOsc.connect(pingGain);
    pingGain.connect(filter);
    pingOsc.start(now);
    pingOsc.stop(now + 0.016);
    oscs.push(pingOsc);

    return () => {
      const t = ctx.currentTime;
      voiceGain.gain.cancelScheduledValues(t);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
      voiceGain.gain.linearRampToValueAtTime(0, t + 0.018);
      for (const osc of oscs) {
        try {
          osc.stop(t + 0.025);
        } catch {
          // Ignore already-stopped oscillator.
        }
      }
    };
  }

  playChord(
    midis: readonly number[],
    options?: { arpeggiateMs?: number; durationSec?: number; velocity?: number; whenSec?: number },
  ): () => void {
    const base = options?.whenSec ?? this.getCurrentTime() + 0.008;
    const arpSec = (options?.arpeggiateMs ?? 0) / 1000;
    const vel = (options?.velocity ?? 0.72) * (midis.length > 2 ? 0.72 : 0.86);
    const cancels = midis.map((m, idx) =>
      this.playNote(m, {
        durationSec: options?.durationSec ?? 1.15,
        velocity: vel,
        whenSec: base + idx * arpSec,
      }),
    );
    return () => {
      for (const stop of cancels) stop();
    };
  }

  playSequence(events: readonly SequenceEvent[]): () => void {
    const base = this.getCurrentTime() + 0.025;
    const cancels: Array<() => void> = [];
    for (const ev of events) {
      cancels.push(
        this.playChord(ev.midis, {
          durationSec: ev.durationSec,
          velocity: ev.velocity ?? 0.72,
          whenSec: base + ev.offsetSec,
        }),
      );
    }
    return () => {
      for (const stop of cancels) stop();
    };
  }

  playClick(accent: ClickAccent, whenSec?: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const t = Math.max(ctx.currentTime + 0.002, whenSec ?? ctx.currentTime + 0.005);
    const freq = accent === 'strong' ? 1280 : accent === 'medium' ? 980 : 780;
    const peak = accent === 'strong' ? 0.36 : accent === 'medium' ? 0.24 : 0.17;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.032);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.04);
    gain.gain.linearRampToValueAtTime(0, t + 0.048);

    osc.connect(gain);
    gain.connect(this.destinationNode(ctx));
    osc.start(t);
    osc.stop(t + 0.055);
  }

  playMechanicalClick(kind: 'key' | 'switch' | 'cartridge' = 'key'): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const t = ctx.currentTime + 0.002;
    const dest = this.destinationNode(ctx);

    const pulse = (offsetSec: number, freq: number, amp: number, lenSec: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + offsetSec);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.38, t + offsetSec + lenSec);
      gain.gain.setValueAtTime(0.0001, t + offsetSec);
      gain.gain.linearRampToValueAtTime(amp, t + offsetSec + 0.0015);
      gain.gain.linearRampToValueAtTime(0, t + offsetSec + lenSec);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t + offsetSec);
      osc.stop(t + offsetSec + lenSec + 0.005);
    };

    if (kind === 'cartridge') {
      pulse(0, 1700, 0.12, 0.014);
      pulse(0.022, 2400, 0.14, 0.016);
    } else if (kind === 'switch') {
      pulse(0, 1950, 0.11, 0.012);
    } else {
      pulse(0, 2100, 0.055, 0.01);
    }
  }

  playClearChime(): void {
    if (this.muted) return;
    const now = this.getCurrentTime() + 0.01;
    // Classic crisp 2-note handheld clear chime (B5 -> E6).
    this.playNote(83, { durationSec: 0.16, velocity: 0.55, whenSec: now });
    this.playNote(88, { durationSec: 0.34, velocity: 0.62, whenSec: now + 0.1 });
  }

  startMetronome(config: MetronomeConfig): () => void {
    this.unlock();
    const beatSec = 60 / Math.max(30, Math.min(240, config.bpm));
    const lookaheadSec = 0.1;
    let nextBeatTime = this.getCurrentTime() + 0.04;
    let beatCount = 0;
    let stopped = false;
    const pendingTimeouts: Array<ReturnType<typeof setTimeout>> = [];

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
          const tid = globalThis.setTimeout(() => {
            if (!stopped) config.onBeat?.(scheduledIdx, scheduledTime);
          }, waitMs);
          pendingTimeouts.push(tid);
        }
        nextBeatTime += beatSec;
        beatCount++;
      }
    };

    const timer = globalThis.setInterval(tick, 25);
    tick();
    return () => {
      stopped = true;
      globalThis.clearInterval(timer);
      for (const tid of pendingTimeouts) globalThis.clearTimeout(tid);
    };
  }
}

export const audioEngine: AudioEngine = new WebAudioPianoEngine();
