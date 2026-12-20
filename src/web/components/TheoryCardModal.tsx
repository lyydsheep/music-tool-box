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
    audioEngine.playMechanicalClick('switch');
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
    audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.78, mechanicalClick: true });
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
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    props.onClose();
  };

  const whiteKeyCount = card.keyboardWhiteCount ?? 8;
  const keyboardMode = whiteKeyCount > 10 ? 'dual-row' : 'single-octave';
  const preferFlat =
    card.id === 'accidentals' ||
    Boolean(card.staffPreview?.notes.some((n) => n.pitches.some((p) => p.accidental < 0)));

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
        {/* Dark Bezel Top Bar */}
        <div class="pk-bezel-bar">
          <span>THEORY CARTRIDGE · {lessonNumber}</span>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={handleClose}
            style={{
              color: 'var(--bezel-ink)',
              fontFamily: 'var(--font-mono)',
              fontSize: '16px',
              fontWeight: 800,
              lineHeight: 1,
              minWidth: '36px',
              minHeight: '36px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '-6px -6px -6px 0',
            }}
          >
            ×
          </button>
        </div>

        {/* 1-Bit Reflective LCD Sheet */}
        <div class="modal-lcd-inner">
          <div class="lcd-statusbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
              <span class="lcd-inv-tag">{card.badge}</span>
              <h3
                style={{
                  margin: 0,
                  fontSize: '14px',
                  fontWeight: 800,
                  lineHeight: 1.25,
                  color: 'var(--lcd-ink)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {card.title}
              </h3>
            </div>
            <span class="mono tnum" style={{ fontSize: '10px', flexShrink: 0 }}>
              {lessonNumber}
            </span>
          </div>

          <p
            style={{
              margin: 0,
              fontSize: '12px',
              lineHeight: 1.55,
              fontWeight: 600,
              color: 'var(--lcd-ink)',
            }}
          >
            {card.summary}
          </p>

          <ul
            class="lcd-dither-box"
            style={{
              margin: 0,
              padding: '7px 8px 7px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              fontSize: '11.5px',
              lineHeight: 1.45,
              fontWeight: 600,
              color: 'var(--lcd-ink)',
            }}
          >
            {card.keyPoints.map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>

          {card.staffPreview && (
            <div
              style={{
                border: '1.5px solid var(--lcd-ink)',
                borderRadius: '3px',
                padding: '4px 6px',
                background: 'var(--lcd-bg)',
              }}
            >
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
                gap: '3px',
              }}
            >
              {card.solfegeRows.map((row) => {
                const active = highlightMidis.includes(row.midi);
                return (
                  <button
                    key={row.letter}
                    type="button"
                    class={`lcd-btn${active ? ' active' : ''}`}
                    onClick={() => {
                      clearTimers();
                      audioEngine.unlock();
                      triggerHaptic('tap');
                      audioEngine.playNote(row.midi, {
                        durationSec: 0.75,
                        velocity: 0.78,
                        mechanicalClick: true,
                      });
                      setHighlightMidis([row.midi]);
                      setLiveHint(`${row.letter} = ${row.solfege}（简谱 ${row.jianpu}），位于${row.tip}。`);
                    }}
                    style={{
                      flexDirection: 'column',
                      minHeight: '46px',
                      padding: '4px 2px',
                      gap: '1px',
                      lineHeight: 1.15,
                    }}
                  >
                    <span class="mono" style={{ fontSize: '13px', fontWeight: 800 }}>
                      {row.letter}
                    </span>
                    <span style={{ fontSize: '10px', fontWeight: 700 }}>{row.solfege}</span>
                    <span class="mono tnum" style={{ fontSize: '9.5px', opacity: 0.78 }}>
                      {row.jianpu}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div class="row-between">
              <span class="mono" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                AUDIO DEMO · 声音示范
              </span>
              <span class="mono" style={{ fontSize: '10px', color: 'var(--lcd-mid)' }}>
                TAP TO PLAY
              </span>
            </div>
            <div class="row-wrap" style={{ gap: '5px' }}>
              {card.demoActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  class={`lcd-btn${activeActionId === action.id ? ' active' : ''}`}
                  style={{ minHeight: '36px', padding: '4px 10px', fontSize: '11px' }}
                  onClick={() => runDemoAction(action)}
                >
                  {activeActionId === action.id ? '▶ ' : ''}
                  {action.label}
                </button>
              ))}
            </div>
          </div>

          {liveHint && (
            <div
              class="lcd-footer"
              style={{ marginTop: 0, fontSize: '11px', lineHeight: 1.4, fontWeight: 700 }}
            >
              <span>▸ {liveHint}</span>
            </div>
          )}
        </div>

        {/* Optional Recessed Interactive Mechanical Keybed */}
        {card.keyboardStartMidi !== undefined && (
          <div
            class="modal-keybed-wrap"
            style={{
              background: 'linear-gradient(180deg, #212429 0%, #15171b 100%)',
              borderRadius: '8px',
              padding: '6px 6px 8px',
              border: '1px solid #0e1013',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              flexShrink: 0,
            }}
          >
            <div class="pk-deck-bar">
              <span>INTERACTIVE KEYBED</span>
              <span>{keyboardMode === 'dual-row' ? 'DUAL C3-C5' : 'LIVE KEYS'}</span>
            </div>
            <PianoKeyboard
              mode={keyboardMode}
              startMidi={card.keyboardStartMidi}
              whiteKeyCount={whiteKeyCount}
              preferFlat={preferFlat}
              displayMode={props.prefs.displayMode}
              hintLevel="beginner"
              showBlackGroupGuides={card.showBlackGroupGuides}
              dotMidis={highlightMidis}
              highlightMidis={highlightMidis}
              onPress={handleKeyPress}
            />
          </div>
        )}

        {/* Tactile Braun Burnt-Orange Return Button (Sticky Footer) */}
        <div class="modal-sticky-footer">
          <button
            type="button"
            class="pk-orange-btn"
            data-testid="theory-modal-close"
            style={{ width: '100%' }}
            onClick={handleClose}
          >
            <span class="pk-orange-dot" aria-hidden="true" />
            <span>返回掌机</span>
          </button>
        </div>
      </div>
    </div>
  );
}
