import { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { audioEngine } from '../adapters/audio';
import {
  UserPreferences,
  loadPreferences,
  savePreferences,
} from '../adapters/preferences';
import { exerciseRegistry } from '../core/engine/registry';
import { SIGHT_STAGES } from '../core/engine/generators/sightReading';
import { DisplayMode, HintLevel } from '../core/music/pitch';
import { SightReadingPage } from './pages/SightReadingPage';

type TabId = 'sight' | 'rhythm' | 'ear' | 'theory';

interface TabPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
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
  beginner: '提示: 新手',
  guided: '提示: 半脱拐',
  bare: '提示: 纯真琴',
};

let registryInitialized = false;
function ensureRegistry(): void {
  if (registryInitialized) return;
  registryInitialized = true;
  exerciseRegistry.registerAll(
    SIGHT_STAGES.map((s) => ({
      id: s.id,
      category: 'sight-reading' as const,
      badge: s.badge,
      title: s.title,
      subtitle: s.subtitle,
      theoryCardId: s.theoryCardId,
    })),
  );
  exerciseRegistry.registerAll([
    { id: 'rhythm-metronome', category: 'rhythm', badge: '节拍', title: '轻量节拍器', subtitle: '拍号与点按测速' },
    { id: 'rhythm-sight', category: 'rhythm', badge: '视奏', title: '节奏视奏敲击', subtitle: '看节奏谱按拍敲击' },
    { id: 'rhythm-echo', category: 'rhythm', badge: '模仿', title: '节奏模仿敲击', subtitle: '先听示范再复现' },
    { id: 'rhythm-twohand', category: 'rhythm', badge: '双手', title: '双手节奏分家', subtitle: '左右手独立协调' },
    { id: 'ear-direction', category: 'ear-training', badge: '音高', title: '音高方向判断', subtitle: '听两音辨高低' },
    { id: 'ear-quality', category: 'ear-training', badge: '色彩', title: '音程与和弦色彩', subtitle: '大小三和弦与基础音程' },
    { id: 'ear-melody', category: 'ear-training', badge: '模弹', title: '短旋律听音模弹', subtitle: '3 到 4 音键盘复现' },
  ]);
}

export function App() {
  ensureRegistry();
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
      void audioEngine.loadSparseSamples();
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
          <button
            type="button"
            class="pill-btn"
            data-testid="toggle-display-mode"
            onClick={cycleDisplayMode}
          >
            {DISPLAY_LABEL[prefs.displayMode]}
          </button>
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
        {tab === 'theory' && (TheoryComp ? <TheoryComp prefs={prefs} onUpdatePrefs={updatePrefs} /> : <div class="paper-card">加载乐理工具箱中...</div>)}
      </main>

      <nav class="bottom-nav" aria-label="主导航">
        <button
          type="button"
          class={`nav-tab ${tab === 'sight' ? 'active' : ''}`}
          data-testid="tab-sight"
          onClick={() => setTab('sight')}
        >
          <span>看谱</span>
          <span class="nav-tab-sub">识音与和弦</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'rhythm' ? 'active' : ''}`}
          data-testid="tab-rhythm"
          onClick={() => setTab('rhythm')}
        >
          <span>节奏</span>
          <span class="nav-tab-sub">节拍与双手</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'ear' ? 'active' : ''}`}
          data-testid="tab-ear"
          onClick={() => setTab('ear')}
        >
          <span>听觉</span>
          <span class="nav-tab-sub">练耳与模弹</span>
        </button>
        <button
          type="button"
          class={`nav-tab ${tab === 'theory' ? 'active' : ''}`}
          data-testid="tab-theory"
          onClick={() => setTab('theory')}
        >
          <span>乐理</span>
          <span class="nav-tab-sub">卡片与工具</span>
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
