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

const S_COL14 = { display: 'flex', flexDirection: 'column', gap: '14px' } as const;
const S_COL10 = { display: 'flex', flexDirection: 'column', gap: '10px' } as const;
const S_SUB_HINT = {
  fontFamily: 'var(--font-mono)',
  fontSize: '11px',
  fontWeight: 500,
  letterSpacing: '0.06em',
  color: 'var(--ink-3)',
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

function gradeTone(grade: TapGrade): { background: string; color: string; ruleColor: string } {
  if (grade === 'perfect') return { background: 'var(--ok-tint)', color: 'var(--ok)', ruleColor: 'var(--ok)' };
  if (grade === 'early' || grade === 'late') return { background: 'var(--brass-tint)', color: 'var(--brass)', ruleColor: 'var(--brass)' };
  return { background: 'var(--err-tint)', color: 'var(--err)', ruleColor: 'var(--err)' };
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
      <button
        type="button"
        class="pill-btn warn"
        onClick={() => {
          audioEngine.unlock();
          onUnmute();
        }}
      >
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
      <button
        type="button"
        class={`pill-btn mono tnum ${open || offsetMs !== 0 ? 'active' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ fontSize: '11px', letterSpacing: '0.02em' }}
      >
        延迟 {sign}{offsetMs}ms
      </button>
      {open && (
        <div
          class="tint-block"
          style={{
            flexBasis: '100%',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            borderLeft: '2px solid var(--rule-strong)',
          }}
        >
          <div class="row-between" style={{ fontSize: '12px' }}>
            <span class="tnum" style={{ fontWeight: 600, color: 'var(--ink-2)' }}>
              音频延迟补偿：{sign}{offsetMs} ms
            </span>
            {offsetMs !== 0 && (
              <button
                type="button"
                class="ghost-btn"
                style={{ minHeight: '24px', padding: '0 4px', fontSize: '11px' }}
                onClick={() => onChange(0)}
              >
                归零
              </button>
            )}
          </div>
          <input
            type="range"
            aria-label="音频延迟补偿毫秒"
            min={-150}
            max={150}
            step={5}
            value={offsetMs}
            onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))}
            style={{ width: '100%', accentColor: 'var(--accent)' }}
          />
        </div>
      )}
    </>
  );
}

function BpmPresetRow({ presets, bpm, disabled, onSelect }: { presets: readonly number[]; bpm: number; disabled: boolean; onSelect: (bpm: number) => void }) {
  return (
    <div class="chip-row">
      {presets.map((v) => (
        <button key={v} type="button" class={`chip mono tnum ${bpm === v ? 'active' : ''}`} disabled={disabled} onClick={() => onSelect(v)}>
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
    <div style={S_COL10}>
      <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <BpmPresetRow presets={presets} bpm={bpm} disabled={isRunning} onSelect={onSelectBpm} />
        <LatencyCalibrationPill offsetMs={offsetMs} onChange={onChangeOffset} />
      </div>
      <button
        type="button"
        class={`primary-btn ${isRunning ? 'accent' : ''}`}
        onClick={(e) => {
          (e.currentTarget as HTMLButtonElement).blur();
          onToggleRun();
        }}
        style={{ width: '100%' }}
      >
        {ctaLabel}
      </button>
    </div>
  );
}

function TapFeedbackBadge({ evalResult }: { evalResult: TapEvaluation }) {
  const tone = gradeTone(evalResult.grade);
  return (
    <span
      class="mono tnum"
      style={{
        background: tone.background,
        color: tone.color,
        borderLeft: `2px solid ${tone.ruleColor}`,
        borderRadius: '0 3px 3px 0',
        padding: '2px 8px',
        fontSize: '11px',
        fontWeight: 700,
        whiteSpace: 'nowrap',
      }}
    >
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
}: {
  notes: StaffNoteInput[];
  timeSignature: [number, number];
  totalBeats: number;
  ariaLabel: string;
  playheadRef?: { current: HTMLDivElement | null };
}) {
  const spanPct = useMemo(() => {
    const scene = layoutStaff({ mode: 'rhythm', notes: [{ pitches: [], beatOffset: 0 }], timeSignature, totalBeats });
    const startX = scene.beatSpan?.startX ?? 0;
    const width = scene.beatSpan?.width ?? scene.width;
    return { leftPct: (startX / scene.width) * 100, widthPct: (width / scene.width) * 100 };
  }, [timeSignature[0], timeSignature[1], totalBeats]);

  return (
    <div style={{ position: 'relative' }}>
      <StaffView mode="rhythm" notes={notes} timeSignature={timeSignature} totalBeats={totalBeats} ariaLabel={ariaLabel} />
      {playheadRef && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '25%',
            height: '54.2%',
            left: `${spanPct.leftPct}%`,
            width: `${spanPct.widthPct}%`,
            pointerEvents: 'none',
          }}
        >
          <div
            ref={playheadRef}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: '0%',
              width: '2px',
              marginLeft: '-1px',
              background: 'var(--accent)',
              opacity: 0,
              willChange: 'left, opacity',
            }}
          />
        </div>
      )}
    </div>
  );
}

function TapPadButton({
  testId,
  pressed,
  onPressedChange,
  onTap,
  kicker,
  title,
  subtitle,
  style,
}: {
  testId: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  onTap: () => void;
  kicker?: string;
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
      {kicker && (
        <span
          class="mono"
          style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.1em',
            color: pressed ? 'inherit' : 'var(--ink-3)',
          }}
        >
          {kicker}
        </span>
      )}
      <span>{title}</span>
      <span style={S_SUB_HINT}>{subtitle}</span>
    </button>
  );
}

/* ============================================================================
 * Module 1: 轻量节拍器 (Metronome) — Wittner / Braun Minimalist
 * ========================================================================== */
function MetronomePanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [bpm, setBpm] = useState(80);
  const [meter, setMeter] = useState<MeterId>('4/4');
  const [running, setRunning] = useState(false);
  const [activeBeat, setActiveBeat] = useState(-1);
  const [tapHint, setTapHint] = useState('连续轻点测速');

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
      setTapHint(`${detected} BPM`);
    } else {
      setTapHint('继续轻点以计算');
    }
    if (tapResetTimerRef.current !== null) window.clearTimeout(tapResetTimerRef.current);
    tapResetTimerRef.current = window.setTimeout(() => setTapHint('连续轻点测速'), 2400);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，节拍器仅以视觉脉动提示" onUnmute={() => onUpdatePrefs({ muted: false })} />

      {/* Precision BPM readout flanked by minimal hairline - / + */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '12px 0 4px' }}>
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <button
            type="button"
            class="secondary-btn mono"
            aria-label="减速 1 BPM"
            onClick={() => adjustBpm(-1)}
            style={{ width: '40px', height: '40px', minHeight: '40px', padding: 0, fontSize: '18px', fontWeight: 500 }}
          >
            −
          </button>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ display: 'inline-flex', alignItems: 'baseline', justifyContent: 'center', gap: '8px' }}>
              <span
                class="serif tnum"
                style={{
                  fontSize: '64px',
                  fontWeight: 700,
                  lineHeight: 1,
                  letterSpacing: '-0.03em',
                  color: 'var(--ink)',
                }}
              >
                {bpm}
              </span>
              <span
                class="mono"
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.14em',
                  textTransform: 'uppercase',
                  color: 'var(--ink-3)',
                }}
              >
                BPM
              </span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-2)', marginTop: '6px' }}>{describeTempoZh(bpm)}</div>
          </div>
          <button
            type="button"
            class="secondary-btn mono"
            aria-label="加速 1 BPM"
            onClick={() => adjustBpm(1)}
            style={{ width: '40px', height: '40px', minHeight: '40px', padding: 0, fontSize: '18px', fontWeight: 500 }}
          >
            +
          </button>
        </div>

        {/* Clean single-track range slider with ±5 coarse steppers */}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              class="ghost-btn mono tnum"
              aria-label="减速 5 BPM"
              onClick={() => adjustBpm(-5)}
              style={{ fontSize: '12px', padding: '4px 6px', minHeight: '32px' }}
            >
              -5
            </button>
            <input
              type="range"
              aria-label="速度 BPM"
              min={MIN_BPM}
              max={MAX_BPM}
              value={bpm}
              onInput={(e) => setBpm(clampBpm(Number((e.target as HTMLInputElement).value)))}
              style={{ flex: 1, accentColor: 'var(--ink)' }}
            />
            <button
              type="button"
              class="ghost-btn mono tnum"
              aria-label="加速 5 BPM"
              onClick={() => adjustBpm(5)}
              style={{ fontSize: '12px', padding: '4px 6px', minHeight: '32px' }}
            >
              +5
            </button>
          </div>
          <div class="row-between mono tnum" style={{ fontSize: '10px', letterSpacing: '0.04em', color: 'var(--ink-3)' }}>
            <span>{MIN_BPM}</span>
            <span>常用 60–90 BPM</span>
            <span>{MAX_BPM}</span>
          </div>
        </div>
      </div>

      {/* Geometric beat indicator row — hairline bounded, zero nested cards, zero blue */}
      <div
        aria-label="节拍视觉指示灯"
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-end',
          gap: '20px',
          padding: '18px 0',
          borderTop: '1px solid var(--rule)',
          borderBottom: '1px solid var(--rule)',
        }}
      >
        {meterCfg.accentPattern.map((accent, idx) => {
          const isLit = running && activeBeat === idx;
          const isStrong = accent === 'strong';
          const size = isStrong ? 22 : accent === 'medium' ? 18 : 16;
          const litColor = isStrong ? 'var(--accent)' : 'var(--ink)';
          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <div style={{ height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div
                  style={{
                    width: `${size}px`,
                    height: `${size}px`,
                    borderRadius: '50%',
                    background: isLit ? litColor : 'transparent',
                    border: `1.5px solid ${isLit ? litColor : 'var(--rule-strong)'}`,
                    transform: isLit ? 'scale(1.12)' : 'scale(1)',
                    transition: 'transform 0.06s ease, background 0.06s ease, border-color 0.06s ease',
                  }}
                />
              </div>
              <span
                class="mono tnum"
                style={{
                  fontSize: '11px',
                  fontWeight: isLit ? 700 : 500,
                  color: isLit ? (isStrong ? 'var(--accent)' : 'var(--ink)') : 'var(--ink-3)',
                }}
              >
                {idx + 1}
              </span>
            </div>
          );
        })}
      </div>

      {/* Meter selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div class="row-between">
          <span class="section-title">拍号</span>
          <span class="section-sub">{meterCfg.label}</span>
        </div>
        <div class="chip-row">
          {METER_IDS.map((m) => (
            <button
              key={m}
              type="button"
              class={`chip mono tnum ${meter === m ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('tap');
                setMeter(m);
              }}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Start/Stop + Tap Tempo */}
      <div class="grid-2">
        <button
          type="button"
          data-testid="metro-toggle"
          class={`primary-btn ${running ? 'accent' : ''}`}
          onClick={() => {
            audioEngine.unlock();
            triggerHaptic('tap');
            setRunning((prev) => !prev);
          }}
        >
          {running ? '停止节拍器' : '开始打拍'}
        </button>
        <button
          type="button"
          data-testid="metro-tap"
          class="secondary-btn"
          onPointerDown={(e) => {
            e.preventDefault();
            handleTapTempo();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleTapTempo();
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1px', padding: '6px 12px' }}
        >
          <span style={{ fontSize: '13px', fontWeight: 700 }}>Tap Tempo</span>
          <span class="tnum" style={{ fontSize: '10px', fontWeight: 500, color: 'var(--ink-3)' }}>{tapHint}</span>
        </button>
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
      onDown: () => {
        setPressed(true);
        handleTap();
      },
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
    <div style={S_COL14}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，开启声音可听预备拍节拍声" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>{pattern.nameZh}</h2>
          <p class="section-sub mono tnum" style={{ marginTop: '2px' }}>
            {pattern.meter[0]}/{pattern.meter[1]} · {pattern.expectedBeats.length} 击
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button type="button" class="pill-btn" onClick={() => switchPattern(generateRhythmPattern(METERS[meterId] ? meterId : '4/4'), false)}>
            随机生成
          </button>
          <span class="top-divider" aria-hidden="true" />
          <button type="button" class="pill-btn" onClick={() => switchPattern(null, true)}>
            换一条
          </button>
        </div>
      </div>

      {/* Full-bleed pure white sheet-stage — zero nested boxes */}
      <div class="sheet-stage">
        <RhythmStaffWithPlayhead
          notes={staffNotes}
          timeSignature={pattern.meter}
          totalBeats={pattern.totalBeats}
          playheadRef={playheadRef}
          ariaLabel={`节奏视奏谱面：${pattern.nameZh}`}
        />
        <div class="row-between" style={{ minHeight: '24px', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--rule)' }}>
          <div class="tnum" style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-2)' }}>
            {session.phase === 'idle' && '看准时值，点击开始后跟拍敲击'}
            {session.phase === 'countin' && (
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                预备拍 {session.beatDisplay} / {pattern.totalBeats}
              </span>
            )}
            {session.phase === 'playing' && <span style={{ color: 'var(--ok)', fontWeight: 600 }}>演奏中 · 跟随游标敲击</span>}
            {session.phase === 'summary' && '本轮完成 · 绿：准确 / 朱红：偏差 / 红：漏敲'}
          </div>
          {lastEval && <TapFeedbackBadge evalResult={lastEval} />}
        </div>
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

      <TapPadButton
        testId="rhythm-tap-pad"
        pressed={pressed}
        onPressedChange={setPressed}
        onTap={handleTap}
        title={session.phase === 'countin' ? `预备拍 ${session.beatDisplay} / ${pattern.totalBeats}` : '敲击节拍'}
        subtitle="触控敲击 / SPACE"
      />

      {session.phase === 'summary' && summary && (
        <div style={S_COL10}>
          <div class="section-rule">
            <h3 class="section-title">本轮成绩</h3>
            <span style={{ fontSize: '12px', fontWeight: 600, color: summary.accuracyPercent >= 80 ? 'var(--ok)' : 'var(--brass)' }}>
              {summary.accuracyPercent >= 90 ? '节奏稳健' : summary.accuracyPercent >= 70 ? '基本稳定，继续巩固' : '建议放慢速度重练'}
            </span>
          </div>
          <div class="stat-grid">
            <div class="stat-tile">
              <div class="stat-val">{summary.accuracyPercent}%</div>
              <div class="stat-lbl">综合准确度</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: 'var(--ok)' }}>{summary.perfectCount}/{summary.totalExpected}</div>
              <div class="stat-lbl">精准命中</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: summary.missCount > 0 ? 'var(--err)' : 'var(--ink)' }}>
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
      onDown: () => {
        setPressed(true);
        handleTap();
      },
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
    <div style={S_COL14}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，模仿敲击需开启声音" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>听觉复现</h2>
          <p class="section-sub mono tnum" style={{ marginTop: '2px' }}>
            {pattern.meter[0]}/{pattern.meter[1]} · 盲听 1 小节后复现
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <button type="button" class="pill-btn" onClick={() => switchPattern(generateRhythmPattern('4/4'), false)}>
            随机出题
          </button>
          <span class="top-divider" aria-hidden="true" />
          <button type="button" class="pill-btn" onClick={() => switchPattern(null, true)}>
            换一题
          </button>
        </div>
      </div>

      {/* Full-bleed sheet-stage: hidden listening stage -> revealed score */}
      <div class="sheet-stage">
        {session.phase !== 'summary' ? (
          <div style={{ padding: '18px 8px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <div class="tnum" style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>
              {session.phase === 'idle' && '谱面已隐藏 · 先听示范'}
              {session.phase === 'countin' && `预备拍 ${session.beatDisplay} / ${pattern.totalBeats}`}
              {session.phase === 'demo' && `聆听示范 · 第 ${session.beatDisplay} 拍`}
              {isTurn && `复现演奏 · 第 ${session.beatDisplay} 拍`}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-2)' }}>
              {isTurn ? '按节拍敲出刚才听到的节奏' : '完成后自动揭晓节奏谱面与逐拍误差'}
            </div>
            {session.isRunning && (
              <div style={{ display: 'flex', gap: '14px', marginTop: '4px' }}>
                {Array.from({ length: pattern.totalBeats }, (_, i) => {
                  const active = session.beatDisplay === i + 1;
                  const dotColor = session.phase === 'demo' ? 'var(--brass)' : isTurn ? 'var(--ok)' : 'var(--accent)';
                  return (
                    <div
                      key={i}
                      style={{
                        width: i === 0 ? '16px' : '13px',
                        height: i === 0 ? '16px' : '13px',
                        borderRadius: '50%',
                        background: active ? dotColor : 'transparent',
                        border: `1.5px solid ${active ? dotColor : 'var(--rule-strong)'}`,
                        transform: active ? 'scale(1.15)' : 'scale(1)',
                        transition: 'transform 0.08s ease, background 0.08s ease',
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div class="row-between">
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink)' }}>揭晓：{pattern.nameZh}</span>
              {summary && (
                <span class="mono tnum" style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ok)' }}>
                  准确度 {summary.accuracyPercent}%
                </span>
              )}
            </div>
            <RhythmStaffWithPlayhead
              notes={revealedStaffNotes}
              timeSignature={pattern.meter}
              totalBeats={pattern.totalBeats}
              ariaLabel={`模仿节奏揭晓谱面：${pattern.nameZh}`}
            />
          </div>
        )}

        {(isTurn || session.phase === 'demo') && lastEval && (
          <div class="row-between" style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--rule)' }}>
            <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>实时判定</span>
            <TapFeedbackBadge evalResult={lastEval} />
          </div>
        )}
      </div>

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

      <TapPadButton
        testId="echo-tap-pad"
        pressed={pressed}
        onPressedChange={setPressed}
        onTap={handleTap}
        style={{
          borderColor: isTurn ? 'var(--ok)' : 'var(--ink)',
          background: isTurn && !pressed ? 'var(--ok-tint)' : undefined,
        }}
        title={
          isTurn
            ? '敲击复现节奏'
            : session.phase === 'demo'
              ? '聆听示范中'
              : session.phase === 'countin'
                ? `预备拍 ${session.beatDisplay} / ${pattern.totalBeats}`
                : '模仿敲击区'
        }
        subtitle={isTurn ? `BEAT ${session.beatDisplay} / ${pattern.totalBeats}` : '触控敲击 / SPACE'}
      />

      {session.phase === 'summary' && summary && (
        <div style={S_COL10}>
          <div class="section-rule">
            <h3 class="section-title">逐拍误差报告</h3>
            <span class="mono tnum" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
              {summary.perfectCount}/{summary.totalExpected} 精准
            </span>
          </div>
          <div class="stat-grid">
            <div class="stat-tile">
              <div class="stat-val">{summary.accuracyPercent}%</div>
              <div class="stat-lbl">综合准确度</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: 'var(--ok)' }}>{summary.perfectCount}/{summary.totalExpected}</div>
              <div class="stat-lbl">精准命中</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: summary.missCount > 0 ? 'var(--err)' : 'var(--ink)' }}>
                {summary.earlyCount + summary.lateCount}偏 / {summary.missCount}漏
              </div>
              <div class="stat-lbl">偏差与漏敲</div>
            </div>
          </div>
          <div class="chip-row">
            {pattern.expectedBeats.map((beatOffset, idx) => {
              const g = grades.get(idx) ?? 'miss';
              const d = deltas.get(idx);
              const tone = gradeTone(g);
              const text =
                g === 'miss'
                  ? '漏敲'
                  : g === 'perfect'
                    ? `准 ${d !== undefined && d > 0 ? `+${d}` : (d ?? 0)}ms`
                    : g === 'early'
                      ? `早 ${d ?? 0}ms`
                      : `晚 +${d ?? 0}ms`;
              return (
                <span
                  key={idx}
                  class="mono tnum"
                  style={{
                    background: tone.background,
                    color: tone.color,
                    borderLeft: `2px solid ${tone.ruleColor}`,
                    borderRadius: '0 3px 3px 0',
                    padding: '4px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                  }}
                >
                  拍 {formatBeatLabel(beatOffset)} · {text}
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
    {
      code: 'KeyF',
      onDown: () => {
        setLeftPressed(true);
        tapLeft();
      },
      onUp: () => setLeftPressed(false),
    },
    {
      code: 'KeyJ',
      onDown: () => {
        setRightPressed(true);
        tapRight();
      },
      onUp: () => setRightPressed(false),
    },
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
    <div style={S_COL14}>
      <RhythmMuteBanner muted={prefs.muted} message="当前为静音模式，开启声音可听双手节奏与预备拍" onUnmute={() => onUpdatePrefs({ muted: false })} />

      <div class="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>{drill.nameZh}</h2>
          <p class="section-sub" style={{ marginTop: '2px' }}>{drill.tipZh}</p>
        </div>
        <span class="mono tnum" style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>
          L{drill.level} / 06
        </span>
      </div>

      {/* Compact hairline template switcher */}
      <div class="chip-row">
        {TWO_HAND_DRILLS.map((item, idx) => (
          <button key={item.id} type="button" class={`chip ${drillIdx === idx ? 'active' : ''}`} onClick={() => selectDrill(idx)}>
            <span class="mono tnum" style={{ marginRight: '4px', opacity: 0.7 }}>L{item.level}</span>
            {item.nameZh.split('（')[0]}
          </button>
        ))}
      </div>

      {/* Full-bleed sheet-stage for RH + LH staves */}
      <div class="sheet-stage" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div class="row-between">
          <span class="mono" style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent)' }}>
            RH / J · 右手
          </span>
          {rightEval && (
            <span class="mono tnum" style={{ fontSize: '11px', fontWeight: 700, color: gradeTone(rightEval.grade).color }}>
              {formatTapFeedback(rightEval)}
            </span>
          )}
        </div>
        <RhythmStaffWithPlayhead
          notes={rightStaffNotes}
          timeSignature={drill.meter}
          totalBeats={drill.totalBeats}
          playheadRef={rightPlayheadRef}
          ariaLabel={`右手节奏谱：${drill.nameZh}`}
        />

        <div style={{ borderTop: '1px solid var(--rule)', margin: '2px 0' }} />

        <div class="row-between">
          <span class="mono" style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--brass)' }}>
            LH / F · 左手
          </span>
          {leftEval && (
            <span class="mono tnum" style={{ fontSize: '11px', fontWeight: 700, color: gradeTone(leftEval.grade).color }}>
              {formatTapFeedback(leftEval)}
            </span>
          )}
        </div>
        <RhythmStaffWithPlayhead
          notes={leftStaffNotes}
          timeSignature={drill.meter}
          totalBeats={drill.totalBeats}
          playheadRef={leftPlayheadRef}
          ariaLabel={`左手节奏谱：${drill.nameZh}`}
        />
      </div>

      <RhythmControlBar
        presets={[50, 60, 75, 90]}
        bpm={bpm}
        isRunning={session.isRunning}
        offsetMs={prefs.audioOffsetMs}
        ctaLabel={
          session.isRunning
            ? session.phase === 'countin'
              ? `预备拍 ${session.beatDisplay}/${drill.totalBeats}（停止）`
              : '停止'
            : '开始（含预备拍）'
        }
        onSelectBpm={setBpm}
        onChangeOffset={(audioOffsetMs) => onUpdatePrefs({ audioOffsetMs })}
        onToggleRun={() => (session.isRunning ? session.stop() : startRound())}
      />

      <div class="grid-2">
        <TapPadButton
          testId="twohand-left-pad"
          pressed={leftPressed}
          onPressedChange={setLeftPressed}
          onTap={tapLeft}
          kicker="LH / F"
          title="左手"
          subtitle="低声部"
          style={{
            minHeight: '124px',
            borderColor: leftPressed ? 'var(--brass)' : 'var(--ink)',
            background: leftPressed ? 'var(--brass-tint)' : 'var(--bg-surface)',
            color: leftPressed ? 'var(--brass)' : 'var(--ink)',
          }}
        />
        <TapPadButton
          testId="twohand-right-pad"
          pressed={rightPressed}
          onPressedChange={setRightPressed}
          onTap={tapRight}
          kicker="RH / J"
          title="右手"
          subtitle="高声部"
          style={{
            minHeight: '124px',
            borderColor: rightPressed ? 'var(--accent)' : 'var(--ink)',
            background: rightPressed ? 'var(--accent-tint)' : 'var(--bg-surface)',
            color: rightPressed ? 'var(--accent)' : 'var(--ink)',
          }}
        />
      </div>

      {session.phase === 'summary' && leftSummary && rightSummary && (
        <div style={S_COL10}>
          <div class="section-rule">
            <h3 class="section-title">双手分家成绩</h3>
            <span class="mono tnum" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>L{drill.level}</span>
          </div>
          <div class="stat-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            {[
              { label: 'LH · 左手', color: 'var(--brass)', data: leftSummary },
              { label: 'RH · 右手', color: 'var(--accent)', data: rightSummary },
            ].map(({ label, color, data }) => (
              <div key={label} class="stat-tile">
                <div class="mono" style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', color }}>{label}</div>
                <div class="stat-val" style={{ marginTop: '4px' }}>{data.accuracyPercent}%</div>
                <div class="stat-lbl tnum">准 {data.perfectCount}/{data.totalExpected} · 漏 {data.missCount}</div>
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
    <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <header class="page-masthead">
        <div>
          <div class="page-kicker">RHYTHM &amp; METER</div>
          <h1 class="page-title">节奏律动</h1>
        </div>
      </header>

      <div class="underline-tabs" role="tablist" aria-label="节奏工具切换">
        {RHYTHM_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            data-testid={tab.testId}
            class={`underline-tab ${subTab === tab.id ? 'active' : ''}`}
            onClick={() => setSubTab(tab.id)}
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
