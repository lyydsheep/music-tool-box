import { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { audioEngine } from '../adapters/audio';
import { triggerHaptic } from '../adapters/haptics';
import {
  UserPreferences,
  loadPreferences,
  savePreferences,
} from '../adapters/preferences';
import { SightReadingPage } from './pages/SightReadingPage';

type TabId = 'sight' | 'rhythm' | 'ear' | 'theory';

interface TabPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  shutterTick: number;
}

interface TheoryModalProps {
  cardId: string | null;
  prefs: UserPreferences;
  onClose: () => void;
}

const CARTRIDGES: ReadonlyArray<{ id: TabId; label: string; testId: string }> = [
  { id: 'sight', label: '识谱', testId: 'tab-sight' },
  { id: 'rhythm', label: '节奏', testId: 'tab-rhythm' },
  { id: 'ear', label: '练耳', testId: 'tab-ear' },
  { id: 'theory', label: '乐理', testId: 'tab-theory' },
];

export function App() {
  const [tab, setTab] = useState<TabId>('sight');
  const [shutterTick, setShutterTick] = useState(0);
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [activeTheoryCardId, setActiveTheoryCardId] = useState<string | null>(null);
  const [RhythmComp, setRhythmComp] = useState<ComponentType<TabPageProps> | null>(null);
  const [EarComp, setEarComp] = useState<ComponentType<TabPageProps> | null>(null);
  const [TheoryComp, setTheoryComp] = useState<ComponentType<TabPageProps> | null>(null);
  const [ModalComp, setModalComp] = useState<ComponentType<TheoryModalProps> | null>(null);

  useEffect(() => {
    audioEngine.setMuted(prefs.muted);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    const onFirstPointer = () => {
      audioEngine.unlock();
      window.removeEventListener('pointerdown', onFirstPointer);
    };
    window.addEventListener('pointerdown', onFirstPointer, { passive: true });
    return () => window.removeEventListener('pointerdown', onFirstPointer);
  }, []);

  useEffect(() => {
    if (tab === 'rhythm' && !RhythmComp) {
      void import('./pages/RhythmPage').then((m) => setRhythmComp(() => m.RhythmPage));
    } else if (tab === 'ear' && !EarComp) {
      void import('./pages/EarTrainingPage').then((m) => setEarComp(() => m.EarTrainingPage));
    } else if (tab === 'theory' && !TheoryComp) {
      void import('./pages/TheoryToolboxPage').then((m) => setTheoryComp(() => m.TheoryToolboxPage));
    }
  }, [tab, RhythmComp, EarComp, TheoryComp]);

  useEffect(() => {
    if (activeTheoryCardId && !ModalComp) {
      void import('./components/TheoryCardModal').then((m) => setModalComp(() => m.TheoryCardModal));
    }
  }, [activeTheoryCardId, ModalComp]);

  const updatePrefs = (patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectCartridge = (next: TabId) => {
    audioEngine.unlock();
    if (next === tab) return;
    audioEngine.playMechanicalClick('cartridge');
    triggerHaptic('tap');
    setTab(next);
    setShutterTick((n) => n + 1);
  };

  return (
    <div class="handheld-stage">
      <div class="pk-chassis">
        <div class="pk-cart-seam" aria-hidden="true" />
        <span class="pk-screw tl" aria-hidden="true" />
        <span class="pk-screw tr" aria-hidden="true" />
        <span class="pk-screw bl" aria-hidden="true" />
        <span class="pk-screw br" aria-hidden="true" />

        <header class="pk-header">
          <div class="pk-brand">
            <span class={`pk-power-led ${prefs.muted ? 'muted' : ''}`} aria-hidden="true" />
            <span>PK-1 POCKET</span>
            <span style={{ opacity: 0.55, fontWeight: 600 }}>1-BIT LCD</span>
          </div>
          <div class="pk-speaker" aria-hidden="true">
            {Array.from({ length: 21 }).map((_, i) => (
              <span key={i} />
            ))}
          </div>
        </header>

        <nav class="pk-cartridge-rail" aria-label="卡带模式切换">
          {CARTRIDGES.map((c) => (
            <button
              key={c.id}
              type="button"
              class={`pk-cart-key ${tab === c.id ? 'active' : ''}`}
              data-testid={c.testId}
              onClick={() => handleSelectCartridge(c.id)}
            >
              {c.label}
            </button>
          ))}
        </nav>

        {tab === 'sight' && (
          <SightReadingPage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
            shutterTick={shutterTick}
          />
        )}
        {tab === 'rhythm' &&
          (RhythmComp ? (
            <RhythmComp prefs={prefs} onUpdatePrefs={updatePrefs} shutterTick={shutterTick} />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING RHYTHM CARTRIDGE...</div>
            </div>
          ))}
        {tab === 'ear' &&
          (EarComp ? (
            <EarComp prefs={prefs} onUpdatePrefs={updatePrefs} shutterTick={shutterTick} />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING EAR CARTRIDGE...</div>
            </div>
          ))}
        {tab === 'theory' &&
          (TheoryComp ? (
            <TheoryComp
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
              shutterTick={shutterTick}
            />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING THEORY CARTRIDGE...</div>
            </div>
          ))}

        {ModalComp && (
          <ModalComp
            cardId={activeTheoryCardId}
            prefs={prefs}
            onClose={() => setActiveTheoryCardId(null)}
          />
        )}
      </div>
    </div>
  );
}
