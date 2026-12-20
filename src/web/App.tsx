import { ComponentType } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { audioEngine } from '../adapters/audio';
import { triggerHaptic } from '../adapters/haptics';
import {
  UserPreferences,
  loadPreferences,
  savePreferences,
} from '../adapters/preferences';
import { TheoryCardId } from '../core/catalog/theoryCards';
import { IconBook, IconVolumeOff, IconVolumeOn } from './components/Icons';
import { TheoryToolboxPage } from './pages/TheoryToolboxPage';

export type TabId = 'sight' | 'rhythm' | 'ear' | 'theory';

export interface NavigationTarget {
  tab: TabId;
  targetId?: string;
  nonce: number;
}

export interface TabPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  onNavigate?: (target: { tab: TabId; targetId?: string }) => void;
  onActiveGuideChange?: (cardId: TheoryCardId) => void;
  initialStageId?: string;
  initialSubTab?: string;
  navNonce?: number;
  shutterTick: number;
}

interface TheoryModalProps {
  cardId: string | null;
  prefs: UserPreferences;
  onClose: () => void;
}

const CARTRIDGES: ReadonlyArray<{ id: TabId; label: string; testId: string }> = [
  { id: 'theory', label: '乐理', testId: 'tab-theory' },
  { id: 'sight', label: '识谱', testId: 'tab-sight' },
  { id: 'rhythm', label: '节奏', testId: 'tab-rhythm' },
  { id: 'ear', label: '练耳', testId: 'tab-ear' },
];

const DEFAULT_GUIDE_BY_TAB: Record<TabId, TheoryCardId> = {
  theory: 'keyboard-groups',
  sight: 'clefs-anchors',
  rhythm: 'rhythm-values',
  ear: 'steps-intervals',
};

export function App() {
  const [tab, setTab] = useState<TabId>('theory');
  const [shutterTick, setShutterTick] = useState(0);
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [activeTheoryCardId, setActiveTheoryCardId] = useState<string | null>(null);
  const [guideByTab, setGuideByTab] = useState<Record<TabId, TheoryCardId>>(DEFAULT_GUIDE_BY_TAB);
  const [navTarget, setNavTarget] = useState<NavigationTarget | null>(null);
  const navNonceRef = useRef(0);

  const [SightComp, setSightComp] = useState<ComponentType<TabPageProps> | null>(null);
  const [RhythmComp, setRhythmComp] = useState<ComponentType<TabPageProps> | null>(null);
  const [EarComp, setEarComp] = useState<ComponentType<TabPageProps> | null>(null);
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
    if (tab === 'sight' && !SightComp) {
      void import('./pages/SightReadingPage').then((m) => setSightComp(() => m.SightReadingPage));
    } else if (tab === 'rhythm' && !RhythmComp) {
      void import('./pages/RhythmPage').then((m) => setRhythmComp(() => m.RhythmPage));
    } else if (tab === 'ear' && !EarComp) {
      void import('./pages/EarTrainingPage').then((m) => setEarComp(() => m.EarTrainingPage));
    }
  }, [tab, SightComp, RhythmComp, EarComp]);

  useEffect(() => {
    if (activeTheoryCardId && !ModalComp) {
      void import('./components/TheoryCardModal').then((m) => setModalComp(() => m.TheoryCardModal));
    }
  }, [activeTheoryCardId, ModalComp]);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectCartridge = (next: TabId) => {
    audioEngine.unlock();
    if (next === tab) return;
    audioEngine.playMechanicalClick('cartridge');
    triggerHaptic('tap');
    setNavTarget(null);
    setTab(next);
    setShutterTick((n) => n + 1);
  };

  const handleNavigate = useCallback((target: { tab: TabId; targetId?: string }) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('cartridge');
    triggerHaptic('tap');
    navNonceRef.current += 1;
    setNavTarget({ tab: target.tab, targetId: target.targetId, nonce: navNonceRef.current });
    setTab(target.tab);
    setShutterTick((n) => n + 1);
  }, []);

  const handleTheoryGuideChange = useCallback((cardId: TheoryCardId) => {
    setGuideByTab((prev) => (prev.theory === cardId ? prev : { ...prev, theory: cardId }));
  }, []);
  const handleSightGuideChange = useCallback((cardId: TheoryCardId) => {
    setGuideByTab((prev) => (prev.sight === cardId ? prev : { ...prev, sight: cardId }));
  }, []);
  const handleRhythmGuideChange = useCallback((cardId: TheoryCardId) => {
    setGuideByTab((prev) => (prev.rhythm === cardId ? prev : { ...prev, rhythm: cardId }));
  }, []);
  const handleEarGuideChange = useCallback((cardId: TheoryCardId) => {
    setGuideByTab((prev) => (prev.ear === cardId ? prev : { ...prev, ear: cardId }));
  }, []);

  const handleOpenHeaderGuide = () => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setActiveTheoryCardId(guideByTab[tab]);
  };

  const handleToggleMute = () => {
    audioEngine.unlock();
    const nextMuted = !prefs.muted;
    updatePrefs({ muted: nextMuted });
    if (!nextMuted) {
      audioEngine.setMuted(false);
      audioEngine.playMechanicalClick('switch');
    }
    triggerHaptic('tap');
  };

  return (
    <div class="handheld-stage">
      <div class="pk-chassis">
        {/* Zone 1A: Utility Header */}
        <header class="pk-util-header">
          <div class="pk-brand">
            <span class={`pk-power-led ${prefs.muted ? 'muted' : ''}`} aria-hidden="true" />
            <span>PK-1 POCKET</span>
          </div>
          <div class="pk-util-actions">
            <button
              type="button"
              class="pk-util-btn"
              data-testid="header-guide-btn"
              aria-label="打开当前原理速查"
              onClick={handleOpenHeaderGuide}
            >
              <IconBook />
              <span>原理</span>
            </button>
            <button
              type="button"
              class={`pk-util-btn${prefs.muted ? ' muted' : ''}`}
              data-testid="toggle-mute"
              aria-label={prefs.muted ? '解除静音' : '开启静音'}
              onClick={handleToggleMute}
            >
              {prefs.muted ? <IconVolumeOff /> : <IconVolumeOn />}
              <span>{prefs.muted ? '已静音' : '声音'}</span>
            </button>
          </div>
        </header>

        {/* Zone 1B: 4 Cartridge Mode Keys (44px touch floor) */}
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

        {tab === 'theory' && (
          <TheoryToolboxPage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
            onNavigate={handleNavigate}
            onActiveGuideChange={handleTheoryGuideChange}
            initialSubTab={navTarget?.tab === 'theory' ? navTarget.targetId : undefined}
            navNonce={navTarget?.tab === 'theory' ? navTarget.nonce : undefined}
            shutterTick={shutterTick}
          />
        )}

        {tab === 'sight' &&
          (SightComp ? (
            <SightComp
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
              onNavigate={handleNavigate}
              onActiveGuideChange={handleSightGuideChange}
              initialStageId={navTarget?.tab === 'sight' ? navTarget.targetId : undefined}
              navNonce={navTarget?.tab === 'sight' ? navTarget.nonce : undefined}
              shutterTick={shutterTick}
            />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING SIGHT CARTRIDGE...</div>
            </div>
          ))}

        {tab === 'rhythm' &&
          (RhythmComp ? (
            <RhythmComp
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
              onNavigate={handleNavigate}
              onActiveGuideChange={handleRhythmGuideChange}
              initialSubTab={navTarget?.tab === 'rhythm' ? navTarget.targetId : undefined}
              navNonce={navTarget?.tab === 'rhythm' ? navTarget.nonce : undefined}
              shutterTick={shutterTick}
            />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING RHYTHM CARTRIDGE...</div>
            </div>
          ))}

        {tab === 'ear' &&
          (EarComp ? (
            <EarComp
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
              onNavigate={handleNavigate}
              onActiveGuideChange={handleEarGuideChange}
              initialSubTab={navTarget?.tab === 'ear' ? navTarget.targetId : undefined}
              navNonce={navTarget?.tab === 'ear' ? navTarget.nonce : undefined}
              shutterTick={shutterTick}
            />
          ) : (
            <div class="pk-screen-well">
              <div class="pk-lcd">LOADING EAR CARTRIDGE...</div>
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
