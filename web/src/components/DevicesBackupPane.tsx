import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  HardDrive,
  Link2,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  Wifi,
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
  applyNonStateBackupParts,
  BackupPayload,
  BackupPreset,
  BackupPreviewSummary,
  buildBackupPayload,
  LanSyncSettings,
  loadLanSyncSettings,
  loadSafetyBackup,
  parseBackupPreview,
  saveLanSyncSettings,
  saveSafetyBackup,
} from '../services/backupSyncService';
import { CurvedPanel, SlantedPill, SlantedToggle } from './SlantedUi';

interface DevicesBackupPaneProps {
  profiles: FloxProfile[];
  activeProfileId: string;
  servers: Record<ServerType, ServerConnection>;
  iptvConfig: IptvConfig;
  stremioAddons: StremioAddonConfig[];
  debridConfigs: Record<DebridServiceId, DebridConfig>;
  smtpConfig: SmtpConfig;
  onApplyImportedConfig: (
    servers: Record<ServerType, ServerConnection>,
    iptv: IptvConfig,
    addons: StremioAddonConfig[],
    debrid: Record<DebridServiceId, DebridConfig>,
    profiles?: FloxProfile[],
    activeProfileId?: string,
    smtp?: SmtpConfig
  ) => void;
  onNotify?: (msg: string) => void;
}

interface LanBubbleStatus {
  running: boolean;
  deviceName: string;
  lanIp: string;
  port: number;
  discoveryPort: number;
  code: string;
  deepLink: string;
}

interface DiscoveredPeer {
  deviceName: string;
  lanIp: string;
  port: number;
  code?: string;
}

function getBridge() {
  const win = window as unknown as {
    AndroidBridge?: {
      startLanBubble?: (name: string, payloadJson: string, discover: boolean) => string;
      stopLanBubble?: () => void;
      getLanBubbleStatus?: () => string;
      discoverLanPeers?: () => string;
      pushLanBubble?: (hostPort: string, code: string, payloadJson: string) => string;
      startBackupQrServer?: (backupJson: string) => string;
      stopBackupQrServer?: () => void;
    };
  };
  return win.AndroidBridge;
}

export const DevicesBackupPane: React.FC<DevicesBackupPaneProps> = ({
  profiles,
  activeProfileId,
  servers,
  iptvConfig,
  stremioAddons,
  debridConfigs,
  smtpConfig,
  onApplyImportedConfig,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'lan_sync' | 'backup_restore'>('lan_sync');
  const [lanSettings, setLanSettings] = useState<LanSyncSettings>(() => loadLanSyncSettings());
  const [bubbleStatus, setBubbleStatus] = useState<LanBubbleStatus | null>(null);
  const [bubbleQrDataUrl, setBubbleQrDataUrl] = useState<string>('');
  const [peers, setPeers] = useState<DiscoveredPeer[]>([]);
  const [manualHostPort, setManualHostPort] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [lanStatusMsg, setLanStatusMsg] = useState<string | null>(null);

  const [preset, setPreset] = useState<BackupPreset>('full_no_keys');
  const [browserQrOpen, setBrowserQrOpen] = useState(false);
  const [browserQrUrl, setBrowserQrUrl] = useState('');
  const [browserQrDataUrl, setBrowserQrDataUrl] = useState('');
  const [restorePreview, setRestorePreview] = useState<BackupPreviewSummary | null>(null);
  const [backupStatusMsg, setBackupStatusMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentFullPayload = useMemo(
    () =>
      buildBackupPayload({
        preset: 'all_plus_keys',
        profiles,
        activeProfileId,
        servers,
        iptvConfig,
        stremioAddons,
        debridConfigs,
        smtpConfig,
      }),
    [profiles, activeProfileId, servers, iptvConfig, stremioAddons, debridConfigs, smtpConfig]
  );

  const selectedBackupPayload = useMemo(
    () =>
      buildBackupPayload({
        preset,
        profiles,
        activeProfileId,
        servers,
        iptvConfig,
        stremioAddons,
        debridConfigs,
        smtpConfig,
      }),
    [preset, profiles, activeProfileId, servers, iptvConfig, stremioAddons, debridConfigs, smtpConfig]
  );

  const updateLanSettings = (next: LanSyncSettings) => {
    setLanSettings(next);
    saveLanSyncSettings(next);
  };

  // Listen for incoming LAN Bubble Sync & Browser QR uploads from AndroidBridge
  useEffect(() => {
    const win = window as unknown as {
      __omiahubLanSyncReceived?: (json: string) => void;
      __omiahubBackupUploaded?: (json: string) => void;
    };
    win.__omiahubLanSyncReceived = (json: string) => {
      const preview = parseBackupPreview(json);
      if (preview.valid && preview.payload) {
        setRestorePreview(preview);
        setLanStatusMsg('Incoming LAN Bubble sync received! Review & apply below.');
        onNotify?.('LAN Bubble sync received — review preview to apply.');
      }
    };
    win.__omiahubBackupUploaded = (json: string) => {
      setBrowserQrOpen(false);
      const preview = parseBackupPreview(json);
      setRestorePreview(preview);
      onNotify?.('Backup uploaded via Browser QR! Review Safe Restore preview.');
    };
    return () => {
      delete win.__omiahubLanSyncReceived;
      delete win.__omiahubBackupUploaded;
    };
  }, [onNotify]);

  const handleCreateBubble = () => {
    const bridge = getBridge();
    const json = JSON.stringify(currentFullPayload);
    if (bridge?.startLanBubble) {
      const raw = bridge.startLanBubble(lanSettings.deviceName, json, lanSettings.findDevicesOnWifi);
      try {
        const parsed = JSON.parse(raw) as LanBubbleStatus & { error?: string };
        if (parsed.error) {
          setLanStatusMsg(parsed.error);
          return;
        }
        setBubbleStatus(parsed);
        setLanStatusMsg(
          `Bubble active on ${parsed.lanIp}:${parsed.port} (Discovery UDP ${parsed.discoveryPort}) · Code ${parsed.code}`
        );
        QRCode.toDataURL(parsed.deepLink, { width: 220, margin: 1 }).then(setBubbleQrDataUrl);
      } catch {
        setLanStatusMsg('Unable to start LAN Bubble.');
      }
    } else {
      const fallbackCode = String(Math.floor(100000 + Math.random() * 900000));
      const fallback: LanBubbleStatus = {
        running: true,
        deviceName: lanSettings.deviceName,
        lanIp: window.location.hostname || '127.0.0.1',
        port: 47833,
        discoveryPort: 47834,
        code: fallbackCode,
        deepLink: `omiahub://bubble?host=${window.location.hostname || '127.0.0.1'}:47833&code=${fallbackCode}`,
      };
      setBubbleStatus(fallback);
      setLanStatusMsg(`Bubble ready (Ports 47833/47834) · Code ${fallbackCode}`);
      QRCode.toDataURL(fallback.deepLink, { width: 220, margin: 1 }).then(setBubbleQrDataUrl);
    }
  };

  const handleDiscoverPeers = () => {
    const bridge = getBridge();
    if (!bridge?.discoverLanPeers) {
      setLanStatusMsg('Wi-Fi peer discovery runs on Android / Fire TV devices.');
      return;
    }
    try {
      const list = JSON.parse(bridge.discoverLanPeers()) as DiscoveredPeer[];
      setPeers(Array.isArray(list) ? list : []);
      setLanStatusMsg(
        list.length > 0 ? `Found ${list.length} OmiaHub device(s) on Wi-Fi.` : 'No peers found on Wi-Fi yet.'
      );
    } catch {
      setLanStatusMsg('Peer scan failed.');
    }
  };

  const handlePushToHost = (targetHostPort: string, targetCode: string) => {
    const bridge = getBridge();
    if (!bridge?.pushLanBubble) {
      setLanStatusMsg('Direct TCP push to port 47833 requires Android / Fire TV.');
      return;
    }
    const resRaw = bridge.pushLanBubble(
      targetHostPort,
      targetCode.trim(),
      JSON.stringify(currentFullPayload)
    );
    try {
      const res = JSON.parse(resRaw) as { ok?: boolean; error?: string };
      setLanStatusMsg(res.ok ? `Synced to ${targetHostPort}!` : res.error || 'Sync failed.');
    } catch {
      setLanStatusMsg('Sync failed.');
    }
  };

  const downloadBackupJson = (filename: string) => {
    const json = JSON.stringify(selectedBackupPayload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatusMsg(`Saved ${filename}`);
  };

  const handleCopyBackupJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(selectedBackupPayload, null, 2));
      setBackupStatusMsg('Backup JSON copied to clipboard.');
    } catch {
      setBackupStatusMsg('Clipboard copy unavailable.');
    }
  };

  const handleOpenBrowserQr = () => {
    const bridge = getBridge();
    const json = JSON.stringify(selectedBackupPayload, null, 2);
    if (bridge?.startBackupQrServer) {
      const raw = bridge.startBackupQrServer(json);
      try {
        const parsed = JSON.parse(raw) as { url?: string; error?: string };
        if (parsed.url) {
          setBrowserQrUrl(parsed.url);
          QRCode.toDataURL(parsed.url, { width: 220, margin: 1 }).then(setBrowserQrDataUrl);
          setBrowserQrOpen(true);
          return;
        }
      } catch {
        // fallback below
      }
    }
    const fallbackUrl = `${window.location.origin}/?backupPreview=1`;
    setBrowserQrUrl(fallbackUrl);
    QRCode.toDataURL(fallbackUrl, { width: 220, margin: 1 }).then(setBrowserQrDataUrl);
    setBrowserQrOpen(true);
  };

  const handleApplySafeRestore = (payload: BackupPayload) => {
    saveSafetyBackup(currentFullPayload);
    applyNonStateBackupParts(payload);
    onApplyImportedConfig(
      payload.servers || servers,
      payload.iptv || iptvConfig,
      payload.addons || stremioAddons,
      payload.debrid || debridConfigs,
      payload.profiles,
      payload.activeProfileId,
      payload.smtp
    );
    setRestorePreview(null);
    setBackupStatusMsg('Safe Restore applied! Previous state saved as local safety backup.');
    onNotify?.('Safe Restore completed.');
  };

  const safetyBackup = loadSafetyBackup();

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <SlantedPill
          active={subTab === 'lan_sync'}
          tabIndex={0}
          data-focusable="true"
          onClick={() => setSubTab('lan_sync')}
          className="px-4 py-1.5 text-xs font-extrabold"
        >
          <Wifi className="h-3.5 w-3.5" />
          <span>LAN Sync</span>
        </SlantedPill>
        <SlantedPill
          active={subTab === 'backup_restore'}
          tabIndex={0}
          data-focusable="true"
          onClick={() => setSubTab('backup_restore')}
          className="px-4 py-1.5 text-xs font-extrabold"
        >
          <HardDrive className="h-3.5 w-3.5" />
          <span>Backup &amp; Restore</span>
        </SlantedPill>
      </div>

      {subTab === 'lan_sync' && (
        <div className="flex flex-col gap-4">
          <CurvedPanel tone="subtle" className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-white">LAN Bubble Sync (Ports 47833 / 47834)</h3>
                <p className="text-xs text-slate-400">
                  Sync profiles, watchlists, and preferences directly across devices on your home Wi-Fi.
                </p>
              </div>
              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={handleCreateBubble}
                className="px-4 py-2 text-xs font-extrabold"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>Create Bubble</span>
              </SlantedPill>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <span className="text-xs font-bold text-white">Sync over the home network</span>
                <SlantedToggle
                  checked={lanSettings.syncOverHomeNetwork}
                  onChange={(v) => updateLanSettings({ ...lanSettings, syncOverHomeNetwork: v })}
                  label="Sync over home network"
                />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                <span className="text-xs font-bold text-white">Find devices on the Wi-Fi</span>
                <SlantedToggle
                  checked={lanSettings.findDevicesOnWifi}
                  onChange={(v) => updateLanSettings({ ...lanSettings, findDevicesOnWifi: v })}
                  label="Find devices on Wi-Fi"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-slate-300">Device Name:</label>
              <input
                type="text"
                tabIndex={0}
                data-focusable="true"
                value={lanSettings.deviceName}
                onChange={(e) => updateLanSettings({ ...lanSettings, deviceName: e.target.value })}
                className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-[#00D4FF] focus:outline-none"
              />
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={handleDiscoverPeers}
                className="px-3.5 py-1.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Scan Wi-Fi</span>
              </SlantedPill>
            </div>

            {lanStatusMsg && (
              <p className="text-xs font-semibold text-[#38E8FF]">{lanStatusMsg}</p>
            )}
          </CurvedPanel>

          {/* Pairing Panel: Phone QR, 6-Digit Code, Deep Link, Manual host:port */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CurvedPanel tone="subtle" className="flex flex-col gap-3 p-4">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                Phone QR &amp; 6-Digit Code
              </h4>
              {bubbleStatus ? (
                <div className="flex flex-wrap items-center gap-4">
                  {bubbleQrDataUrl && (
                    <img
                      src={bubbleQrDataUrl}
                      alt="LAN Bubble QR"
                      className="h-28 w-28 rounded-xl bg-white p-1.5"
                    />
                  )}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] text-slate-400">6-Digit Code:</span>
                    <span className="text-2xl font-black tracking-[0.2em] text-[#00D4FF]">
                      {bubbleStatus.code}
                    </span>
                    <SlantedPill
                      variant="secondary"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        navigator.clipboard?.writeText(bubbleStatus.deepLink);
                        setLanStatusMsg('Copied omiahub://bubble deep link!');
                      }}
                      className="px-3 py-1 text-[11px]"
                    >
                      <Link2 className="h-3 w-3" />
                      <span>Copy omiahub://bubble</span>
                    </SlantedPill>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Tap <strong>Create Bubble</strong> above to generate a Phone QR, 6-digit code, and{' '}
                  <code>omiahub://bubble</code> link.
                </p>
              )}
            </CurvedPanel>

            <CurvedPanel tone="subtle" className="flex flex-col gap-3 p-4">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                Manual host:port Entry
              </h4>
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  tabIndex={0}
                  data-focusable="true"
                  value={manualHostPort}
                  onChange={(e) => setManualHostPort(e.target.value)}
                  placeholder="192.168.1.50:47833"
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-[#00D4FF] focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    tabIndex={0}
                    data-focusable="true"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="6-Digit Code"
                    className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-[#00D4FF] focus:outline-none"
                  />
                  <SlantedPill
                    variant="primary"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => handlePushToHost(manualHostPort, manualCode)}
                    className="px-4 py-1.5 text-xs font-extrabold"
                  >
                    <span>Push Sync</span>
                  </SlantedPill>
                </div>
              </div>
              {peers.length > 0 && (
                <div className="mt-1 flex flex-col gap-1.5">
                  {peers.map((p) => (
                    <button
                      key={`${p.lanIp}:${p.port}`}
                      type="button"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        setManualHostPort(`${p.lanIp}:${p.port}`);
                        if (p.code) setManualCode(p.code);
                      }}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white"
                    >
                      <span>{p.deviceName}</span>
                      <span className="text-[#38E8FF]">
                        {p.lanIp}:{p.port}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CurvedPanel>
          </div>

          {/* Granular Category Sync Toggles */}
          <CurvedPanel tone="subtle" className="p-4">
            <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
              Granular Sync Categories
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['profiles', 'Profiles & PINs'],
                  ['watchlists', 'Watchlist & Continue Watching'],
                  ['providerPrefs', 'Home & Provider Prefs'],
                  ['omAiTaste', 'OM AI Taste Profile'],
                  ['servers', 'Servers & IPTV'],
                  ['addonsAndDebrid', 'Addons & Debrid Keys'],
                ] as const
              ).map(([key, label]) => (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                >
                  <span className="text-xs font-semibold text-slate-200">{label}</span>
                  <SlantedToggle
                    checked={lanSettings.categories[key]}
                    onChange={(v) =>
                      updateLanSettings({
                        ...lanSettings,
                        categories: { ...lanSettings.categories, [key]: v },
                      })
                    }
                    label={label}
                  />
                </div>
              ))}
            </div>
          </CurvedPanel>
        </div>
      )}

      {subTab === 'backup_restore' && (
        <div className="flex flex-col gap-4">
          <CurvedPanel tone="subtle" className="flex flex-col gap-4 p-4">
            <div>
              <h3 className="text-sm font-extrabold text-white">Backup Presets</h3>
              <p className="text-xs text-slate-400">
                Choose how much configuration to include in your backup.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['settings', 'Settings'],
                  ['full_no_keys', 'Full (No Keys)'],
                  ['all_plus_keys', 'All + Keys'],
                ] as const
              ).map(([id, label]) => (
                <SlantedPill
                  key={id}
                  active={preset === id}
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => setPreset(id)}
                  className="px-4 py-1.5 text-xs font-extrabold"
                >
                  <span>{label}</span>
                </SlantedPill>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5">
              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={() =>
                  downloadBackupJson(
                    `omiahub_backup_${preset}_${new Date().toISOString().slice(0, 10)}.json`
                  )
                }
                className="px-4 py-2 text-xs font-extrabold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save Backup</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  const name = window.prompt(
                    'Enter backup filename:',
                    `omiahub_${preset}.json`
                  );
                  if (name) downloadBackupJson(name.endsWith('.json') ? name : `${name}.json`);
                }}
                className="px-4 py-2 text-xs"
              >
                <span>Save As...</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={handleCopyBackupJson}
                className="px-4 py-2 text-xs"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy JSON</span>
              </SlantedPill>

              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={handleOpenBrowserQr}
                className="px-4 py-2 text-xs"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Browser QR</span>
              </SlantedPill>

              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-extrabold"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Safe Restore</span>
              </SlantedPill>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                tabIndex={-1}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const text = await f.text();
                  setRestorePreview(parseBackupPreview(text));
                }}
              />
            </div>

            {backupStatusMsg && (
              <p className="text-xs font-semibold text-emerald-300">{backupStatusMsg}</p>
            )}

            {safetyBackup && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5">
                <span className="text-xs text-amber-200">
                  Automatic Safety Backup available ({new Date(safetyBackup.createdAt).toLocaleString()})
                </span>
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => handleApplySafeRestore(safetyBackup)}
                  className="px-3 py-1 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Revert Safety Backup</span>
                </SlantedPill>
              </div>
            )}
          </CurvedPanel>
        </div>
      )}

      {/* Browser QR Modal */}
      {browserQrOpen && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#00D4FF]/35 bg-[#070B14] p-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-black text-white">Browser QR · Wi-Fi Backup &amp; Restore</h3>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  getBridge()?.stopBackupQrServer?.();
                  setBrowserQrOpen(false);
                }}
                className="px-2.5 py-1 text-xs"
              >
                <X className="h-3.5 w-3.5" />
              </SlantedPill>
            </div>
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              {browserQrDataUrl && (
                <img
                  src={browserQrDataUrl}
                  alt="Browser QR"
                  className="h-44 w-44 rounded-2xl bg-white p-2"
                />
              )}
              <p className="text-xs text-slate-300">
                Scan on your phone or laptop on the same Wi-Fi to download or upload a <code>.json</code> backup.
              </p>
              <code className="max-w-full truncate rounded-lg bg-white/5 px-3 py-1 text-[11px] text-[#38E8FF]">
                {browserQrUrl}
              </code>
            </div>
          </div>
        </div>
      )}

      {/* Safe Restore Preview Modal */}
      {restorePreview && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="omia-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#00D4FF]/35 bg-[#070B14]">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#00D4FF]" />
                <h3 className="text-sm font-black text-white">Safe Restore Preview</h3>
              </div>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setRestorePreview(null)}
                className="px-2.5 py-1 text-xs"
              >
                <X className="h-3.5 w-3.5" />
              </SlantedPill>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {!restorePreview.valid || !restorePreview.payload ? (
                <p className="text-xs text-rose-300">
                  {restorePreview.error || 'Invalid backup file.'}
                </p>
              ) : (
                <div className="flex flex-col gap-2 text-xs text-slate-200">
                  <p className="text-slate-300">
                    An automatic local safety backup of your current setup will be saved before applying:
                  </p>
                  <div className="mt-1 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                    <span>Preset: <strong>{restorePreview.preset}</strong></span>
                    <span>Profiles: <strong>{restorePreview.profilesCount}</strong></span>
                    <span>Servers: <strong>{restorePreview.serversCount}</strong></span>
                    <span>Addons: <strong>{restorePreview.addonsCount}</strong></span>
                    <span>Debrid Keys: <strong>{restorePreview.debridKeysCount}</strong></span>
                    <span>Watchlist Items: <strong>{restorePreview.watchlistCount}</strong></span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex shrink-0 justify-end gap-2 border-t border-white/10 px-5 py-3">
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setRestorePreview(null)}
                className="px-4 py-1.5 text-xs"
              >
                <span>Cancel</span>
              </SlantedPill>
              {restorePreview.valid && restorePreview.payload && (
                <SlantedPill
                  variant="primary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => handleApplySafeRestore(restorePreview.payload!)}
                  className="px-4 py-1.5 text-xs font-extrabold"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Confirm Safe Restore</span>
                </SlantedPill>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
