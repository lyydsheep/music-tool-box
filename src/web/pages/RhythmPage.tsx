import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ClickAccent, audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { NoteHighlight, StaffNoteInput, layoutStaff } from '../../core/engraving/staffLayout';
import {
  CURATED_RHYTHM_PATTERNS,
  MAX_BPM,
  METERS,
  METER_IDS,
  MIN_BPM,
  MeterId,
  RhythmPattern,
  RhythmRoundSummary,
  RhythmToken,
  TWO_HAND_DRILLS,
  TapEvaluation,
  TapGrade,
  TwoHandDrill,
  clampBpm,
  computeTapTempoBpm,
  describeTempoZh,
  evaluateRhythmTap,
  formatBeatLabel,
  formatTapFeedback,
  generateRhythmPattern,
  summarizeRhythmRound,
} from '../../core/music/rhythm';
import { StaffView } from '../components/StaffView';

type RhythmSubTab = 'metronome' | 'sight' | 'echo' | 'twohand';
type SessionPhase = 'idle' | 'countin' | 'demo' | 'playing' | 'summary';

interface RhythmPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
}

interface ScheduledEvent {
  timeSec: number;
  kind: 'click' | 'note';
  accent?: ClickAccent;
  midi?: number;
  durationSec?: number;
  velocity?: number;
}

interface TapTrackState {
  expectedTimes: number[];
  matched: Set<number>;
  grades: Map<number, TapGrade>;
  deltas: Map<number, number>;
  extraTaps: number;
}

interface SessionTrackSpec {
  tokens?: readonly RhythmToken[];
  expectedBeats: readonly number[];
  playheadRef?: { current: HTMLDivElement | null };
}

interface KeyTapBinding {
  code: string;
  canTrigger?: () => boolean;
  onDown: () => void;
  onUp: () => void;
}

const ROUND_TAIL_SEC = 0.22;
const EARLY_BEAT1_WINDOW_SEC = 0.16;

const S_COL12 = { display: 'flex', flexDirection: 'column', gap: '12px' } as const;
const S_COL10 = { display: 'flex', flexDirection: 'column', gap: '10px' } as const;
const S_SUB_HINT = { fontSize: '12px', fontWeight: 500, color: 'var(--ink-secondary)' } as const;
const S_STAFF_BOX = {
  background: '#fffdf9',
  border: '1px solid var(--border-soft)',
  borderRadius: 'var(--radius-md)',
  padding: '6px 4px',
} as const;

/* ============================================================================
 * Shared Timeline, Grading & Layout Helpers
 * ========================================================================== */

function startTimelineScheduler(events: readonly ScheduledEvent[]): () => void {
  const sorted = [...events].sort((a, b) => a.timeSec - b.timeSec);
  let cursor = 0;
  let stopped = false;
  let timerId: number | null = null;
  const lookaheadSec = 0.12;

  const stop = () => {
    stopped = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const tick = () => {
    if (stopped) return;
    const now = audioEngine.getCurrentTime();
    while (cursor < sorted.length) {
      const ev = sorted[cursor]!;
      if (ev.timeSec > now + lookaheadSec) break;
      if (ev.kind === 'click') {
        audioEngine.playClick(ev.accent ?? 'weak', ev.timeSec);
      } else if (ev.midi !== undefined) {
        audioEngine.playNote(ev.midi, {
          durationSec: ev.durationSec ?? 0.2,
          velocity: ev.velocity ?? 0.8,
          whenSec: ev.timeSec,
        });
      }
      cursor++;
    }
    if (cursor >= sorted.length) stop();
  };

  tick();
  if (!stopped) timerId = window.setInterval(tick, 25);
  return stop;
}

function useRhythmTimeline() {
  const stopSchedulerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    stopSchedulerRef.current?.();
    stopSchedulerRef.current = null;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const start = useCallback(
    (events: readonly ScheduledEvent[], onFrame: (nowSec: number) => boolean) => {
      stop();
      stopSchedulerRef.current = startTimelineScheduler(events);
      const loop = () => {
        if (onFrame(audioEngine.getCurrentTime())) {
          rafRef.current = window.requestAnimationFrame(loop);
        } else {
          stop();
        }
      };
      rafRef.current = window.requestAnimationFrame(loop);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);
  return { start, stop };
}

function useKeyTapShortcuts(bindings: readonly KeyTapBinding[]): void {
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      for (const b of bindingsRef.current) {
        if (e.code === b.code && (!b.canTrigger || b.canTrigger())) {
          e.preventDefault();
          b.onDown();
          return;
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      for (const b of bindingsRef.current) {
        if (e.code === b.code) b.onUp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
}

function createTrackState(expectedTimes: number[] = []): TapTrackState {
  return { expectedTimes, matched: new Set(), grades: new Map(), deltas: new Map(), extraTaps: 0 };
}

function getAccentForBeat(meter: [number, number], beatIndex: number): ClickAccent {
  const cfg = METERS[`${meter[0]}/${meter[1]}` as MeterId];
  if (cfg) return cfg.accentPattern[beatIndex % cfg.beatsPerBar] ?? (beatIndex === 0 ? 'strong' : 'weak');
  return beatIndex % meter[0] === 0 ? 'strong' : 'weak';
}

function appendBarClicks(
  events: ScheduledEvent[],
  startSec: number,
  totalBeats: number,
  beatSec: number,
  accentAt: (beatIdx: number) => ClickAccent,
): void {
  for (let i = 0; i < totalBeats; i++) {
    events.push({ timeSec: startSec + i * beatSec, kind: 'click', accent: accentAt(i) });
  }
}

function findActiveTokenIndex(tokens: readonly RhythmToken[], beatPos: number): number | null {
  let cursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    const end = Math.round((cursor + tokens[i]!.beats) * 1000) / 1000;
    if (beatPos >= cursor - 0.05 && beatPos < end - 0.02) return i;
    cursor = end;
  }
  return null;
}

function tokensToStaffNotes(
  tokens: readonly RhythmToken[],
  gradesByExpectedIdx: ReadonlyMap<number, TapGrade>,
  activeTokenIdx: number | null,
  markMissedAsWrong: boolean,
): StaffNoteInput[] {
  const notes: StaffNoteInput[] = [];
  let cursor = 0;
  let expectedIdx = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const isNowActive = activeTokenIdx === i;
    if (tok.isRest) {
      notes.push({
        pitches: [],
        duration: tok.duration,
        isRest: true,
        beatOffset: cursor,
        highlight: isNowActive ? 'active' : 'muted',
        label: '休',
      });
    } else {
      const grade = gradesByExpectedIdx.get(expectedIdx);
      const highlight: NoteHighlight =
        grade === 'perfect'
          ? 'correct'
          : grade === 'early' || grade === 'late'
            ? 'active'
            : markMissedAsWrong
              ? 'wrong'
              : isNowActive
                ? 'active'
                : 'default';
      notes.push({
        pitches: [],
        duration: tok.duration,
        beamGroup: tok.beamGroup,
        beatOffset: cursor,
        highlight,
        label: formatBeatLabel(cursor, false),
      });
      expectedIdx++;
    }
    cursor = Math.round((cursor + tok.beats) * 1000) / 1000;
  }
  return notes;
}

function gradeBadgeStyle(grade: TapGrade): { background: string; color: string; borderColor: string } {
  if (grade === 'perfect') return { background: 'var(--success-soft)', color: 'var(--success)', borderColor: '#86efac' };
  if (grade === 'early' || grade === 'late') return { background: 'var(--amber-soft)', color: 'var(--amber)', borderColor: '#fcd34d' };
  return { background: 'var(--danger-soft)', color: 'var(--danger)', borderColor: '#fca5a5' };
}

function updatePlayheadEl(el: HTMLDivElement | null, progress: number | null): void {
  if (!el) return;
  if (progress === null) {
    el.style.opacity = '0';
  } else {
    el.style.opacity = '1';
    el.style.left = `${(Math.min(1, Math.max(0, progress)) * 100).toFixed(3)}%`;
  }
}

/** Unified rhythm practice session powering Sight (1 track), Echo (1 track + demo), and TwoHand (2 tracks). */
function useRhythmSession(trackCount: number, audioOffsetMs: number) {
  const timeline = useRhythmTimeline();
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [beatDisplay, setBeatDisplay] = useState(0);
  const [activeTokens, setActiveTokens] = useState<Array<number | null>>(() => Array(trackCount).fill(null));
  const [grades, setGrades] = useState<Array<Map<number, TapGrade>>>(() => Array.from({ length: trackCount }, () => new Map()));
  const [deltas, setDeltas] = useState<Array<Map<number, number>>>(() => Array.from({ length: trackCount }, () => new Map()));
  const [lastEvals, setLastEvals] = useState<Array<TapEvaluation | null>>(() => Array(trackCount).fill(null));
  const [summaries, setSummaries] = useState<Array<RhythmRoundSummary | null>>(() => Array(trackCount).fill(null));

  const phaseRef = useRef<SessionPhase>('idle');
  const withDemoRef = useRef(false);
  const beatRef = useRef(0);
  const activeTokensRef = useRef<Array<number | null>>(Array(trackCount).fill(null));
  const tracksRef = useRef<TapTrackState[]>(Array.from({ length: trackCount }, () => createTrackState()));
  const playheadsRef = useRef<Array<{ current: HTMLDivElement | null } | undefined>>([]);
  const audioOffsetRef = useRef(audioOffsetMs);
  audioOffsetRef.current = audioOffsetMs;

  const clearPlayheads = useCallback(() => {
    for (const ref of playheadsRef.current) if (ref) updatePlayheadEl(ref.current, null);
  }, []);

  const stop = useCallback(
    (resetResults = false) => {
      timeline.stop();
      phaseRef.current = 'idle';
      beatRef.current = 0;
      const nulls = Array<number | null>(trackCount).fill(null);
      activeTokensRef.current = nulls;
      clearPlayheads();
      setActiveTokens(nulls);
      setPhase('idle');
      if (resetResults) {
        setGrades(Array.from({ length: trackCount }, () => new Map()));
        setDeltas(Array.from({ length: trackCount }, () => new Map()));
        setLastEvals(Array(trackCount).fill(null));
        setSummaries(Array(trackCount).fill(null));
      }
    },
    [clearPlayheads, timeline, trackCount],
  );

  const start = useCallback(
    (opts: { bpm: number; meter: [number, number]; totalBeats: number; tracks: readonly SessionTrackSpec[]; withDemo?: boolean }) => {
      timeline.stop();
      audioEngine.unlock();
      triggerHaptic('tap');

      const withDemo = Boolean(opts.withDemo);
      withDemoRef.current = withDemo;
      const beatSec = 60 / opts.bpm;
      const barDuration = opts.totalBeats * beatSec;
      const countInStart = audioEngine.getCurrentTime() + 0.08;
      const demoStart = countInStart + barDuration;
      const playStart = withDemo ? demoStart + barDuration : demoStart;
      const playEnd = playStart + barDuration + ROUND_TAIL_SEC;

      const events: ScheduledEvent[] = [];
      appendBarClicks(events, countInStart, opts.totalBeats, beatSec, (i) => getAccentForBeat(opts.meter, i));
      if (withDemo) {
        appendBarClicks(events, demoStart, opts.totalBeats, beatSec, () => 'weak');
        for (const beatOffset of opts.tracks[0]?.expectedBeats ?? []) {
          events.push({ timeSec: demoStart + beatOffset * beatSec, kind: 'note', midi: 76, durationSec: 0.22, velocity: 0.88 });
        }
      }
      appendBarClicks(events, playStart, opts.totalBeats, beatSec, (i) => (i === 0 ? 'medium' : 'weak'));

      playheadsRef.current = opts.tracks.map((t) => t.playheadRef);
      clearPlayheads();
      tracksRef.current = opts.tracks.map((t) => createTrackState(t.expectedBeats.map((b) => playStart + b * beatSec)));

      const nulls = Array<number | null>(trackCount).fill(null);
      activeTokensRef.current = nulls;
      setActiveTokens(nulls);
      setGrades(Array.from({ length: trackCount }, () => new Map()));
      setDeltas(Array.from({ length: trackCount }, () => new Map()));
      setLastEvals(Array(trackCount).fill(null));
      setSummaries(Array(trackCount).fill(null));
      beatRef.current = 1;
      setBeatDisplay(1);
      phaseRef.current = 'countin';
      setPhase('countin');

      const setBeat = (b: number) => {
        if (b !== beatRef.current) {
          beatRef.current = b;
          setBeatDisplay(b);
        }
      };

      timeline.start(events, (now) => {
        if (now < demoStart) {
          setBeat(Math.min(opts.totalBeats, Math.max(1, Math.floor((now - countInStart) / beatSec) + 1)));
          return true;
        }
        if (withDemo && now < playStart) {
          if (phaseRef.current !== 'demo') {
            phaseRef.current = 'demo';
            setPhase('demo');
          }
          setBeat(Math.min(opts.totalBeats, Math.max(1, Math.floor((now - demoStart) / beatSec) + 1)));
          return true;
        }
        if (now <= playEnd) {
          if (phaseRef.current !== 'playing') {
            phaseRef.current = 'playing';
            setPhase('playing');
          }
          const elapsed = now - playStart;
          const progress = elapsed / barDuration;
          const beatPos = elapsed / beatSec;
          setBeat(Math.min(opts.totalBeats, Math.max(1, Math.floor(beatPos) + 1)));

          let changed = false;
          const nextActive = opts.tracks.map((t, i) => {
            if (t.playheadRef) updatePlayheadEl(t.playheadRef.current, progress);
            const idx = t.tokens ? findActiveTokenIndex(t.tokens, beatPos) : null;
            if (idx !== activeTokensRef.current[i]) changed = true;
            return idx;
          });
          if (changed) {
            activeTokensRef.current = nextActive;
            setActiveTokens(nextActive);
          }
          return true;
        }
        clearPlayheads();
        const doneNulls = Array<number | null>(trackCount).fill(null);
        activeTokensRef.current = doneNulls;
        setActiveTokens(doneNulls);
        setSummaries(tracksRef.current.map((t) => summarizeRhythmRound(t.grades, t.expectedTimes.length, t.extraTaps)));
        phaseRef.current = 'summary';
        setPhase('summary');
        return false;
      });
    },
    [clearPlayheads, timeline, trackCount],
  );

  const canScore = useCallback((trackIdx: number, tapTimeSec = audioEngine.getCurrentTime()): boolean => {
    if (phaseRef.current === 'playing') return true;
    if (phaseRef.current === 'countin' && !withDemoRef.current) return true;
    if (phaseRef.current === 'demo' && withDemoRef.current) {
      const firstExpected = tracksRef.current[trackIdx]?.expectedTimes[0];
      return firstExpected !== undefined && tapTimeSec >= firstExpected - EARLY_BEAT1_WINDOW_SEC;
    }
    return false;
  }, []);

  const tap = useCallback(
    (trackIdx: number, midi: number, durationSec = 0.14, velocity = 0.65) => {
      audioEngine.unlock();
      audioEngine.playNote(midi, { durationSec, velocity });
      const tapTime = audioEngine.getCurrentTime();
      if (!canScore(trackIdx, tapTime)) {
        triggerHaptic('tap');
        return;
      }
      const track = tracksRef.current[trackIdx]!;
      const res = evaluateRhythmTap(tapTime, track.expectedTimes, track.matched, audioOffsetRef.current);
      if (res.matchedIndex !== null) {
        track.matched.add(res.matchedIndex);
        track.grades.set(res.matchedIndex, res.grade);
        track.deltas.set(res.matchedIndex, res.deltaMs);
        setGrades((prev) => prev.map((m, i) => (i === trackIdx ? new Map(track.grades) : m)));
        setDeltas((prev) => prev.map((m, i) => (i === trackIdx ? new Map(track.deltas) : m)));
        triggerHaptic(res.grade === 'perfect' ? 'success' : 'tap');
      } else if (phaseRef.current === 'playing') {
        track.extraTaps += 1;
        triggerHaptic('error');
      } else {
        triggerHaptic('tap');
      }
      setLastEvals((prev) => prev.map((ev, i) => (i === trackIdx ? res : ev)));
    },
    [canScore],
  );

  return {
    phase,
    beatDisplay,
    activeTokens,
    grades,
    deltas,
    lastEvals,
    summaries,
    isRunning: phase === 'countin' || phase === 'demo' || phase === 'playing',
    canScore,
    start,
    stop,
    tap,
  };
}

/* ============================================================================
 * Shared Internal UI Components
 * ========================================================================== */

function RhythmMuteBanner({ muted, message, onUnmute }: { muted: boolean; message: string; onUnmute: () => void }) {
  if (!muted) return null;
  return (
    <div class="banner-warn">
      <span>{message}</span>
      <button type="button" class="pill-btn" onClick={() => { audioEngine.unlock(); onUnmute(); }}>
        开启声音
      </button>
    </div>
  );
}

function LatencyCalibrationPill({ offsetMs, onChange }: { offsetMs: number; onChange: (ms: number) => void }) {
  const [open, setOpen] = useState(false);
  const sign = offsetMs >= 0 ? '+' : '';
  return (
    <>
      <button type="button" class={`pill-btn ${open || offsetMs !== 0 ? 'active' : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        延迟校准 ({sign}{offsetMs}ms)
      </button>
      {open && (
        <div style={{ flexBasis: '100%', width: '100%', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div class="row-between" style={{ fontSize: '12px' }}>
            <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>蓝牙/音频延迟补偿：{sign}{offsetMs} ms</span>
            {offsetMs !== 0 && (
              <button type="button" class="pill-btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }} onClick={() => onChange(0)}>
                归零
              </button>
            )}
          </div>
          <input type="range" aria-label="音频延迟补偿毫秒" min={-150} max={150} step={5} value={offsetMs} onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))} style={{ width: '100%', accentColor: 'var(--accent)' }} />
        </div>
      )}
    </>
  );
}

function BpmPresetRow({ presets, bpm, disabled, onSelect }: { presets: readonly number[]; bpm: number; disabled: boolean; onSelect: (bpm: number) => void }) {
  return (
    <div class="chip-row">
      {presets.map((v) => (
        <button key={v} type="button" class={`chip ${bpm === v ? 'active' : ''}`} disabled={disabled} onClick={() => onSelect(v)}>
          {v} BPM
        </button>
      ))}
    </div>
  );
}

function RhythmControlBar({
  presets,
  bpm,
  isRunning,
  offsetMs,
  ctaLabel,
  onSelectBpm,
  onChangeOffset,
  onToggleRun,
}: {
  presets: readonly number[];
  bpm: number;
  isRunning: boolean;
  offsetMs: number;
  ctaLabel: string;
  onSelectBpm: (bpm: number) => void;
  onChangeOffset: (offsetMs: number) => void;
  onToggleRun: () => void;
}) {
  return (
    <>
      <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <BpmPresetRow presets={presets} bpm={bpm} disabled={isRunning} onSelect={onSelectBpm} />
        <LatencyCalibrationPill offsetMs={offsetMs} onChange={onChangeOffset} />
      </div>
      <button
        type="button"
        class="primary-btn"
        onClick={(e) => { (e.currentTarget as HTMLButtonElement).blur(); onToggleRun(); }}
        style={{ width: '100%', background: isRunning ? 'var(--danger)' : 'var(--ink-primary)', padding: '11px 14px' }}
      >
        {ctaLabel}
      </button>
    </>
  );
}

function TapFeedbackBadge({ evalResult }: { evalResult: TapEvaluation }) {
  return (
    <span style={{ ...gradeBadgeStyle(evalResult.grade), border: '1px solid', borderRadius: '999px', padding: '3px 10px', fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}>
      {formatTapFeedback(evalResult)}
    </span>
  );
}

function RhythmStaffWithPlayhead({
  notes,
  timeSignature,
  totalBeats,
  ariaLabel,
  playheadRef,
  framed,
}: {
  notes: StaffNoteInput[];
  timeSignature: [number, number];
  totalBeats: number;
  ariaLabel: string;
  playheadRef?: { current: HTMLDivElement | null };
  framed?: boolean;
}) {
  const spanPct = useMemo(() => {
    const scene = layoutStaff({ mode: 'rhythm', notes: [{ pitches: [], beatOffset: 0 }], timeSignature, totalBeats });
    const startX = scene.beatSpan?.startX ?? 0;
    const width = scene.beatSpan?.width ?? scene.width;
    return { leftPct: (startX / scene.width) * 100, widthPct: (width / scene.width) * 100 };
  }, [timeSignature[0], timeSignature[1], totalBeats]);

  const inner = (
    <div style={{ position: 'relative' }}>
      <StaffView mode="rhythm" notes={notes} timeSignature={timeSignature} totalBeats={totalBeats} ariaLabel={ariaLabel} />
      {playheadRef && (
        <div aria-hidden="true" style={{ position: 'absolute', top: '25%', height: '54.2%', left: `${spanPct.leftPct}%`, width: `${spanPct.widthPct}%`, pointerEvents: 'none' }}>
          <div ref={playheadRef} style={{ position: 'absolute', top: 0, bottom: 0, left: '0%', width: '2px', marginLeft: '-1px', borderRadius: '1px', background: '#E11D48', opacity: 0, willChange: 'left, opacity' }} />
        </div>
      )}
    </div>
  );

  return framed ? <div style={S_STAFF_BOX}>{inner}</div> : inner;
}

function TapPadButton({
  testId,
  pressed,
  onPressedChange,
  onTap,
  title,
  subtitle,
  style,
}: {
  testId: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  onTap: () => void;
  title: string;
  subtitle: string;
  style?: Record<string, string | number | undefined>;
}) {
  const pointersRef = useRef<Set<number>>(new Set());
  const release = (e: PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) onPressedChange(false);
  };
  return (
    <button
      type="button"
      data-testid={testId}
      class={`tap-pad ${pressed ? 'pressed' : ''}`}
      style={style}
      onPointerDown={(e) => {
        e.preventDefault();
        pointersRef.current.add(e.pointerId);
        onPressedChange(true);
        onTap();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      <span>{title}</span>
      <span style={S_SUB_HINT}>{subtitle}</span>
    </button>
  );
}

/* ============================================================================
 * Module 1: 轻量节拍器 (Metronome)
 * ========================================================================== */
function MetronomePanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [bpm, setBpm] = useState(80);
  const [meter, setMeter] = useState<MeterId>('4/4');
  const [running, setRunning] = useState(false);
  const [activeBeat, setActiveBeat] = useState(-1);
  const [tapHint, setTapHint] = useState('连续点击测速');

  const stopMetronomeRef = useRef<(() => void) | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const tapResetTimerRef = useRef<number | null>(null);
  const meterCfg = METERS[meter];

  const stopMetronome = useCallback(() => {
    stopMetronomeRef.current?.();
    stopMetronomeRef.current = null;
  }, []);

  useEffect(() => {
    stopMetronome();
    if (!running) {
      setActiveBeat(-1);
      return;
    }
    const cfg = METERS[meter];
    stopMetronomeRef.current = audioEngine.startMetronome({
      bpm,
      beatsPerBar: cfg.beatsPerBar,
      accentPattern: cfg.accentPattern,
      onBeat: (beatIndex) => setActiveBeat(beatIndex % cfg.beatsPerBar),
    });
    return stopMetronome;
  }, [running, bpm, meter, stopMetronome]);

  useEffect(() => () => {
    stopMetronome();
    if (tapResetTimerRef.current !== null) window.clearTimeout(tapResetTimerRef.current);
  }, [stopMetronome]);

  const adjustBpm = (delta: number) => setBpm((prev) => clampBpm(prev + delta));

  const handleTapTempo = () => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playClick('medium');

    const nextList = [...tapTimesRef.current.slice(-11), performance.now()];
    tapTimesRef.current = nextList;
    const detected = computeTapTempoBpm(nextList);
    if (detected !== null) {
      setBpm(detected);
      setTapHint(`已测速：${detected} BPM`);
    } else {
      setTapHint('继续轻点以计算速度...');
    }
    if (tapResetTimerRef.current !== null) window.clearTimeout(tapResetTimerRef.current);
    tapResetTimerRef.current = window.setTimeout(() => setTapHint('连续点击测速'), 2400);
  };

  return (
    <div style={S_COL12}>
      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div class="row-between">
          <div>
            <h2 class="section-title">轻量节拍器</h2>
            <p class="section-sub">{meterCfg.label}</p>
          </div>
          {prefs.muted && (
            <button type="button" class="pill-btn warn" onClick={() => { audioEngine.unlock(); onUpdatePrefs({ muted: false }); }}>
              静音 · 仅视觉闪烁
            </button>
          )}
        </div>

        <div style={{ textAlign: 'center', padding: '4px 0' }}>
          <div style={{ fontSize: '46px', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em' }}>
            {bpm}
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-secondary)', marginLeft: '6px' }}>BPM</span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: '4px' }}>{describeTempoZh(bpm)}</div>
        </div>

        <div aria-label="节拍视觉指示灯" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', padding: '10px 0', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)' }}>
          {meterCfg.accentPattern.map((accent, idx) => {
            const isLit = running && activeBeat === idx;
            const isStrong = accent === 'strong';
            const size = isStrong ? 28 : accent === 'medium' ? 24 : 20;
            const litBg = isStrong ? '#dc2626' : accent === 'medium' ? '#d97706' : '#2563eb';
            return (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                <div style={{ width: `${size}px`, height: `${size}px`, borderRadius: '999px', background: isLit ? litBg : 'var(--bg-card)', border: `2px solid ${isLit ? litBg : isStrong ? 'var(--ink-primary)' : 'var(--ink-muted)'}`, transform: isLit ? 'scale(1.18)' : 'scale(1)', boxShadow: isLit ? `0 0 12px ${litBg}66` : 'none', transition: 'transform 0.06s ease, background 0.06s ease' }} />
                <span style={{ fontSize: '11px', fontWeight: isLit ? 700 : 500, color: isLit ? 'var(--ink-primary)' : 'var(--ink-muted)' }}>{idx + 1}</span>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {([-5, -1] as const).map((d) => (
              <button key={d} type="button" class="secondary-btn" aria-label={`减速 ${Math.abs(d)} BPM`} onClick={() => adjustBpm(d)} style={{ padding: '7px 10px' }}>
                {d === -1 ? '-' : d}
              </button>
            ))}
            <input type="range" aria-label="速度 BPM" min={MIN_BPM} max={MAX_BPM} value={bpm} onInput={(e) => setBpm(clampBpm(Number((e.target as HTMLInputElement).value)))} style={{ flex: 1, accentColor: 'var(--ink-primary)' }} />
            {([1, 5] as const).map((d) => (
              <button key={d} type="button" class="secondary-btn" aria-label={`加速 ${d} BPM`} onClick={() => adjustBpm(d)} style={{ padding: '7px 10px' }}>
                {d === 1 ? '+' : `+${d}`}
              </button>
            ))}
          </div>
          <div class="row-between" style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
            <span>{MIN_BPM} BPM</span>
            <span>常用新手练习：60 - 90 BPM</span>
            <span>{MAX_BPM} BPM</span>
          </div>
        </div>

        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: '6px' }}>拍号选择</div>
          <div class="chip-row">
            {METER_IDS.map((m) => (
              <button key={m} type="button" class={`chip ${meter === m ? 'active' : ''}`} onClick={() => { triggerHaptic('tap'); setMeter(m); }}>
                {m} 拍
              </button>
            ))}
          </div>
        </div>

        <div class="grid-2">
          <button
            type="button"
            data-testid="metro-toggle"
            class="primary-btn"
            onClick={() => { audioEngine.unlock(); triggerHaptic('tap'); setRunning((prev) => !prev); }}
            style={{ padding: '13px 14px', background: running ? 'var(--danger)' : 'var(--ink-primary)' }}
          >
            {running ? '停止节拍器' : '开始打拍'}
          </button>
          <button
            type="button"
            data-testid="metro-tap"
            class="secondary-btn"
            onPointerDown={(e) => { e.preventDefault(); handleTapTempo(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleTapTempo(); } }}
            style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px' }}
          >
            <span style={{ fontSize: '14px', fontWeight: 700 }}>Tap 测速</span>
            <span style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>{tapHint}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * Module 2: 节奏视奏敲击 (Sight-Reading Rhythm Tap)
 * ========================================================================== */
function SightRhythmPanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [patternIdx, setPatternIdx] = useState(0);
  const [customPattern, setCustomPattern] = useState<RhythmPattern | null>(null);
  const [bpm, setBpm] = useState(75);
  const [pressed, setPressed] = useState(false);

  const pattern = customPattern ?? CURATED_RHYTHM_PATTERNS[patternIdx]!;
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const session = useRhythmSession(1, prefs.audioOffsetMs);

  const startRound = useCallback(() => {
    session.start({
      bpm,
      meter: pattern.meter,
      totalBeats: pattern.totalBeats,
      tracks: [{ tokens: pattern.tokens, expectedBeats: pattern.expectedBeats, playheadRef }],
    });
  }, [bpm, pattern, session.start]);

  const switchPattern = (nextCustom: RhythmPattern | null, advanceIdx: boolean) => {
    session.stop(true);
    setCustomPattern(nextCustom);
    if (advanceIdx) setPatternIdx((prev) => (prev + 1) % CURATED_RHYTHM_PATTERNS.length);
  };

  const handleTap = useCallback(() => session.tap(0, 72), [session.tap]);

  useKeyTapShortcuts([
    {
      code: 'Space',
      canTrigger: () => session.canScore(0),
      onDown: () => { setPressed(true); handleTap(); },
      onUp: () => setPressed(false),
    },
  ]);

  const grades = session.grades[0]!;
  const lastEval = session.lastEvals[0];
  const summary = session.summaries[0];
  const staffNotes = useMemo(
    () => tokensToStaffNotes(pattern.tokens, grades, session.activeTokens[0] ?? null, session.phase === 'summary'),
    [pattern.tokens, grades, session.activeTokens, session.phase],
  );
  const meterId = `${pattern.meter[0]}/${pattern.meter[1]}` as MeterId;

  return (
    <div style={S_COL12}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，开启声音可听预备拍节拍声" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="paper-card" style={S_COL10}>
        <div class="row-between">
          <div>
            <h2 class="section-title">{pattern.nameZh}</h2>
            <p class="section-sub">{pattern.meter[0]}/{pattern.meter[1]} 拍 · 共 {pattern.expectedBeats.length} 次敲击</p>
          </div>
          <div class="row-wrap" style={{ gap: '6px' }}>
            <button type="button" class="pill-btn" onClick={() => switchPattern(generateRhythmPattern(METERS[meterId] ? meterId : '4/4'), false)}>随机生成</button>
            <button type="button" class="pill-btn" onClick={() => switchPattern(null, true)}>换一条</button>
          </div>
        </div>

        <RhythmStaffWithPlayhead framed notes={staffNotes} timeSignature={pattern.meter} totalBeats={pattern.totalBeats} playheadRef={playheadRef} ariaLabel={`节奏视奏谱面：${pattern.nameZh}`} />

        <div class="row-between" style={{ minHeight: '28px' }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {session.phase === 'idle' && '看准音符时值，点击开始后跟拍敲击'}
            {session.phase === 'countin' && <span style={{ color: 'var(--accent)', fontWeight: 700 }}>预备拍：{session.beatDisplay} / {pattern.totalBeats}</span>}
            {session.phase === 'playing' && <span style={{ color: 'var(--success)' }}>演奏中 · 跟着红线敲！</span>}
            {session.phase === 'summary' && '本轮完成！绿色=准确，蓝色=稍早/稍晚，红色=漏敲'}
          </div>
          {lastEval && <TapFeedbackBadge evalResult={lastEval} />}
        </div>

        <RhythmControlBar
          presets={[60, 75, 90]}
          bpm={bpm}
          isRunning={session.isRunning}
          offsetMs={prefs.audioOffsetMs}
          ctaLabel={session.isRunning ? '停止' : '开始（含 1 小节预备拍）'}
          onSelectBpm={setBpm}
          onChangeOffset={(audioOffsetMs) => onUpdatePrefs({ audioOffsetMs })}
          onToggleRun={() => (session.isRunning ? session.stop() : startRound())}
        />
      </div>

      <TapPadButton
        testId="rhythm-tap-pad"
        pressed={pressed}
        onPressedChange={setPressed}
        onTap={handleTap}
        title={session.phase === 'countin' ? `准备... ${session.beatDisplay}` : '点击这里敲击节奏'}
        subtitle="支持手指连敲 / 键盘 Space 空格键"
      />

      {session.phase === 'summary' && summary && (
        <div class="paper-card" style={S_COL10}>
          <div class="row-between">
            <h3 class="section-title">本轮成绩</h3>
            <span style={{ fontSize: '13px', fontWeight: 700, color: summary.accuracyPercent >= 80 ? 'var(--success)' : 'var(--amber)' }}>
              {summary.accuracyPercent >= 90 ? '节奏稳健！' : summary.accuracyPercent >= 70 ? '不错，继续巩固' : '放慢速度再试一次'}
            </span>
          </div>
          <div class="stat-grid">
            <div class="stat-tile">
              <div class="stat-val">{summary.accuracyPercent}%</div>
              <div class="stat-lbl">综合准确度</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: 'var(--success)' }}>{summary.perfectCount}/{summary.totalExpected}</div>
              <div class="stat-lbl">精准命中</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: summary.missCount > 0 ? 'var(--danger)' : 'var(--ink-primary)' }}>
                {summary.earlyCount + summary.lateCount}偏 / {summary.missCount}漏
              </div>
              <div class="stat-lbl">偏差与漏敲</div>
            </div>
          </div>
          <div class="grid-2">
            <button type="button" class="secondary-btn" onClick={startRound}>再练一次</button>
            <button type="button" class="primary-btn" onClick={() => switchPattern(null, true)}>下一条节奏</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Module 3: 节奏模仿敲击 (Echo Rhythm Tap)
 * ========================================================================== */
function EchoRhythmPanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [patternIdx, setPatternIdx] = useState(3);
  const [customPattern, setCustomPattern] = useState<RhythmPattern | null>(null);
  const [bpm, setBpm] = useState(75);
  const [pressed, setPressed] = useState(false);

  const pattern = customPattern ?? CURATED_RHYTHM_PATTERNS[patternIdx]!;
  const session = useRhythmSession(1, prefs.audioOffsetMs);

  const startEcho = useCallback(() => {
    session.start({
      bpm,
      meter: pattern.meter,
      totalBeats: pattern.totalBeats,
      tracks: [{ expectedBeats: pattern.expectedBeats }],
      withDemo: true,
    });
  }, [bpm, pattern, session.start]);

  const switchPattern = (nextCustom: RhythmPattern | null, advanceIdx: boolean) => {
    session.stop(true);
    setCustomPattern(nextCustom);
    if (advanceIdx) setPatternIdx((prev) => (prev + 1) % CURATED_RHYTHM_PATTERNS.length);
  };

  const handleTap = useCallback(() => session.tap(0, 72), [session.tap]);

  useKeyTapShortcuts([
    {
      code: 'Space',
      canTrigger: () => session.canScore(0),
      onDown: () => { setPressed(true); handleTap(); },
      onUp: () => setPressed(false),
    },
  ]);

  const grades = session.grades[0]!;
  const deltas = session.deltas[0]!;
  const lastEval = session.lastEvals[0];
  const summary = session.summaries[0];
  const revealedStaffNotes = useMemo(() => tokensToStaffNotes(pattern.tokens, grades, null, true), [pattern.tokens, grades]);
  const isTurn = session.phase === 'playing';

  return (
    <div style={S_COL12}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，模仿敲击需要先听示范音哦！" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="paper-card" style={S_COL12}>
        <div class="row-between">
          <div>
            <h2 class="section-title">节奏模仿敲击</h2>
            <p class="section-sub">{pattern.meter[0]}/{pattern.meter[1]} 拍 · 先盲听 1 小节，再凭听觉复现</p>
          </div>
          <div class="row-wrap" style={{ gap: '6px' }}>
            <button type="button" class="pill-btn" onClick={() => switchPattern(generateRhythmPattern('4/4'), false)}>随机出题</button>
            <button type="button" class="pill-btn" onClick={() => switchPattern(null, true)}>换一题</button>
          </div>
        </div>

        {session.phase !== 'summary' ? (
          <div style={{ background: 'var(--bg-subtle)', border: '1px dashed var(--border-soft)', borderRadius: 'var(--radius-md)', padding: '22px 14px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink-primary)' }}>
              {session.phase === 'idle' && '谱面已隐藏 · 先听示范...'}
              {session.phase === 'countin' && `预备拍 ${session.beatDisplay} / ${pattern.totalBeats}`}
              {session.phase === 'demo' && `先听示范...（第 ${session.beatDisplay} 拍）`}
              {isTurn && `轮到你敲！（第 ${session.beatDisplay} 拍）`}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              {isTurn ? '跟着节拍，把刚才听到的节奏敲出来' : '完成后会自动揭晓节奏谱面与逐拍误差报告'}
            </div>
            {session.isRunning && (
              <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                {Array.from({ length: pattern.totalBeats }, (_, i) => {
                  const active = session.beatDisplay === i + 1;
                  const dotColor = session.phase === 'demo' ? 'var(--amber)' : isTurn ? 'var(--success)' : 'var(--accent)';
                  return (
                    <div key={i} style={{ width: '14px', height: '14px', borderRadius: '999px', background: active ? dotColor : 'var(--bg-card)', border: `2px solid ${active ? dotColor : 'var(--ink-muted)'}`, transform: active ? 'scale(1.2)' : 'scale(1)', transition: 'transform 0.08s' }} />
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div class="row-between">
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink-primary)' }}>揭晓答案：{pattern.nameZh}</span>
              {summary && <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--success)' }}>准确度 {summary.accuracyPercent}%</span>}
            </div>
            <RhythmStaffWithPlayhead framed notes={revealedStaffNotes} timeSignature={pattern.meter} totalBeats={pattern.totalBeats} ariaLabel={`模仿节奏揭晓谱面：${pattern.nameZh}`} />
          </div>
        )}

        <RhythmControlBar
          presets={[60, 75, 90]}
          bpm={bpm}
          isRunning={session.isRunning}
          offsetMs={prefs.audioOffsetMs}
          ctaLabel={session.isRunning ? '停止' : '听示范并开始'}
          onSelectBpm={setBpm}
          onChangeOffset={(audioOffsetMs) => onUpdatePrefs({ audioOffsetMs })}
          onToggleRun={() => (session.isRunning ? session.stop() : startEcho())}
        />

        {(isTurn || session.phase === 'demo') && lastEval && (
          <div class="row-between">
            <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>实时敲击判定</span>
            <TapFeedbackBadge evalResult={lastEval} />
          </div>
        )}
      </div>

      <TapPadButton
        testId="echo-tap-pad"
        pressed={pressed}
        onPressedChange={setPressed}
        onTap={handleTap}
        style={{
          borderColor: isTurn ? 'var(--success)' : 'var(--ink-primary)',
          background: isTurn && !pressed ? 'var(--success-soft)' : undefined,
        }}
        title={
          isTurn
            ? '轮到你敲！点这里复现节奏'
            : session.phase === 'demo'
              ? '先听示范，先不要敲...'
              : session.phase === 'countin'
                ? `预备拍 ${session.beatDisplay}...`
                : '模仿敲击区'
        }
        subtitle={isTurn ? `第 ${session.beatDisplay} / ${pattern.totalBeats} 拍` : '支持触控敲击 / 空格键'}
      />

      {session.phase === 'summary' && summary && (
        <div class="paper-card" style={S_COL10}>
          <h3 class="section-title">逐拍误差报告</h3>
          <div class="chip-row">
            {pattern.expectedBeats.map((beatOffset, idx) => {
              const g = grades.get(idx) ?? 'miss';
              const d = deltas.get(idx);
              const text =
                g === 'miss'
                  ? '漏敲'
                  : g === 'perfect'
                    ? `准 ${d !== undefined && d > 0 ? `+${d}` : (d ?? 0)}ms`
                    : g === 'early'
                      ? `早 ${d ?? 0}ms`
                      : `晚 +${d ?? 0}ms`;
              return (
                <span key={idx} style={{ ...gradeBadgeStyle(g), border: '1px solid', borderRadius: '8px', padding: '5px 9px', fontSize: '12px', fontWeight: 600 }}>
                  拍 {formatBeatLabel(beatOffset)}：{text}
                </span>
              );
            })}
          </div>
          <div class="grid-2">
            <button type="button" class="secondary-btn" onClick={startEcho}>重听再练</button>
            <button type="button" class="primary-btn" onClick={() => switchPattern(null, true)}>下一条节奏</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Module 4: 双手节奏分家 (Two-Hand Independence)
 * ========================================================================== */
function TwoHandPanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [drillIdx, setDrillIdx] = useState(0);
  const drill: TwoHandDrill = TWO_HAND_DRILLS[drillIdx]!;
  const [bpm, setBpm] = useState(drill.defaultBpm);
  const [leftPressed, setLeftPressed] = useState(false);
  const [rightPressed, setRightPressed] = useState(false);

  const leftPlayheadRef = useRef<HTMLDivElement | null>(null);
  const rightPlayheadRef = useRef<HTMLDivElement | null>(null);
  const session = useRhythmSession(2, prefs.audioOffsetMs);

  const selectDrill = (idx: number) => {
    session.stop(true);
    const next = TWO_HAND_DRILLS[idx]!;
    setDrillIdx(idx);
    setBpm(next.defaultBpm);
  };

  const startRound = useCallback(() => {
    session.start({
      bpm,
      meter: drill.meter,
      totalBeats: drill.totalBeats,
      tracks: [
        { tokens: drill.leftTokens, expectedBeats: drill.leftBeats, playheadRef: leftPlayheadRef },
        { tokens: drill.rightTokens, expectedBeats: drill.rightBeats, playheadRef: rightPlayheadRef },
      ],
    });
  }, [bpm, drill, session.start]);

  const tapLeft = useCallback(() => session.tap(0, 48, 0.16, 0.68), [session.tap]);
  const tapRight = useCallback(() => session.tap(1, 72, 0.16, 0.68), [session.tap]);

  useKeyTapShortcuts([
    { code: 'KeyF', onDown: () => { setLeftPressed(true); tapLeft(); }, onUp: () => setLeftPressed(false) },
    { code: 'KeyJ', onDown: () => { setRightPressed(true); tapRight(); }, onUp: () => setRightPressed(false) },
  ]);

  const leftGrades = session.grades[0]!;
  const rightGrades = session.grades[1]!;
  const leftEval = session.lastEvals[0];
  const rightEval = session.lastEvals[1];
  const leftSummary = session.summaries[0];
  const rightSummary = session.summaries[1];

  const rightStaffNotes = useMemo(
    () => tokensToStaffNotes(drill.rightTokens, rightGrades, session.activeTokens[1] ?? null, session.phase === 'summary'),
    [drill.rightTokens, rightGrades, session.activeTokens, session.phase],
  );
  const leftStaffNotes = useMemo(
    () => tokensToStaffNotes(drill.leftTokens, leftGrades, session.activeTokens[0] ?? null, session.phase === 'summary'),
    [drill.leftTokens, leftGrades, session.activeTokens, session.phase],
  );

  return (
    <div style={S_COL12}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，开启声音可听双手节奏与预备拍" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="paper-card" style={S_COL10}>
        <div class="row-between">
          <div>
            <h2 class="section-title">双手节奏分家</h2>
            <p class="section-sub">6 关渐进式左右手独立协调训练</p>
          </div>
          <span class="stage-badge">Lv.{drill.level} / 6</span>
        </div>

        <div class="chip-row">
          {TWO_HAND_DRILLS.map((item, idx) => (
            <button key={item.id} type="button" class={`chip ${drillIdx === idx ? 'active' : ''}`} onClick={() => selectDrill(idx)}>
              Lv.{item.level} {item.nameZh.split('（')[0]}
            </button>
          ))}
        </div>

        <div style={{ background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', fontSize: '12px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
          <strong style={{ color: 'var(--ink-primary)' }}>{drill.nameZh}：</strong>
          {drill.tipZh}
        </div>

        <div style={{ ...S_STAFF_BOX, padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div class="row-between" style={{ padding: '0 6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent)' }}>右手 RH（J 键）</span>
            {rightEval && <span style={{ fontSize: '11px', fontWeight: 700, color: gradeBadgeStyle(rightEval.grade).color }}>{formatTapFeedback(rightEval)}</span>}
          </div>
          <RhythmStaffWithPlayhead notes={rightStaffNotes} timeSignature={drill.meter} totalBeats={drill.totalBeats} playheadRef={rightPlayheadRef} ariaLabel={`右手节奏谱：${drill.nameZh}`} />
          <div style={{ borderTop: '1px dashed var(--border-soft)', margin: '2px 6px' }} />
          <div class="row-between" style={{ padding: '0 6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amber)' }}>左手 LH（F 键）</span>
            {leftEval && <span style={{ fontSize: '11px', fontWeight: 700, color: gradeBadgeStyle(leftEval.grade).color }}>{formatTapFeedback(leftEval)}</span>}
          </div>
          <RhythmStaffWithPlayhead notes={leftStaffNotes} timeSignature={drill.meter} totalBeats={drill.totalBeats} playheadRef={leftPlayheadRef} ariaLabel={`左手节奏谱：${drill.nameZh}`} />
        </div>

        <RhythmControlBar
          presets={[50, 60, 75, 90]}
          bpm={bpm}
          isRunning={session.isRunning}
          offsetMs={prefs.audioOffsetMs}
          ctaLabel={
            session.isRunning
              ? session.phase === 'countin'
                ? `预备拍 ${session.beatDisplay}/${drill.totalBeats}（点此停止）`
                : '停止'
              : '开始（含预备拍）'
          }
          onSelectBpm={setBpm}
          onChangeOffset={(audioOffsetMs) => onUpdatePrefs({ audioOffsetMs })}
          onToggleRun={() => (session.isRunning ? session.stop() : startRound())}
        />
      </div>

      <div class="grid-2">
        <TapPadButton
          testId="twohand-left-pad"
          pressed={leftPressed}
          onPressedChange={setLeftPressed}
          onTap={tapLeft}
          title="左手 LH"
          subtitle="敲击 / F 键"
          style={{ minHeight: '132px', borderColor: leftPressed ? 'var(--amber)' : 'var(--ink-primary)', background: leftPressed ? 'var(--amber-soft)' : 'var(--bg-card)' }}
        />
        <TapPadButton
          testId="twohand-right-pad"
          pressed={rightPressed}
          onPressedChange={setRightPressed}
          onTap={tapRight}
          title="右手 RH"
          subtitle="敲击 / J 键"
          style={{ minHeight: '132px', borderColor: rightPressed ? 'var(--accent)' : 'var(--ink-primary)', background: rightPressed ? 'var(--accent-soft)' : 'var(--bg-card)' }}
        />
      </div>

      {session.phase === 'summary' && leftSummary && rightSummary && (
        <div class="paper-card" style={S_COL10}>
          <h3 class="section-title">双手分家成绩单</h3>
          <div class="grid-2">
            {[
              { label: '左手 LH 准确率', color: 'var(--amber)', data: leftSummary },
              { label: '右手 RH 准确率', color: 'var(--accent)', data: rightSummary },
            ].map(({ label, color, data }) => (
              <div key={label} class="stat-tile" style={{ textAlign: 'left', padding: '10px 12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color }}>{label}</div>
                <div class="stat-val" style={{ marginTop: '4px' }}>{data.accuracyPercent}%</div>
                <div class="stat-lbl">准 {data.perfectCount}/{data.totalExpected} · 漏 {data.missCount}</div>
              </div>
            ))}
          </div>
          <div class="grid-2">
            <button type="button" class="secondary-btn" onClick={startRound}>再练本关</button>
            <button type="button" class="primary-btn" onClick={() => selectDrill((drillIdx + 1) % TWO_HAND_DRILLS.length)}>
              {drillIdx + 1 < TWO_HAND_DRILLS.length ? '下一关' : '回到第 1 关'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Main Export: RhythmPage
 * ========================================================================== */
const RHYTHM_TABS: ReadonlyArray<{ id: RhythmSubTab; label: string; testId: string }> = [
  { id: 'metronome', label: '节拍器', testId: 'rhythm-sub-metronome' },
  { id: 'sight', label: '节奏视奏', testId: 'rhythm-sub-sight' },
  { id: 'echo', label: '模仿敲击', testId: 'rhythm-sub-echo' },
  { id: 'twohand', label: '双手分家', testId: 'rhythm-sub-twohand' },
];

export function RhythmPage(props: RhythmPageProps) {
  const [subTab, setSubTab] = useState<RhythmSubTab>('metronome');

  return (
    <section style={S_COL12}>
      <div class="segmented" role="tablist" aria-label="节奏工具切换" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {RHYTHM_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            data-testid={tab.testId}
            class={subTab === tab.id ? 'active' : ''}
            onClick={() => setSubTab(tab.id)}
            style={{ padding: '7px 4px', textAlign: 'center' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'metronome' && <MetronomePanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />}
      {subTab === 'sight' && <SightRhythmPanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />}
      {subTab === 'echo' && <EchoRhythmPanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />}
      {subTab === 'twohand' && <TwoHandPanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />}
    </section>
  );
}
