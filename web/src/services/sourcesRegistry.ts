import { StreamCandidate } from '../types';

export interface BuiltInSourceEntry {
  id: string;
  defaultOrder: number;
  name: string;
  tier: 'Tier 1' | 'Tier 2' | 'Tier 3';
  category: 'Cloud CDN' | 'HLS Mirror' | 'Direct HTTP' | 'Manifest Resolver';
  enabled: boolean;
}

const SOURCES_STORAGE_KEY = 'fluxhub_builtin_sources_v1';
const PARALLEL_GATHER_KEY = 'fluxhub_parallel_gather_5s_v1';
const LOCAL_FEBBOX_TOKEN_KEY = 'fluxhub_local_febbox_token_v1';
const UI_PREFS_KEY = 'fluxhub_ui_prefs_v1';

export type PlayerEngineMode = 'auto' | 'native' | 'web';
export type SmartPlayBestMode = 'auto' | '720p' | '1080p' | 'uncapped';
export type AudioLanguagePromptMode = 'always_ask' | 'auto_play_preferred';

export interface FluxHubUiPrefs {
  highContrastFocus: boolean;
  compactPosterLabels: boolean;
  autoplayNextEpisode: boolean;
  hardwareAcceleration: boolean;
  playerEngine: PlayerEngineMode;
  smartPlayBest: SmartPlayBestMode;
  defaultAudioLang:
    | 'Original Audio'
    | 'English'
    | 'Hindi dub'
    | 'Kannada dub'
    | 'Telugu dub'
    | 'Tamil dub'
    | 'Malayalam dub'
    | 'Original'
    | 'Hindi';
  audioLanguagePromptMode: AudioLanguagePromptMode;
  defaultSubtitleLang: 'Off' | 'English' | 'Hindi' | 'Spanish' | 'Auto';
  showFullSynopsis: boolean;
  showContentRatings: boolean;
}

export const DEFAULT_UI_PREFS: FluxHubUiPrefs = {
  highContrastFocus: true,
  compactPosterLabels: false,
  autoplayNextEpisode: true,
  hardwareAcceleration: true,
  playerEngine: 'auto',
  smartPlayBest: 'auto',
  defaultAudioLang: 'Original Audio',
  audioLanguagePromptMode: 'always_ask',
  defaultSubtitleLang: 'Off',
  showFullSynopsis: true,
  showContentRatings: true,
};

export function loadUiPrefs(): FluxHubUiPrefs {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (raw) return { ...DEFAULT_UI_PREFS, ...(JSON.parse(raw) as Partial<FluxHubUiPrefs>) };
  } catch {
    // ignore
  }
  return DEFAULT_UI_PREFS;
}

export function saveUiPrefs(prefs: FluxHubUiPrefs) {
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function isSlowOrMeteredConnection(): boolean {
  try {
    const androidBridge = (
      window as unknown as {
        FluxHubAndroid?: { isMeteredOrSlowConnection?: () => boolean };
      }
    ).FluxHubAndroid;
    if (typeof androidBridge?.isMeteredOrSlowConnection === 'function') {
      return Boolean(androidBridge.isMeteredOrSlowConnection());
    }
    const nav = navigator as unknown as {
      connection?: {
        saveData?: boolean;
        type?: string;
        effectiveType?: string;
        downlink?: number;
      };
    };
    const conn = nav.connection;
    if (!conn) return false;
    if (conn.saveData) return true;
    if (conn.type === 'cellular') return true;
    if (conn.effectiveType === '2g' || conn.effectiveType === '3g' || conn.effectiveType === 'slow-2g') {
      return true;
    }
    if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 5) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function parseCandidateSizeGb(c: StreamCandidate): number {
  const m = `${c.fileSizeLabel} ${c.title}`.match(/(\d+(?:\.\d+)?)\s*(gb|mb|tb)/i);
  if (!m) return 1.5;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'tb') return val * 1024;
  if (unit === 'mb') return val / 1024;
  return val;
}

export function resolveSmartBestCandidate(
  candidates: StreamCandidate[],
  mode: SmartPlayBestMode,
  isWebContext = true
): { candidate: StreamCandidate | null; cappedLabel: string | null } {
  if (candidates.length === 0) return { candidate: null, cappedLabel: null };

  const effectiveCap: '720p' | '1080p' | 'uncapped' =
    mode === '720p'
      ? '720p'
      : mode === '1080p'
      ? '1080p'
      : mode === 'uncapped'
      ? 'uncapped'
      : isSlowOrMeteredConnection()
      ? '720p'
      : 'uncapped';

  if (effectiveCap === 'uncapped') {
    return { candidate: candidates[0], cappedLabel: candidates[0].qualityLabel };
  }

  if (effectiveCap === '720p') {
    const pool = candidates.filter(
      (c) => (c.qualityLabel === '720p' || c.qualityLabel === 'SD') && parseCandidateSizeGb(c) <= 2.2
    );
    const fallbackPool =
      pool.length > 0
        ? pool
        : candidates.filter((c) => c.qualityLabel === '720p' || c.qualityLabel === 'SD');
    if (fallbackPool.length > 0) {
      const aacPreferred = isWebContext
        ? fallbackPool.find((c) => /aac/i.test(`${c.audioFormat} ${c.title}`))
        : undefined;
      const chosen = aacPreferred || fallbackPool[0];
      return { candidate: chosen, cappedLabel: '720p' };
    }
    return { candidate: candidates[0], cappedLabel: candidates[0].qualityLabel };
  }

  const pool1080 = candidates.filter((c) => c.qualityLabel !== '4K');
  if (pool1080.length > 0) {
    return { candidate: pool1080[0], cappedLabel: pool1080[0].qualityLabel };
  }
  return { candidate: candidates[0], cappedLabel: candidates[0].qualityLabel };
}

export function createDefaultBuiltInSources(): BuiltInSourceEntry[] {
  const categories: BuiltInSourceEntry['category'][] = [
    'Cloud CDN',
    'HLS Mirror',
    'Direct HTTP',
    'Manifest Resolver',
  ];
  return Array.from({ length: 78 }, (_, idx) => {
    const num = idx + 1;
    const tier: BuiltInSourceEntry['tier'] =
      num <= 22 ? 'Tier 1' : num <= 52 ? 'Tier 2' : 'Tier 3';
    const category = categories[idx % categories.length];
    return {
      id: `omia-src-${num}`,
      defaultOrder: num,
      name: `OmiaNode ${String(num).padStart(2, '0')} · ${category}`,
      tier,
      category,
      enabled: true,
    };
  });
}

export function loadBuiltInSources(): BuiltInSourceEntry[] {
  try {
    const raw = localStorage.getItem(SOURCES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BuiltInSourceEntry[];
      if (Array.isArray(parsed) && parsed.length >= 78) {
        return parsed;
      }
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.length < 78) {
        const defaults = createDefaultBuiltInSources();
        const merged = defaults.map((def, idx) => {
          const prev = parsed[idx];
          return prev ? { ...def, enabled: prev.enabled } : def;
        });
        saveBuiltInSources(merged);
        return merged;
      }
    }
  } catch {
    // fallback to defaults
  }
  return createDefaultBuiltInSources();
}

export function saveBuiltInSources(list: BuiltInSourceEntry[]) {
  try {
    localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function resetBuiltInSources(): BuiltInSourceEntry[] {
  const defaults = createDefaultBuiltInSources();
  saveBuiltInSources(defaults);
  return defaults;
}

export function loadParallelGatherMode(): boolean {
  try {
    const raw = localStorage.getItem(PARALLEL_GATHER_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveParallelGatherMode(enabled: boolean) {
  try {
    localStorage.setItem(PARALLEL_GATHER_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export function loadLocalFebBoxToken(): string {
  try {
    return localStorage.getItem(LOCAL_FEBBOX_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLocalFebBoxToken(token: string) {
  try {
    localStorage.setItem(LOCAL_FEBBOX_TOKEN_KEY, token.trim());
  } catch {
    // ignore
  }
}

export function clearLocalFebBoxToken() {
  try {
    localStorage.removeItem(LOCAL_FEBBOX_TOKEN_KEY);
  } catch {
    // ignore
  }
}
