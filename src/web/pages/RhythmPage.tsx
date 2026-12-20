import { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ClickAccent, audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { TheoryCardId } from '../../core/catalog/theoryCards';
import { UserPreferences } from '../../adapters/preferences';
import { NoteHighlight, StaffNoteInput, layoutStaff } from '../../core/engraving/staffLayout';
import {
  ACCEPT_WINDOW_MS,
  CURATED_RHYTHM_PATTERNS,
  MAX_BPM,
  METERS,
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
import {
  ActionBar,
  ActionButton,
  BpmStepper,
  LowerHardwareDeck,
  ScreenWell,
} from '../components/HandheldShell';
import { IconGear, IconPlay, IconStop } from '../components/Icons';
import { RollingHitRail } from '../components/LcdWidgets';
import { StaffView } from '../components/StaffView';

type RhythmSubTab = 'metronome' | 'sight' | 'echo' | 'twohand';
type SessionPhase = 'idle' | 'countin' | 'demo' | 'playing' | 'summary';

export interface RhythmPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  onNavigate?: (target: { tab: 'sight' | 'rhythm' | 'ear' | 'theory'; targetId?: string }) => void;
  onActiveGuideChange?: (cardId: TheoryCardId) => void;
  initialStageId?: string;
  initialSubTab?: string;
  navNonce?: number;
  shutterTick?: number;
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
const EARLY_BEAT1_WINDOW_SEC = (ACCEPT_WINDOW_MS + 0.5) / 1000;
const MIN_OFFSET_MS = -150;
const MAX_OFFSET_MS = 150;

const RHYTHM_TABS: ReadonlyArray<{ id: RhythmSubTab; label: string; testId: string }> = [
  { id: 'metronome', label: '节拍器', testId: 'rhythm-sub-metronome' },
  { id: 'sight', label: '视奏', testId: 'rhythm-sub-sight' },
  { id: 'echo', label: '模仿', testId: 'rhythm-sub-echo' },
  { id: 'twohand', label: '双手', testId: 'rhythm-sub-twohand' },
];

const SHEET_METER_ORDER: readonly MeterId[] = ['4/4', '3/4', '2/4', '6/8'];

const BPM_PRESETS: ReadonlyArray<{ bpm: number; label: string }> = [
  { bpm: 60, label: '60 慢速' },
  { bpm: 80, label: '80 适中' },
  { bpm: 100, label: '100 轻快' },
];

const PAYOFF_BY_SUBTAB: Record<RhythmSubTab, string> = {
  metronome: '稳住手脚拍子，弹歌不抢拍',
  sight: '看节奏谱稳打，不再靠蒙',
  echo: '听一段立刻模仿，练出内在律动',
  twohand: '进阶 · 练左右手分拍协调',
};

function parseRhythmSubTab(raw?: string): RhythmSubTab | null {
  if (raw === 'metronome' || raw === 'sight' || raw === 'echo' || raw === 'twohand') {
    return raw;
  }
  return null;
}

const S_LCD_COL = { display: 'flex', flexDirection: 'column', gap: '5px', flex: 1, minHeight: 0 } as const;
const S_ELLIPSIS = {
  fontSize: '12px',
  fontWeight: 800,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

/* ============================================================================
 * Core Audio Timeline, Grading & Layout Helpers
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

function updatePlayheadEl(el: HTMLDivElement | null, progress: number | null): void {
  if (!el) return;
  if (progress === null) {
    el.style.opacity = '0';
  } else {
    el.style.opacity = '1';
    el.style.left = `${(Math.min(1, Math.max(0, progress)) * 100).toFixed(3)}%`;
  }
}

interface SessionCallbacks {
  onHit: (grade: TapGrade, deltaMs: number) => void;
  onMiss: () => void;
  onRoundEnd: (summaries: RhythmRoundSummary[]) => void;
}

/** Unified rhythm practice session powering Sight (1 track), Echo (1 track + demo), and TwoHand (2 tracks). */
function useRhythmSession(audioOffsetMs: number, callbacks: SessionCallbacks) {
  const timeline = useRhythmTimeline();
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [beatDisplay, setBeatDisplay] = useState(0);
  const [activeTokens, setActiveTokens] = useState<Array<number | null>>([null, null]);
  const [grades, setGrades] = useState<Array<Map<number, TapGrade>>>(() => [new Map(), new Map()]);
  const [deltas, setDeltas] = useState<Array<Map<number, number>>>(() => [new Map(), new Map()]);
  const [lastEvals, setLastEvals] = useState<Array<TapEvaluation | null>>([null, null]);
  const [summaries, setSummaries] = useState<Array<RhythmRoundSummary | null>>([null, null]);

  const phaseRef = useRef<SessionPhase>('idle');
  const withDemoRef = useRef(false);
  const activeCountRef = useRef(1);
  const beatRef = useRef(0);
  const activeTokensRef = useRef<Array<number | null>>([null, null]);
  const tracksRef = useRef<TapTrackState[]>([createTrackState(), createTrackState()]);
  const playheadsRef = useRef<Array<{ current: HTMLDivElement | null } | undefined>>([]);
  const audioOffsetRef = useRef(audioOffsetMs);
  audioOffsetRef.current = audioOffsetMs;
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const clearPlayheads = useCallback(() => {
    for (const ref of playheadsRef.current) if (ref) updatePlayheadEl(ref.current, null);
  }, []);

  const stop = useCallback(
    (resetResults = false) => {
      timeline.stop();
      phaseRef.current = 'idle';
      beatRef.current = 0;
      const nulls: Array<number | null> = [null, null];
      activeTokensRef.current = nulls;
      clearPlayheads();
      setActiveTokens(nulls);
      setPhase('idle');
      if (resetResults) {
        setGrades([new Map(), new Map()]);
        setDeltas([new Map(), new Map()]);
        setLastEvals([null, null]);
        setSummaries([null, null]);
      }
    },
    [clearPlayheads, timeline],
  );

  const start = useCallback(
    (opts: {
      bpm: number;
      meter: [number, number];
      totalBeats: number;
      tracks: readonly SessionTrackSpec[];
      withDemo?: boolean;
    }) => {
      timeline.stop();
      audioEngine.unlock();

      const withDemo = Boolean(opts.withDemo);
      withDemoRef.current = withDemo;
      activeCountRef.current = opts.tracks.length;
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
          events.push({
            timeSec: demoStart + beatOffset * beatSec,
            kind: 'note',
            midi: 76,
            durationSec: 0.22,
            velocity: 0.88,
          });
        }
      }
      appendBarClicks(events, playStart, opts.totalBeats, beatSec, (i) => (i === 0 ? 'medium' : 'weak'));

      playheadsRef.current = opts.tracks.map((t) => t.playheadRef);
      clearPlayheads();
      tracksRef.current = [0, 1].map((i) =>
        createTrackState(opts.tracks[i] ? opts.tracks[i]!.expectedBeats.map((b) => playStart + b * beatSec) : []),
      );

      activeTokensRef.current = [null, null];
      setActiveTokens([null, null]);
      setGrades([new Map(), new Map()]);
      setDeltas([new Map(), new Map()]);
      setLastEvals([null, null]);
      setSummaries([null, null]);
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
          const nextActive: Array<number | null> = [null, null];
          for (let i = 0; i < opts.tracks.length; i++) {
            const t = opts.tracks[i]!;
            if (t.playheadRef) updatePlayheadEl(t.playheadRef.current, progress);
            const idx = t.tokens ? findActiveTokenIndex(t.tokens, beatPos) : null;
            nextActive[i] = idx;
            if (idx !== activeTokensRef.current[i]) changed = true;
          }
          if (changed) {
            activeTokensRef.current = nextActive;
            setActiveTokens(nextActive);
          }
          return true;
        }

        clearPlayheads();
        activeTokensRef.current = [null, null];
        setActiveTokens([null, null]);
        const activeSummaries: RhythmRoundSummary[] = [];
        for (let i = 0; i < activeCountRef.current; i++) {
          const t = tracksRef.current[i]!;
          activeSummaries.push(summarizeRhythmRound(t.grades, t.expectedTimes.length, t.extraTaps));
        }
        setSummaries([activeSummaries[0] ?? null, activeSummaries[1] ?? null]);
        phaseRef.current = 'summary';
        setPhase('summary');
        callbacksRef.current.onRoundEnd(activeSummaries);
        return false;
      });
    },
    [clearPlayheads, timeline],
  );

  const canScore = useCallback((trackIdx: number, tapTimeSec = audioEngine.getCurrentTime()): boolean => {
    if (phaseRef.current === 'playing') return true;
    if (
      (phaseRef.current === 'countin' && !withDemoRef.current) ||
      (phaseRef.current === 'demo' && withDemoRef.current)
    ) {
      const firstExpected = tracksRef.current[trackIdx]?.expectedTimes[0];
      if (firstExpected === undefined) return false;
      const effectiveTapSec = tapTimeSec - audioOffsetRef.current / 1000;
      return effectiveTapSec >= firstExpected - EARLY_BEAT1_WINDOW_SEC;
    }
    return false;
  }, []);

  const tap = useCallback(
    (trackIdx: number, midi: number, durationSec = 0.14, velocity = 0.65) => {
      audioEngine.unlock();
      audioEngine.playMechanicalClick('key');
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
        callbacksRef.current.onHit(res.grade, res.deltaMs);
        triggerHaptic(res.grade === 'perfect' ? 'success' : 'tap');
      } else if (phaseRef.current === 'playing') {
        track.extraTaps += 1;
        callbacksRef.current.onMiss();
        triggerHaptic('error');
      } else {
        triggerHaptic('tap');
        return;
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
 * Shared 1-Bit LCD & Hardware Subcomponents
 * ========================================================================== */

function RhythmStaffWithPlayhead({
  notes,
  timeSignature,
  totalBeats,
  ariaLabel,
  playheadRef,
  width = 340,
  height = 96,
  maxHeight,
}: {
  notes: StaffNoteInput[];
  timeSignature: [number, number];
  totalBeats: number;
  ariaLabel: string;
  playheadRef?: { current: HTMLDivElement | null };
  width?: number;
  height?: number;
  maxHeight?: number | string;
}) {
  const spanPct = useMemo(() => {
    const scene = layoutStaff({
      mode: 'rhythm',
      notes: [{ pitches: [], beatOffset: 0 }],
      timeSignature,
      totalBeats,
      width,
      height,
    });
    const startX = scene.beatSpan?.startX ?? 0;
    const spanW = scene.beatSpan?.width ?? scene.width;
    return { leftPct: (startX / scene.width) * 100, widthPct: (spanW / scene.width) * 100 };
  }, [timeSignature[0], timeSignature[1], totalBeats, width, height]);

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <StaffView
        mode="rhythm"
        notes={notes}
        timeSignature={timeSignature}
        totalBeats={totalBeats}
        width={width}
        height={height}
        maxHeight={maxHeight}
        ariaLabel={ariaLabel}
      />
      {playheadRef && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '12%',
            height: '68%',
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
              background: '#181A17',
              opacity: 0,
              willChange: 'left, opacity',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: '-3px',
                left: '-2.5px',
                width: '7px',
                height: '5px',
                background: '#181A17',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function BeatStepBlocks({
  count,
  activeIdx,
  accents,
  pulseZero,
  minHeight = 28,
}: {
  count: number;
  activeIdx: number;
  accents?: readonly ClickAccent[];
  pulseZero?: boolean;
  minHeight?: number;
}) {
  const isTall = minHeight >= 36;
  return (
    <div
      aria-label="节拍步进指示"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${count}, 1fr)`,
        gap: isTall ? '6px' : '5px',
      }}
    >
      {Array.from({ length: count }, (_, idx) => {
        const isLit = activeIdx === idx || (pulseZero && idx === 0);
        const accent = accents?.[idx] ?? (idx === 0 ? 'strong' : 'weak');
        return (
          <div
            key={idx}
            class="mono tnum"
            style={{
              minHeight: `${minHeight}px`,
              border: '1.5px solid var(--lcd-ink)',
              borderRadius: '3px',
              background: isLit ? 'var(--lcd-ink)' : 'transparent',
              color: isLit ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
              textShadow: isLit ? 'none' : undefined,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: isTall ? '13.5px' : '12px',
              fontWeight: 800,
              position: 'relative',
            }}
          >
            {accent === 'strong' && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: isTall ? '3px' : '2px',
                  width: isTall ? '12px' : '10px',
                  height: isTall ? '2.5px' : '2px',
                  background: isLit ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                }}
              />
            )}
            <span>{idx + 1}</span>
          </div>
        );
      })}
    </div>
  );
}

const PENDULUM_SWING_DEG = 34;
const PENDULUM_TICK_ANGLES = [-34, -22, -11, 0, 11, 22, 34] as const;

function PendulumSvg({
  bpm,
  running,
  beatSeq,
  isStrong,
  manualFlash,
}: {
  bpm: number;
  running: boolean;
  beatSeq: number;
  isStrong: boolean;
  manualFlash: boolean;
}) {
  const cx = 62;
  const pivotY = 100;
  const angle = !running ? 0 : beatSeq % 2 === 0 ? -PENDULUM_SWING_DEG : PENDULUM_SWING_DEG;
  const durMs = Math.max(120, Math.round((60000 / bpm) * 0.85));
  const norm = Math.max(0, Math.min(1, (bpm - 40) / (200 - 40)));
  const weightY = 34 + norm * 42;
  const apexLit = (running && isStrong) || manualFlash;

  const arcRadius = 78;
  const swingRad = (PENDULUM_SWING_DEG * Math.PI) / 180;
  const arcX1 = cx - arcRadius * Math.sin(swingRad);
  const arcY1 = pivotY - arcRadius * Math.cos(swingRad);
  const arcX2 = cx + arcRadius * Math.sin(swingRad);
  const arcY2 = arcY1;

  return (
    <svg
      width="124"
      height="126"
      viewBox="0 0 124 126"
      role="img"
      aria-label={`节拍器摆锤 ${bpm} BPM`}
      style={{ display: 'block', flexShrink: 0, width: 'auto', height: 'clamp(96px, 16dvh, 122px)' }}
    >
      {/* Classic 1-bit trapezoid metronome housing + feet */}
      <polygon
        points="34,6 90,6 112,120 12,120"
        fill="none"
        stroke="#181A17"
        stroke-width="2.2"
        stroke-linejoin="round"
      />
      <rect x="20" y="120" width="12" height="3.5" rx="1" fill="#181A17" />
      <rect x="92" y="120" width="12" height="3.5" rx="1" fill="#181A17" />
      <line x1="16" y1={pivotY} x2="108" y2={pivotY} stroke="#181A17" stroke-width="1.6" />
      <line x1={cx} y1="28" x2={cx} y2="94" stroke="#4D5448" stroke-width="1" stroke-dasharray="2 3" />

      {/* Swing arc guide & radial degree ticks (-34°..+34°) */}
      <path
        d={`M ${arcX1.toFixed(1)} ${arcY1.toFixed(1)} A ${arcRadius} ${arcRadius} 0 0 1 ${arcX2.toFixed(1)} ${arcY2.toFixed(1)}`}
        fill="none"
        stroke="#4D5448"
        stroke-width="1"
        stroke-dasharray="2 2.5"
      />
      {PENDULUM_TICK_ANGLES.map((deg) => {
        const isMajor = deg === 0 || Math.abs(deg) === PENDULUM_SWING_DEG;
        const rIn = isMajor ? 73 : 75;
        const rOut = isMajor ? 82 : 80;
        const rad = (deg * Math.PI) / 180;
        return (
          <line
            key={deg}
            x1={(cx + rIn * Math.sin(rad)).toFixed(1)}
            y1={(pivotY - rIn * Math.cos(rad)).toFixed(1)}
            x2={(cx + rOut * Math.sin(rad)).toFixed(1)}
            y2={(pivotY - rOut * Math.cos(rad)).toFixed(1)}
            stroke={isMajor ? '#181A17' : '#4D5448'}
            stroke-width={isMajor ? '1.8' : '1.3'}
            stroke-linecap="round"
          />
        );
      })}

      {/* Apex accent indicator */}
      <circle
        cx={cx}
        cy="12.5"
        r="3.3"
        fill={apexLit ? '#181A17' : 'none'}
        stroke="#181A17"
        stroke-width="1.5"
      />

      {/* Swinging pendulum rod + sliding BPM weighted bob */}
      <g
        style={{
          transformOrigin: `${cx}px ${pivotY}px`,
          transform: `rotate(${angle}deg)`,
          transition: running
            ? `transform ${durMs}ms cubic-bezier(0.42, 0, 0.58, 1)`
            : 'transform 180ms ease-out',
        }}
      >
        <line x1={cx} y1={pivotY} x2={cx} y2="23" stroke="#181A17" stroke-width="2.6" stroke-linecap="round" />
        <circle cx={cx} cy="23" r="2.2" fill="#181A17" />
        <polygon
          points={`${cx - 9.5},${weightY - 7} ${cx + 9.5},${weightY - 7} ${cx + 6.5},${weightY + 8} ${cx - 6.5},${weightY + 8}`}
          fill="#181A17"
        />
        <line x1={cx - 5.5} y1={weightY} x2={cx + 5.5} y2={weightY} stroke="#CAD2C0" stroke-width="1.6" />
      </g>

      {/* Pivot screw */}
      <circle cx={cx} cy={pivotY} r="5.5" fill="#181A17" />
      <circle cx={cx} cy={pivotY} r="2.2" fill="#CAD2C0" />
      <circle cx={cx} cy={pivotY} r="0.9" fill="#181A17" />
    </svg>
  );
}

function DrumPad({
  testId,
  pressed,
  onPressedChange,
  onTrigger,
  ringText,
  title,
  subtitle,
}: {
  testId?: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  onTrigger: () => void;
  ringText: string;
  title: ComponentChildren;
  subtitle: ComponentChildren;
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
      class={`pk-drum-pad ${pressed ? 'pressed' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        pointersRef.current.add(e.pointerId);
        onPressedChange(true);
        onTrigger();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onKeyDown={(e) => {
        if (e.repeat) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onPressedChange(true);
          onTrigger();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
          onPressedChange(false);
        }
      }}
    >
      <span class="pk-pad-ring">{ringText}</span>
      <span style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.03em' }}>{title}</span>
      <span class="mono tnum" style={{ fontSize: '10px', opacity: 0.7 }}>
        {subtitle}
      </span>
    </button>
  );
}

/* ============================================================================
 * Main Export: RhythmPage (Cartridge 02 · PK-1 POCKET)
 * ========================================================================== */

export function RhythmPage(props: RhythmPageProps) {
  const { prefs, onUpdatePrefs, onOpenTheoryCard, shutterTick } = props;

  const [subTab, setSubTab] = useState<RhythmSubTab>(
    () => parseRhythmSubTab(props.initialSubTab) ?? 'metronome',
  );
  const [prefsSheetOpen, setPrefsSheetOpen] = useState(false);

  // Combo LEDs, win flash & round-clear sweep
  const [combo, setCombo] = useState(0);
  const [comboSweep, setComboSweep] = useState(false);
  const [winFlashTick, setWinFlashTick] = useState(0);
  const comboSweepTimerRef = useRef<number | null>(null);

  // Metronome state
  const [metroBpm, setMetroBpm] = useState(80);
  const [metroMeter, setMetroMeter] = useState<MeterId>('4/4');
  const [metroRunning, setMetroRunning] = useState(false);
  const [metroBeatSeq, setMetroBeatSeq] = useState(-1);
  const [tapHint, setTapHint] = useState('连续轻点左侧鼓垫测速');
  const [manualFlash, setManualFlash] = useState(false);
  const [metroTapPressed, setMetroTapPressed] = useState(false);
  const [metroHitPressed, setMetroHitPressed] = useState(false);

  const stopMetronomeRef = useRef<(() => void) | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const tapResetTimerRef = useRef<number | null>(null);
  const manualFlashTimerRef = useRef<number | null>(null);
  const prefsSheetOpenRef = useRef(prefsSheetOpen);
  prefsSheetOpenRef.current = prefsSheetOpen;

  // Sight state
  const [sightIdx, setSightIdx] = useState(0);
  const [sightCustom, setSightCustom] = useState<RhythmPattern | null>(null);
  const [sightBpm, setSightBpm] = useState(75);
  const sightPlayheadRef = useRef<HTMLDivElement | null>(null);

  // Echo state
  const [echoIdx, setEchoIdx] = useState(3);
  const [echoCustom, setEchoCustom] = useState<RhythmPattern | null>(null);
  const [echoBpm, setEchoBpm] = useState(75);

  // Two-hand state
  const [drillIdx, setDrillIdx] = useState(0);
  const [twoHandBpm, setTwoHandBpm] = useState<number>(TWO_HAND_DRILLS[0]!.defaultBpm);
  const leftPlayheadRef = useRef<HTMLDivElement | null>(null);
  const rightPlayheadRef = useRef<HTMLDivElement | null>(null);

  // Shared drum pad press states & rolling tap offset buffer (Sight / Echo)
  const [singlePressed, setSinglePressed] = useState(false);
  const [leftPressed, setLeftPressed] = useState(false);
  const [rightPressed, setRightPressed] = useState(false);
  const [recentDeltas, setRecentDeltas] = useState<number[]>([]);

  const sightPattern = sightCustom ?? CURATED_RHYTHM_PATTERNS[sightIdx]!;
  const echoPattern = echoCustom ?? CURATED_RHYTHM_PATTERNS[echoIdx]!;
  const drill: TwoHandDrill = TWO_HAND_DRILLS[drillIdx]!;
  const metroCfg = METERS[metroMeter];

  const triggerComboSweep = useCallback(() => {
    if (comboSweepTimerRef.current !== null) window.clearTimeout(comboSweepTimerRef.current);
    setComboSweep(true);
    comboSweepTimerRef.current = window.setTimeout(() => {
      setComboSweep(false);
      comboSweepTimerRef.current = null;
    }, 750);
  }, []);

  const session = useRhythmSession(prefs.audioOffsetMs, {
    onHit: (grade, deltaMs) => {
      if (grade === 'perfect' || grade === 'early' || grade === 'late') {
        setCombo((c) => c + 1);
      }
      if (subTab === 'sight' || subTab === 'echo') {
        setRecentDeltas((prev) => [...prev.slice(-7), deltaMs]);
      }
    },
    onMiss: () => setCombo(0),
    onRoundEnd: (summaries) => {
      const totalExpected = summaries.reduce((s, r) => s + r.totalExpected, 0);
      const totalMiss = summaries.reduce((s, r) => s + r.missCount, 0);
      if (totalMiss > 0) setCombo(0);
      if (totalExpected > 0) {
        const avgAcc = summaries.reduce((s, r) => s + r.accuracyPercent, 0) / summaries.length;
        if (avgAcc >= 80) {
          audioEngine.playClearChime();
          triggerComboSweep();
          setWinFlashTick((n) => n + 1);
        }
      }
    },
  });

  const stopMetronome = useCallback(() => {
    stopMetronomeRef.current?.();
    stopMetronomeRef.current = null;
  }, []);

  // Notify header 📖 原理 button whenever active subTab changes
  const onActiveGuideChangeRef = useRef(props.onActiveGuideChange);
  onActiveGuideChangeRef.current = props.onActiveGuideChange;
  useEffect(() => {
    onActiveGuideChangeRef.current?.(subTab === 'metronome' ? 'time-dynamics' : 'rhythm-values');
  }, [subTab]);

  // Honor cross-cartridge navigation via initialSubTab + navNonce
  const lastNavNonceRef = useRef<number | undefined>(props.navNonce);
  useEffect(() => {
    if (props.navNonce === undefined || props.navNonce === lastNavNonceRef.current) return;
    lastNavNonceRef.current = props.navNonce;
    const target = parseRhythmSubTab(props.initialSubTab);
    if (!target) return;
    stopMetronome();
    setMetroRunning(false);
    session.stop(true);
    setRecentDeltas([]);
    setSinglePressed(false);
    setLeftPressed(false);
    setRightPressed(false);
    setMetroTapPressed(false);
    setMetroHitPressed(false);
    setPrefsSheetOpen(false);
    setSubTab(target);
  }, [props.initialSubTab, props.navNonce, stopMetronome, session.stop]);

  // Metronome lifecycle: only active while subTab === 'metronome' && metroRunning
  useEffect(() => {
    stopMetronome();
    if (subTab !== 'metronome' || !metroRunning) {
      setMetroBeatSeq(-1);
      return;
    }
    const cfg = METERS[metroMeter];
    stopMetronomeRef.current = audioEngine.startMetronome({
      bpm: metroBpm,
      beatsPerBar: cfg.beatsPerBar,
      accentPattern: cfg.accentPattern,
      onBeat: (beatIndex) => setMetroBeatSeq(beatIndex),
    });
    return stopMetronome;
  }, [subTab, metroRunning, metroBpm, metroMeter, stopMetronome]);

  // Full cleanup on unmount
  useEffect(
    () => () => {
      stopMetronome();
      if (tapResetTimerRef.current !== null) window.clearTimeout(tapResetTimerRef.current);
      if (comboSweepTimerRef.current !== null) window.clearTimeout(comboSweepTimerRef.current);
      if (manualFlashTimerRef.current !== null) window.clearTimeout(manualFlashTimerRef.current);
    },
    [stopMetronome],
  );

  // Switch sub-tab with clean teardown of all running engines & press states
  const handleSwitchSubTab = (next: RhythmSubTab) => {
    if (next === subTab) return;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    stopMetronome();
    setMetroRunning(false);
    session.stop(true);
    setRecentDeltas([]);
    setSinglePressed(false);
    setLeftPressed(false);
    setRightPressed(false);
    setMetroTapPressed(false);
    setMetroHitPressed(false);
    setPrefsSheetOpen(false);
    setSubTab(next);
  };

  /* ---------- Metronome Actions ---------- */
  const changeBpm = useCallback((nextBpm: number) => {
    setMetroBpm(clampBpm(nextBpm));
  }, []);

  const toggleMetronome = useCallback(() => {
    setMetroRunning((r) => !r);
  }, []);

  const handleTapTempo = useCallback(() => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('key');
    audioEngine.playClick('medium');
    triggerHaptic('tap');

    const nextList = [...tapTimesRef.current.slice(-11), performance.now()];
    tapTimesRef.current = nextList;
    const detected = computeTapTempoBpm(nextList);
    if (detected !== null) {
      setMetroBpm(detected);
      setTapHint(`测得 ${detected} BPM`);
    } else {
      setTapHint('继续轻点测速...');
    }
    if (tapResetTimerRef.current !== null) window.clearTimeout(tapResetTimerRef.current);
    tapResetTimerRef.current = window.setTimeout(() => setTapHint('连续轻点左侧鼓垫测速'), 2400);
  }, []);

  const handleManualWoodblock = useCallback(() => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('key');
    audioEngine.playClick('strong');
    triggerHaptic('tap');
    setManualFlash(true);
    if (manualFlashTimerRef.current !== null) window.clearTimeout(manualFlashTimerRef.current);
    manualFlashTimerRef.current = window.setTimeout(() => setManualFlash(false), 140);
  }, []);

  /* ---------- Practice Round Starters & Pattern Switchers ---------- */
  const startSight = useCallback(() => {
    setRecentDeltas([]);
    session.start({
      bpm: sightBpm,
      meter: sightPattern.meter,
      totalBeats: sightPattern.totalBeats,
      tracks: [{ tokens: sightPattern.tokens, expectedBeats: sightPattern.expectedBeats, playheadRef: sightPlayheadRef }],
    });
  }, [sightBpm, sightPattern, session.start]);

  const switchSightPattern = (nextCustom: RhythmPattern | null, advance: boolean) => {
    session.stop(true);
    setRecentDeltas([]);
    setSightCustom(nextCustom);
    if (advance) setSightIdx((i) => (i + 1) % CURATED_RHYTHM_PATTERNS.length);
  };

  const startEcho = useCallback(() => {
    setRecentDeltas([]);
    session.start({
      bpm: echoBpm,
      meter: echoPattern.meter,
      totalBeats: echoPattern.totalBeats,
      tracks: [{ expectedBeats: echoPattern.expectedBeats }],
      withDemo: true,
    });
  }, [echoBpm, echoPattern, session.start]);

  const switchEchoPattern = (nextCustom: RhythmPattern | null, advance: boolean) => {
    session.stop(true);
    setRecentDeltas([]);
    setEchoCustom(nextCustom);
    if (advance) setEchoIdx((i) => (i + 1) % CURATED_RHYTHM_PATTERNS.length);
  };

  const startTwoHand = useCallback(() => {
    setRecentDeltas([]);
    session.start({
      bpm: twoHandBpm,
      meter: drill.meter,
      totalBeats: drill.totalBeats,
      tracks: [
        { tokens: drill.leftTokens, expectedBeats: drill.leftBeats, playheadRef: leftPlayheadRef },
        { tokens: drill.rightTokens, expectedBeats: drill.rightBeats, playheadRef: rightPlayheadRef },
      ],
    });
  }, [twoHandBpm, drill, session.start]);

  const selectDrill = (idx: number) => {
    session.stop(true);
    setRecentDeltas([]);
    const next = TWO_HAND_DRILLS[idx]!;
    setDrillIdx(idx);
    setTwoHandBpm(next.defaultBpm);
  };

  /* ---------- ActionBar Handlers ---------- */
  const handleNextPattern = () => {
    setPrefsSheetOpen(false);
    if (subTab === 'sight') {
      const currMeter = `${sightPattern.meter[0]}/${sightPattern.meter[1]}` as MeterId;
      if (sightCustom !== null && currMeter === '6/8') {
        switchSightPattern(generateRhythmPattern('6/8'), false);
      } else {
        switchSightPattern(null, true);
      }
      return;
    }
    if (subTab === 'echo') {
      const currMeter = `${echoPattern.meter[0]}/${echoPattern.meter[1]}` as MeterId;
      if (echoCustom !== null && currMeter === '6/8') {
        switchEchoPattern(generateRhythmPattern('6/8'), false);
      } else {
        switchEchoPattern(null, true);
      }
      return;
    }
    if (subTab === 'twohand') {
      selectDrill((drillIdx + 1) % TWO_HAND_DRILLS.length);
    }
  };

  const handleToggleSession = () => {
    setPrefsSheetOpen(false);
    if (session.isRunning) {
      session.stop();
      return;
    }
    if (subTab === 'sight') startSight();
    else if (subTab === 'echo') startEcho();
    else if (subTab === 'twohand') startTwoHand();
  };

  /* ---------- ⚙ Settings Sheet Handlers ---------- */
  const activeBpm =
    subTab === 'metronome'
      ? metroBpm
      : subTab === 'sight'
        ? sightBpm
        : subTab === 'echo'
          ? echoBpm
          : twoHandBpm;

  const activeMeterId: MeterId =
    subTab === 'metronome'
      ? metroMeter
      : subTab === 'sight'
        ? (`${sightPattern.meter[0]}/${sightPattern.meter[1]}` as MeterId)
        : subTab === 'echo'
          ? (`${echoPattern.meter[0]}/${echoPattern.meter[1]}` as MeterId)
          : (`${drill.meter[0]}/${drill.meter[1]}` as MeterId);

  const handleSelectMeter = (m: MeterId) => {
    if (subTab === 'twohand' && (m === '2/4' || m === '6/8')) return;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setMetroMeter(m);

    if (subTab === 'sight') {
      const matchIdx = CURATED_RHYTHM_PATTERNS.findIndex(
        (p) => `${p.meter[0]}/${p.meter[1]}` === m,
      );
      if (matchIdx >= 0) {
        session.stop(true);
        setRecentDeltas([]);
        setSightCustom(null);
        setSightIdx(matchIdx);
      } else {
        switchSightPattern(generateRhythmPattern(m), false);
      }
    } else if (subTab === 'echo') {
      const matchIdx = CURATED_RHYTHM_PATTERNS.findIndex(
        (p) => `${p.meter[0]}/${p.meter[1]}` === m,
      );
      if (matchIdx >= 0) {
        session.stop(true);
        setRecentDeltas([]);
        setEchoCustom(null);
        setEchoIdx(matchIdx);
      } else {
        switchEchoPattern(generateRhythmPattern(m), false);
      }
    } else if (subTab === 'twohand') {
      const matchIdx = TWO_HAND_DRILLS.findIndex((d) => `${d.meter[0]}/${d.meter[1]}` === m);
      if (matchIdx >= 0) selectDrill(matchIdx);
    }
  };

  const handleSelectBpmPreset = (bpm: number) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const clamped = clampBpm(bpm);
    if (subTab === 'metronome') setMetroBpm(clamped);
    else if (subTab === 'sight') setSightBpm(clamped);
    else if (subTab === 'echo') setEchoBpm(clamped);
    else setTwoHandBpm(clamped);
  };

  const adjustOffset = (delta: number) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const next = Math.max(MIN_OFFSET_MS, Math.min(MAX_OFFSET_MS, prefs.audioOffsetMs + delta));
    onUpdatePrefs({ audioOffsetMs: next });
  };

  const handleOpenRescueGuide = () => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    onOpenTheoryCard?.('rhythm-values');
  };

  /* ---------- Tap Handlers & Keyboard Bindings ---------- */
  const tapSingle = useCallback(() => session.tap(0, 72), [session.tap]);
  const tapLeft = useCallback(() => session.tap(0, 48, 0.16, 0.68), [session.tap]);
  const tapRight = useCallback(() => session.tap(1, 72, 0.16, 0.68), [session.tap]);

  useKeyTapShortcuts([
    {
      code: 'Space',
      canTrigger: () =>
        !prefsSheetOpenRef.current &&
        (subTab === 'metronome' ||
          ((subTab === 'sight' || subTab === 'echo') && (session.canScore(0) || session.isRunning))),
      onDown: () => {
        if (subTab === 'metronome') {
          setMetroHitPressed(true);
          handleManualWoodblock();
        } else if (session.canScore(0)) {
          setSinglePressed(true);
          tapSingle();
        }
      },
      onUp: () => {
        setMetroHitPressed(false);
        setSinglePressed(false);
      },
    },
    {
      code: 'KeyF',
      canTrigger: () => !prefsSheetOpenRef.current && subTab === 'twohand',
      onDown: () => {
        setLeftPressed(true);
        tapLeft();
      },
      onUp: () => setLeftPressed(false),
    },
    {
      code: 'KeyJ',
      canTrigger: () => !prefsSheetOpenRef.current && subTab === 'twohand',
      onDown: () => {
        setRightPressed(true);
        tapRight();
      },
      onUp: () => setRightPressed(false),
    },
  ]);

  /* ---------- Memoized Staff Note Layouts ---------- */
  const grades0 = session.grades[0]!;
  const grades1 = session.grades[1]!;
  const deltas0 = session.deltas[0]!;
  const eval0 = session.lastEvals[0] ?? null;
  const eval1 = session.lastEvals[1] ?? null;
  const summary0 = session.summaries[0] ?? null;
  const summary1 = session.summaries[1] ?? null;

  const lastTapGrade: 'perfect' | 'good' | 'miss' | null =
    eval0 === null
      ? null
      : eval0.grade === 'perfect'
        ? 'perfect'
        : eval0.grade === 'early' || eval0.grade === 'late'
          ? 'good'
          : 'miss';
  const lastTapLabel = eval0 ? formatTapFeedback(eval0) : undefined;

  const sightNotes = useMemo(
    () => tokensToStaffNotes(sightPattern.tokens, grades0, session.activeTokens[0] ?? null, session.phase === 'summary'),
    [sightPattern.tokens, grades0, session.activeTokens, session.phase],
  );

  const echoRevealedNotes = useMemo(
    () => tokensToStaffNotes(echoPattern.tokens, grades0, null, true),
    [echoPattern.tokens, grades0],
  );

  const rightHandNotes = useMemo(
    () => tokensToStaffNotes(drill.rightTokens, grades1, session.activeTokens[1] ?? null, session.phase === 'summary'),
    [drill.rightTokens, grades1, session.activeTokens, session.phase],
  );

  const leftHandNotes = useMemo(
    () => tokensToStaffNotes(drill.leftTokens, grades0, session.activeTokens[0] ?? null, session.phase === 'summary'),
    [drill.leftTokens, grades0, session.activeTokens, session.phase],
  );

  const activeMetroBeat = metroRunning && metroBeatSeq >= 0 ? metroBeatSeq % metroCfg.beatsPerBar : -1;

  const showSingleRescue =
    session.phase === 'summary' &&
    summary0 !== null &&
    (summary0.accuracyPercent < 70 || summary0.missCount > 0);

  const showTwoHandRescue =
    session.phase === 'summary' &&
    summary0 !== null &&
    summary1 !== null &&
    ((summary0.accuracyPercent + summary1.accuracyPercent) / 2 < 70 ||
      summary0.missCount + summary1.missCount > 0);

  const deckLeftLabel =
    subTab === 'twohand' ? 'MOD-B · TWO-HAND PADS' : 'MOD-B · RHYTHM PAD';

  const deckRightLabel =
    subTab === 'metronome'
      ? `${activeMeterId} · TAP TEMPO`
      : `${activeMeterId} · ${activeBpm} BPM`;

  const liveLhAcc =
    summary0?.accuracyPercent ??
    (grades0.size > 0 ? summarizeRhythmRound(grades0, drill.leftBeats.length, 0).accuracyPercent : null);
  const liveRhAcc =
    summary1?.accuracyPercent ??
    (grades1.size > 0 ? summarizeRhythmRound(grades1, drill.rightBeats.length, 0).accuracyPercent : null);

  return (
    <>
      {/* ZONE 2: Ergonomics-First ScreenWell + 1-Bit Sharp Memory LCD */}
      <ScreenWell
        shutterTick={shutterTick}
        flashKey={winFlashTick}
        combo={combo}
        comboSweep={comboSweep}
        hideLed={subTab === 'metronome'}
      >
        {/* Top of LCD: 4 Sub-Tab Buttons (≥36px) + Compact ⚙ Settings Trigger (≥36px) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            paddingBottom: '5px',
            borderBottom: '1.5px solid var(--lcd-ink)',
            flexShrink: 0,
          }}
        >
          <div
            role="tablist"
            aria-label="节奏子模式"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '4px',
              flex: 1,
              minWidth: 0,
            }}
          >
            {RHYTHM_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={subTab === t.id}
                data-testid={t.testId}
                class={`lcd-btn ${subTab === t.id ? 'active' : ''}`}
                style={{ minHeight: '36px', padding: '0 4px', fontSize: '11.5px' }}
                onClick={() => handleSwitchSubTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            class={`lcd-btn ${prefsSheetOpen ? 'active' : ''}`}
            data-testid="rhythm-prefs-btn"
            aria-label="节奏设置"
            aria-expanded={prefsSheetOpen}
            style={{ minHeight: '36px', minWidth: '36px', padding: '0', flexShrink: 0 }}
            onClick={() => {
              audioEngine.unlock();
              audioEngine.playMechanicalClick('switch');
              triggerHaptic('tap');
              setPrefsSheetOpen((v) => !v);
            }}
          >
            <IconGear size={14} />
          </button>
        </div>

        {/* In-LCD Settings Sheet Overlay (.lcd-sheet + ≥44px .lcd-sheet-row) */}
        {prefsSheetOpen && (
          <div class="lcd-sheet" role="dialog" aria-label="节奏设置" data-testid="rhythm-prefs-sheet">
            <div class="lcd-sheet-head">
              <span
                class="mono"
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <IconGear size={13} />
                节奏设置
              </span>
              <button
                type="button"
                class="lcd-btn active"
                data-testid="rhythm-prefs-done"
                style={{ minHeight: '36px', padding: '0 12px' }}
                onClick={() => {
                  audioEngine.playMechanicalClick('switch');
                  triggerHaptic('tap');
                  setPrefsSheetOpen(false);
                }}
              >
                完成
              </button>
            </div>

            <div class="lcd-sheet-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '5px' }}>
              <div class="row-between">
                <span style={{ fontSize: '11.5px', fontWeight: 800 }}>拍号切换</span>
                <span class="mono tnum" style={{ fontSize: '10.5px', color: 'var(--lcd-mid)' }}>
                  {subTab === 'twohand' ? '双手支持 4/4、3/4' : `当前 ${activeMeterId}`}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
                {SHEET_METER_ORDER.map((m) => {
                  const isDisabled = subTab === 'twohand' && (m === '2/4' || m === '6/8');
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={isDisabled}
                      class={`lcd-btn mono tnum ${activeMeterId === m ? 'active' : ''}`}
                      style={{
                        minHeight: '36px',
                        padding: '0 4px',
                        ...(isDisabled ? { opacity: 0.42, cursor: 'not-allowed' } : {}),
                      }}
                      onClick={() => handleSelectMeter(m)}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            <div class="lcd-sheet-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '5px' }}>
              <div class="row-between">
                <span style={{ fontSize: '11.5px', fontWeight: 800 }}>速度 BPM 快捷档</span>
                <span class="mono tnum" style={{ fontSize: '10.5px', color: 'var(--lcd-mid)' }}>
                  当前 {activeBpm} BPM
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
                {BPM_PRESETS.map((preset) => (
                  <button
                    key={preset.bpm}
                    type="button"
                    class={`lcd-btn tnum ${activeBpm === preset.bpm ? 'active' : ''}`}
                    style={{ minHeight: '36px', padding: '0 4px', fontSize: '11px' }}
                    onClick={() => handleSelectBpmPreset(preset.bpm)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="lcd-sheet-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '5px' }}>
              <div class="row-between">
                <span style={{ fontSize: '11.5px', fontWeight: 800 }}>蓝牙/音频延迟校准</span>
                <span class="mono tnum" style={{ fontSize: '10.5px', color: 'var(--lcd-mid)' }}>
                  {prefs.audioOffsetMs > 0 ? `+${prefs.audioOffsetMs}ms` : `${prefs.audioOffsetMs}ms`}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
                <button
                  type="button"
                  class="lcd-btn mono tnum"
                  style={{ minHeight: '36px', padding: '0 4px' }}
                  onClick={() => adjustOffset(-10)}
                >
                  -10ms
                </button>
                <button
                  type="button"
                  class={`lcd-btn ${prefs.audioOffsetMs === 0 ? 'active' : ''}`}
                  style={{ minHeight: '36px', padding: '0 4px' }}
                  onClick={() => {
                    audioEngine.playMechanicalClick('switch');
                    triggerHaptic('tap');
                    onUpdatePrefs({ audioOffsetMs: 0 });
                  }}
                >
                  归零
                </button>
                <button
                  type="button"
                  class="lcd-btn mono tnum"
                  style={{ minHeight: '36px', padding: '0 4px' }}
                  onClick={() => adjustOffset(10)}
                >
                  +10ms
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== SUB-MODE 1: 节拍器 ==================== */}
        {subTab === 'metronome' && (
          <div style={S_LCD_COL}>
            {!metroRunning && <div class="lcd-payoff">{PAYOFF_BY_SUBTAB.metronome}</div>}

            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <PendulumSvg
                  bpm={metroBpm}
                  running={metroRunning}
                  beatSeq={metroBeatSeq}
                  isStrong={activeMetroBeat === 0}
                  manualFlash={manualFlash}
                />

                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '5px' }}>
                    <span
                      class="mono tnum"
                      style={{ fontSize: '36px', fontWeight: 900, lineHeight: 1, letterSpacing: '-0.03em' }}
                    >
                      {metroBpm}
                    </span>
                    <span class="mono" style={{ fontSize: '11.5px', fontWeight: 800 }}>
                      BPM
                    </span>
                  </div>

                  <div style={{ fontSize: '12px', fontWeight: 800 }}>
                    {describeTempoZh(metroBpm)}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span class="lcd-inv-tag mono tnum">{metroCfg.id} 拍</span>
                    <span class="mono" style={{ fontSize: '10.5px', color: 'var(--lcd-mid)', fontWeight: 700 }}>
                      {metroCfg.label.split('（')[1]?.replace('）', '') ?? ''}
                    </span>
                  </div>
                </div>
              </div>

              <BeatStepBlocks
                count={metroCfg.beatsPerBar}
                activeIdx={activeMetroBeat}
                accents={metroCfg.accentPattern}
                pulseZero={manualFlash}
                minHeight={32}
              />
            </div>

            <div class="lcd-footer">
              <span class="mono tnum" style={{ fontSize: '10.5px' }}>
                {metroRunning
                  ? `运行中 · 第 ${Math.max(1, activeMetroBeat + 1)}/${metroCfg.beatsPerBar} 拍`
                  : tapHint}
              </span>
              <span
                class="mono"
                style={{
                  fontSize: '10px',
                  color: 'var(--lcd-mid)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                {prefs.muted ? (
                  '已静音 · 视觉打拍'
                ) : (
                  <>
                    点
                    <IconGear size={11} />
                    切拍号
                  </>
                )}
              </span>
            </div>
          </div>
        )}

        {/* ==================== SUB-MODE 2: 节奏视奏 ==================== */}
        {subTab === 'sight' && (
          <div style={S_LCD_COL}>
            <div class="row-between">
              <span style={S_ELLIPSIS}>{sightPattern.nameZh}</span>
              <span class="lcd-inv-tag mono tnum">
                {sightPattern.meter[0]}/{sightPattern.meter[1]} · {sightBpm} BPM
              </span>
            </div>

            {session.phase === 'idle' && <div class="lcd-payoff">{PAYOFF_BY_SUBTAB.sight}</div>}

            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <div class="lcd-dither-box" style={{ padding: '3px 4px 2px', background: 'transparent' }}>
                <RhythmStaffWithPlayhead
                  notes={sightNotes}
                  timeSignature={sightPattern.meter}
                  totalBeats={sightPattern.totalBeats}
                  width={360}
                  height={100}
                  maxHeight={106}
                  playheadRef={sightPlayheadRef}
                  ariaLabel={`节奏视奏谱面：${sightPattern.nameZh}`}
                />
              </div>

              <RollingHitRail
                deltasMs={recentDeltas}
                lastGrade={lastTapGrade}
                lastLabel={lastTapLabel}
              />
            </div>

            {session.phase === 'summary' && summary0 ? (
              <div class="lcd-footer">
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flexWrap: 'wrap' }}>
                  <span class="lcd-inv-tag mono tnum">准确 {summary0.accuracyPercent}%</span>
                  <span class="mono tnum" style={{ fontSize: '10.5px' }}>
                    准{summary0.perfectCount}/{summary0.totalExpected} 漏{summary0.missCount}
                  </span>
                </div>
                {showSingleRescue && (
                  <button
                    type="button"
                    class="lcd-rescue-btn"
                    data-testid="rhythm-rescue-guide"
                    onClick={handleOpenRescueGuide}
                  >
                    看第 4 课原理 →
                  </button>
                )}
              </div>
            ) : (
              <div class="lcd-footer">
                <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--lcd-ink)' }}>
                  {session.phase === 'countin'
                    ? `预备拍 ${session.beatDisplay}/${sightPattern.totalBeats}`
                    : session.phase === 'playing'
                      ? `演奏中 · 第 ${session.beatDisplay}/${sightPattern.totalBeats} 拍`
                      : `${sightPattern.expectedBeats.length} 击 · 按下方开始跟拍`}
                </span>
                {prefs.audioOffsetMs !== 0 && (
                  <span class="mono tnum" style={{ fontSize: '10px', color: 'var(--lcd-mid)' }}>
                    补偿 {prefs.audioOffsetMs > 0 ? `+${prefs.audioOffsetMs}` : prefs.audioOffsetMs}ms
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== SUB-MODE 3: 模仿敲击 ==================== */}
        {subTab === 'echo' && (
          <div style={S_LCD_COL}>
            <div class="row-between">
              <span style={S_ELLIPSIS}>
                {session.phase === 'summary' ? `揭晓：${echoPattern.nameZh}` : '听觉模仿 · 盲听复现'}
              </span>
              <span class="lcd-inv-tag mono tnum">
                {echoPattern.meter[0]}/{echoPattern.meter[1]} · {echoBpm} BPM
              </span>
            </div>

            {session.phase === 'idle' && <div class="lcd-payoff">{PAYOFF_BY_SUBTAB.echo}</div>}

            {session.phase !== 'summary' ? (
              <>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <div
                    class="lcd-dither-box"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: '8px',
                      padding: '8px 8px',
                    }}
                  >
                    <div class="row-between">
                      <span class="mono tnum" style={{ fontSize: '12.5px', fontWeight: 900 }}>
                        {session.phase === 'idle' && (prefs.muted ? '已静音 · 请先开启声音' : '谱面已隐藏 · 先听示范')}
                        {session.phase === 'countin' && `预备拍 ${session.beatDisplay}/${echoPattern.totalBeats}`}
                        {session.phase === 'demo' && `先听示范... 第 ${session.beatDisplay}/${echoPattern.totalBeats} 拍`}
                        {session.phase === 'playing' && `轮到你敲！第 ${session.beatDisplay}/${echoPattern.totalBeats} 拍`}
                      </span>
                      <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 700 }}>
                        {echoPattern.meter[0]}/{echoPattern.meter[1]}
                      </span>
                    </div>

                    <BeatStepBlocks
                      count={echoPattern.totalBeats}
                      activeIdx={session.isRunning ? session.beatDisplay - 1 : -1}
                      minHeight={32}
                    />
                  </div>

                  <RollingHitRail
                    deltasMs={recentDeltas}
                    lastGrade={lastTapGrade}
                    lastLabel={lastTapLabel}
                  />
                </div>

                <div class="lcd-footer">
                  <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--lcd-ink)' }}>
                    {session.phase === 'demo'
                      ? '听完即刻接棒（支持提前抢第一拍）'
                      : session.phase === 'playing'
                        ? '敲出刚才听到的节奏'
                        : '完成后揭晓谱面与逐拍误差'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <div class="lcd-dither-box" style={{ padding: '2px 4px', background: 'transparent' }}>
                    <RhythmStaffWithPlayhead
                      notes={echoRevealedNotes}
                      timeSignature={echoPattern.meter}
                      totalBeats={echoPattern.totalBeats}
                      width={360}
                      height={100}
                      maxHeight={106}
                      ariaLabel={`模仿节奏揭晓谱面：${echoPattern.nameZh}`}
                    />
                  </div>

                  {/* Per-beat error report (non-interactive status badges) */}
                  <div class="row-wrap" style={{ gap: '4px' }}>
                    {echoPattern.expectedBeats.map((beatOffset, idx) => {
                      const g = grades0.get(idx) ?? 'miss';
                      const d = deltas0.get(idx);
                      const tag =
                        g === 'miss'
                          ? '漏'
                          : g === 'perfect'
                            ? `准${d !== undefined && d > 0 ? `+${d}` : (d ?? 0)}`
                            : g === 'early'
                              ? `早${d ?? 0}`
                              : `晚+${d ?? 0}`;
                      return (
                        <span
                          key={idx}
                          class={`mono tnum ${g === 'perfect' ? 'lcd-inv-tag' : ''}`}
                          style={
                            g === 'perfect'
                              ? { padding: '1px 5px', fontSize: '10px' }
                              : {
                                  border: '1.5px solid var(--lcd-ink)',
                                  borderRadius: '2px',
                                  padding: '1px 5px',
                                  fontSize: '10px',
                                  fontWeight: 700,
                                }
                          }
                        >
                          {formatBeatLabel(beatOffset)}:{tag}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {summary0 && (
                  <div class="lcd-footer">
                    <span class="lcd-inv-tag mono tnum">
                      准确 {summary0.accuracyPercent}% ({summary0.perfectCount}/{summary0.totalExpected})
                    </span>
                    {showSingleRescue && (
                      <button
                        type="button"
                        class="lcd-rescue-btn"
                        data-testid="rhythm-rescue-guide"
                        onClick={handleOpenRescueGuide}
                      >
                        看第 4 课原理 →
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== SUB-MODE 4: 双手分家 ==================== */}
        {subTab === 'twohand' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minHeight: 0 }}>
            <div class="row-between" style={{ gap: '6px' }}>
              <span style={S_ELLIPSIS}>
                L{drill.level}/{TWO_HAND_DRILLS.length} · {drill.nameZh.split('（')[0]}
              </span>
              <span class="lcd-inv-tag mono tnum">{twoHandBpm} BPM</span>
            </div>

            {session.phase === 'idle' && <div class="lcd-payoff">{PAYOFF_BY_SUBTAB.twohand}</div>}

            {/* Dual Beat-Aligned Staves: RH above LH, Beat 3 aligned above Beat 3 */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  border: '1.5px solid var(--lcd-ink)',
                  borderRadius: '3px',
                  padding: '3px 4px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1px',
                }}
              >
                <div class="row-between" style={{ padding: '0 2px' }}>
                  <span class="mono" style={{ fontSize: '9.5px', fontWeight: 800 }}>
                    RH 右手<span class="desktop-kbd-hint"> [J]</span>
                  </span>
                  <span class="mono tnum" style={{ fontSize: '9.5px', fontWeight: 700 }}>
                    {eval1 ? formatTapFeedback(eval1) : `${drill.meter[0]}/${drill.meter[1]}`}
                  </span>
                </div>
                <RhythmStaffWithPlayhead
                  notes={rightHandNotes}
                  timeSignature={drill.meter}
                  totalBeats={drill.totalBeats}
                  width={440}
                  height={86}
                  playheadRef={rightPlayheadRef}
                  ariaLabel={`右手节奏谱：${drill.nameZh}`}
                />

                <div style={{ borderTop: '1px dashed var(--lcd-mid)', margin: '1px 0' }} />

                <div class="row-between" style={{ padding: '0 2px' }}>
                  <span class="mono" style={{ fontSize: '9.5px', fontWeight: 800 }}>
                    LH 左手<span class="desktop-kbd-hint"> [F]</span>
                  </span>
                  <span class="mono tnum" style={{ fontSize: '9.5px', fontWeight: 700 }}>
                    {eval0 ? formatTapFeedback(eval0) : `${drill.leftBeats.length} 击`}
                  </span>
                </div>
                <RhythmStaffWithPlayhead
                  notes={leftHandNotes}
                  timeSignature={drill.meter}
                  totalBeats={drill.totalBeats}
                  width={440}
                  height={86}
                  playheadRef={leftPlayheadRef}
                  ariaLabel={`左手节奏谱：${drill.nameZh}`}
                />
              </div>
            </div>

            <div class="lcd-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span class="lcd-inv-tag mono tnum">
                  LH {liveLhAcc !== null ? `${liveLhAcc}%` : '--'}
                </span>
                <span class="lcd-inv-tag mono tnum">
                  RH {liveRhAcc !== null ? `${liveRhAcc}%` : '--'}
                </span>
              </div>

              {showTwoHandRescue ? (
                <button
                  type="button"
                  class="lcd-rescue-btn"
                  data-testid="rhythm-rescue-guide"
                  onClick={handleOpenRescueGuide}
                >
                  看第 4 课原理 →
                </button>
              ) : (
                <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 700 }}>
                  {session.phase === 'countin'
                    ? `预备拍 ${session.beatDisplay}/${drill.totalBeats}`
                    : session.phase === 'playing'
                      ? `第 ${session.beatDisplay}/${drill.totalBeats} 拍`
                      : session.phase === 'summary'
                        ? '本轮完成'
                        : '按下方开始跟拍'}
                </span>
              )}
            </div>
          </div>
        )}
      </ScreenWell>

      {/* ZONE 3: Ergonomic Braun ActionBar (Metronome BpmStepper vs Practice Action Pair) */}
      <ActionBar>
        {subTab === 'metronome' ? (
          <>
            <BpmStepper
              bpm={metroBpm}
              min={MIN_BPM}
              max={MAX_BPM}
              onMinus={() => changeBpm(metroBpm - 5)}
              onPlus={() => changeBpm(metroBpm + 5)}
            />
            <ActionButton
              variant="primary"
              icon={metroRunning ? <IconStop /> : <IconPlay />}
              label={metroRunning ? '停止' : '开始节拍'}
              testId="rhythm-primary-btn"
              onClick={toggleMetronome}
            />
          </>
        ) : (
          <>
            <ActionButton
              variant="secondary"
              label="换一条"
              testId="rhythm-next-pattern"
              onClick={handleNextPattern}
            />
            <ActionButton
              variant="primary"
              icon={session.isRunning ? <IconStop /> : <IconPlay />}
              label={session.isRunning ? '停止' : '开始练习'}
              testId="rhythm-primary-btn"
              onClick={handleToggleSession}
            />
          </>
        )}
      </ActionBar>

      {/* ZONE 4: Swappable Lower Hardware Deck — Concave Mechanical Drum Pads */}
      <LowerHardwareDeck leftLabel={deckLeftLabel} rightLabel={deckRightLabel}>
        {subTab === 'metronome' && (
          <div class="pk-drum-grid">
            <DrumPad
              testId="metro-tap"
              pressed={metroTapPressed}
              onPressedChange={setMetroTapPressed}
              onTrigger={handleTapTempo}
              ringText="TAP"
              title="TAP TEMPO"
              subtitle={tapHint}
            />
            <DrumPad
              pressed={metroHitPressed}
              onPressedChange={setMetroHitPressed}
              onTrigger={handleManualWoodblock}
              ringText="HIT"
              title="手动试拍"
              subtitle={
                <>
                  木鱼重音<span class="desktop-kbd-hint"> [SPACE]</span>
                </>
              }
            />
          </div>
        )}

        {subTab === 'sight' && (
          <div class="pk-drum-grid single">
            <DrumPad
              testId="rhythm-tap-pad"
              pressed={singlePressed}
              onPressedChange={setSinglePressed}
              onTrigger={tapSingle}
              ringText="TAP"
              title={
                session.phase === 'countin'
                  ? `预备拍 ${session.beatDisplay} / ${sightPattern.totalBeats}`
                  : '敲击节拍'
              }
              subtitle={
                <>
                  触控敲击<span class="desktop-kbd-hint"> / SPACE</span>
                </>
              }
            />
          </div>
        )}

        {subTab === 'echo' && (
          <div class="pk-drum-grid single">
            <DrumPad
              testId="echo-tap-pad"
              pressed={singlePressed}
              onPressedChange={setSinglePressed}
              onTrigger={tapSingle}
              ringText="ECHO"
              title={
                session.phase === 'playing'
                  ? '敲击复现节奏'
                  : session.phase === 'demo'
                    ? '先听示范...'
                    : session.phase === 'countin'
                      ? `预备拍 ${session.beatDisplay} / ${echoPattern.totalBeats}`
                      : '模仿敲击'
              }
              subtitle={
                session.phase === 'playing' ? (
                  `BEAT ${session.beatDisplay} / ${echoPattern.totalBeats}`
                ) : (
                  <>
                    触控敲击<span class="desktop-kbd-hint"> / SPACE</span>
                  </>
                )
              }
            />
          </div>
        )}

        {subTab === 'twohand' && (
          <div class="pk-drum-grid">
            <DrumPad
              testId="twohand-left-pad"
              pressed={leftPressed}
              onPressedChange={setLeftPressed}
              onTrigger={tapLeft}
              ringText="L"
              title={
                <>
                  L · 左手<span class="desktop-kbd-hint"> [F]</span>
                </>
              }
              subtitle="低声部"
            />
            <DrumPad
              testId="twohand-right-pad"
              pressed={rightPressed}
              onPressedChange={setRightPressed}
              onTrigger={tapRight}
              ringText="R"
              title={
                <>
                  R · 右手<span class="desktop-kbd-hint"> [J]</span>
                </>
              }
              subtitle="高声部"
            />
          </div>
        )}
      </LowerHardwareDeck>
    </>
  );
}
