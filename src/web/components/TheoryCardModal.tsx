import { useEffect, useRef, useState } from 'preact/hooks';
import { THEORY_CARDS, TheoryDemoAction, getTheoryCardById } from '../../core/catalog/theoryCards';
import { KeyRect } from '../../core/engraving/keyboardLayout';
import { explainWhiteKeyLandmark } from '../../core/music/pitch';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { PianoKeyboard } from './PianoKeyboard';
import { StaffView } from './StaffView';

export interface TheoryCardModalProps {
  cardId: string | null;
  prefs: UserPreferences;
  onClose: () => void;
}

export function TheoryCardModal(props: TheoryCardModalProps) {
  const card = props.cardId ? getTheoryCardById(props.cardId) : undefined;
  const [highlightMidis, setHighlightMidis] = useState<number[]>([]);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [liveHint, setLiveHint] = useState<string>('');
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    clearTimers();
    if (card) {
      setHighlightMidis(card.initialHighlightMidis ? [...card.initialHighlightMidis] : []);
      setActiveActionId(null);
      setLiveHint('');
    }
    return () => clearTimers();
  }, [props.cardId]);

  useEffect(() => {
    if (!card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearTimers();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, props.onClose]);

  if (!card) return null;

  const cardIndex = THEORY_CARDS.findIndex((c) => c.id === card.id);
  const lessonNumber = `${String(Math.max(0, cardIndex) + 1).padStart(2, '0')} / ${String(THEORY_CARDS.length).padStart(2, '0')}`;

  const runDemoAction = (action: TheoryDemoAction) => {
    clearTimers();
    audioEngine.unlock();
    triggerHaptic('tap');
    setActiveActionId(action.id);
    setLiveHint(action.hint);
    if (action.highlightMidis) {
      setHighlightMidis([...action.highlightMidis]);
    }

    let maxEndMs = 500;
    for (const step of action.steps) {
      const delayMs = Math.max(0, Math.round(step.offsetSec * 1000));
      const endMs = delayMs + Math.round(step.durationSec * 1000) + 120;
      if (endMs > maxEndMs) maxEndMs = endMs;

      const id = window.setTimeout(() => {
        if (step.clickAccent) {
          audioEngine.playClick(step.clickAccent);
        }
        if (step.midis.length > 0) {
          if (step.midis.length === 1) {
            audioEngine.playNote(step.midis[0]!, {
              durationSec: step.durationSec,
              velocity: step.velocity ?? 0.76,
            });
          } else {
            audioEngine.playChord(step.midis, {
              durationSec: step.durationSec,
              velocity: step.velocity ?? 0.76,
            });
          }
          setHighlightMidis([...step.midis]);
        }
      }, delayMs);
      timersRef.current.push(id);
    }

    const finishId = window.setTimeout(() => {
      setActiveActionId(null);
      if (action.highlightMidis) {
        setHighlightMidis([...action.highlightMidis]);
      }
    }, maxEndMs);
    timersRef.current.push(finishId);
  };

  const handleKeyPress = (midi: number, key: KeyRect) => {
    clearTimers();
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.78 });
    setHighlightMidis([midi]);
    setActiveActionId(null);
    if (key.isBlack) {
      const rel = key.pitch.accidental < 0 ? '比右侧白键低半音' : '比左侧白键高半音';
      setLiveHint(`黑键 ${key.pitch.name}（${key.pitch.solfegeLabel}），${rel}。`);
    } else {
      setLiveHint(`${key.pitch.name}（${key.pitch.solfegeLabel}）：${explainWhiteKeyLandmark(key.pitch)}`);
    }
  };

  const handleClose = () => {
    clearTimers();
    props.onClose();
  };

  return (
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={card.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div class="modal-sheet">
        <div
          class="row-between"
          style={{
            alignItems: 'flex-start',
            paddingBottom: '12px',
            borderBottom: '1px solid var(--rule)',
          }}
        >
          <div>
            <div
              class="mono tnum"
              style={{ fontSize: '11px', letterSpacing: '0.1em', color: 'var(--ink-3)' }}
            >
              {lessonNumber}
            </div>
            <h3
              class="serif"
              style={{
                margin: '4px 0 0',
                fontSize: '20px',
                fontWeight: 700,
                lineHeight: 1.25,
                color: 'var(--ink)',
              }}
            >
              {card.title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={handleClose}
            style={{
              width: '36px',
              height: '36px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              lineHeight: 1,
              color: 'var(--ink-2)',
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.65, color: 'var(--ink)' }}>
          {card.summary}
        </p>

        <ul
          style={{
            margin: 0,
            paddingLeft: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            fontSize: '12.5px',
            lineHeight: 1.55,
            color: 'var(--ink-2)',
          }}
        >
          {card.keyPoints.map((pt, idx) => (
            <li key={idx}>{pt}</li>
          ))}
        </ul>

        {card.staffPreview && (
          <div class="sheet-stage" style={{ padding: '12px 18px' }}>
            <StaffView
              mode={card.staffPreview.mode}
              timeSignature={card.staffPreview.timeSignature}
              showAnchorGuides={card.staffPreview.showAnchorGuides}
              notes={card.staffPreview.notes.map((n) => ({
                ...n,
                highlight:
                  n.pitches.some((p) => highlightMidis.includes(p.midi)) && !n.isRest
                    ? 'active'
                    : 'default',
              }))}
              ariaLabel={`${card.title}五线谱示例`}
            />
          </div>
        )}

        {card.solfegeRows && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              borderTop: '1px solid var(--rule)',
              borderBottom: '1px solid var(--rule)',
            }}
          >
            {card.solfegeRows.map((row, idx) => {
              const active = highlightMidis.includes(row.midi);
              return (
                <button
                  key={row.letter}
                  type="button"
                  onClick={() => {
                    clearTimers();
                    audioEngine.unlock();
                    triggerHaptic('tap');
                    audioEngine.playNote(row.midi, { durationSec: 0.75, velocity: 0.78 });
                    setHighlightMidis([row.midi]);
                    setLiveHint(`${row.letter} = ${row.solfege}（简谱 ${row.jianpu}），位于${row.tip}。`);
                  }}
                  style={{
                    borderLeft: idx > 0 ? '1px solid var(--rule)' : 'none',
                    borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
                    background: active ? 'var(--accent-tint)' : 'var(--bg-surface)',
                    padding: '8px 2px 6px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '2px',
                  }}
                >
                  <span
                    class="serif"
                    style={{
                      fontSize: '15px',
                      fontWeight: 700,
                      color: active ? 'var(--accent)' : 'var(--ink)',
                    }}
                  >
                    {row.letter}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: active ? 'var(--accent)' : 'var(--ink-2)',
                    }}
                  >
                    {row.solfege}
                  </span>
                  <span class="mono tnum" style={{ fontSize: '10px', color: 'var(--ink-3)' }}>
                    {row.jianpu}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {card.keyboardStartMidi !== undefined && (() => {
          const whiteKeyCount = card.keyboardWhiteCount ?? 8;
          const keyboardMode = whiteKeyCount > 10 ? 'dual-row' : 'single-octave';
          const preferFlat =
            card.id === 'accidentals' ||
            Boolean(card.staffPreview?.notes.some((n) => n.pitches.some((p) => p.accidental < 0)));
          return (
            <PianoKeyboard
              mode={keyboardMode}
              startMidi={card.keyboardStartMidi}
              whiteKeyCount={whiteKeyCount}
              preferFlat={preferFlat}
              displayMode={props.prefs.displayMode}
              hintLevel="beginner"
              showBlackGroupGuides={card.showBlackGroupGuides}
              highlightMidis={highlightMidis}
              onPress={handleKeyPress}
            />
          );
        })()}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            paddingTop: '12px',
            borderTop: '1px solid var(--rule)',
          }}
        >
          <div class="section-title">声音示范</div>
          <div class="chip-row">
            {card.demoActions.map((action) => (
              <button
                key={action.id}
                type="button"
                class={`chip${activeActionId === action.id ? ' active' : ''}`}
                onClick={() => runDemoAction(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>

        {liveHint && <div class="feedback-box info">{liveHint}</div>}

        <div style={{ paddingTop: '4px' }}>
          <button
            type="button"
            class="primary-btn"
            data-testid="theory-modal-close"
            style={{ width: '100%' }}
            onClick={handleClose}
          >
            返回练习
          </button>
        </div>
      </div>
    </div>
  );
}
