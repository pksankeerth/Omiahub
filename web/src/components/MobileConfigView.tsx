import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  Loader2,
  Plus,
  Puzzle,
  Send,
  Server,
  Trash2,
  Tv2,
} from 'lucide-react';
import {
  DebridConfig,
  DebridServiceId,
  IptvConfig,
  ServerConnection,
  ServerType,
  StremioAddonConfig,
} from '../types';
import {
  defaultDebridMap,
  exportMasterConfigJson,
  importMasterConfigJson,
  loadLocalDebrid,
  loadLocalIptv,
  loadLocalServers,
  loadLocalStremioAddons,
  pullPairingSession,
  pushPairingSessionToTv,
} from '../services/firebaseSync';
import { SlantedPill } from './SlantedUi';

function extractInitialCodeFromUrl(): string {
  try {
    const search = new URLSearchParams(window.location.search);
    const direct = search.get('code') || search.get('linkPin') || search.get('pin') || '';
    if (direct.trim()) return direct.trim().toUpperCase();

    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const hs = new URLSearchParams(hash.slice(qIdx + 1));
      const hCode = hs.get('code') || hs.get('linkPin') || hs.get('pin') || '';
      if (hCode.trim()) return hCode.trim().toUpperCase();
    }
  } catch {
    // ignore URL parse errors
  }
  return '';
}

function createEmptyServers(): Record<ServerType, ServerConnection> {
  return {
    emby: { type: 'emby', name: 'Emby', serverUrl: '', username: '', password: '', connected: false },
    jellyfin: { type: 'jellyfin', name: 'Jellyfin', serverUrl: '', username: '', password: '', connected: false },
    webdav: { type: 'webdav', name: 'WebDAV', serverUrl: '', username: '', password: '', connected: false },
    silo: { type: 'silo', name: 'Silo', serverUrl: '', username: '', password: '', connected: false },
  };
}

export const MobileConfigView: React.FC = () => {
  const [codeInput, setCodeInput] = useState<string>(() => extractInitialCodeFromUrl());
  const [connectedCode, setConnectedCode] = useState<string>('');
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [iptv, setIptv] = useState<IptvConfig>(() => loadLocalIptv());
  const [servers, setServers] = useState<Record<ServerType, ServerConnection>>(() => {
    const loaded = loadLocalServers();
    return { ...createEmptyServers(), ...loaded };
  });
  const [addons, setAddons] = useState<StremioAddonConfig[]>(() => loadLocalStremioAddons());
  const [newAddonUrl, setNewAddonUrl] = useState('');
  const [debrid, setDebrid] = useState<Record<DebridServiceId, DebridConfig>>(() => ({
    ...defaultDebridMap(),
    ...loadLocalDebrid(),
  }));
  const [tmdbKey, setTmdbKey] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [rawJson, setRawJson] = useState('');

  const handleConnect = async (targetCode: string) => {
    const clean = targetCode.trim().toUpperCase();
    if (clean.length < 4) {
      setFeedback({ ok: false, text: 'Enter the 6-character code shown on your TV (e.g. HUB-7K4).' });
      return;
    }
    setConnecting(true);
    setFeedback(null);
    try {
      const existing = await pullPairingSession(clean);
      if (existing && existing.trim().startsWith('{')) {
        const imported = importMasterConfigJson(existing, servers, iptv, addons, debrid);
        setServers(imported.servers);
        setIptv(imported.iptv);
        setAddons(imported.addons);
        setDebrid(imported.debrid);
        try {
          const parsed = JSON.parse(existing) as { secrets?: Record<string, string> };
          if (parsed.secrets?.tmdb_api_key) setTmdbKey(parsed.secrets.tmdb_api_key);
          if (parsed.secrets?.gemini_api_key) setGeminiKey(parsed.secrets.gemini_api_key);
        } catch {
          // ignore optional metadata secrets
        }
      }
      setConnectedCode(clean);
      setFeedback({ ok: true, text: `Connected to TV session ${clean}. Edit sources and tap Save & Sync to TV.` });
    } catch (err) {
      setConnectedCode(clean);
      setFeedback({
        ok: true,
        text: err instanceof Error ? `Ready for ${clean} (${err.message}).` : `Ready for ${clean}.`,
      });
    } finally {
      setConnecting(false);
    }
  };

  useEffect(() => {
    const initial = extractInitialCodeFromUrl();
    if (initial) {
      void handleConnect(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMergeRawJson = () => {
    const text = rawJson.trim();
    if (!text.startsWith('{')) {
      setFeedback({ ok: false, text: 'Paste a valid JSON backup object starting with {.' });
      return;
    }
    try {
      const imported = importMasterConfigJson(text, servers, iptv, addons, debrid);
      setServers(imported.servers);
      setIptv(imported.iptv);
      setAddons(imported.addons);
      setDebrid(imported.debrid);
      setRawJson('');
      setFeedback({ ok: true, text: `Merged ${imported.importedCount} item(s) from pasted JSON.` });
    } catch {
      setFeedback({ ok: false, text: 'Invalid JSON syntax. Please check and try again.' });
    }
  };

  const handleSaveAndSyncToTv = async () => {
    if (!connectedCode) return;
    setSyncing(true);
    setFeedback(null);
    try {
      const baseJson = exportMasterConfigJson(servers, iptv, addons, debrid);
      const parsed = JSON.parse(baseJson) as {
        providers?: unknown[];
        secrets?: Record<string, string>;
        [key: string]: unknown;
      };
      const secrets = { ...(parsed.secrets || {}) };
      if (tmdbKey.trim()) secrets.tmdb_api_key = tmdbKey.trim();
      if (geminiKey.trim()) secrets.gemini_api_key = geminiKey.trim();
      parsed.secrets = secrets;
      await pushPairingSessionToTv(connectedCode, JSON.stringify(parsed));
      setFeedback({
        ok: true,
        text: `Synced to TV (${connectedCode})! Check your TV screen for confirmation.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to sync configuration to TV.',
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#070B14] text-white">
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 pb-28 pt-6">
        {/* Clean Mobile Header */}
        <header className="flex items-center gap-3 rounded-2xl border border-[#00D4FF]/30 bg-white/[0.04] p-4 backdrop-blur-xl">
          <img
            src="/omiahub-logo.png"
            alt="OmiaHub"
            className="h-11 w-11 rounded-2xl object-contain ring-1 ring-white/15"
          />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-black tracking-tight text-white">
              OmiaHub Companion Configurator
            </h1>
            <p className="text-xs text-slate-400">
              {connectedCode
                ? `Linked to TV code ${connectedCode}`
                : 'Enter your TV pairing code to configure sources from your phone.'}
            </p>
          </div>
        </header>

        {feedback && (
          <div
            className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
              feedback.ok
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
            }`}
          >
            {feedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Code Entry Card when not yet connected */}
        {!connectedCode ? (
          <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-5">
            <label className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
              TV Pairing Code
            </label>
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              maxLength={8}
              placeholder="HUB-7K4"
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-center font-mono text-2xl font-black tracking-[0.2em] text-cyan-300 outline-none focus:border-[#00D4FF]"
            />
            <SlantedPill
              variant="primary"
              disabled={connecting || codeInput.trim().length < 4}
              onClick={() => handleConnect(codeInput)}
              className="w-full py-3 text-sm font-extrabold"
            >
              {connecting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{connecting ? 'Connecting...' : 'Connect'}</span>
            </SlantedPill>
          </section>
        ) : (
          <>
            {/* 1. IPTV Playlists */}
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center gap-2">
                <Tv2 className="h-4 w-4 text-[#00D4FF]" />
                <h2 className="text-sm font-extrabold text-white">IPTV Playlists</h2>
              </div>
              <div className="flex gap-2">
                {(['m3u', 'xtream'] as const).map((m) => (
                  <SlantedPill
                    key={m}
                    active={iptv.mode === m}
                    onClick={() => setIptv({ ...iptv, mode: m })}
                    className="px-3.5 py-1.5 text-xs font-bold"
                  >
                    <span>{m === 'm3u' ? 'M3U URL' : 'Xtream Codes'}</span>
                  </SlantedPill>
                ))}
              </div>
              {iptv.mode === 'm3u' ? (
                <input
                  value={iptv.m3uUrl}
                  onChange={(e) => setIptv({ ...iptv, m3uUrl: e.target.value })}
                  placeholder="https://.../playlist.m3u"
                  className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00D4FF]"
                />
              ) : (
                <>
                  <input
                    value={iptv.xtreamHost}
                    onChange={(e) => setIptv({ ...iptv, xtreamHost: e.target.value })}
                    placeholder="http://server:port"
                    className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00D4FF]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={iptv.xtreamUser}
                      onChange={(e) => setIptv({ ...iptv, xtreamUser: e.target.value })}
                      placeholder="Username"
                      className="rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00D4FF]"
                    />
                    <input
                      type="password"
                      value={iptv.xtreamPass}
                      onChange={(e) => setIptv({ ...iptv, xtreamPass: e.target.value })}
                      placeholder="Password"
                      className="rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00D4FF]"
                    />
                  </div>
                </>
              )}
              <input
                value={iptv.epgUrl || ''}
                onChange={(e) => setIptv({ ...iptv, epgUrl: e.target.value })}
                placeholder="EPG URL (optional)"
                className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2.5 text-xs text-white outline-none focus:border-[#00D4FF]"
              />
            </section>

            {/* 2. Media Servers */}
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#00D4FF]" />
                <h2 className="text-sm font-extrabold text-white">Media Servers</h2>
              </div>
              {(['emby', 'jellyfin', 'webdav', 'silo'] as const).map((type) => {
                const s = servers[type];
                return (
                  <div key={type} className="rounded-xl border border-white/10 bg-black/25 p-3">
                    <p className="mb-2 text-xs font-extrabold capitalize text-slate-200">{s.name}</p>
                    <div className="flex flex-col gap-2">
                      <input
                        value={s.serverUrl}
                        onChange={(e) =>
                          setServers({
                            ...servers,
                            [type]: {
                              ...s,
                              serverUrl: e.target.value,
                              connected: Boolean(e.target.value.trim()),
                            },
                          })
                        }
                        placeholder="https://server.example.com"
                        className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          value={s.username}
                          onChange={(e) =>
                            setServers({ ...servers, [type]: { ...s, username: e.target.value } })
                          }
                          placeholder="Username"
                          className="rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                        />
                        <input
                          type="password"
                          value={s.password}
                          onChange={(e) =>
                            setServers({ ...servers, [type]: { ...s, password: e.target.value } })
                          }
                          placeholder="Password / Token"
                          className="rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>

            {/* 3. Add-ons */}
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center gap-2">
                <Puzzle className="h-4 w-4 text-[#00D4FF]" />
                <h2 className="text-sm font-extrabold text-white">Add-ons ({addons.length})</h2>
              </div>
              <div className="flex gap-2">
                <input
                  value={newAddonUrl}
                  onChange={(e) => setNewAddonUrl(e.target.value)}
                  placeholder="https://.../manifest.json"
                  className="flex-1 rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                />
                <SlantedPill
                  variant="primary"
                  onClick={() => {
                    const clean = newAddonUrl.trim();
                    if (!clean.startsWith('http')) return;
                    if (!addons.some((a) => a.manifestUrl === clean)) {
                      setAddons([
                        ...addons,
                        {
                          id: `addon-${Date.now()}`,
                          name: 'Custom Add-on',
                          manifestUrl: clean,
                          enabled: true,
                        },
                      ]);
                    }
                    setNewAddonUrl('');
                  }}
                  className="px-3.5 py-2 text-xs font-extrabold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </SlantedPill>
              </div>
              {addons.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs"
                >
                  <span className="truncate text-slate-200">{a.manifestUrl}</span>
                  <button
                    type="button"
                    onClick={() => setAddons(addons.filter((x) => x.id !== a.id))}
                    className="rounded-lg bg-rose-500/20 p-1.5 text-rose-300"
                    aria-label="Remove add-on"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </section>

            {/* 4. Debrid / Metadata / Cloud Keys */}
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#00D4FF]" />
                <h2 className="text-sm font-extrabold text-white">
                  Debrid / Metadata / Cloud Keys
                </h2>
              </div>
              {Object.values(debrid).map((d) => (
                <label key={d.id} className="flex flex-col gap-1 text-[11px] font-bold text-slate-300">
                  {d.name}
                  <input
                    type="password"
                    value={d.apiKey}
                    onChange={(e) =>
                      setDebrid({
                        ...debrid,
                        [d.id]: {
                          ...d,
                          apiKey: e.target.value,
                          enabled: Boolean(e.target.value.trim()),
                        },
                      })
                    }
                    placeholder={`${d.name} API Key`}
                    className="rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-xs font-normal text-white outline-none focus:border-[#00D4FF]"
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-300">
                TMDB API Key / Read Token
                <input
                  type="password"
                  value={tmdbKey}
                  onChange={(e) => setTmdbKey(e.target.value)}
                  placeholder="Optional TMDB key"
                  className="rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-xs font-normal text-white outline-none focus:border-[#00D4FF]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-300">
                Gemini API Key (OM AI Voice Agent)
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="Optional Gemini API key"
                  className="rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-xs font-normal text-white outline-none focus:border-[#00D4FF]"
                />
              </label>
            </section>

            {/* 5. Paste Raw JSON */}
            <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center gap-2">
                <ClipboardPaste className="h-4 w-4 text-[#00D4FF]" />
                <h2 className="text-sm font-extrabold text-white">Paste Raw JSON</h2>
              </div>
              <textarea
                rows={4}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                placeholder='{"providers": [...], "secrets": {...}}'
                className="w-full rounded-xl border border-white/15 bg-black/35 p-3 font-mono text-xs text-white outline-none focus:border-[#00D4FF]"
              />
              <SlantedPill
                variant="secondary"
                disabled={!rawJson.trim()}
                onClick={handleMergeRawJson}
                className="self-end px-4 py-2 text-xs font-bold"
              >
                <span>Import JSON</span>
              </SlantedPill>
            </section>
          </>
        )}
      </div>

      {/* Sticky Bottom Save & Sync CTA */}
      {connectedCode && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#070B14]/95 px-4 py-3 backdrop-blur-xl">
          <div className="mx-auto max-w-xl">
            <SlantedPill
              variant="primary"
              disabled={syncing}
              onClick={handleSaveAndSyncToTv}
              className="w-full py-3 text-sm font-black"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{syncing ? 'Syncing to TV...' : 'Save & Sync to TV'}</span>
            </SlantedPill>
          </div>
        </div>
      )}
    </div>
  );
};
