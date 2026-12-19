import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ClickAccent, audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { NoteHighlight, StaffNoteInput } from '../../core/engraving/staffLayout';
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

function startTimelineScheduler(events: readonly ScheduledEvent[]): () => void {
  const sorted = [...events].sort((a, b) => a.timeSec - b.timeSec);
  let cursor = 0;
  let stopped = false;
  const lookaheadSec = 0.12;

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
    if (cursor >= sorted.length) {
      stopped = true;
      window.clearInterval(timerId);
    }
  };

  tick();
  const timerId = window.setInterval(tick, 25);
  return () => {
    stopped = true;
    window.clearInterval(timerId);
  };
}

function getAccentForBeat(meter: [number, number], beatIndex: number): ClickAccent {
  const key = `${meter[0]}/${meter[1]}` as MeterId;
  const cfg = METERS[key];
  if (cfg) {
    return cfg.accentPattern[beatIndex % cfg.beatsPerBar] ?? (beatIndex === 0 ? 'strong' : 'weak');
  }
  return beatIndex % meter[0] === 0 ? 'strong' : 'weak';
}

function tokensToStaffNotes(
  tokens: readonly RhythmToken[],
  gradesByExpectedIdx: ReadonlyMap<number, TapGrade>,
  activeBeat: number | null,
  markMissedAsWrong: boolean,
): StaffNoteInput[] {
  const notes: StaffNoteInput[] = [];
  let cursor = 0;
  let expectedIdx = 0;

  for (const tok of tokens) {
    const start = cursor;
    const end = cursor + tok.beats;
    const isNowActive = activeBeat !== null && activeBeat >= start - 0.05 && activeBeat < end - 0.02;

    if (tok.isRest) {
      notes.push({
        pitches: [],
        duration: tok.duration,
        isRest: true,
        highlight: isNowActive ? 'active' : 'muted',
        label: '休',
      });
    } else {
      const grade = gradesByExpectedIdx.get(expectedIdx);
      let highlight: NoteHighlight = 'default';
      if (grade === 'perfect') highlight = 'correct';
      else if (grade === 'early' || grade === 'late') highlight = 'active';
      else if (markMissedAsWrong) highlight = 'wrong';
      else if (isNowActive) highlight = 'active';

      notes.push({
        pitches: [],
        duration: tok.duration,
        beamGroup: tok.beamGroup,
        highlight,
        label: formatBeatLabel(start, false),
      });
      expectedIdx++;
    }
    cursor = Math.round((cursor + tok.beats) * 1000) / 1000;
  }

  return notes;
}

function gradeBadgeStyle(grade: TapGrade): { background: string; color: string; borderColor: string } {
  if (grade === 'perfect') {
    return { background: 'var(--success-soft)', color: 'var(--success)', borderColor: '#86efac' };
  }
  if (grade === 'early' || grade === 'late') {
    return { background: 'var(--amber-soft)', color: 'var(--amber)', borderColor: '#fcd34d' };
  }
  return { background: 'var(--danger-soft)', color: 'var(--danger)', borderColor: '#fca5a5' };
}

/* ============================================================================
 * Module 1: 轻量节拍器 (Metronome)
 * ========================================================================== */
function MetronomePanel({ prefs }: { prefs: UserPreferences }) {
  const [bpm, setBpm] = useState<number>(80);
  const [meter, setMeter] = useState<MeterId>('4/4');
  const [running, setRunning] = useState<boolean>(false);
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [tapHint, setTapHint] = useState<string>('连续点击测速');

  const stopMetronomeRef = useRef<(() => void) | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const tapResetTimerRef = useRef<number | null>(null);

  const meterCfg = METERS[meter];

  const stopMetronome = useCallback(() => {
    if (stopMetronomeRef.current) {
      stopMetronomeRef.current();
      stopMetronomeRef.current = null;
    }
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
      onBeat: (beatIndex) => {
        setActiveBeat(beatIndex % cfg.beatsPerBar);
      },
    });
    return () => {
      stopMetronome();
    };
  }, [running, bpm, meter, stopMetronome]);

  useEffect(() => {
    return () => {
      stopMetronome();
      if (tapResetTimerRef.current !== null) {
        window.clearTimeout(tapResetTimerRef.current);
      }
    };
  }, [stopMetronome]);

  const adjustBpm = (delta: number) => {
    setBpm((prev) => clampBpm(prev + delta));
  };

  const handleToggle = () => {
    audioEngine.unlock();
    triggerHaptic('tap');
    setRunning((prev) => !prev);
  };

  const handleTapTempo = () => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playClick('medium');

    const now = performance.now();
    const nextList = [...tapTimesRef.current.slice(-11), now];
    tapTimesRef.current = nextList;

    const detected = computeTapTempoBpm(nextList);
    if (detected !== null) {
      setBpm(detected);
      setTapHint(`已测速：${detected} BPM`);
    } else {
      setTapHint('继续轻点以计算速度...');
    }

    if (tapResetTimerRef.current !== null) {
      window.clearTimeout(tapResetTimerRef.current);
    }
    tapResetTimerRef.current = window.setTimeout(() => {
      setTapHint('连续点击测速');
    }, 2400);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div class="row-between">
          <div>
            <h2 class="section-title">轻量节拍器</h2>
            <p class="section-sub">{meterCfg.label}</p>
          </div>
          {prefs.muted && (
            <span class="pill-btn warn" style={{ cursor: 'default' }}>
              静音 · 仅视觉闪烁
            </span>
          )}
        </div>

        {/* Big BPM readout */}
        <div style={{ textAlign: 'center', padding: '4px 0' }}>
          <div style={{ fontSize: '46px', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em' }}>
            {bpm}
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-secondary)', marginLeft: '6px' }}>
              BPM
            </span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: '4px' }}>
            {describeTempoZh(bpm)}
          </div>
        </div>

        {/* Visual Beat Indicator Dots (always active even when muted) */}
        <div
          aria-label="节拍视觉指示灯"
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 0',
            background: 'var(--bg-subtle)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          {meterCfg.accentPattern.map((accent, idx) => {
            const isLit = running && activeBeat === idx;
            const isStrong = accent === 'strong';
            const isMedium = accent === 'medium';
            const size = isStrong ? 28 : isMedium ? 24 : 20;
            const litBg = isStrong ? '#dc2626' : isMedium ? '#d97706' : '#2563eb';
            return (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    width: `${size}px`,
                    height: `${size}px`,
                    borderRadius: '999px',
                    background: isLit ? litBg : 'var(--bg-card)',
                    border: `2px solid ${isLit ? litBg : isStrong ? 'var(--ink-primary)' : 'var(--ink-muted)'}`,
                    transform: isLit ? 'scale(1.18)' : 'scale(1)',
                    boxShadow: isLit ? `0 0 12px ${litBg}66` : 'none',
                    transition: 'transform 0.06s ease, background 0.06s ease',
                  }}
                />
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: isLit ? 700 : 500,
                    color: isLit ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  }}
                >
                  {idx + 1}
                </span>
              </div>
            );
          })}
        </div>

        {/* BPM slider & -/+ controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              class="secondary-btn"
              aria-label="减速 5 BPM"
              onClick={() => adjustBpm(-5)}
              style={{ padding: '7px 10px' }}
            >
              -5
            </button>
            <button
              type="button"
              class="secondary-btn"
              aria-label="减速 1 BPM"
              onClick={() => adjustBpm(-1)}
              style={{ padding: '7px 11px' }}
            >
              -
            </button>
            <input
              type="range"
              aria-label="速度 BPM"
              min={MIN_BPM}
              max={MAX_BPM}
              value={bpm}
              onInput={(e) => setBpm(clampBpm(Number((e.target as HTMLInputElement).value)))}
              style={{ flex: 1, accentColor: 'var(--ink-primary)' }}
            />
            <button
              type="button"
              class="secondary-btn"
              aria-label="加速 1 BPM"
              onClick={() => adjustBpm(1)}
              style={{ padding: '7px 11px' }}
            >
              +
            </button>
            <button
              type="button"
              class="secondary-btn"
              aria-label="加速 5 BPM"
              onClick={() => adjustBpm(5)}
              style={{ padding: '7px 10px' }}
            >
              +5
            </button>
          </div>
          <div class="row-between" style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
            <span>{MIN_BPM} BPM</span>
            <span>常用新手练习：60 - 90 BPM</span>
            <span>{MAX_BPM} BPM</span>
          </div>
        </div>

        {/* Meter Chips */}
        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: '6px' }}>
            拍号选择
          </div>
          <div class="chip-row">
            {METER_IDS.map((m) => (
              <button
                key={m}
                type="button"
                class={`chip ${meter === m ? 'active' : ''}`}
                onClick={() => {
                  triggerHaptic('tap');
                  setMeter(m);
                }}
              >
                {m} 拍
              </button>
            ))}
          </div>
        </div>

        {/* Start/Stop & Tap Tempo */}
        <div class="grid-2">
          <button
            type="button"
            data-testid="metro-toggle"
            class="primary-btn"
            onClick={handleToggle}
            style={{
              padding: '13px 14px',
              background: running ? 'var(--danger)' : 'var(--ink-primary)',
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
            style={{
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2px',
            }}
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
type SightPhase = 'idle' | 'countin' | 'playing' | 'summary';

function SightRhythmPanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [patternIdx, setPatternIdx] = useState<number>(0);
  const [customPattern, setCustomPattern] = useState<RhythmPattern | null>(null);
  const [bpm, setBpm] = useState<number>(75);
  const [phase, setPhase] = useState<SightPhase>('idle');
  const [countInBeat, setCountInBeat] = useState<number>(0);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const [activeBeat, setActiveBeat] = useState<number | null>(null);
  const [pressed, setPressed] = useState<boolean>(false);
  const [lastEval, setLastEval] = useState<TapEvaluation | null>(null);
  const [grades, setGrades] = useState<Map<number, TapGrade>>(() => new Map());
  const [summary, setSummary] = useState<RhythmRoundSummary | null>(null);

  const pattern = customPattern ?? CURATED_RHYTHM_PATTERNS[patternIdx]!;

  const stopSchedulerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<SightPhase>('idle');
  const expectedTimesRef = useRef<number[]>([]);
  const matchedSetRef = useRef<Set<number>>(new Set());
  const gradesRef = useRef<Map<number, TapGrade>>(new Map());
  const extraTapsRef = useRef<number>(0);
  const audioOffsetRef = useRef<number>(prefs.audioOffsetMs);
  audioOffsetRef.current = prefs.audioOffsetMs;

  const stopAll = useCallback(() => {
    if (stopSchedulerRef.current) {
      stopSchedulerRef.current();
      stopSchedulerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    phaseRef.current = 'idle';
  }, []);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const startRound = useCallback(() => {
    stopAll();
    audioEngine.unlock();
    triggerHaptic('tap');

    const beatSec = 60 / bpm;
    const totalBeats = pattern.totalBeats;
    const countInStart = audioEngine.getCurrentTime() + 0.08;
    const barStart = countInStart + totalBeats * beatSec;
    const barDuration = totalBeats * beatSec;
    const barEnd = barStart + barDuration + 0.22;

    const events: ScheduledEvent[] = [];
    // 1 bar count-in clicks
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: countInStart + i * beatSec,
        kind: 'click',
        accent: getAccentForBeat(pattern.meter, i),
      });
    }
    // 1 bar steady pulse clicks while user taps
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: barStart + i * beatSec,
        kind: 'click',
        accent: i === 0 ? 'medium' : 'weak',
      });
    }

    expectedTimesRef.current = pattern.expectedBeats.map((b) => barStart + b * beatSec);
    matchedSetRef.current = new Set();
    gradesRef.current = new Map();
    extraTapsRef.current = 0;
    setGrades(new Map());
    setLastEval(null);
    setSummary(null);
    setCountInBeat(1);
    setPlayhead(undefined);
    setActiveBeat(null);
    phaseRef.current = 'countin';
    setPhase('countin');

    stopSchedulerRef.current = startTimelineScheduler(events);

    const loop = () => {
      const now = audioEngine.getCurrentTime();
      if (now < barStart) {
        const cb = Math.min(totalBeats, Math.max(1, Math.floor((now - countInStart) / beatSec) + 1));
        setCountInBeat(cb);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }
      if (now <= barEnd) {
        if (phaseRef.current !== 'playing') {
          phaseRef.current = 'playing';
          setPhase('playing');
        }
        const elapsed = now - barStart;
        const progress = Math.min(1, Math.max(0, elapsed / barDuration));
        setPlayhead(progress);
        setActiveBeat(elapsed / beatSec);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }

      // Finished round
      stopAll();
      const roundSummary = summarizeRhythmRound(
        gradesRef.current,
        pattern.expectedBeats.length,
        extraTapsRef.current,
      );
      setPlayhead(undefined);
      setActiveBeat(null);
      setSummary(roundSummary);
      phaseRef.current = 'summary';
      setPhase('summary');
    };

    rafRef.current = window.requestAnimationFrame(loop);
  }, [bpm, pattern, stopAll]);

  const handleStop = () => {
    stopAll();
    setPhase('idle');
    setPlayhead(undefined);
    setActiveBeat(null);
  };

  const handleTap = useCallback(() => {
    audioEngine.unlock();
    audioEngine.playNote(72, { durationSec: 0.14, velocity: 0.65 });

    if (phaseRef.current !== 'playing' && phaseRef.current !== 'countin') {
      triggerHaptic('tap');
      return;
    }

    const tapTime = audioEngine.getCurrentTime();
    const res = evaluateRhythmTap(
      tapTime,
      expectedTimesRef.current,
      matchedSetRef.current,
      audioOffsetRef.current,
    );

    if (res.matchedIndex !== null) {
      matchedSetRef.current.add(res.matchedIndex);
      gradesRef.current.set(res.matchedIndex, res.grade);
      setGrades(new Map(gradesRef.current));
      triggerHaptic(res.grade === 'perfect' ? 'success' : 'tap');
    } else if (phaseRef.current === 'playing') {
      extraTapsRef.current += 1;
      triggerHaptic('error');
    } else {
      triggerHaptic('tap');
    }
    setLastEval(res);
  }, []);

  // Spacebar shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (phaseRef.current === 'playing' || phaseRef.current === 'countin') {
        e.preventDefault();
        setPressed(true);
        handleTap();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleTap]);

  const selectNextPattern = () => {
    stopAll();
    setCustomPattern(null);
    setPatternIdx((prev) => (prev + 1) % CURATED_RHYTHM_PATTERNS.length);
    setPhase('idle');
    setSummary(null);
    setLastEval(null);
    setGrades(new Map());
    setPlayhead(undefined);
    setActiveBeat(null);
  };

  const generateRandom = () => {
    stopAll();
    const meterId = `${pattern.meter[0]}/${pattern.meter[1]}` as MeterId;
    setCustomPattern(generateRhythmPattern(METERS[meterId] ? meterId : '4/4'));
    setPhase('idle');
    setSummary(null);
    setLastEval(null);
    setGrades(new Map());
    setPlayhead(undefined);
    setActiveBeat(null);
  };

  const staffNotes = useMemo(
    () => tokensToStaffNotes(pattern.tokens, grades, activeBeat, phase === 'summary'),
    [pattern.tokens, grades, activeBeat, phase],
  );

  const isRunning = phase === 'countin' || phase === 'playing';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div class="row-between">
          <div>
            <h2 class="section-title">{pattern.nameZh}</h2>
            <p class="section-sub">
              {pattern.meter[0]}/{pattern.meter[1]} 拍 · 共 {pattern.expectedBeats.length} 次敲击
            </p>
          </div>
          <div class="row-wrap" style={{ gap: '6px' }}>
            <button type="button" class="pill-btn" onClick={generateRandom}>
              随机生成
            </button>
            <button type="button" class="pill-btn" onClick={selectNextPattern}>
              换一条
            </button>
          </div>
        </div>

        {/* Rhythm Staff */}
        <div
          style={{
            background: '#fffdf9',
            border: '1px solid var(--border-soft)',
            borderRadius: 'var(--radius-md)',
            padding: '6px 4px',
          }}
        >
          <StaffView
            mode="rhythm"
            notes={staffNotes}
            timeSignature={pattern.meter}
            playheadProgress={playhead}
            ariaLabel={`节奏视奏谱面：${pattern.nameZh}`}
          />
        </div>

        {/* Status / Live Feedback Row */}
        <div class="row-between" style={{ minHeight: '28px' }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {phase === 'idle' && '看准音符时值，点击开始后跟拍敲击'}
            {phase === 'countin' && (
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                预备拍：{countInBeat} / {pattern.totalBeats}
              </span>
            )}
            {phase === 'playing' && <span style={{ color: 'var(--success)' }}>演奏中 · 跟着红线敲！</span>}
            {phase === 'summary' && '本轮完成！绿色=准确，蓝色=稍早/稍晚，红色=漏敲'}
          </div>
          {lastEval && (
            <span
              style={{
                ...gradeBadgeStyle(lastEval.grade),
                border: '1px solid',
                borderRadius: '999px',
                padding: '3px 10px',
                fontSize: '12px',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {formatTapFeedback(lastEval)}
            </span>
          )}
        </div>

        {/* BPM selector + Bluetooth Audio Offset */}
        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="chip-row">
            {[60, 75, 90].map((v) => (
              <button
                key={v}
                type="button"
                class={`chip ${bpm === v ? 'active' : ''}`}
                disabled={isRunning}
                onClick={() => setBpm(v)}
              >
                {v} BPM
              </button>
            ))}
          </div>
          <button
            type="button"
            class="primary-btn"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              if (isRunning) handleStop();
              else startRound();
            }}
            style={{
              background: isRunning ? 'var(--danger)' : 'var(--ink-primary)',
              padding: '9px 14px',
            }}
          >
            {isRunning ? '停止' : '开始（含 1 小节预备拍）'}
          </button>
        </div>

        {/* Audio Offset Slider */}
        <div
          style={{
            background: 'var(--bg-subtle)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <div class="row-between" style={{ fontSize: '12px' }}>
            <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
              蓝牙/音频延迟补偿：{prefs.audioOffsetMs > 0 ? `+${prefs.audioOffsetMs}` : prefs.audioOffsetMs} ms
            </span>
            {prefs.audioOffsetMs !== 0 && (
              <button
                type="button"
                class="pill-btn"
                style={{ padding: '2px 8px', fontSize: '11px' }}
                onClick={() => onUpdatePrefs({ audioOffsetMs: 0 })}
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
            value={prefs.audioOffsetMs}
            onInput={(e) => onUpdatePrefs({ audioOffsetMs: Number((e.target as HTMLInputElement).value) })}
            style={{ width: '100%', accentColor: 'var(--accent)' }}
          />
        </div>
      </div>

      {/* Big Tap Pad */}
      <button
        type="button"
        data-testid="rhythm-tap-pad"
        class={`tap-pad ${pressed ? 'pressed' : ''}`}
        onPointerDown={(e) => {
          e.preventDefault();
          setPressed(true);
          handleTap();
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
      >
        <span>{phase === 'countin' ? `准备... ${countInBeat}` : '点击这里敲击节奏'}</span>
        <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-secondary)' }}>
          支持手指连敲 / 键盘 Space 空格键
        </span>
      </button>

      {/* Round Summary */}
      {phase === 'summary' && summary && (
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div class="row-between">
            <h3 class="section-title">本轮成绩</h3>
            <span
              style={{
                fontSize: '13px',
                fontWeight: 700,
                color: summary.accuracyPercent >= 80 ? 'var(--success)' : 'var(--amber)',
              }}
            >
              {summary.accuracyPercent >= 90
                ? '节奏稳健！'
                : summary.accuracyPercent >= 70
                  ? '不错，继续巩固'
                  : '放慢速度再试一次'}
            </span>
          </div>
          <div class="stat-grid">
            <div class="stat-tile">
              <div class="stat-val">{summary.accuracyPercent}%</div>
              <div class="stat-lbl">综合准确度</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val" style={{ color: 'var(--success)' }}>
                {summary.perfectCount}/{summary.totalExpected}
              </div>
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
            <button type="button" class="secondary-btn" onClick={startRound}>
              再练一次
            </button>
            <button type="button" class="primary-btn" onClick={selectNextPattern}>
              下一条节奏
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Module 3: 节奏模仿敲击 (Echo Rhythm Tap)
 * ========================================================================== */
type EchoPhase = 'idle' | 'countin' | 'demo' | 'turn' | 'summary';

function EchoRhythmPanel({ prefs, onUpdatePrefs }: RhythmPageProps) {
  const [patternIdx, setPatternIdx] = useState<number>(3); // Start with engaging quarter+eighth pattern
  const [customPattern, setCustomPattern] = useState<RhythmPattern | null>(null);
  const [bpm, setBpm] = useState<number>(75);
  const [phase, setPhase] = useState<EchoPhase>('idle');
  const [beatDisplay, setBeatDisplay] = useState<number>(0);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const [pressed, setPressed] = useState<boolean>(false);
  const [lastEval, setLastEval] = useState<TapEvaluation | null>(null);
  const [grades, setGrades] = useState<Map<number, TapGrade>>(() => new Map());
  const [deltas, setDeltas] = useState<Map<number, number>>(() => new Map());
  const [summary, setSummary] = useState<RhythmRoundSummary | null>(null);

  const pattern = customPattern ?? CURATED_RHYTHM_PATTERNS[patternIdx]!;

  const stopSchedulerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<EchoPhase>('idle');
  const expectedTimesRef = useRef<number[]>([]);
  const matchedSetRef = useRef<Set<number>>(new Set());
  const gradesRef = useRef<Map<number, TapGrade>>(new Map());
  const deltasRef = useRef<Map<number, number>>(new Map());
  const extraTapsRef = useRef<number>(0);
  const audioOffsetRef = useRef<number>(prefs.audioOffsetMs);
  audioOffsetRef.current = prefs.audioOffsetMs;

  const stopAll = useCallback(() => {
    if (stopSchedulerRef.current) {
      stopSchedulerRef.current();
      stopSchedulerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    phaseRef.current = 'idle';
  }, []);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const startEcho = useCallback(() => {
    stopAll();
    audioEngine.unlock();
    triggerHaptic('tap');

    const beatSec = 60 / bpm;
    const totalBeats = pattern.totalBeats;
    const barDuration = totalBeats * beatSec;

    const countInStart = audioEngine.getCurrentTime() + 0.08;
    const demoStart = countInStart + barDuration;
    const turnStart = demoStart + barDuration;
    const turnEnd = turnStart + barDuration + 0.22;

    const events: ScheduledEvent[] = [];
    // Bar 1: Count-in clicks
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: countInStart + i * beatSec,
        kind: 'click',
        accent: getAccentForBeat(pattern.meter, i),
      });
    }
    // Bar 2: Demo rhythm (soft pulse + distinct pitched rhythm notes)
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: demoStart + i * beatSec,
        kind: 'click',
        accent: 'weak',
      });
    }
    for (const beatOffset of pattern.expectedBeats) {
      events.push({
        timeSec: demoStart + beatOffset * beatSec,
        kind: 'note',
        midi: 76, // E5 clear percussive tone
        durationSec: 0.22,
        velocity: 0.88,
      });
    }
    // Bar 3: User's turn (steady clicks to keep pulse)
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: turnStart + i * beatSec,
        kind: 'click',
        accent: i === 0 ? 'medium' : 'weak',
      });
    }

    expectedTimesRef.current = pattern.expectedBeats.map((b) => turnStart + b * beatSec);
    matchedSetRef.current = new Set();
    gradesRef.current = new Map();
    deltasRef.current = new Map();
    extraTapsRef.current = 0;
    setGrades(new Map());
    setDeltas(new Map());
    setLastEval(null);
    setSummary(null);
    setBeatDisplay(1);
    setPlayhead(undefined);
    phaseRef.current = 'countin';
    setPhase('countin');

    stopSchedulerRef.current = startTimelineScheduler(events);

    const loop = () => {
      const now = audioEngine.getCurrentTime();
      if (now < demoStart) {
        const b = Math.min(totalBeats, Math.max(1, Math.floor((now - countInStart) / beatSec) + 1));
        setBeatDisplay(b);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }
      if (now < turnStart) {
        if (phaseRef.current !== 'demo') {
          phaseRef.current = 'demo';
          setPhase('demo');
        }
        const b = Math.min(totalBeats, Math.max(1, Math.floor((now - demoStart) / beatSec) + 1));
        setBeatDisplay(b);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }
      if (now <= turnEnd) {
        if (phaseRef.current !== 'turn') {
          phaseRef.current = 'turn';
          setPhase('turn');
        }
        const elapsed = now - turnStart;
        const b = Math.min(totalBeats, Math.max(1, Math.floor(elapsed / beatSec) + 1));
        setBeatDisplay(b);
        setPlayhead(Math.min(1, Math.max(0, elapsed / barDuration)));
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }

      stopAll();
      const roundSummary = summarizeRhythmRound(
        gradesRef.current,
        pattern.expectedBeats.length,
        extraTapsRef.current,
      );
      setPlayhead(undefined);
      setSummary(roundSummary);
      phaseRef.current = 'summary';
      setPhase('summary');
    };

    rafRef.current = window.requestAnimationFrame(loop);
  }, [bpm, pattern, stopAll]);

  const handleStop = () => {
    stopAll();
    setPhase('idle');
    setPlayhead(undefined);
  };

  const handleTap = useCallback(() => {
    audioEngine.unlock();
    audioEngine.playNote(72, { durationSec: 0.14, velocity: 0.65 });

    if (phaseRef.current !== 'turn') {
      triggerHaptic('tap');
      return;
    }

    const tapTime = audioEngine.getCurrentTime();
    const res = evaluateRhythmTap(
      tapTime,
      expectedTimesRef.current,
      matchedSetRef.current,
      audioOffsetRef.current,
    );

    if (res.matchedIndex !== null) {
      matchedSetRef.current.add(res.matchedIndex);
      gradesRef.current.set(res.matchedIndex, res.grade);
      deltasRef.current.set(res.matchedIndex, res.deltaMs);
      setGrades(new Map(gradesRef.current));
      setDeltas(new Map(deltasRef.current));
      triggerHaptic(res.grade === 'perfect' ? 'success' : 'tap');
    } else {
      extraTapsRef.current += 1;
      triggerHaptic('error');
    }
    setLastEval(res);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (phaseRef.current === 'turn') {
        e.preventDefault();
        setPressed(true);
        handleTap();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleTap]);

  const nextPattern = () => {
    stopAll();
    setCustomPattern(null);
    setPatternIdx((prev) => (prev + 1) % CURATED_RHYTHM_PATTERNS.length);
    setPhase('idle');
    setSummary(null);
    setLastEval(null);
    setGrades(new Map());
    setDeltas(new Map());
  };

  const randomPattern = () => {
    stopAll();
    setCustomPattern(generateRhythmPattern('4/4'));
    setPhase('idle');
    setSummary(null);
    setLastEval(null);
    setGrades(new Map());
    setDeltas(new Map());
  };

  const revealedStaffNotes = useMemo(
    () => tokensToStaffNotes(pattern.tokens, grades, null, true),
    [pattern.tokens, grades],
  );

  const isRunning = phase === 'countin' || phase === 'demo' || phase === 'turn';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {prefs.muted && (
        <div class="banner-warn">
          <span>当前为静音模式，模仿敲击需要先听示范音哦！</span>
          <button
            type="button"
            class="pill-btn"
            onClick={() => onUpdatePrefs({ muted: false })}
          >
            开启声音
          </button>
        </div>
      )}

      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div class="row-between">
          <div>
            <h2 class="section-title">节奏模仿敲击</h2>
            <p class="section-sub">
              {pattern.meter[0]}/{pattern.meter[1]} 拍 · 先盲听 1 小节，再凭听觉复现
            </p>
          </div>
          <div class="row-wrap" style={{ gap: '6px' }}>
            <button type="button" class="pill-btn" onClick={randomPattern}>
              随机出题
            </button>
            <button type="button" class="pill-btn" onClick={nextPattern}>
              换一题
            </button>
          </div>
        </div>

        {/* Hidden Staff Curtain vs Revealed Staff */}
        {phase !== 'summary' ? (
          <div
            style={{
              background: 'var(--bg-subtle)',
              border: '1px dashed var(--border-soft)',
              borderRadius: 'var(--radius-md)',
              padding: '22px 14px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink-primary)' }}>
              {phase === 'idle' && '谱面已隐藏 · 先听示范...'}
              {phase === 'countin' && `预备拍 ${beatDisplay} / ${pattern.totalBeats}`}
              {phase === 'demo' && `先听示范...（第 ${beatDisplay} 拍）`}
              {phase === 'turn' && `轮到你敲！（第 ${beatDisplay} 拍）`}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              {phase === 'turn'
                ? '跟着节拍，把刚才听到的节奏敲出来'
                : '完成后会自动揭晓节奏谱面与逐拍误差报告'}
            </div>
            {/* Beat progress dots during active phases */}
            {isRunning && (
              <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                {Array.from({ length: pattern.totalBeats }, (_, i) => {
                  const active = beatDisplay === i + 1;
                  const dotColor =
                    phase === 'demo'
                      ? 'var(--amber)'
                      : phase === 'turn'
                        ? 'var(--success)'
                        : 'var(--accent)';
                  return (
                    <div
                      key={i}
                      style={{
                        width: '14px',
                        height: '14px',
                        borderRadius: '999px',
                        background: active ? dotColor : 'var(--bg-card)',
                        border: `2px solid ${active ? dotColor : 'var(--ink-muted)'}`,
                        transform: active ? 'scale(1.2)' : 'scale(1)',
                        transition: 'transform 0.08s',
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
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                揭晓答案：{pattern.nameZh}
              </span>
              {summary && (
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--success)' }}>
                  准确度 {summary.accuracyPercent}%
                </span>
              )}
            </div>
            <div
              style={{
                background: '#fffdf9',
                border: '1px solid var(--border-soft)',
                borderRadius: 'var(--radius-md)',
                padding: '6px 4px',
              }}
            >
              <StaffView
                mode="rhythm"
                notes={revealedStaffNotes}
                timeSignature={pattern.meter}
                ariaLabel={`模仿节奏揭晓谱面：${pattern.nameZh}`}
              />
            </div>
          </div>
        )}

        {/* Controls */}
        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="chip-row">
            {[60, 75, 90].map((v) => (
              <button
                key={v}
                type="button"
                class={`chip ${bpm === v ? 'active' : ''}`}
                disabled={isRunning}
                onClick={() => setBpm(v)}
              >
                {v} BPM
              </button>
            ))}
          </div>
          <button
            type="button"
            class="primary-btn"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              if (isRunning) handleStop();
              else startEcho();
            }}
            style={{
              background: isRunning ? 'var(--danger)' : 'var(--ink-primary)',
              padding: '9px 14px',
            }}
          >
            {isRunning ? '停止' : '听示范并开始'}
          </button>
        </div>

        {/* Live Tap Feedback during user turn */}
        {phase === 'turn' && lastEval && (
          <div class="row-between">
            <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>实时敲击判定</span>
            <span
              style={{
                ...gradeBadgeStyle(lastEval.grade),
                border: '1px solid',
                borderRadius: '999px',
                padding: '3px 10px',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              {formatTapFeedback(lastEval)}
            </span>
          </div>
        )}
      </div>

      {/* Tap Pad */}
      <button
        type="button"
        data-testid="echo-tap-pad"
        class={`tap-pad ${pressed ? 'pressed' : ''}`}
        style={{
          borderColor: phase === 'turn' ? 'var(--success)' : 'var(--ink-primary)',
          background: phase === 'turn' && !pressed ? 'var(--success-soft)' : undefined,
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          setPressed(true);
          handleTap();
        }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
      >
        <span>
          {phase === 'turn'
            ? '轮到你敲！点这里复现节奏'
            : phase === 'demo'
              ? '先听示范，先不要敲...'
              : phase === 'countin'
                ? `预备拍 ${beatDisplay}...`
                : '模仿敲击区'}
        </span>
        <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-secondary)' }}>
          {playhead !== undefined ? `进度 ${Math.round(playhead * 100)}%` : '支持触控敲击 / 空格键'}
        </span>
      </button>

      {/* Per-Beat Accuracy Report after Reveal */}
      {phase === 'summary' && summary && (
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 class="section-title">逐拍误差报告</h3>
          <div class="chip-row">
            {pattern.expectedBeats.map((beatOffset, idx) => {
              const g = grades.get(idx) ?? 'miss';
              const d = deltas.get(idx);
              const style = gradeBadgeStyle(g);
              const text =
                g === 'miss'
                  ? '漏敲'
                  : g === 'perfect'
                    ? `准 ${d !== undefined && d > 0 ? `+${d}` : d ?? 0}ms`
                    : g === 'early'
                      ? `早 ${d ?? 0}ms`
                      : `晚 +${d ?? 0}ms`;
              return (
                <span
                  key={idx}
                  style={{
                    ...style,
                    border: '1px solid',
                    borderRadius: '8px',
                    padding: '5px 9px',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  拍 {formatBeatLabel(beatOffset)}：{text}
                </span>
              );
            })}
          </div>
          <div class="grid-2">
            <button type="button" class="secondary-btn" onClick={startEcho}>
              重听再练
            </button>
            <button type="button" class="primary-btn" onClick={nextPattern}>
              下一条节奏
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Module 4: 双手节奏分家 (Two-Hand Independence)
 * ========================================================================== */
type TwoHandPhase = 'idle' | 'countin' | 'playing' | 'summary';

function TwoHandPanel({ prefs }: { prefs: UserPreferences }) {
  const [drillIdx, setDrillIdx] = useState<number>(0);
  const drill: TwoHandDrill = TWO_HAND_DRILLS[drillIdx]!;
  const [bpm, setBpm] = useState<number>(drill.defaultBpm);
  const [phase, setPhase] = useState<TwoHandPhase>('idle');
  const [countInBeat, setCountInBeat] = useState<number>(0);
  const [playhead, setPlayhead] = useState<number | undefined>(undefined);
  const [activeBeat, setActiveBeat] = useState<number | null>(null);

  const [leftPressed, setLeftPressed] = useState<boolean>(false);
  const [rightPressed, setRightPressed] = useState<boolean>(false);
  const [leftEval, setLeftEval] = useState<TapEvaluation | null>(null);
  const [rightEval, setRightEval] = useState<TapEvaluation | null>(null);
  const [leftGrades, setLeftGrades] = useState<Map<number, TapGrade>>(() => new Map());
  const [rightGrades, setRightGrades] = useState<Map<number, TapGrade>>(() => new Map());
  const [leftSummary, setLeftSummary] = useState<RhythmRoundSummary | null>(null);
  const [rightSummary, setRightSummary] = useState<RhythmRoundSummary | null>(null);

  const stopSchedulerRef = useRef<(() => void) | null>(null);
  const rafRef = useRef<number | null>(null);
  const phaseRef = useRef<TwoHandPhase>('idle');

  const leftPointersRef = useRef<Set<number>>(new Set());
  const rightPointersRef = useRef<Set<number>>(new Set());

  const leftExpectedRef = useRef<number[]>([]);
  const rightExpectedRef = useRef<number[]>([]);
  const leftMatchedRef = useRef<Set<number>>(new Set());
  const rightMatchedRef = useRef<Set<number>>(new Set());
  const leftGradesRef = useRef<Map<number, TapGrade>>(new Map());
  const rightGradesRef = useRef<Map<number, TapGrade>>(new Map());
  const leftExtraRef = useRef<number>(0);
  const rightExtraRef = useRef<number>(0);

  const audioOffsetRef = useRef<number>(prefs.audioOffsetMs);
  audioOffsetRef.current = prefs.audioOffsetMs;

  const stopAll = useCallback(() => {
    if (stopSchedulerRef.current) {
      stopSchedulerRef.current();
      stopSchedulerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    phaseRef.current = 'idle';
  }, []);

  useEffect(() => {
    return () => stopAll();
  }, [stopAll]);

  const selectDrill = (idx: number) => {
    stopAll();
    const next = TWO_HAND_DRILLS[idx]!;
    setDrillIdx(idx);
    setBpm(next.defaultBpm);
    setPhase('idle');
    setPlayhead(undefined);
    setActiveBeat(null);
    setLeftEval(null);
    setRightEval(null);
    setLeftGrades(new Map());
    setRightGrades(new Map());
    setLeftSummary(null);
    setRightSummary(null);
  };

  const startRound = useCallback(() => {
    stopAll();
    audioEngine.unlock();
    triggerHaptic('tap');

    const beatSec = 60 / bpm;
    const totalBeats = drill.totalBeats;
    const barDuration = totalBeats * beatSec;

    const countInStart = audioEngine.getCurrentTime() + 0.08;
    const barStart = countInStart + barDuration;
    const barEnd = barStart + barDuration + 0.22;

    const events: ScheduledEvent[] = [];
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: countInStart + i * beatSec,
        kind: 'click',
        accent: getAccentForBeat(drill.meter, i),
      });
    }
    for (let i = 0; i < totalBeats; i++) {
      events.push({
        timeSec: barStart + i * beatSec,
        kind: 'click',
        accent: i === 0 ? 'medium' : 'weak',
      });
    }

    leftExpectedRef.current = drill.leftBeats.map((b) => barStart + b * beatSec);
    rightExpectedRef.current = drill.rightBeats.map((b) => barStart + b * beatSec);
    leftMatchedRef.current = new Set();
    rightMatchedRef.current = new Set();
    leftGradesRef.current = new Map();
    rightGradesRef.current = new Map();
    leftExtraRef.current = 0;
    rightExtraRef.current = 0;

    setLeftGrades(new Map());
    setRightGrades(new Map());
    setLeftEval(null);
    setRightEval(null);
    setLeftSummary(null);
    setRightSummary(null);
    setCountInBeat(1);
    setPlayhead(undefined);
    setActiveBeat(null);
    phaseRef.current = 'countin';
    setPhase('countin');

    stopSchedulerRef.current = startTimelineScheduler(events);

    const loop = () => {
      const now = audioEngine.getCurrentTime();
      if (now < barStart) {
        const cb = Math.min(totalBeats, Math.max(1, Math.floor((now - countInStart) / beatSec) + 1));
        setCountInBeat(cb);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }
      if (now <= barEnd) {
        if (phaseRef.current !== 'playing') {
          phaseRef.current = 'playing';
          setPhase('playing');
        }
        const elapsed = now - barStart;
        setPlayhead(Math.min(1, Math.max(0, elapsed / barDuration)));
        setActiveBeat(elapsed / beatSec);
        rafRef.current = window.requestAnimationFrame(loop);
        return;
      }

      stopAll();
      setPlayhead(undefined);
      setActiveBeat(null);
      setLeftSummary(
        summarizeRhythmRound(leftGradesRef.current, drill.leftBeats.length, leftExtraRef.current),
      );
      setRightSummary(
        summarizeRhythmRound(rightGradesRef.current, drill.rightBeats.length, rightExtraRef.current),
      );
      phaseRef.current = 'summary';
      setPhase('summary');
    };

    rafRef.current = window.requestAnimationFrame(loop);
  }, [bpm, drill, stopAll]);

  const handleStop = () => {
    stopAll();
    setPhase('idle');
    setPlayhead(undefined);
    setActiveBeat(null);
  };

  const handleHandTap = useCallback((hand: 'left' | 'right') => {
    audioEngine.unlock();
    // Distinct warm bass vs bright treble feedback notes
    audioEngine.playNote(hand === 'left' ? 48 : 72, { durationSec: 0.16, velocity: 0.68 });

    if (phaseRef.current !== 'playing' && phaseRef.current !== 'countin') {
      triggerHaptic('tap');
      return;
    }

    const tapTime = audioEngine.getCurrentTime();
    const expected = hand === 'left' ? leftExpectedRef.current : rightExpectedRef.current;
    const matched = hand === 'left' ? leftMatchedRef.current : rightMatchedRef.current;
    const gradesMap = hand === 'left' ? leftGradesRef.current : rightGradesRef.current;

    const res = evaluateRhythmTap(tapTime, expected, matched, audioOffsetRef.current);

    if (res.matchedIndex !== null) {
      matched.add(res.matchedIndex);
      gradesMap.set(res.matchedIndex, res.grade);
      if (hand === 'left') setLeftGrades(new Map(gradesMap));
      else setRightGrades(new Map(gradesMap));
      triggerHaptic(res.grade === 'perfect' ? 'success' : 'tap');
    } else if (phaseRef.current === 'playing') {
      if (hand === 'left') leftExtraRef.current += 1;
      else rightExtraRef.current += 1;
      triggerHaptic('error');
    } else {
      triggerHaptic('tap');
    }

    if (hand === 'left') setLeftEval(res);
    else setRightEval(res);
  }, []);

  // F (left hand) & J (right hand) keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyF') {
        e.preventDefault();
        setLeftPressed(true);
        handleHandTap('left');
      } else if (e.code === 'KeyJ') {
        e.preventDefault();
        setRightPressed(true);
        handleHandTap('right');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyF') setLeftPressed(false);
      else if (e.code === 'KeyJ') setRightPressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleHandTap]);

  const rightStaffNotes = useMemo(
    () => tokensToStaffNotes(drill.rightTokens, rightGrades, activeBeat, phase === 'summary'),
    [drill.rightTokens, rightGrades, activeBeat, phase],
  );
  const leftStaffNotes = useMemo(
    () => tokensToStaffNotes(drill.leftTokens, leftGrades, activeBeat, phase === 'summary'),
    [drill.leftTokens, leftGrades, activeBeat, phase],
  );

  const isRunning = phase === 'countin' || phase === 'playing';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* 6 Progressive Templates Selector */}
      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div class="row-between">
          <div>
            <h2 class="section-title">双手节奏分家</h2>
            <p class="section-sub">6 关渐进式左右手独立协调训练</p>
          </div>
          <span class="stage-badge">Lv.{drill.level} / 6</span>
        </div>

        <div class="chip-row">
          {TWO_HAND_DRILLS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              class={`chip ${drillIdx === idx ? 'active' : ''}`}
              onClick={() => selectDrill(idx)}
            >
              Lv.{item.level} {item.nameZh.split('（')[0]}
            </button>
          ))}
        </div>

        <div
          style={{
            background: 'var(--bg-subtle)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 10px',
            fontSize: '12px',
            color: 'var(--ink-secondary)',
            lineHeight: 1.4,
          }}
        >
          <strong style={{ color: 'var(--ink-primary)' }}>{drill.nameZh}：</strong>
          {drill.tipZh}
        </div>

        {/* Dual Rhythm Staves: Right Hand (top) + Left Hand (bottom) */}
        <div
          style={{
            background: '#fffdf9',
            border: '1px solid var(--border-soft)',
            borderRadius: 'var(--radius-md)',
            padding: '8px 6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <div class="row-between" style={{ padding: '0 6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent)' }}>右手 RH（J 键）</span>
            {rightEval && (
              <span style={{ fontSize: '11px', fontWeight: 700, color: gradeBadgeStyle(rightEval.grade).color }}>
                {formatTapFeedback(rightEval)}
              </span>
            )}
          </div>
          <StaffView
            mode="rhythm"
            notes={rightStaffNotes}
            timeSignature={drill.meter}
            playheadProgress={playhead}
            ariaLabel={`右手节奏谱：${drill.nameZh}`}
          />

          <div style={{ borderTop: '1px dashed var(--border-soft)', margin: '2px 6px' }} />

          <div class="row-between" style={{ padding: '0 6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amber)' }}>左手 LH（F 键）</span>
            {leftEval && (
              <span style={{ fontSize: '11px', fontWeight: 700, color: gradeBadgeStyle(leftEval.grade).color }}>
                {formatTapFeedback(leftEval)}
              </span>
            )}
          </div>
          <StaffView
            mode="rhythm"
            notes={leftStaffNotes}
            timeSignature={drill.meter}
            playheadProgress={playhead}
            ariaLabel={`左手节奏谱：${drill.nameZh}`}
          />
        </div>

        {/* BPM + Start */}
        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="chip-row">
            {[50, 60, 75, 90].map((v) => (
              <button
                key={v}
                type="button"
                class={`chip ${bpm === v ? 'active' : ''}`}
                disabled={isRunning}
                onClick={() => setBpm(v)}
              >
                {v} BPM
              </button>
            ))}
          </div>
          <button
            type="button"
            class="primary-btn"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              if (isRunning) handleStop();
              else startRound();
            }}
            style={{
              background: isRunning ? 'var(--danger)' : 'var(--ink-primary)',
              padding: '9px 14px',
            }}
          >
            {isRunning
              ? phase === 'countin'
                ? `预备拍 ${countInBeat}/${drill.totalBeats}（点此停止）`
                : '停止'
              : '开始（含预备拍）'}
          </button>
        </div>
      </div>

      {/* Dual Independent Multi-Touch Pads */}
      <div class="grid-2">
        <button
          type="button"
          data-testid="twohand-left-pad"
          class={`tap-pad ${leftPressed ? 'pressed' : ''}`}
          style={{
            minHeight: '132px',
            borderColor: leftPressed ? 'var(--amber)' : 'var(--ink-primary)',
            background: leftPressed ? 'var(--amber-soft)' : 'var(--bg-card)',
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            leftPointersRef.current.add(e.pointerId);
            setLeftPressed(true);
            handleHandTap('left');
          }}
          onPointerUp={(e) => {
            leftPointersRef.current.delete(e.pointerId);
            if (leftPointersRef.current.size === 0) setLeftPressed(false);
          }}
          onPointerCancel={(e) => {
            leftPointersRef.current.delete(e.pointerId);
            if (leftPointersRef.current.size === 0) setLeftPressed(false);
          }}
          onPointerLeave={(e) => {
            leftPointersRef.current.delete(e.pointerId);
            if (leftPointersRef.current.size === 0) setLeftPressed(false);
          }}
        >
          <span>左手 LH</span>
          <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-secondary)' }}>
            敲击 / F 键
          </span>
        </button>

        <button
          type="button"
          data-testid="twohand-right-pad"
          class={`tap-pad ${rightPressed ? 'pressed' : ''}`}
          style={{
            minHeight: '132px',
            borderColor: rightPressed ? 'var(--accent)' : 'var(--ink-primary)',
            background: rightPressed ? 'var(--accent-soft)' : 'var(--bg-card)',
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            rightPointersRef.current.add(e.pointerId);
            setRightPressed(true);
            handleHandTap('right');
          }}
          onPointerUp={(e) => {
            rightPointersRef.current.delete(e.pointerId);
            if (rightPointersRef.current.size === 0) setRightPressed(false);
          }}
          onPointerCancel={(e) => {
            rightPointersRef.current.delete(e.pointerId);
            if (rightPointersRef.current.size === 0) setRightPressed(false);
          }}
          onPointerLeave={(e) => {
            rightPointersRef.current.delete(e.pointerId);
            if (rightPointersRef.current.size === 0) setRightPressed(false);
          }}
        >
          <span>右手 RH</span>
          <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-secondary)' }}>
            敲击 / J 键
          </span>
        </button>
      </div>

      {/* Separate Left & Right Hand Accuracy Summary */}
      {phase === 'summary' && leftSummary && rightSummary && (
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 class="section-title">双手分家成绩单</h3>
          <div class="grid-2">
            <div class="stat-tile" style={{ textAlign: 'left', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--amber)' }}>左手 LH 准确率</div>
              <div class="stat-val" style={{ marginTop: '4px' }}>
                {leftSummary.accuracyPercent}%
              </div>
              <div class="stat-lbl">
                准 {leftSummary.perfectCount}/{leftSummary.totalExpected} · 漏 {leftSummary.missCount}
              </div>
            </div>
            <div class="stat-tile" style={{ textAlign: 'left', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent)' }}>右手 RH 准确率</div>
              <div class="stat-val" style={{ marginTop: '4px' }}>
                {rightSummary.accuracyPercent}%
              </div>
              <div class="stat-lbl">
                准 {rightSummary.perfectCount}/{rightSummary.totalExpected} · 漏 {rightSummary.missCount}
              </div>
            </div>
          </div>
          <div class="grid-2">
            <button type="button" class="secondary-btn" onClick={startRound}>
              再练本关
            </button>
            <button
              type="button"
              class="primary-btn"
              onClick={() => selectDrill((drillIdx + 1) % TWO_HAND_DRILLS.length)}
            >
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
export function RhythmPage(props: RhythmPageProps) {
  const [subTab, setSubTab] = useState<RhythmSubTab>('metronome');

  const tabs: Array<{ id: RhythmSubTab; label: string; testId: string }> = [
    { id: 'metronome', label: '节拍器', testId: 'rhythm-sub-metronome' },
    { id: 'sight', label: '节奏视奏', testId: 'rhythm-sub-sight' },
    { id: 'echo', label: '模仿敲击', testId: 'rhythm-sub-echo' },
    { id: 'twohand', label: '双手分家', testId: 'rhythm-sub-twohand' },
  ];

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        class="segmented"
        role="tablist"
        aria-label="节奏工具切换"
        style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}
      >
        {tabs.map((tab) => (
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

      {subTab === 'metronome' && <MetronomePanel prefs={props.prefs} />}
      {subTab === 'sight' && (
        <SightRhythmPanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />
      )}
      {subTab === 'echo' && (
        <EchoRhythmPanel prefs={props.prefs} onUpdatePrefs={props.onUpdatePrefs} />
      )}
      {subTab === 'twohand' && <TwoHandPanel prefs={props.prefs} />}
    </section>
  );
}
