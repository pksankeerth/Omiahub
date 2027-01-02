import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { DownloaderCard } from './DownloaderCard';
import { DevicesBackupPane } from './DevicesBackupPane';
import { BuiltInSourcesManager } from './BuiltInSourcesManager';
import { ExternalSourcesManager } from './ExternalSourcesManager';
import { CurvedPanel, SlantedPill, SlantedToggle } from './SlantedUi';
import {
  DEFAULT_GEMINI_MODEL,
  getOmAiGeminiModel,
  getOmAiLlmKey,
  resetOmAiGeminiModel,
  setOmAiGeminiModel,
  setOmAiLlmKey,
  SUPPORTED_GEMINI_MODELS,
  SupportedGeminiModel,
} from '../services/omAiService';
import { testGeminiModelConnection } from '../services/omAiAgentService';
import {
  isOmAiWelcomeEnabled,
  setOmAiWelcomeEnabled,
} from '../services/omAiVoiceService';
import {
  FluxHubUiPrefs,
  loadUiPrefs,
  PlayerEngineMode,
  saveUiPrefs,
  SmartPlayBestMode,
} from '../services/sourcesRegistry';
import { type TvTransferPayload } from '../services/firebaseSync';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Maximize2,
  Palette,
  PlayCircle,
  Puzzle,
  QrCode,
  RefreshCw,
  Server,
  Trash2,
  Tv2,
  Upload,
  User,
  X,
} from 'lucide-react';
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
import {
  createWebPairingSession,
  exportMasterConfigJson,
  firebaseSignIn,
  firebaseSignOut,
  firebaseSignUp,
  formatVaultCounts,
  getLastPulledLabel,
  getLastPushedLabel,
  importMasterConfigJson,
  peekUserVaultSummary,
  pullPairingSession,
  pullUserVault,
  pushUserVault,
  summarizeVaultData,
  type FirebaseUser,
  type VaultSummary,
} from '../services/firebaseSync';
import {
  testDebridApiKey,
  testIptvConnection,
  testStremioManifest,
} from '../services/streamResolver';
import { BringYourOwnLibraryHero, ServerLoginModal } from './LibraryViews';

export type SettingsTab =
  | 'account'
  | 'appearance'
  | 'playback'
  | 'sources'
  | 'devices_backup'
  | 'about';

interface SettingsViewProps {
  initialTab?: SettingsTab;
  profiles: FloxProfile[];
  activeProfileId: string;
  watchlistIds: string[];
  servers: Record<ServerType, ServerConnection>;
  iptvConfig: IptvConfig;
  stremioAddons: StremioAddonConfig[];
  debridConfigs: Record<DebridServiceId, DebridConfig>;
  smtpConfig: SmtpConfig;
  firebaseUser: FirebaseUser | null;
  onSaveServer: (conn: ServerConnection) => void;
  onSaveIptv: (cfg: IptvConfig) => void;
  onSaveAddons: (addons: StremioAddonConfig[]) => void;
  onSaveDebrid: (debrid: Record<DebridServiceId, DebridConfig>) => void;
  onSaveSmtp: (smtp: SmtpConfig) => void;
  onOpenProfiles: () => void;
  onUpdateActiveProfileAudioLanguage?: (lang: string) => void;
  onReceiveTvSetup: (payload: TvTransferPayload) => void;
  onNotify?: (message: string) => void;
  onApplyImportedConfig: (
    servers: Record<ServerType, ServerConnection>,
    iptv: IptvConfig,
    addons: StremioAddonConfig[],
    debrid: Record<DebridServiceId, DebridConfig>,
    profiles?: FloxProfile[],
    activeProfileId?: string,
    smtp?: SmtpConfig
  ) => void;
  onSyncNow: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  initialTab = 'account',
  profiles,
  activeProfileId,
  watchlistIds,
  servers,
  iptvConfig,
  stremioAddons,
  debridConfigs,
  smtpConfig,
  firebaseUser,
  onSaveServer,
  onSaveIptv,
  onSaveAddons,
  onSaveDebrid,
  onSaveSmtp: _onSaveSmtp,
  onOpenProfiles,
  onUpdateActiveProfileAudioLanguage,
  onReceiveTvSetup: _onReceiveTvSetup,
  onNotify,
  onApplyImportedConfig,
  onSyncNow: _onSyncNow,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [sourcesSubTab, setSourcesSubTab] = useState<'external' | 'builtin' | 'byol' | 'stremio' | 'debrid'>('external');
  const [uiPrefs, setUiPrefs] = useState<FluxHubUiPrefs>(() => loadUiPrefs());
  const [modalTarget, setModalTarget] = useState<ServerType | null>(null);
  const [showIptvModal, setShowIptvModal] = useState(false);

  // Firebase Auth & Cloud Sync state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<string | null>(null);
  const [cloudEmptyBannerEmail, setCloudEmptyBannerEmail] = useState<string | null>(null);
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    remoteSummary: VaultSummary;
  } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastPushed, setLastPushed] = useState(() => getLastPushedLabel());
  const [lastPulled, setLastPulled] = useState(() => getLastPulledLabel());
  const [cloudVaultModalOpen, setCloudVaultModalOpen] = useState(false);

  // OM AI Voice & Gemini API Key state
  const [omAiKeyDraft, setOmAiKeyDraft] = useState<string>(() => getOmAiLlmKey());
  const [showOmAiKey, setShowOmAiKey] = useState(false);
  const [omAiKeyStatus, setOmAiKeyStatus] = useState<string | null>(null);
  const [omAiModel, setOmAiModel] = useState<SupportedGeminiModel>(() => getOmAiGeminiModel());
  const [omAiTesting, setOmAiTesting] = useState(false);
  const [omAiModelNotFound, setOmAiModelNotFound] = useState<string | null>(null);
  const [omAiWelcomeOn, setOmAiWelcomeOn] = useState<boolean>(() => isOmAiWelcomeEnabled());

  // OmiaTV-style QR Companion & Full QR modal state
  const [hubCode, setHubCode] = useState<string>('');
  const [hubQrDataUrl, setHubQrDataUrl] = useState<string | null>(null);
  const [fullQrOpen, setFullQrOpen] = useState(false);
  const [qrCountdown, setQrCountdown] = useState(300);
  const [qrNonce, setQrNonce] = useState(0);
  const [qrApprovedMsg, setQrApprovedMsg] = useState<string | null>(null);
  const [pairingState, setPairingState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [copiedCompanionUrl, setCopiedCompanionUrl] = useState(false);

  const fullQrBtnRef = useRef<HTMLButtonElement | null>(null);
  const fullQrModalRefreshRef = useRef<HTMLButtonElement | null>(null);
  const cloudVaultBtnRef = useRef<HTMLButtonElement | null>(null);
  const cloudVaultPullBtnRef = useRef<HTMLButtonElement | null>(null);
  const cloudVaultTargetRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const wasFullQrOpenRef = useRef(false);
  const wasCloudVaultModalOpenRef = useRef(false);

  // Quick-add TV keyboard modal states
  const [showServerPickerModal, setShowServerPickerModal] = useState(false);
  const [showAddonQuickModal, setShowAddonQuickModal] = useState(false);
  const [showDebridQuickModal, setShowDebridQuickModal] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);

  // IPTV 6-control state
  const [iptvMode, setIptvMode] = useState<'m3u' | 'xtream'>(iptvConfig.mode);
  const [m3uUrl, setM3uUrl] = useState(iptvConfig.m3uUrl);
  const [xtreamHost, setXtreamHost] = useState(iptvConfig.xtreamHost);
  const [xtreamUser, setXtreamUser] = useState(iptvConfig.xtreamUser);
  const [xtreamPass, setXtreamPass] = useState(iptvConfig.xtreamPass);
  const [epgUrl, setEpgUrl] = useState(iptvConfig.epgUrl || '');
  const [iptvPassVisible, setIptvPassVisible] = useState(false);
  const [iptvTestResult, setIptvTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [iptvTesting, setIptvTesting] = useState(false);

  // Stremio Addons state
  const [newAddonUrl, setNewAddonUrl] = useState('');
  const [addonStatus, setAddonStatus] = useState<string | null>(null);
  const [testingAddon, setTestingAddon] = useState(false);

  // Debrid state
  const [debridDraft, setDebridDraft] = useState<Record<DebridServiceId, DebridConfig>>(debridConfigs);
  const [debridVisible, setDebridVisible] = useState<Record<string, boolean>>({});
  const [debridStatus, setDebridStatus] = useState<string | null>(null);
  const [testingDebridId, setTestingDebridId] = useState<string | null>(null);

  // Backup feedback state
  const [qrStatus, setQrStatus] = useState<string | null>(null);

  const companionUrl = hubCode ? `https://hub.omiahub.com/config?code=${hubCode}` : '';
  const deviceLabel = React.useMemo(() => {
    if (typeof navigator === 'undefined') return 'Web Browser';
    const ua = navigator.userAgent;
    if (/AFT|FireTV/i.test(ua)) return 'Fire TV';
    if (/Android.*TV|GoogleTV|BRAVIA|SHIELD/i.test(ua)) return 'Android TV';
    if (/Android/i.test(ua)) return 'Android';
    return 'Web Browser';
  }, []);

  const generateHubCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `HUB-${suffix}`;
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setDebridDraft(debridConfigs);
  }, [debridConfigs]);

  useEffect(() => {
    if (tab !== 'account' && !fullQrOpen) return;
    let active = true;
    const code = generateHubCode();
    setHubCode(code);
    setQrCountdown(300);
    setQrApprovedMsg(null);
    setPairingState('loading');
    setPairingError(null);
    const url = `https://hub.omiahub.com/config?code=${code}`;
    QRCode.toDataURL(url, {
      width: 280,
      margin: 2,
      color: { dark: '#080C16', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setHubQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) {
          setPairingState('error');
          setPairingError('Unable to render QR code image.');
        }
      });

    const masterJson = exportMasterConfigJson(servers, iptvConfig, stremioAddons, debridConfigs);
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      if (active) {
        setPairingState('error');
        setPairingError('Pairing session timed out. Tap Retry to reconnect.');
      }
    }, 6000);

    createWebPairingSession(masterJson, code)
      .then(() => {
        window.clearTimeout(timeoutId);
        if (active && !timedOut) {
          setPairingState('ready');
          setPairingError(null);
        }
      })
      .catch((err) => {
        window.clearTimeout(timeoutId);
        if (active && !timedOut) {
          setPairingState('error');
          setPairingError(
            err instanceof Error ? err.message : 'Unable to start pairing session. Tap Retry.'
          );
        }
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
    // Regenerate when Account tab is opened or Refresh / Retry QR is clicked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab === 'account', qrNonce]);

  // Auto-focus first actionable control when entering Account tab
  useEffect(() => {
    if (tab !== 'account' || fullQrOpen) return;
    const t = window.setTimeout(() => {
      fullQrBtnRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [tab]);

  // Auto-focus Refresh QR inside Full QR modal and restore focus to Full QR Screen on close
  useEffect(() => {
    if (fullQrOpen) {
      wasFullQrOpenRef.current = true;
      const t = window.setTimeout(() => {
        fullQrModalRefreshRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    } else if (wasFullQrOpenRef.current) {
      wasFullQrOpenRef.current = false;
      const t = window.setTimeout(() => {
        fullQrBtnRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    }
  }, [fullQrOpen]);

  // Auto-focus Pull Now inside Cloud Vault modal and restore focus on close
  useEffect(() => {
    if (cloudVaultModalOpen) {
      wasCloudVaultModalOpenRef.current = true;
      const t = window.setTimeout(() => {
        cloudVaultPullBtnRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    } else if (wasCloudVaultModalOpenRef.current) {
      wasCloudVaultModalOpenRef.current = false;
      const t = window.setTimeout(() => {
        cloudVaultBtnRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(t);
    }
  }, [cloudVaultModalOpen]);

  // Close Account / QR modals cleanly on Escape / Back
  useEffect(() => {
    const anyModalOpen =
      fullQrOpen ||
      cloudVaultModalOpen ||
      Boolean(overwriteConfirm) ||
      showServerPickerModal ||
      showAddonQuickModal ||
      showDebridQuickModal ||
      showPasteModal;
    if (!anyModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (fullQrOpen) setFullQrOpen(false);
          else if (cloudVaultModalOpen) setCloudVaultModalOpen(false);
          else if (overwriteConfirm) setOverwriteConfirm(null);
          else if (showServerPickerModal) setShowServerPickerModal(false);
          else if (showAddonQuickModal) setShowAddonQuickModal(false);
          else if (showDebridQuickModal) setShowDebridQuickModal(false);
          else if (showPasteModal) setShowPasteModal(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    fullQrOpen,
    cloudVaultModalOpen,
    overwriteConfirm,
    showServerPickerModal,
    showAddonQuickModal,
    showDebridQuickModal,
    showPasteModal,
  ]);

  useEffect(() => {
    if (!fullQrOpen) return;
    if (qrCountdown <= 0) return;
    const t = window.setInterval(() => {
      setQrCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [fullQrOpen, qrCountdown]);

  useEffect(() => {
    if (!fullQrOpen || !hubCode || qrCountdown <= 0 || qrApprovedMsg) return;
    let active = true;
    const baselineJson = exportMasterConfigJson(servers, iptvConfig, stremioAddons, debridConfigs);
    const poll = window.setInterval(async () => {
      if (!active) return;
      try {
        const raw = await pullPairingSession(hubCode);
        if (!active || !raw || raw === baselineJson) return;
        const imported = importMasterConfigJson(raw, servers, iptvConfig, stremioAddons, debridConfigs);
        if (imported.importedCount > 0) {
          onApplyImportedConfig(imported.servers, imported.iptv, imported.addons, imported.debrid);
          const msg = `Approved! Imported ${imported.importedCount} provider(s) from phone.`;
          setQrApprovedMsg(msg);
          setCloudStatus(msg);
          onNotify?.(msg);
        }
      } catch {
        // retry on next tick
      }
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, [fullQrOpen, hubCode, qrCountdown, qrApprovedMsg, servers, iptvConfig, stremioAddons, debridConfigs, onApplyImportedConfig, onNotify]);

  const formattedCountdown = `${String(Math.floor(qrCountdown / 60)).padStart(2, '0')}:${String(
    qrCountdown % 60
  ).padStart(2, '0')}`;

  const handlePullVault = async (targetUser: FirebaseUser) => {
    setSyncing(true);
    setAuthError(null);
    try {
      const pulled = await pullUserVault({
        user: targetUser,
        currentServers: servers,
        currentIptv: iptvConfig,
        currentAddons: stremioAddons,
        currentDebrid: debridConfigs,
      });
      if (pulled.isEmpty) {
        setCloudEmptyBannerEmail(targetUser.email);
        setCloudStatus(null);
        return;
      }
      setCloudEmptyBannerEmail(null);
      setLastPulled(pulled.pulledAt);
      onApplyImportedConfig(
        pulled.servers,
        pulled.iptv,
        pulled.addons,
        pulled.debrid,
        pulled.profiles,
        pulled.activeProfileId
      );
      const msg = `Pulled ${formatVaultCounts(pulled.summary)}`;
      setCloudStatus(msg);
      onNotify?.(msg);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Pull from Cloud failed');
    } finally {
      setSyncing(false);
    }
  };

  const executePushVault = async (targetUser: FirebaseUser) => {
    setSyncing(true);
    setAuthError(null);
    try {
      const ts = await pushUserVault({
        user: targetUser,
        profiles,
        activeProfileId,
        servers,
        iptv: iptvConfig,
        addons: stremioAddons,
        debrid: debridConfigs,
      });
      setLastPushed(ts);
      setCloudEmptyBannerEmail(null);
      const localSummary = summarizeVaultData({
        profiles,
        servers,
        iptv: iptvConfig,
        addons: stremioAddons,
        debrid: debridConfigs,
      });
      const msg = `Pushed ${formatVaultCounts(localSummary)} to cloud vault.`;
      setCloudStatus(msg);
      onNotify?.(msg);
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Push to Cloud failed');
    } finally {
      setSyncing(false);
      setOverwriteConfirm(null);
    }
  };

  const handlePushVaultWithGuard = async () => {
    if (!firebaseUser) return;
    const localSummary = summarizeVaultData({
      profiles,
      servers,
      iptv: iptvConfig,
      addons: stremioAddons,
      debrid: debridConfigs,
    });
    if (!localSummary.hasConfigData) {
      setSyncing(true);
      setAuthError(null);
      try {
        const remote = await peekUserVaultSummary(firebaseUser);
        if (remote.exists && (remote.hasConfigData || remote.profileCount > 1)) {
          setSyncing(false);
          setOverwriteConfirm({ remoteSummary: remote });
          return;
        }
      } catch {
        // if check fails, fall through to direct push
      } finally {
        setSyncing(false);
      }
    }
    await executePushVault(firebaseUser);
  };

  const handleRefreshQr = () => {
    setQrNonce((n) => n + 1);
  };

  const handleCopyCompanionUrl = async () => {
    if (!companionUrl) return;
    try {
      await navigator.clipboard.writeText(companionUrl);
      setCopiedCompanionUrl(true);
      window.setTimeout(() => setCopiedCompanionUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleImportPastePayload = async () => {
    const raw = pasteInput.trim();
    if (!raw) {
      setPasteFeedback('Paste a fluxhub_config.json payload or a pairing code (e.g. HUB-7K4).');
      return;
    }
    try {
      let jsonToImport = raw;
      if (!raw.startsWith('{')) {
        setPasteFeedback(`Looking up code ${raw.toUpperCase()}...`);
        const fetched = await pullPairingSession(raw.toUpperCase());
        if (!fetched) {
          setPasteFeedback(`No config found for code ${raw.toUpperCase()}.`);
          return;
        }
        jsonToImport = fetched;
      }
      const res = importMasterConfigJson(jsonToImport, servers, iptvConfig, stremioAddons, debridConfigs);
      onApplyImportedConfig(res.servers, res.iptv, res.addons, res.debrid);
      const msg = `Imported ${res.importedCount} provider(s).`;
      setPasteFeedback(msg);
      setCloudStatus(msg);
      onNotify?.(msg);
      setPasteInput('');
    } catch {
      setPasteFeedback('Invalid JSON or pairing code.');
    }
  };

  const handleExportJson = () => {
    const json = exportMasterConfigJson(servers, iptvConfig, stremioAddons, debridConfigs);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fluxhub_config.json';
    a.click();
    URL.revokeObjectURL(url);
    setQrStatus('Exported fluxhub_config.json.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importMasterConfigJson(text, servers, iptvConfig, stremioAddons, debridConfigs);
      onApplyImportedConfig(res.servers, res.iptv, res.addons, res.debrid);
      setQrStatus(`Imported ${res.importedCount} provider(s) from ${file.name}.`);
    } catch {
      setQrStatus('Invalid fluxhub_config.json file.');
    }
  };

  return (
    <div className="flex h-full gap-4 overflow-hidden px-5 pb-6 pt-5">
      {/* Left Tabbed Settings Rail */}
      <CurvedPanel className="flex w-60 shrink-0 flex-col gap-2 p-3.5">
        <p className="px-2 py-1 text-xs font-extrabold uppercase tracking-wider text-slate-400">
          Settings
        </p>
        {(
          [
            ['account', 'Account', User],
            ['appearance', 'Appearance', Palette],
            ['playback', 'Playback', PlayCircle],
            ['sources', 'Sources', Layers],
            ['devices_backup', 'Devices & Backup', HardDrive],
            ['about', 'About', Info],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <SlantedPill
              key={id}
              tabIndex={0}
              data-focusable="true"
              active={active}
              onClick={() => setTab(id)}
              innerClassName="w-full justify-start gap-2.5"
              className="w-full px-3.5 py-2.5 text-left text-xs font-bold"
            >
              <Icon className={`h-4 w-4 ${active ? 'text-[#06121E]' : 'text-[#00D4FF]'}`} />
              <span>{label}</span>
            </SlantedPill>
          );
        })}
      </CurvedPanel>

      {/* Right Detail Pane */}
      <CurvedPanel className="flex-1 overflow-y-auto p-6 no-scrollbar">
        {tab === 'appearance' && (
          <div className="flex flex-col gap-5">
            <div>
              <h2 className="text-xl font-extrabold text-white">Appearance</h2>
              <p className="text-xs text-slate-400">
                Customize TV focus highlights and poster density.
              </p>
            </div>
            <div className="flex flex-col gap-3">
              {[
                {
                  key: 'highContrastFocus' as const,
                  title: 'High-Contrast Cyan Focus Ring (#00D4FF)',
                  desc: 'Keep vivid focus outlines visible across all TV buttons and poster cards.',
                },
                {
                  key: 'compactPosterLabels' as const,
                  title: 'Compact Poster Metadata',
                  desc: 'Show tighter 1-line titles and badges below poster artwork.',
                },
              ].map((opt) => (
                <CurvedPanel
                  key={opt.key}
                  tone="subtle"
                  className="flex items-center justify-between gap-4 p-4"
                >
                  <div>
                    <p className="text-sm font-bold text-white">{opt.title}</p>
                    <p className="text-xs text-slate-400">{opt.desc}</p>
                  </div>
                  <SlantedToggle
                    checked={Boolean(uiPrefs[opt.key])}
                    label={opt.title}
                    onChange={(nextVal) => {
                      const next = { ...uiPrefs, [opt.key]: nextVal };
                      setUiPrefs(next);
                      saveUiPrefs(next);
                    }}
                  />
                </CurvedPanel>
              ))}
            </div>
          </div>
        )}

        {tab === 'playback' && (
          <div className="flex flex-col gap-5">
            <div>
              <h2 className="text-xl font-extrabold text-white">Playback</h2>
              <p className="text-xs text-slate-400">
                Configure video decoding, autoplay, and preferred audio language.
              </p>
            </div>
            <div className="flex flex-col gap-3">
              {[
                {
                  key: 'autoplayNextEpisode' as const,
                  title: 'Autoplay Next Episode',
                  desc: 'Automatically queue the next episode when watching series.',
                },
                {
                  key: 'hardwareAcceleration' as const,
                  title: 'Hardware Video Acceleration',
                  desc: 'Use hardware decoding on Fire TV, Android TV, and desktop browsers.',
                },
              ].map((opt) => (
                <CurvedPanel
                  key={opt.key}
                  tone="subtle"
                  className="flex items-center justify-between gap-4 p-4"
                >
                  <div>
                    <p className="text-sm font-bold text-white">{opt.title}</p>
                    <p className="text-xs text-slate-400">{opt.desc}</p>
                  </div>
                  <SlantedToggle
                    checked={Boolean(uiPrefs[opt.key])}
                    label={opt.title}
                    onChange={(nextVal) => {
                      const next = { ...uiPrefs, [opt.key]: nextVal };
                      setUiPrefs(next);
                      saveUiPrefs(next);
                    }}
                  />
                </CurvedPanel>
              ))}
              <CurvedPanel
                tone="subtle"
                className="flex items-center justify-between gap-4 p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">Smart Play Best</p>
                  <p className="text-xs text-slate-400">
                    Cap automatic Play Best quality on slow or metered cellular connections (higher streams remain selectable manually).
                  </p>
                </div>
                <SlantedPill
                  variant="primary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    const order: SmartPlayBestMode[] = ['auto', '720p', '1080p', 'uncapped'];
                    const nextMode = order[(order.indexOf(uiPrefs.smartPlayBest) + 1) % order.length];
                    const next = { ...uiPrefs, smartPlayBest: nextMode };
                    setUiPrefs(next);
                    saveUiPrefs(next);
                  }}
                  className="px-4 py-1.5 text-xs"
                >
                  <span>
                    {uiPrefs.smartPlayBest === 'auto'
                      ? 'Auto (720p on slow/cellular, 4K on Wi-Fi)'
                      : uiPrefs.smartPlayBest === '720p'
                      ? 'Always cap at 720p (Data Saver)'
                      : uiPrefs.smartPlayBest === '1080p'
                      ? 'Always cap at 1080p'
                      : 'No cap (4K preferred)'} ▾
                  </span>
                </SlantedPill>
              </CurvedPanel>

              <CurvedPanel
                tone="subtle"
                className="flex items-center justify-between gap-4 p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">Player Engine</p>
                  <p className="text-xs text-slate-400">
                    Choose Native Media3 (4K/HEVC hardware playback on Fire TV/Android) or Web Player.
                  </p>
                </div>
                <SlantedPill
                  variant="primary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    const order: PlayerEngineMode[] = ['auto', 'native', 'web'];
                    const nextEngine = order[(order.indexOf(uiPrefs.playerEngine) + 1) % order.length];
                    const next = { ...uiPrefs, playerEngine: nextEngine };
                    setUiPrefs(next);
                    saveUiPrefs(next);
                  }}
                  className="px-4 py-1.5 text-xs"
                >
                  <span>
                    {uiPrefs.playerEngine === 'auto'
                      ? 'Auto (Native on TV/Android)'
                      : uiPrefs.playerEngine === 'native'
                      ? 'Native Media3'
                      : 'Web Player'} ▾
                  </span>
                </SlantedPill>
              </CurvedPanel>

              <CurvedPanel
                tone="subtle"
                className="flex items-center justify-between gap-4 p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">Default Audio Language</p>
                  <p className="text-xs text-slate-400">
                    Preferred audio track for active profile ({profiles.find((p) => p.id === activeProfileId)?.name || 'Main'}).
                  </p>
                </div>
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    const order: FluxHubUiPrefs['defaultAudioLang'][] = [
                      'Original Audio',
                      'Hindi dub',
                      'Kannada dub',
                      'Telugu dub',
                      'Tamil dub',
                      'Malayalam dub',
                      'English',
                    ];
                    const currentProfLang =
                      profiles.find((p) => p.id === activeProfileId)?.preferredAudioLanguage ||
                      uiPrefs.defaultAudioLang;
                    const idx = order.indexOf(currentProfLang as FluxHubUiPrefs['defaultAudioLang']);
                    const nextLang = order[(idx + 1) % order.length];
                    const next = { ...uiPrefs, defaultAudioLang: nextLang };
                    setUiPrefs(next);
                    saveUiPrefs(next);
                    onUpdateActiveProfileAudioLanguage?.(nextLang);
                  }}
                  className="px-4 py-1.5 text-xs"
                >
                  <span>
                    {profiles.find((p) => p.id === activeProfileId)?.preferredAudioLanguage ||
                      uiPrefs.defaultAudioLang}{' '}
                    ▾
                  </span>
                </SlantedPill>
              </CurvedPanel>

              <CurvedPanel
                tone="subtle"
                className="flex items-center justify-between gap-4 p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">Pre-Playback Audio Language Prompt</p>
                  <p className="text-xs text-slate-400">
                    Choose whether to open the Audio Language drawer before playback or auto-play your preferred language.
                  </p>
                </div>
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    const nextMode: FluxHubUiPrefs['audioLanguagePromptMode'] =
                      uiPrefs.audioLanguagePromptMode === 'auto_play_preferred'
                        ? 'always_ask'
                        : 'auto_play_preferred';
                    const next = { ...uiPrefs, audioLanguagePromptMode: nextMode };
                    setUiPrefs(next);
                    saveUiPrefs(next);
                  }}
                  className="px-4 py-1.5 text-xs"
                >
                  <span>
                    {uiPrefs.audioLanguagePromptMode === 'auto_play_preferred'
                      ? 'Auto-play preferred language'
                      : 'Always ask'}
                  </span>
                </SlantedPill>
              </CurvedPanel>

              <CurvedPanel
                tone="subtle"
                className="flex items-center justify-between gap-4 p-4"
              >
                <div>
                  <p className="text-sm font-bold text-white">Default Subtitle Language</p>
                  <p className="text-xs text-slate-400">Preferred subtitle track on playback start.</p>
                </div>
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    const order: FluxHubUiPrefs['defaultSubtitleLang'][] = ['Off', 'English', 'Hindi', 'Spanish', 'Auto'];
                    const nextSub = order[(order.indexOf(uiPrefs.defaultSubtitleLang) + 1) % order.length];
                    const next = { ...uiPrefs, defaultSubtitleLang: nextSub };
                    setUiPrefs(next);
                    saveUiPrefs(next);
                  }}
                  className="px-4 py-1.5 text-xs"
                >
                  <span>{uiPrefs.defaultSubtitleLang} ▾</span>
                </SlantedPill>
              </CurvedPanel>

              {/* OM AI Voice & Gemini API Key */}
              <CurvedPanel tone="cyan" className="flex flex-col gap-3.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-white">OM AI Spoken Welcome Greeting</p>
                    <p className="text-xs text-slate-400">
                      Speak a brief welcome greeting once per session on the Home Screen (never repeats on back navigation).
                    </p>
                  </div>
                  <SlantedToggle
                    checked={omAiWelcomeOn}
                    label="OM AI Spoken Welcome Greeting"
                    onChange={(nextVal) => {
                      setOmAiWelcomeOn(nextVal);
                      setOmAiWelcomeEnabled(nextVal);
                    }}
                  />
                </div>

                <div className="border-t border-white/10 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">OM AI / Gemini Model</p>
                      <p className="text-xs text-slate-400">
                        Choose the Gemini model for OM AI voice reasoning and text chat.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {SUPPORTED_GEMINI_MODELS.map((modelId) => (
                        <SlantedPill
                          key={modelId}
                          variant={omAiModel === modelId ? 'active' : 'secondary'}
                          tabIndex={0}
                          data-focusable="true"
                          onClick={() => {
                            const saved = setOmAiGeminiModel(modelId);
                            setOmAiModel(saved);
                            setOmAiModelNotFound(null);
                            setOmAiKeyStatus(`Gemini model set to ${saved}.`);
                          }}
                          className="px-3.5 py-1.5 text-xs font-bold"
                        >
                          <span>
                            {modelId}
                            {modelId === DEFAULT_GEMINI_MODEL ? ' (Default)' : ' (Lite)'}
                          </span>
                        </SlantedPill>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="border-t border-white/10 pt-3">
                  <p className="text-sm font-bold text-white">OM AI Gemini API Key</p>
                  <p className="text-xs text-slate-400">
                    Stored locally on this device only. Required for live Gemini voice reasoning &amp; function calling.
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[220px] flex-1">
                      <input
                        type={showOmAiKey ? 'text' : 'password'}
                        tabIndex={0}
                        data-focusable="true"
                        value={omAiKeyDraft}
                        onChange={(e) => setOmAiKeyDraft(e.target.value)}
                        placeholder="AIza... (paste Gemini API key)"
                        className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 pr-9 text-xs text-white outline-none focus:border-[#00D4FF]"
                      />
                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => setShowOmAiKey((v) => !v)}
                        aria-label={showOmAiKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-white"
                      >
                        {showOmAiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <SlantedPill
                      variant="primary"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        setOmAiLlmKey(omAiKeyDraft);
                        setOmAiModelNotFound(null);
                        setOmAiKeyStatus(
                          omAiKeyDraft.trim()
                            ? 'Gemini API key saved locally.'
                            : 'Gemini API key cleared.'
                        );
                      }}
                      className="px-4 py-2 text-xs font-extrabold"
                    >
                      <span>Save Key</span>
                    </SlantedPill>
                    <SlantedPill
                      variant="secondary"
                      tabIndex={0}
                      data-focusable="true"
                      disabled={omAiTesting}
                      onClick={() => {
                        setOmAiTesting(true);
                        setOmAiModelNotFound(null);
                        setOmAiKeyStatus(`Testing ${omAiModel}...`);
                        void testGeminiModelConnection({
                          apiKey: omAiKeyDraft,
                          model: omAiModel,
                        }).then((res) => {
                          setOmAiTesting(false);
                          if (res.modelNotFound) {
                            setOmAiModelNotFound(res.message);
                          }
                          setOmAiKeyStatus(res.message);
                        });
                      }}
                      className="px-3.5 py-2 text-xs font-bold"
                    >
                      <span>{omAiTesting ? 'Testing...' : 'Test'}</span>
                    </SlantedPill>
                    {omAiKeyDraft && (
                      <SlantedPill
                        variant="secondary"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => {
                          setOmAiKeyDraft('');
                          setOmAiLlmKey('');
                          setOmAiModelNotFound(null);
                          setOmAiKeyStatus('Gemini API key cleared.');
                        }}
                        className="px-3.5 py-2 text-xs"
                      >
                        <span>Clear</span>
                      </SlantedPill>
                    )}
                  </div>
                  {omAiModelNotFound ? (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                      <span className="font-semibold">{omAiModelNotFound}</span>
                      <SlantedPill
                        variant="primary"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => {
                          const resetModel = resetOmAiGeminiModel();
                          setOmAiModel(resetModel);
                          setOmAiModelNotFound(null);
                          setOmAiKeyStatus(`Reset Gemini model to ${resetModel}.`);
                        }}
                        className="px-3 py-1 text-[11px] font-extrabold"
                      >
                        <span>Reset to {DEFAULT_GEMINI_MODEL}</span>
                      </SlantedPill>
                    </div>
                  ) : omAiKeyStatus ? (
                    <p className="mt-1.5 text-xs font-semibold text-[#38E8FF]">{omAiKeyStatus}</p>
                  ) : null}
                </div>
              </CurvedPanel>
            </div>
          </div>
        )}

        {tab === 'sources' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-white">Sources</h2>
                <p className="text-xs text-slate-400">
                  Manage external accounts, 77+ internal direct servers, 5s Parallel Gather Mode, personal servers, and add-ons.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['external', 'External Sources'],
                    ['builtin', 'Internal (77+)'],
                    ['byol', 'Personal Servers'],
                    ['stremio', `Add-ons (${stremioAddons.length})`],
                    ['debrid', 'Debrid'],
                  ] as const
                ).map(([sid, slabel]) => (
                  <SlantedPill
                    key={sid}
                    tabIndex={0}
                    data-focusable="true"
                    active={sourcesSubTab === sid}
                    onClick={() => setSourcesSubTab(sid)}
                    className="px-3.5 py-1.5 text-xs font-bold"
                  >
                    <span>{slabel}</span>
                  </SlantedPill>
                ))}
              </div>
            </div>

            {sourcesSubTab === 'external' && <ExternalSourcesManager />}
            {sourcesSubTab === 'builtin' && <BuiltInSourcesManager />}
          </div>
        )}

        {tab === 'sources' && sourcesSubTab === 'byol' && (
          <div className="flex flex-col gap-6">
            <BringYourOwnLibraryHero servers={servers} onOpenModal={(t) => setModalTarget(t)} />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <button
                type="button"
                onClick={() => setModalTarget('webdav')}
                className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/5 p-4 text-left transition hover:border-cyan-400"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-white">WebDAV</span>
                  <span className="text-[11px] font-bold text-cyan-300">
                    {servers.webdav.connected ? 'Connected' : 'Optional'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {servers.webdav.connected ? servers.webdav.serverUrl : 'Web Server URL, Username & Password'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIptvMode(iptvConfig.mode);
                  setM3uUrl(iptvConfig.m3uUrl);
                  setXtreamHost(iptvConfig.xtreamHost);
                  setXtreamUser(iptvConfig.xtreamUser);
                  setXtreamPass(iptvConfig.xtreamPass);
                  setEpgUrl(iptvConfig.epgUrl || '');
                  setIptvTestResult(null);
                  setShowIptvModal(true);
                }}
                className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/5 p-4 text-left transition hover:border-cyan-400"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-white">IPTV VOD / Live TV</span>
                  <span className="text-[11px] font-bold text-cyan-300">
                    {iptvConfig.m3uUrl || iptvConfig.xtreamHost ? 'Configured' : 'Optional'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">M3U URL or Xtream Server, Username & Password</p>
              </button>
            </div>
          </div>
        )}

        {tab === 'sources' && sourcesSubTab === 'stremio' && (
          <div className="flex flex-col gap-5">
            <div>
              <h2 className="text-xl font-extrabold text-white">Stremio Addons (manifest.json)</h2>
              <p className="text-xs text-slate-400">
                Add, reorder, test, or toggle manifest.json add-on endpoints used for stream resolution.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                value={newAddonUrl}
                onChange={(e) => setNewAddonUrl(e.target.value)}
                placeholder="https://example.com/manifest.json"
                className="min-w-[260px] flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={testingAddon}
                onClick={async () => {
                  setTestingAddon(true);
                  const res = await testStremioManifest(newAddonUrl);
                  setTestingAddon(false);
                  setAddonStatus(
                    res.ok
                      ? `Valid manifest: ${res.name} v${res.version}`
                      : res.error || 'Invalid manifest'
                  );
                }}
                className="rounded-full border border-cyan-400/60 bg-cyan-400/10 px-4 py-2 text-xs font-bold text-cyan-300"
              >
                {testingAddon ? 'Testing...' : 'Test Manifest'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const clean = newAddonUrl.trim();
                  if (!clean.startsWith('http')) {
                    setAddonStatus('Enter a valid http(s):// manifest.json URL.');
                    return;
                  }
                  const res = await testStremioManifest(clean);
                  const next: StremioAddonConfig = {
                    id: `stremio-${Date.now()}`,
                    name: res.ok && res.name ? res.name : 'Custom Addon',
                    manifestUrl: clean,
                    enabled: true,
                    version: res.version,
                  };
                  onSaveAddons([...stremioAddons, next]);
                  setNewAddonUrl('');
                  setAddonStatus(`Added ${next.name}.`);
                }}
                className="rounded-full bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950"
              >
                Add Addon
              </button>
            </div>

            {addonStatus && <p className="text-xs font-semibold text-cyan-300">{addonStatus}</p>}

            <div className="flex flex-col gap-2.5">
              {stremioAddons.length === 0 ? (
                <p className="text-xs text-slate-400">No Stremio add-ons added yet.</p>
              ) : (
                stremioAddons.map((addon, idx) => (
                  <div
                    key={addon.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">
                        {addon.name}{' '}
                        {addon.version && (
                          <span className="text-[11px] font-normal text-slate-400">v{addon.version}</span>
                        )}
                      </p>
                      <p className="truncate text-xs text-slate-400">{addon.manifestUrl}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          const copy = [...stremioAddons];
                          [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                          onSaveAddons(copy);
                        }}
                        className="rounded-lg bg-white/10 p-1.5 text-slate-300 hover:bg-white/20 disabled:opacity-30"
                        title="Move Up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === stremioAddons.length - 1}
                        onClick={() => {
                          const copy = [...stremioAddons];
                          [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                          onSaveAddons(copy);
                        }}
                        className="rounded-lg bg-white/10 p-1.5 text-slate-300 hover:bg-white/20 disabled:opacity-30"
                        title="Move Down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const copy = stremioAddons.map((a) =>
                            a.id === addon.id ? { ...a, enabled: !a.enabled } : a
                          );
                          onSaveAddons(copy);
                        }}
                        className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                          addon.enabled
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        {addon.enabled ? 'Active' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveAddons(stremioAddons.filter((a) => a.id !== addon.id))}
                        className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                        title="Remove"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'sources' && sourcesSubTab === 'debrid' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-extrabold text-white">Debrid & Stream Providers</h2>
                <p className="text-xs text-slate-400">
                  Configure API tokens for Real-Debrid, TorBox, AllDebrid, Premiumize, and Easynews.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = Object.fromEntries(
                    Object.entries(debridDraft).map(([id, entry]) => {
                      const hasKey = Boolean(entry.apiKey.trim());
                      return [
                        id,
                        {
                          ...entry,
                          enabled: hasKey,
                          statusText: hasKey
                            ? entry.statusText?.startsWith('Active')
                              ? entry.statusText
                              : 'Saved'
                            : 'Optional',
                        },
                      ];
                    })
                  ) as Record<DebridServiceId, DebridConfig>;
                  setDebridDraft(next);
                  onSaveDebrid(next);
                  setDebridStatus('Saved all Debrid & provider keys.');
                }}
                className="rounded-full bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950"
              >
                Save All
              </button>
            </div>

            {debridStatus && <p className="text-xs font-semibold text-cyan-300">{debridStatus}</p>}

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {Object.values(debridDraft).map((d) => {
                const visible = Boolean(debridVisible[d.id]);
                return (
                  <div
                    key={d.id}
                    className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/5 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold text-white">{d.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const next = {
                            ...debridDraft,
                            [d.id]: { ...d, enabled: !d.enabled },
                          };
                          setDebridDraft(next);
                          onSaveDebrid(next);
                        }}
                        className={`rounded-full px-3 py-0.5 text-[11px] font-bold ${
                          d.enabled
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        {d.enabled ? (d.statusText?.startsWith('Active') ? 'Enabled' : 'Saved') : 'Disabled'}
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type={visible ? 'text' : 'password'}
                        value={d.apiKey}
                        onChange={(e) =>
                          setDebridDraft({
                            ...debridDraft,
                            [d.id]: { ...d, apiKey: e.target.value },
                          })
                        }
                        placeholder="API Key / Token"
                        className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 pr-9 text-xs text-white outline-none focus:border-cyan-400"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDebridVisible({ ...debridVisible, [d.id]: !visible })
                        }
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-white"
                      >
                        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-[11px] font-semibold ${
                          d.statusText?.startsWith('Active') || d.statusText?.startsWith('Connected') || d.statusText === 'Saved'
                            ? 'text-emerald-300'
                            : d.statusText?.includes('CORS')
                              ? 'text-cyan-300'
                              : d.statusText?.startsWith('Invalid') || d.statusText?.includes('failed')
                                ? 'text-rose-300'
                                : 'text-slate-400'
                        }`}
                      >
                        {d.statusText || 'Optional'}
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={testingDebridId === d.id}
                          onClick={async () => {
                            setTestingDebridId(d.id);
                            const res = await testDebridApiKey(d.id, d.apiKey);
                            setTestingDebridId(null);
                            const next = {
                              ...debridDraft,
                              [d.id]: { ...d, enabled: res.ok, statusText: res.statusText },
                            };
                            setDebridDraft(next);
                            onSaveDebrid(next);
                          }}
                          className="rounded-full border border-cyan-400/50 px-3 py-1 text-[11px] font-bold text-cyan-300 hover:bg-cyan-400/15 disabled:opacity-50"
                        >
                          {testingDebridId === d.id ? 'Testing...' : 'Test Key'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const hasKey = Boolean(d.apiKey.trim());
                            const next = {
                              ...debridDraft,
                              [d.id]: {
                                ...d,
                                enabled: hasKey,
                                statusText: hasKey ? 'Saved' : 'Optional',
                              },
                            };
                            setDebridDraft(next);
                            onSaveDebrid(next);
                            setDebridStatus(`Saved ${d.name}.`);
                          }}
                          className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/25"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'account' && (
          <div data-account-panel="true" className="flex flex-col gap-5">
            {/* Header + Top Action Bar (OmiaTV Configuration Layout) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-white">Account &amp; Cloud Vault</h2>
                <p className="text-xs text-slate-400">
                  Sync profiles, servers, add-ons, and keys across TV, web, and mobile.
                </p>
              </div>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={onOpenProfiles}
                className="px-3.5 py-1.5 text-xs"
              >
                <span>Profiles ({profiles.length})</span>
              </SlantedPill>
            </div>

            <CurvedPanel
              tone="subtle"
              className="flex flex-wrap items-center gap-2.5 p-2.5"
            >
              <SlantedPill
                ref={fullQrBtnRef}
                variant="primary"
                tabIndex={0}
                data-initial-focus="true"
                data-focusable="true"
                onClick={() => setFullQrOpen(true)}
                className="px-4 py-2 text-xs"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Full QR Screen</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                disabled={syncing || !firebaseUser}
                onClick={() => {
                  if (firebaseUser) handlePullVault(firebaseUser);
                }}
                className="px-4 py-2 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
              </SlantedPill>

              <SlantedPill
                ref={cloudVaultBtnRef}
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  if (firebaseUser) {
                    setCloudVaultModalOpen(true);
                  } else {
                    const target = cloudVaultTargetRef.current;
                    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    const firstFocusable = target?.querySelector<HTMLElement>(
                      'button:not(:disabled), input:not(:disabled)'
                    );
                    firstFocusable?.focus();
                  }
                }}
                className="px-3.5 py-2 text-xs"
              >
                <Check className="h-3.5 w-3.5 text-[#00D4FF]" />
                <span className="max-w-[220px] truncate">
                  {firebaseUser ? `Cloud Vault (${firebaseUser.email})` : 'Cloud Vault (Not Signed In)'}
                </span>
              </SlantedPill>

              {firebaseUser && (
                <SlantedPill
                  variant="danger"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    firebaseSignOut();
                    setCloudEmptyBannerEmail(null);
                    setCloudStatus('Signed out cleanly.');
                    setAuthError(null);
                  }}
                  className="ml-auto px-4 py-2 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </SlantedPill>
              )}
            </CurvedPanel>

            {cloudEmptyBannerEmail && (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/12 px-4 py-3 text-xs leading-relaxed text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <p>
                  You are signed in to <strong className="text-white">{cloudEmptyBannerEmail}</strong>, but no saved vault data was found in the cloud yet. Scan the QR code with your phone to add your servers, add-ons, and Debrid keys, link them to this TV, and then tap Push to Cloud.
                </p>
              </div>
            )}

            {cloudStatus && (
              <div className="rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-4 py-2.5 text-xs font-semibold text-cyan-200">
                {cloudStatus}
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-200">
                {authError}
              </div>
            )}

            {/* Main 2-Column Layout: Left QR Companion Card | Right Quick-Add TV Keyboard Cards */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {/* Left Card: Mobile QR Companion + Sync Badge */}
              <CurvedPanel
                tone="cyan"
                className="flex flex-col justify-between gap-4 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-cyan-300" />
                    <div>
                      <h3 className="text-sm font-extrabold text-white">Mobile QR Companion</h3>
                      <p className="text-[11px] text-slate-400">
                        Scan with your phone to configure sources fast.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={handleRefreshQr}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/20 focus:ring-2 focus:ring-[#00E5FF] focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                  >
                    <RefreshCw className={`h-3 w-3 ${pairingState === 'loading' ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-4">
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => setFullQrOpen(true)}
                    className="shrink-0 overflow-hidden rounded-xl bg-white p-2 shadow-lg transition hover:scale-[1.02] focus:ring-2 focus:ring-[#00E5FF] focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                    aria-label="Open full QR screen"
                  >
                    {hubQrDataUrl ? (
                      <img src={hubQrDataUrl} alt="Mobile Companion QR Code" className="h-28 w-28" />
                    ) : (
                      <div className="flex h-28 w-28 flex-col items-center justify-center gap-1 text-[10px] font-bold text-slate-600">
                        <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
                        <span>Loading QR...</span>
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        Short Link Code
                      </p>
                      <p className="font-mono text-2xl font-black tracking-[0.18em] text-cyan-300">
                        {hubCode || 'HUB-...'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="truncate rounded-lg bg-white/5 px-2.5 py-1.5 font-mono text-[11px] text-slate-200">
                        {companionUrl || 'https://hub.omiahub.com'}
                      </p>
                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={handleCopyCompanionUrl}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 focus:ring-2 focus:ring-[#00E5FF] focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedCompanionUrl ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    {pairingState === 'error' && pairingError && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                        <span className="flex-1">{pairingError}</span>
                        <button
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          onClick={handleRefreshQr}
                          className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-300 focus:ring-2 focus:ring-white focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                    {pairingState === 'loading' && (
                      <p className="text-[10px] font-semibold text-cyan-300/80">
                        Syncing pairing code...
                      </p>
                    )}
                  </div>
                </div>

                {/* Signed-in Sync Badge */}
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white">
                      {firebaseUser ? firebaseUser.email : 'Not signed in'}
                    </span>
                    <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                      {deviceLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">
                    Last Pushed: <strong className="text-slate-200">{lastPushed}</strong> · Last Pulled:{' '}
                    <strong className="text-slate-200">{lastPulled}</strong>
                  </p>
                </div>

                <div ref={cloudVaultTargetRef}>
                {firebaseUser ? (
                  <p className="text-[11px] text-slate-400">
                    Click the <strong className="text-[#38E8FF]">✓ Cloud Vault ({firebaseUser.email})</strong> pill above to Pull, Push, or manage your Shared Cloud Vault.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5 rounded-xl border border-white/10 bg-black/25 p-3.5">
                    <p className="text-xs font-bold text-white">Sign In or Create Cloud Account</p>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      aria-label="Email address"
                      data-tv-field="signin-email"
                      tabIndex={0}
                      data-focusable="true"
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white outline-none transition focus:border-[#00D4FF]"
                    />
                    <div className="relative">
                      <input
                        type={showAuthPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (min 6 characters)"
                        aria-label="Password"
                        data-tv-field="signin-password"
                        tabIndex={0}
                        data-focusable="true"
                        className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 pr-9 text-xs text-white outline-none transition focus:border-[#00D4FF]"
                      />
                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => setShowAuthPass((v) => !v)}
                        aria-label={showAuthPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2 rounded p-0.5 text-slate-400 hover:text-white focus:ring-2 focus:ring-[#00D4FF]"
                      >
                        {showAuthPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Press OK on a field to type · Press Back/Done when finished
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <SlantedPill
                        variant="primary"
                        tabIndex={0}
                        data-focusable="true"
                        disabled={syncing}
                        aria-disabled={syncing || !email.trim() || !password}
                        onClick={async () => {
                          if (!email.trim() || !password) {
                            setAuthError('Enter your email address and password to sign in.');
                            return;
                          }
                          setSyncing(true);
                          setAuthError(null);
                          try {
                            const signedIn = await firebaseSignIn(email, password);
                            await handlePullVault(signedIn);
                          } catch (e) {
                            setAuthError(e instanceof Error ? e.message : 'Sign-in failed');
                            setSyncing(false);
                          }
                        }}
                        className={`px-4 py-1.5 text-xs ${!email.trim() || !password ? 'opacity-70' : ''}`}
                      >
                        <span>{syncing ? 'Signing In...' : 'Sign In'}</span>
                      </SlantedPill>
                      <SlantedPill
                        variant="secondary"
                        tabIndex={0}
                        data-focusable="true"
                        disabled={syncing}
                        aria-disabled={syncing || !email.trim() || password.length < 6}
                        onClick={async () => {
                          if (!email.trim() || password.length < 6) {
                            setAuthError('Enter a valid email and a password of at least 6 characters.');
                            return;
                          }
                          setSyncing(true);
                          setAuthError(null);
                          try {
                            const created = await firebaseSignUp(email, password);
                            setCloudEmptyBannerEmail(created.email);
                            setCloudStatus(`Account created & signed in as ${created.email}.`);
                            onNotify?.(`Signed in as ${created.email}`);
                          } catch (e) {
                            setAuthError(e instanceof Error ? e.message : 'Account creation failed');
                          } finally {
                            setSyncing(false);
                          }
                        }}
                        className={`px-4 py-1.5 text-xs ${!email.trim() || password.length < 6 ? 'opacity-70' : ''}`}
                      >
                        <span>Create New User</span>
                      </SlantedPill>
                    </div>
                  </div>
                )}
                </div>
              </CurvedPanel>

              {/* Right Card: Quick-Add TV Keyboard Cards */}
              <CurvedPanel tone="subtle" className="flex flex-col gap-3 p-5">
                <div>
                  <h3 className="text-sm font-extrabold text-white">Quick-Add with TV Keyboard</h3>
                  <p className="text-[11px] text-slate-400">
                    Add or edit your media sources directly on this screen.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    {
                      title: 'IPTV Playlists',
                      desc: iptvConfig.m3uUrl || iptvConfig.xtreamHost ? 'Configured · Edit M3U / Xtream' : 'Add M3U URL or Xtream login',
                      Icon: Tv2,
                      onClick: () => setShowIptvModal(true),
                    },
                    {
                      title: 'Media Servers',
                      desc: `${Object.values(servers).filter((s) => s.serverUrl).length} configured · Emby, Jellyfin, WebDAV`,
                      Icon: Server,
                      onClick: () => setShowServerPickerModal(true),
                    },
                    {
                      title: 'Stremio Add-ons',
                      desc: `${stremioAddons.length} installed · Manifest URL`,
                      Icon: Puzzle,
                      onClick: () => {
                        setAddonStatus(null);
                        setShowAddonQuickModal(true);
                      },
                    },
                    {
                      title: 'Debrid / Metadata Keys',
                      desc: `${Object.values(debridDraft).filter((d) => d.apiKey.trim()).length} key(s) saved`,
                      Icon: KeyRound,
                      onClick: () => {
                        setDebridStatus(null);
                        setShowDebridQuickModal(true);
                      },
                    },
                  ].map((card) => (
                    <button
                      key={card.title}
                      type="button"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={card.onClick}
                      className="flex flex-col items-start gap-2 rounded-2xl border border-white/10 bg-white/5 p-3.5 text-left transition hover:border-cyan-400/50 hover:bg-white/10 focus:border-[#00E5FF] focus:outline-none focus:ring-2 focus:ring-[#00E5FF] focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-300">
                        <card.Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-extrabold text-white">{card.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{card.desc}</p>
                      </div>
                    </button>
                  ))}

                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => {
                      setPasteFeedback(null);
                      setShowPasteModal(true);
                    }}
                    className="flex items-center gap-3 rounded-2xl border border-dashed border-cyan-400/35 bg-cyan-500/5 p-3.5 text-left transition hover:border-cyan-400/70 hover:bg-cyan-500/10 focus:border-[#00E5FF] focus:outline-none focus:ring-2 focus:ring-[#00E5FF] focus-visible:ring-2 focus-visible:ring-[#00E5FF] sm:col-span-2"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-300">
                      <ClipboardPaste className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-xs font-extrabold text-white">Paste Raw JSON / Code</p>
                      <p className="text-[11px] text-slate-400">
                        Paste a fluxhub_config.json backup or enter a phone pairing code (HUB-XXX).
                      </p>
                    </div>
                  </button>
                </div>
              </CurvedPanel>
            </div>

            {qrStatus && (
              <div className="rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-4 py-2.5 text-xs font-semibold text-cyan-200">
                {qrStatus}
              </div>
            )}

            {/* Config Backup (Moved from retired Devices & backup tab) */}
            <CurvedPanel
              tone="subtle"
              className="flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div>
                <h3 className="text-sm font-extrabold text-white">Config Backup (fluxhub_config.json)</h3>
                <p className="text-xs text-slate-400">
                  Optional manual backup compatible with OmiaHub Fire TV &amp; Web.
                </p>
              </div>
              <div className="flex gap-2">
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={handleExportJson}
                  className="px-4 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export JSON</span>
                </SlantedPill>
                <SlantedPill
                  variant="primary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => importInputRef.current?.click()}
                  className="px-4 py-2 text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import JSON</span>
                </SlantedPill>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                  tabIndex={-1}
                />
              </div>
            </CurvedPanel>
          </div>
        )}

        {tab === 'devices_backup' && (
          <DevicesBackupPane
            profiles={profiles}
            activeProfileId={activeProfileId}
            servers={servers}
            iptvConfig={iptvConfig}
            stremioAddons={stremioAddons}
            debridConfigs={debridConfigs}
            smtpConfig={smtpConfig}
            onApplyImportedConfig={onApplyImportedConfig}
            onNotify={onNotify}
          />
        )}

        {tab === 'about' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-xl font-extrabold text-white">OmiaHub Web</h2>
                  <span className="omia-badge-slanted px-2.5 py-0.5 text-[10px]">
                    <span>v0.5.59 · Build 64</span>
                  </span>
                </div>
                <p className="text-xs text-slate-300">Version 0.3.34 (Aligned with OmiaHub Fire TV v0.5.59 · Build 64)</p>
                <p className="text-xs text-slate-400">
                  React + TypeScript + Vite + Tailwind CSS + hls.js · 100% Ad-Free
                </p>
              </div>
              {typeof (window as unknown as { FluxHubAndroid?: { checkForUpdates?: () => void } })
                .FluxHubAndroid?.checkForUpdates === 'function' && (
                <SlantedPill
                  variant="primary"
                  onClick={() =>
                    (
                      window as unknown as { FluxHubAndroid: { checkForUpdates: () => void } }
                    ).FluxHubAndroid.checkForUpdates()
                  }
                  className="px-4 py-2 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check for Android / Fire TV Update</span>
                </SlantedPill>
              )}
            </div>

            <CurvedPanel tone="subtle" className="p-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                Disclaimer &amp; Sources Notice
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                OmiaHub is a personal media aggregator and player interface. OmiaHub does not host,
                store, or distribute any media files. All catalogs, metadata, and playback streams come
                exclusively from user-configured sources, personal servers (Emby, Jellyfin, WebDAV),
                Xtream Codes / IPTV playlists, Stremio addons, or public metadata APIs (TMDB).
              </p>
            </CurvedPanel>

            <DownloaderCard />
          </div>
        )}
      </CurvedPanel>

      {cloudVaultModalOpen && firebaseUser && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#00D4FF]/60 bg-[#070B14]/95 shadow-[0_0_50px_rgba(0,212,255,0.22)]">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-lg font-black text-white">Shared Cloud Vault (Firebase)</h3>
                <p className="text-xs text-slate-400">Cloud Vault sync for OmiaHub</p>
              </div>
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setCloudVaultModalOpen(false)}
                aria-label="Close Cloud Vault modal"
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 [overscroll-behavior:contain]">
              <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                <div className="flex items-center gap-2 font-extrabold text-emerald-300">
                  <Check className="h-4 w-4" />
                  <span>Signed in as {firebaseUser.email}</span>
                </div>
                <p className="mt-2 text-[11px] text-emerald-100/90">
                  Private Vault:{' '}
                  <code className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
                    users/{firebaseUser.uid}/vault/default
                  </code>
                </p>
                <p className="mt-1.5 text-[11px] text-slate-200">
                  Last Pushed: <strong className="text-white">{lastPushed}</strong> · Last Pulled:{' '}
                  <strong className="text-white">{lastPulled}</strong>
                </p>
              </div>

              {cloudStatus && (
                <p className="mt-3 rounded-xl border border-[#00D4FF]/30 bg-[#00D4FF]/10 px-3 py-2 text-xs font-semibold text-cyan-200">
                  {cloudStatus}
                </p>
              )}
              {authError && (
                <p className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
                  {authError}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 px-6 py-4">
              <SlantedPill
                ref={cloudVaultPullBtnRef}
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                data-initial-focus="true"
                disabled={syncing}
                onClick={() => handlePullVault(firebaseUser)}
                className="px-4 py-2 text-xs font-extrabold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{syncing ? 'Working...' : 'Pull Now'}</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                disabled={syncing}
                onClick={() => {
                  setCloudVaultModalOpen(false);
                  void handlePushVaultWithGuard();
                }}
                className="px-4 py-2 text-xs font-bold"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Push Now</span>
              </SlantedPill>

              <SlantedPill
                variant="danger"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  firebaseSignOut();
                  setCloudVaultModalOpen(false);
                  setCloudEmptyBannerEmail(null);
                  setCloudStatus('Signed out cleanly.');
                  setAuthError(null);
                }}
                className="px-4 py-2 text-xs font-bold"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setCloudVaultModalOpen(false)}
                className="px-4 py-2 text-xs font-bold"
              >
                <span>Close</span>
              </SlantedPill>
            </div>
          </div>
        </div>
      )}

      {overwriteConfirm && firebaseUser && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal w-full max-w-md border-amber-400/40 p-6">
            <div className="mb-3 flex items-center gap-2.5 text-amber-300">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-extrabold text-white">Overwrite Cloud Vault?</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              Your cloud vault for <strong className="text-white">{firebaseUser.email}</strong> already has{' '}
              <strong className="text-cyan-300">{formatVaultCounts(overwriteConfirm.remoteSummary)}</strong>, while this device has no configured servers, IPTV, add-ons, or Debrid keys yet.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                data-focusable="true"
                onClick={() => setOverwriteConfirm(null)}
                className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-white/20 focus:ring-2 focus:ring-[#00E5FF]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-focusable="true"
                onClick={() => executePushVault(firebaseUser)}
                className="rounded-full bg-amber-400 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-300 focus:ring-2 focus:ring-white"
              >
                Overwrite Cloud Vault
              </button>
            </div>
          </div>
        </div>
      )}

      {fullQrOpen && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
        >
          <div className="omia-modal flex w-full max-w-md flex-col items-center p-6 text-center">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-cyan-300">
              Mobile Companion Pairing
            </p>
            <h3 className="mt-1 text-xl font-black text-white">Scan with Your Phone</h3>

            <div className="my-5 rounded-xl bg-white p-2.5 shadow-xl">
              {hubQrDataUrl ? (
                <img src={hubQrDataUrl} alt="Full QR Pairing Code" className="h-60 w-60 sm:h-64 sm:w-64" />
              ) : (
                <div className="flex h-60 w-60 flex-col items-center justify-center gap-2 text-xs font-bold text-slate-600">
                  <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
                  <span>Generating QR...</span>
                </div>
              )}
            </div>

            {pairingState === 'error' && pairingError && (
              <div className="mb-3 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 py-2 text-xs font-semibold text-amber-200">
                {pairingError}
              </div>
            )}

            <p className="font-mono text-3xl font-black tracking-[0.22em] text-cyan-300">
              {hubCode || 'HUB-...'}
            </p>
            <p className="mt-1 text-xs font-semibold text-slate-300">
              Expires in <span className="font-mono text-white">{formattedCountdown}</span>
            </p>

            {qrApprovedMsg ? (
              <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-4 py-1.5 text-xs font-bold text-emerald-300">
                <Check className="h-4 w-4" />
                <span>{qrApprovedMsg}</span>
              </div>
            ) : qrCountdown > 0 ? (
              <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-1.5 text-xs font-semibold text-slate-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                <span>Waiting for approval on your phone...</span>
              </div>
            ) : (
              <p className="mt-3 text-xs font-bold text-amber-300">
                Code expired. Tap Refresh QR to generate a new code.
              </p>
            )}

            <div className="mt-5 flex w-full justify-center gap-3">
              <SlantedPill
                ref={fullQrModalRefreshRef}
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={handleRefreshQr}
                className="px-5 py-2 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{pairingState === 'error' ? 'Retry' : 'Refresh QR'}</span>
              </SlantedPill>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setFullQrOpen(false)}
                className="px-5 py-2 text-xs"
              >
                <span>Back</span>
              </SlantedPill>
            </div>
          </div>
        </div>
      )}

      {showServerPickerModal && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal w-full max-w-sm p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Choose Media Server</h3>
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowServerPickerModal(false)}
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(['jellyfin', 'emby', 'webdav', 'silo'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  data-focusable="true"
                  onClick={() => {
                    setShowServerPickerModal(false);
                    setModalTarget(type);
                  }}
                  className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-left text-xs font-extrabold text-white transition hover:border-cyan-400/50 hover:bg-white/10 focus:ring-2 focus:ring-[#00E5FF]"
                >
                  <p className="capitalize">{servers[type].name}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-400">
                    {servers[type].serverUrl ? 'Configured' : 'Not set'}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showAddonQuickModal && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal w-full max-w-md p-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Quick-Add Stremio Add-on</h3>
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowAddonQuickModal(false)}
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              value={newAddonUrl}
              onChange={(e) => setNewAddonUrl(e.target.value)}
              placeholder="https://.../manifest.json"
              data-focusable="true"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs text-white outline-none focus:border-cyan-400"
            />
            {addonStatus && <p className="mt-2 text-xs font-semibold text-cyan-300">{addonStatus}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowAddonQuickModal(false)}
                className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-slate-200"
              >
                Close
              </button>
              <button
                type="button"
                data-focusable="true"
                disabled={testingAddon || !newAddonUrl.trim()}
                onClick={async () => {
                  setTestingAddon(true);
                  setAddonStatus('Testing manifest...');
                  const res = await testStremioManifest(newAddonUrl);
                  setTestingAddon(false);
                  if (!res.ok) {
                    setAddonStatus(res.error || 'Unable to load add-on manifest.');
                    return;
                  }
                  const normalized = newAddonUrl.trim();
                  if (!stremioAddons.some((a) => a.manifestUrl === normalized)) {
                    onSaveAddons([
                      ...stremioAddons,
                      {
                        id: `addon-${Date.now()}`,
                        name: res.name || 'Custom Add-on',
                        manifestUrl: normalized,
                        enabled: true,
                        version: res.version,
                      },
                    ]);
                  }
                  setNewAddonUrl('');
                  setAddonStatus(`Added ${res.name || 'add-on'}.`);
                }}
                className="rounded-full bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950 disabled:opacity-50"
              >
                {testingAddon ? 'Testing...' : 'Test & Add'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDebridQuickModal && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal max-h-[85vh] w-full max-w-lg overflow-y-auto p-6 no-scrollbar">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Debrid / Metadata Keys</h3>
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowDebridQuickModal(false)}
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {Object.values(debridDraft).map((d) => (
                <div key={d.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-white">{d.name}</span>
                    <span className="text-[10px] font-semibold text-slate-400">{d.statusText || 'Optional'}</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={d.apiKey}
                      onChange={(e) =>
                        setDebridDraft({
                          ...debridDraft,
                          [d.id]: { ...d, apiKey: e.target.value },
                        })
                      }
                      placeholder="API Key / Token"
                      data-focusable="true"
                      className="flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
                    />
                    <button
                      type="button"
                      data-focusable="true"
                      onClick={() => {
                        const hasKey = Boolean(d.apiKey.trim());
                        const next = {
                          ...debridDraft,
                          [d.id]: {
                            ...d,
                            enabled: hasKey,
                            statusText: hasKey ? 'Saved' : 'Optional',
                          },
                        };
                        setDebridDraft(next);
                        onSaveDebrid(next);
                        setDebridStatus(`Saved ${d.name}.`);
                      }}
                      className="rounded-full bg-cyan-400 px-3.5 py-1.5 text-[11px] font-extrabold text-slate-950"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {debridStatus && <p className="mt-3 text-xs font-semibold text-cyan-300">{debridStatus}</p>}
          </div>
        </div>
      )}

      {showPasteModal && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal w-full max-w-md p-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Paste Raw JSON / Code</h3>
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowPasteModal(false)}
                className="rounded-full bg-white/10 p-1.5 text-slate-300 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={5}
              value={pasteInput}
              onChange={(e) => setPasteInput(e.target.value)}
              placeholder='Paste fluxhub_config.json or a code like HUB-7K4'
              data-focusable="true"
              className="w-full rounded-xl border border-white/15 bg-black/30 p-3 font-mono text-xs text-white outline-none focus:border-cyan-400"
            />
            {pasteFeedback && <p className="mt-2 text-xs font-semibold text-cyan-300">{pasteFeedback}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                data-focusable="true"
                onClick={() => setShowPasteModal(false)}
                className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-slate-200"
              >
                Close
              </button>
              <button
                type="button"
                data-focusable="true"
                onClick={handleImportPastePayload}
                className="rounded-full bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950"
              >
                Import
              </button>
            </div>
          </div>
        </div>
      )}

      {modalTarget && (
        <ServerLoginModal
          serverType={modalTarget}
          initial={servers[modalTarget]}
          onSave={onSaveServer}
          onClose={() => setModalTarget(null)}
        />
      )}

      {showIptvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSaveIptv({ mode: iptvMode, m3uUrl, xtreamHost, xtreamUser, xtreamPass, epgUrl: epgUrl.trim() });
              setShowIptvModal(false);
            }}
            className="omia-modal w-full max-w-md p-6"
          >
            <h3 className="mb-3 text-lg font-extrabold text-white">IPTV VOD / Live TV Configuration</h3>
            <div className="mb-3 flex gap-2">
              {(['m3u', 'xtream'] as const).map((m) => (
                <SlantedPill
                  key={m}
                  active={iptvMode === m}
                  onClick={() => setIptvMode(m)}
                  className="px-3.5 py-1 text-xs font-bold"
                >
                  <span>{m === 'm3u' ? 'M3U URL' : 'Xtream Codes'}</span>
                </SlantedPill>
              ))}
            </div>
            <div className="flex flex-col gap-2.5">
              {iptvMode === 'm3u' ? (
                <label className="text-xs font-semibold text-slate-300">
                  Server / M3U Playlist URL
                  <input
                    value={m3uUrl}
                    onChange={(e) => setM3uUrl(e.target.value)}
                    placeholder="https://.../playlist.m3u"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                  />
                </label>
              ) : (
                <label className="text-xs font-semibold text-slate-300">
                  Server URL
                  <input
                    value={xtreamHost}
                    onChange={(e) => setXtreamHost(e.target.value)}
                    placeholder="http://server:port"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                  />
                </label>
              )}
              <label className="text-xs font-semibold text-slate-300">
                Username
                <input
                  value={xtreamUser}
                  onChange={(e) => setXtreamUser(e.target.value)}
                  placeholder={iptvMode === 'm3u' ? 'Username (optional for M3U)' : 'Username'}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
              <label className="text-xs font-semibold text-slate-300">
                Password
                <div className="relative mt-1">
                  <input
                    type={iptvPassVisible ? 'text' : 'password'}
                    value={xtreamPass}
                    onChange={(e) => setXtreamPass(e.target.value)}
                    placeholder={iptvMode === 'm3u' ? 'Password (optional for M3U)' : 'Password'}
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 pr-10 text-sm text-white outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => setIptvPassVisible(!iptvPassVisible)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-white"
                  >
                    {iptvPassVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
              <label className="text-xs font-semibold text-slate-300">
                EPG URL (Optional)
                <input
                  value={epgUrl}
                  onChange={(e) => setEpgUrl(e.target.value)}
                  placeholder={
                    iptvMode === 'xtream'
                      ? 'Auto: /xmltv.php?username=...&password=...'
                      : 'https://.../epg.xml'
                  }
                  className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
            </div>

            {iptvTestResult && (
              <div
                className={`mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
                  iptvTestResult.ok
                    ? 'border border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                    : 'border border-rose-400/30 bg-rose-500/15 text-rose-300'
                }`}
              >
                {iptvTestResult.text}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <SlantedPill
                variant="secondary"
                disabled={iptvTesting}
                onClick={async () => {
                  setIptvTesting(true);
                  const res = await testIptvConnection({
                    mode: iptvMode,
                    m3uUrl,
                    xtreamHost,
                    xtreamUser,
                    xtreamPass,
                  });
                  setIptvTesting(false);
                  setIptvTestResult({ ok: res.ok, text: res.message });
                }}
                className="px-4 py-2 text-xs"
              >
                <span>{iptvTesting ? 'Testing...' : 'Test Connection'}</span>
              </SlantedPill>

              <div className="flex gap-2">
                <SlantedPill
                  variant="secondary"
                  onClick={() => setShowIptvModal(false)}
                  className="px-4 py-2 text-xs"
                >
                  <span>Cancel</span>
                </SlantedPill>
                <SlantedPill
                  type="submit"
                  variant="primary"
                  className="px-5 py-2 text-xs"
                >
                  <span>Save</span>
                </SlantedPill>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
