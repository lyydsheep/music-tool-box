import { DisplayMode, HintLevel } from '../core/music/pitch';

export interface UserPreferences {
  muted: boolean;
  displayMode: DisplayMode;
  hintLevel: HintLevel;
  dualRowGrandStaff: boolean;
  audioOffsetMs: number;
  seenIntroIds: string[];
  completedLessonIds: string[];
}

const STORAGE_KEY = 'music_tool_box_prefs_v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  muted: false,
  displayMode: 'both',
  hintLevel: 'beginner',
  dualRowGrandStaff: false,
  audioOffsetMs: 0,
  seenIntroIds: [],
  completedLessonIds: [],
};

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFERENCES.muted,
      displayMode:
        parsed.displayMode === 'both' || parsed.displayMode === 'letter' || parsed.displayMode === 'solfege'
          ? parsed.displayMode
          : DEFAULT_PREFERENCES.displayMode,
      hintLevel:
        parsed.hintLevel === 'beginner' || parsed.hintLevel === 'guided' || parsed.hintLevel === 'bare'
          ? parsed.hintLevel
          : DEFAULT_PREFERENCES.hintLevel,
      dualRowGrandStaff:
        typeof parsed.dualRowGrandStaff === 'boolean'
          ? parsed.dualRowGrandStaff
          : DEFAULT_PREFERENCES.dualRowGrandStaff,
      audioOffsetMs:
        typeof parsed.audioOffsetMs === 'number' && Number.isFinite(parsed.audioOffsetMs)
          ? Math.max(-150, Math.min(150, parsed.audioOffsetMs))
          : 0,
      seenIntroIds: Array.isArray(parsed.seenIntroIds)
        ? parsed.seenIntroIds.filter((s): s is string => typeof s === 'string')
        : [],
      completedLessonIds: Array.isArray(parsed.completedLessonIds)
        ? parsed.completedLessonIds.filter((s): s is string => typeof s === 'string')
        : [],
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-mode storage quotas.
  }
}
