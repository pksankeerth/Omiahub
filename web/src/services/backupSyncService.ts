import {
  DebridConfig,
  DebridServiceId,
  FloxProfile,
  IptvConfig,
  ServerConnection,
  ServerType,
  SmtpConfig,
  StremioAddonConfig,
} from '../types';
import { getOmAiLlmKey, loadOmAiTasteProfile, setOmAiLlmKey } from './omAiService';
import { loadProfileProviderPrefs, saveProfileProviderPrefs } from './providerPrefsService';
import { loadUiPrefs, saveUiPrefs } from './sourcesRegistry';

export type BackupPreset = 'settings' | 'full_no_keys' | 'all_plus_keys';

export interface LanSyncCategories {
  profiles: boolean;
  watchlists: boolean;
  providerPrefs: boolean;
  omAiTaste: boolean;
  servers: boolean;
  addonsAndDebrid: boolean;
}

export interface LanSyncSettings {
  syncOverHomeNetwork: boolean;
  findDevicesOnWifi: boolean;
  deviceName: string;
  categories: LanSyncCategories;
}

const LAN_SYNC_SETTINGS_KEY = 'omiahub_lan_sync_settings_v1';
const SAFETY_BACKUP_KEY = 'omiahub_safety_backup_v1';

export const DEFAULT_LAN_SYNC_SETTINGS: LanSyncSettings = {
  syncOverHomeNetwork: false,
  findDevicesOnWifi: true,
  deviceName: 'OmiaHub TV',
  categories: {
    profiles: true,
    watchlists: true,
    providerPrefs: true,
    omAiTaste: true,
    servers: true,
    addonsAndDebrid: false,
  },
};

export function loadLanSyncSettings(): LanSyncSettings {
  try {
    const raw = localStorage.getItem(LAN_SYNC_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LanSyncSettings>;
      return {
        ...DEFAULT_LAN_SYNC_SETTINGS,
        ...parsed,
        categories: {
          ...DEFAULT_LAN_SYNC_SETTINGS.categories,
          ...(parsed.categories || {}),
        },
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_LAN_SYNC_SETTINGS;
}

export function saveLanSyncSettings(settings: LanSyncSettings) {
  try {
    localStorage.setItem(LAN_SYNC_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export interface BackupPayload {
  schema: 'omiahub_backup_v1';
  preset: BackupPreset;
  createdAt: number;
  uiPrefs?: ReturnType<typeof loadUiPrefs>;
  providerPrefsByProfile?: Record<string, ReturnType<typeof loadProfileProviderPrefs>>;
  omAiTasteByProfile?: Record<string, ReturnType<typeof loadOmAiTasteProfile>>;
  profiles?: FloxProfile[];
  activeProfileId?: string;
  servers?: Record<ServerType, ServerConnection>;
  iptv?: IptvConfig;
  addons?: StremioAddonConfig[];
  debrid?: Record<DebridServiceId, DebridConfig>;
  smtp?: SmtpConfig;
  llmKey?: string;
}

export function buildBackupPayload(params: {
  preset: BackupPreset;
  profiles: FloxProfile[];
  activeProfileId: string;
  servers: Record<ServerType, ServerConnection>;
  iptvConfig: IptvConfig;
  stremioAddons: StremioAddonConfig[];
  debridConfigs: Record<DebridServiceId, DebridConfig>;
  smtpConfig: SmtpConfig;
}): BackupPayload {
  const {
    preset,
    profiles,
    activeProfileId,
    servers,
    iptvConfig,
    stremioAddons,
    debridConfigs,
    smtpConfig,
  } = params;

  const providerPrefsByProfile: Record<string, ReturnType<typeof loadProfileProviderPrefs>> = {};
  const omAiTasteByProfile: Record<string, ReturnType<typeof loadOmAiTasteProfile>> = {};
  for (const p of profiles) {
    providerPrefsByProfile[p.id] = loadProfileProviderPrefs(p.id);
    omAiTasteByProfile[p.id] = loadOmAiTasteProfile(p.id);
  }

  const base: BackupPayload = {
    schema: 'omiahub_backup_v1',
    preset,
    createdAt: Date.now(),
    uiPrefs: loadUiPrefs(),
    providerPrefsByProfile,
    omAiTasteByProfile,
  };

  if (preset === 'settings') {
    return base;
  }

  if (preset === 'full_no_keys') {
    const sanitizedServers = Object.fromEntries(
      Object.entries(servers).map(([k, v]) => [
        k,
        { ...v, password: '', token: '' },
      ])
    ) as Record<ServerType, ServerConnection>;

    return {
      ...base,
      profiles,
      activeProfileId,
      servers: sanitizedServers,
      addons: stremioAddons,
    };
  }

  // all_plus_keys
  return {
    ...base,
    profiles,
    activeProfileId,
    servers,
    iptv: iptvConfig,
    addons: stremioAddons,
    debrid: debridConfigs,
    smtp: smtpConfig,
    llmKey: getOmAiLlmKey() || undefined,
  };
}

export interface BackupPreviewSummary {
  valid: boolean;
  error?: string;
  preset: BackupPreset;
  createdAt?: number;
  profilesCount: number;
  serversCount: number;
  addonsCount: number;
  debridKeysCount: number;
  watchlistCount: number;
  payload?: BackupPayload;
}

export function parseBackupPreview(rawJson: string): BackupPreviewSummary {
  try {
    const parsed = JSON.parse(rawJson) as Partial<BackupPayload>;
    if (!parsed || typeof parsed !== 'object') {
      return {
        valid: false,
        error: 'Invalid JSON object.',
        preset: 'settings',
        profilesCount: 0,
        serversCount: 0,
        addonsCount: 0,
        debridKeysCount: 0,
        watchlistCount: 0,
      };
    }

    const profilesList = Array.isArray(parsed.profiles) ? parsed.profiles : [];
    const serversMap = parsed.servers || {};
    const serversCount = Object.values(serversMap).filter(
      (s) => s && typeof s === 'object' && Boolean((s as ServerConnection).serverUrl)
    ).length;
    const addonsCount = Array.isArray(parsed.addons) ? parsed.addons.length : 0;
    const debridKeysCount = parsed.debrid
      ? Object.values(parsed.debrid).filter((d) => d && Boolean(d.apiKey)).length
      : 0;
    const watchlistCount = profilesList.reduce(
      (sum, p) => sum + (Array.isArray(p.watchlistIds) ? p.watchlistIds.length : 0),
      0
    );

    return {
      valid: true,
      preset: parsed.preset || 'all_plus_keys',
      createdAt: parsed.createdAt,
      profilesCount: profilesList.length,
      serversCount,
      addonsCount,
      debridKeysCount,
      watchlistCount,
      payload: parsed as BackupPayload,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Unable to parse JSON.',
      preset: 'settings',
      profilesCount: 0,
      serversCount: 0,
      addonsCount: 0,
      debridKeysCount: 0,
      watchlistCount: 0,
    };
  }
}

export function saveSafetyBackup(payload: BackupPayload) {
  try {
    localStorage.setItem(SAFETY_BACKUP_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function loadSafetyBackup(): BackupPayload | null {
  try {
    const raw = localStorage.getItem(SAFETY_BACKUP_KEY);
    return raw ? (JSON.parse(raw) as BackupPayload) : null;
  } catch {
    return null;
  }
}

export function applyNonStateBackupParts(payload: BackupPayload) {
  if (payload.uiPrefs) {
    saveUiPrefs(payload.uiPrefs);
  }
  if (payload.providerPrefsByProfile) {
    for (const [pid, prefs] of Object.entries(payload.providerPrefsByProfile)) {
      if (prefs) saveProfileProviderPrefs(pid, prefs);
    }
  }
  if (payload.omAiTasteByProfile) {
    for (const [pid, taste] of Object.entries(payload.omAiTasteByProfile)) {
      if (taste) {
        try {
          localStorage.setItem(`omiahub_omai_taste_v1_${pid}`, JSON.stringify(taste));
        } catch {
          // ignore
        }
      }
    }
  }
  if (payload.llmKey !== undefined) {
    setOmAiLlmKey(payload.llmKey);
  }
}
