import { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { audioEngine } from '../adapters/audio';
import {
  UserPreferences,
  loadPreferences,
  savePreferences,
} from '../adapters/preferences';
import { DisplayMode, HintLevel } from '../core/music/pitch';
import { SightReadingPage } from './pages/SightReadingPage';

type TabId = 'sight' | 'rhythm' | 'ear' | 'theory';

interface TabPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
}

interface TheoryModalProps {
  cardId: string | null;
  prefs: UserPreferences;
  onClose: () => void;
}

const DISPLAY_CYCLE: readonly DisplayMode[] = ['both', 'letter', 'solfege'];
const DISPLAY_LABEL: Record<DisplayMode, string> = {
  both: 'C/Do',
  letter: '音名 C',
  solfege: '唱名 Do',
};

const HINT_CYCLE: readonly HintLevel[] = ['beginner', 'guided', 'bare'];
const HINT_LABEL: Record<HintLevel, string> = {
  beginner: '全提示',
  guided: '半脱拐',
  bare: '纯真琴',
};

function NavIcon({ tab }: { tab: TabId }) {
  switch (tab) {
    case 'sight':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      );
    case 'rhythm':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 20h14L15 4H9L5 20Z" />
          <path d="M12 16l4-8" />
        </svg>
      );
    case 'ear':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 12h3l2-6 4 12 3-8 2 2h4" />
        </svg>
      );
    case 'theory':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
      );
  }
}

export function App() {
  const [tab, setTab] = useState<TabId>('sight');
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

  const cycleDisplayMode = () => {
    const next = DISPLAY_CYCLE[(DISPLAY_CYCLE.indexOf(prefs.displayMode) + 1) % DISPLAY_CYCLE.length]!;
    updatePrefs({ displayMode: next });
  };

  const cycleHintLevel = () => {
    const next = HINT_CYCLE[(HINT_CYCLE.indexOf(prefs.hintLevel) + 1) % HINT_CYCLE.length]!;
    updatePrefs({ hintLevel: next });
  };

  return (
    <div class="app-shell">
      <header class="top-bar">
        <div class="brand-title">乐谱练习卡</div>
        <div class="top-controls">
          <button
            type="button"
            class={`pill-btn ${prefs.muted ? 'warn' : ''}`}
            data-testid="toggle-mute"
            onClick={() => {
              audioEngine.unlock();
              updatePrefs({ muted: !prefs.muted });
            }}
          >
            {prefs.muted ? '静音中' : '声音开'}
          </button>
          <span class="top-divider" aria-hidden="true" />
          <button
            type="button"
            class="pill-btn"
            data-testid="toggle-display-mode"
            onClick={cycleDisplayMode}
          >
            {DISPLAY_LABEL[prefs.displayMode]}
          </button>
          <span class="top-divider" aria-hidden="true" />
          <button
            type="button"
            class={`pill-btn ${prefs.hintLevel === 'bare' ? 'active' : ''}`}
            data-testid="toggle-hint-level"
            onClick={cycleHintLevel}
          >
            {HINT_LABEL[prefs.hintLevel]}
          </button>
        </div>
      </header>

      <main class="main-content">
        {tab === 'sight' && (
          <SightReadingPage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
          />
        )}
        {tab === 'rhythm' && (RhythmComp ? <RhythmComp prefs={prefs} onUpdatePrefs={updatePrefs} /> : <div class="paper-card">加载节奏模块中...</div>)}
        {tab === 'ear' && (EarComp ? <EarComp prefs={prefs} onUpdatePrefs={updatePrefs} /> : <div class="paper-card">加载听觉模块中...</div>)}
        {tab === 'theory' &&
          (TheoryComp ? (
            <TheoryComp
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              onOpenTheoryCard={(cardId) => setActiveTheoryCardId(cardId)}
            />
          ) : (
            <div class="paper-card">加载乐理工具箱中...</div>
          ))}
      </main>

      <nav class="bottom-nav" aria-label="主导航">
        <button
          type="button"
          class={`nav-tab ${tab === 'sight' ? 'active' : ''}`}
          data-testid="tab-sight"
          onClick={() => setTab('sight')}
        >
          <NavIcon tab="sight" />
          <span>看谱</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'rhythm' ? 'active' : ''}`}
          data-testid="tab-rhythm"
          onClick={() => setTab('rhythm')}
        >
          <NavIcon tab="rhythm" />
          <span>节奏</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'ear' ? 'active' : ''}`}
          data-testid="tab-ear"
          onClick={() => setTab('ear')}
        >
          <NavIcon tab="ear" />
          <span>听觉</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'theory' ? 'active' : ''}`}
          data-testid="tab-theory"
          onClick={() => setTab('theory')}
        >
          <NavIcon tab="theory" />
          <span>乐理</span>
        </button>
      </nav>

      {ModalComp && (
        <ModalComp
          cardId={activeTheoryCardId}
          prefs={prefs}
          onClose={() => setActiveTheoryCardId(null)}
        />
      )}
    </div>
  );
}
