import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DebridConfig,
  DebridServiceId,
  FloxProfile,
  IptvConfig,
  MediaItem,
  NavSection,
  ReleaseNotification,
  ServerConnection,
  ServerType,
  SmtpConfig,
  StreamCandidate,
  StremioAddonConfig,
} from './types';
import { fetchLiveCatalog, loadCachedCatalog } from './services/catalogService';
import {
  DEFAULT_MULTI_DISCOVER_FILTER,
  MultiDiscoverFilterState,
} from './services/discoverFilter';
import {
  checkReleaseNotification,
  loadLocalDebrid,
  loadLocalIptv,
  loadLocalServers,
  loadLocalSmtp,
  loadLocalStremioAddons,
  markReleaseSeen,
  observeAuth,
  pushToFirebase,
  saveLocalDebrid,
  saveLocalDownloaderCode,
  saveLocalIptv,
  saveLocalMyList,
  saveLocalServers,
  saveLocalSmtp,
  saveLocalStremioAddons,
  setCloudSyncId,
  syncWithFirebase,
  type FirebaseUser,
  type TvTransferPayload,
} from './services/firebaseSync';
import {
  filterIptvForProfile,
  filterMediaForProfile,
  getActiveProfileId,
  isRestrictedMode,
  loadProfiles,
  saveProfiles,
  setActiveProfileId,
} from './services/profileService';
import {
  fetchEmbyJellyfinHubData,
  resolveStreamsForMedia,
  selectDirectPlayBundle,
} from './services/streamResolver';
import {
  loadAllServerCatalogsFromDb,
  loadIptvCatalogFromDb,
} from './services/indexedCatalogDb';
import { LeftNavRail } from './components/LeftNavRail';
import { GlobalTopBar, resolveScreenContext } from './components/GlobalTopBar';
import { OmAiOverlay } from './components/OmAiOverlay';
import { Sparkles } from 'lucide-react';
import { maybeSpeakHomeWelcome } from './services/omAiVoiceService';
import { CategoryCatalogView } from './components/CategoryCatalogView';
import { HomeView } from './components/HomeView';
import { DiscoverView } from './components/DiscoverView';
import { SearchView } from './components/SearchView';
import { IptvVodView } from './components/IptvVodView';
import { MyMediaView } from './components/MyMediaView';
import { MediaHubView } from './components/MediaHubView';
import { ProfilesView } from './components/ProfilesView';
import { ProvidersView } from './components/ProvidersView';
import { SettingsTab, SettingsView } from './components/SettingsView';
import { DetailsModal } from './components/DetailsModal';
import { PlayerMediaContext, WebPlayerOverlay } from './components/WebPlayerOverlay';
import { PosterShelf } from './components/PosterShelf';
import { SlantedPill, StatusToast, UpdateDialog } from './components/SlantedUi';
import {
  loadProfileProviderPrefs,
  ProfileProviderPrefs,
  saveProfileProviderPrefs,
} from './services/providerPrefsService';
import { loadUiPrefs } from './services/sourcesRegistry';
import { recordOmAiSignal } from './services/omAiService';
import { installSpatialNavigation } from './utils/spatialNav';

const APP_VERSION = '0.3.33';
const ALIGNED_APP_VERSION = '0.5.58';
const ALIGNED_BUILD_NUMBER = 63;
const RESUME_PROFILE_KEY = 'fluxhub_resume_profile_v1';

interface ResumeProfilePayload {
  profileId: string;
  pinUnlocked: boolean;
  ts: number;
}

function consumeResumeProfile(): ResumeProfilePayload | null {
  try {
    const raw = localStorage.getItem(RESUME_PROFILE_KEY);
    if (!raw) return null;
    localStorage.removeItem(RESUME_PROFILE_KEY);
    const parsed = JSON.parse(raw) as Partial<ResumeProfilePayload>;
    if (
      typeof parsed.profileId === 'string' &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts <= 30_000
    ) {
      return {
        profileId: parsed.profileId,
        pinUnlocked: Boolean(parsed.pinUnlocked),
        ts: parsed.ts,
      };
    }
  } catch {
    // ignore malformed resume payload
  }
  return null;
}

export function App() {
  const [resumeState] = useState<ResumeProfilePayload | null>(() => consumeResumeProfile());
  const [profiles, setProfiles] = useState<FloxProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileIdState] = useState<string>(
    () => resumeState?.profileId || getActiveProfileId()
  );
  const [pinUnlocked, setPinUnlocked] = useState<boolean>(() => Boolean(resumeState?.pinUnlocked));
  const [showSplash, setShowSplash] = useState<boolean>(() => !resumeState);
  const [showProfileSwitcher, setShowProfileSwitcher] = useState<boolean>(() => {
    if (resumeState) return false;
    const loaded = loadProfiles();
    return loaded.length > 1 || loaded.some((p) => p.hasPin);
  });

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0],
    [profiles, activeProfileId]
  );

  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('account');
  const [railExpanded, setRailExpanded] = useState(false);

  const [catalog, setCatalog] = useState<MediaItem[]>(() => loadCachedCatalog());
  const [connectedLibraryItems, setConnectedLibraryItems] = useState<MediaItem[]>([]);
  const [servers, setServers] = useState<Record<ServerType, ServerConnection>>(() => loadLocalServers());
  const [iptvConfig, setIptvConfig] = useState<IptvConfig>(() => loadLocalIptv());
  const [stremioAddons, setStremioAddons] = useState<StremioAddonConfig[]>(() => loadLocalStremioAddons());
  const [debridConfigs, setDebridConfigs] = useState<Record<DebridServiceId, DebridConfig>>(() => loadLocalDebrid());
  const [smtpConfig, setSmtpConfig] = useState<SmtpConfig>(() => loadLocalSmtp());
  const [discoverFilter, setDiscoverFilter] = useState<MultiDiscoverFilterState>(DEFAULT_MULTI_DISCOVER_FILTER);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [releaseBanner, setReleaseBanner] = useState<ReleaseNotification | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const dismissedUpdateKeyRef = useRef<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [providerPrefs, setProviderPrefs] = useState<ProfileProviderPrefs>(() =>
    loadProfileProviderPrefs(resumeState?.profileId || getActiveProfileId())
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [omAiOpen, setOmAiOpen] = useState(false);
  const [omAiAudioOverride, setOmAiAudioOverride] = useState<string | undefined>(undefined);
  const omAiPrevFocusRef = useRef<HTMLElement | null>(null);
  const [activePlayback, setActivePlayback] = useState<{
    title: string;
    candidate: StreamCandidate;
    queue: StreamCandidate[];
    mediaContext?: PlayerMediaContext;
  } | null>(null);

  const firstPosterRef = useRef<HTMLButtonElement | null>(null);
  const lastSyncedUidRef = useRef<string | null>(null);

  useEffect(() => {
    setProviderPrefs(loadProfileProviderPrefs(activeProfile.id));
  }, [activeProfile.id]);

  const runUpdateCheck = useCallback((forceShow = false) => {
    checkReleaseNotification(APP_VERSION, {
      nativeVersion: ALIGNED_APP_VERSION,
      nativeBuild: ALIGNED_BUILD_NUMBER,
    }).then((note) => {
      if (!note) return;
      const updateKey = `${note.version}#${note.build ?? 0}`;
      setReleaseBanner(note);
      if (
        note.isUpdateAvailable &&
        (forceShow || dismissedUpdateKeyRef.current !== updateKey)
      ) {
        setUpdateModalOpen(true);
      }
    });
  }, []);

  useEffect(() => {
    fetchLiveCatalog().then((items) => setCatalog(items));
    const timer = window.setTimeout(() => runUpdateCheck(false), 1500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runUpdateCheck(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const win = window as unknown as {
      __omiahubOnUpdateAvailable?: (payload: {
        version: string;
        build?: number;
        title?: string;
        apkUrl?: string;
        notes?: string;
      }) => void;
      __omiahubUpdateProgress?: (percent: number, status: string, error: string) => void;
    };

    win.__omiahubOnUpdateAvailable = (payload) => {
      if (!payload?.version) return;
      const highlights = payload.notes
        ? payload.notes
            .split('\n')
            .map((l) => l.replace(/^[-•*]\s*/, '').trim())
            .filter(Boolean)
            .slice(0, 6)
        : ['New OmiaHub release ready to install.'];
      setReleaseBanner({
        version: payload.version,
        build: payload.build,
        currentVersion: ALIGNED_APP_VERSION,
        currentBuild: ALIGNED_BUILD_NUMBER,
        title: payload.title || `Update Available · v${payload.version}`,
        highlights: highlights.length > 0 ? highlights : ['New OmiaHub release ready to install.'],
        apkUrl: payload.apkUrl,
        isUpdateAvailable: true,
      });
      setUpdateProgress(null);
      setUpdateStatus(null);
      setUpdateError(null);
      setUpdateModalOpen(true);
    };

    win.__omiahubUpdateProgress = (percent, status, error) => {
      setUpdateProgress(percent > 0 ? percent : null);
      setUpdateStatus(status || null);
      setUpdateError(error || null);
    };

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      delete win.__omiahubOnUpdateAvailable;
      delete win.__omiahubUpdateProgress;
    };
  }, [runUpdateCheck]);

  // TV D-pad input focus & on-demand soft keyboard are managed globally by installTvDpadInputs
  // inside installSpatialNavigation() so focusing inputs never auto-opens the keyboard or traps arrows.

  // Load IndexedDB cached PrimeHub/PrimeServe + Flix-Stream catalogs for instant Search & Discover
  useEffect(() => {
    let active = true;
    const gatherConnected = async () => {
      const gathered: MediaItem[] = [];
      const [idbServers, idbIptv, embyData, jfData] = await Promise.all([
        loadAllServerCatalogsFromDb(),
        loadIptvCatalogFromDb(),
        fetchEmbyJellyfinHubData(servers.emby),
        fetchEmbyJellyfinHubData(servers.jellyfin),
      ]);
      if (!active) return;
      gathered.push(...idbServers);
      [embyData, jfData].forEach((d) => {
        if (!d) return;
        d.latestByView.forEach((v) => gathered.push(...v.items));
      });
      filterIptvForProfile(idbIptv.items, activeProfile, pinUnlocked)
        .filter((v) => !v.isLive)
        .forEach((v) => {
          gathered.push({
            id: v.id,
            title: v.title,
            year: 2025,
            isSeries: v.isSeries,
            genres: [v.category],
            rating: 7.5,
            votes: 100,
            runtimeMinutes: 95,
            synopsis: `IPTV VOD · ${v.category}`,
            posterUrl: v.posterUrl,
            sourceName: 'IPTV VOD',
            qualityBadge: '1080p',
            streamUrl: v.streamUrl,
            contentType: v.contentType,
            xtreamSeriesId: v.xtreamSeriesId,
            xtreamVodId: v.xtreamVodId,
          });
        });
      setConnectedLibraryItems(gathered);
    };
    gatherConnected();
    return () => {
      active = false;
    };
  }, [servers.emby, servers.jellyfin, iptvConfig, activeProfile, pinUnlocked]);

  useEffect(() => {
    return observeAuth(async (user) => {
      setFirebaseUser(user);
      if (!user) {
        lastSyncedUidRef.current = null;
        return;
      }
      if (lastSyncedUidRef.current === user.uid) {
        return;
      }
      lastSyncedUidRef.current = user.uid;
      const synced = await syncWithFirebase(
        user,
        activeProfile.watchlistIds,
        servers,
        iptvConfig,
        stremioAddons,
        debridConfigs
      );
      setServers(synced.servers);
      setIptvConfig(synced.iptv);
      setStremioAddons(synced.addons);
      setDebridConfigs(synced.debrid);
    });
  }, []);

  useEffect(() => {
    if (!showSplash) return;
    const dismiss = () => setShowSplash(false);
    const timer = window.setTimeout(dismiss, 1300);
    const onKey = () => dismiss();
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [showSplash]);

  useEffect(() => {
    if (showSplash || showProfileSwitcher) return;
    if (activeSection === 'home' && activeProfile) {
      maybeSpeakHomeWelcome(activeProfile.id, activeProfile.name);
    }
  }, [activeSection, activeProfile, showProfileSwitcher, showSplash]);

  useEffect(() => {
    if (showSplash) return;
    if (!showProfileSwitcher) {
      setTimeout(() => {
        if (activeSection === 'home' && firstPosterRef.current) {
          firstPosterRef.current.focus();
          return;
        }
        const main = document.querySelector<HTMLElement>('[data-main-content="true"]');
        const target =
          main?.querySelector<HTMLElement>('[data-initial-focus="true"]') ||
          main?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [data-focusable="true"]');
        target?.focus();
      }, 60);
    } else {
      setTimeout(() => {
        const firstProfileBtn = document.querySelector<HTMLElement>('[data-profile-card="true"]');
        firstProfileBtn?.focus();
      }, 60);
    }
  }, [activeSection, showProfileSwitcher, showSplash]);

  const activeSectionRef = useRef(activeSection);
  useEffect(() => {
    activeSectionRef.current = activeSection;
  }, [activeSection]);

  useEffect(() => {
    return installSpatialNavigation({
      onExpandRail: () => setRailExpanded(true),
      onCollapseRail: () => setRailExpanded(false),
      onBackAtRoot: () => {
        if (activeSectionRef.current !== 'home') {
          setActiveSection('home');
          return 'went_home';
        }
        return 'at_home';
      },
    });
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 2200);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  const syncAll = (
    nextWatchlist: string[],
    nextServers: Record<ServerType, ServerConnection>,
    nextIptv: IptvConfig,
    nextAddons: StremioAddonConfig[],
    nextDebrid: Record<DebridServiceId, DebridConfig>
  ) => {
    if (firebaseUser) {
      pushToFirebase(firebaseUser, nextWatchlist, nextServers, nextIptv, nextAddons, nextDebrid).catch(() => undefined);
    }
  };

  const updateActiveProfileData = (updater: (p: FloxProfile) => FloxProfile) => {
    const nextProfiles = profiles.map((p) => (p.id === activeProfile.id ? updater(p) : p));
    setProfiles(nextProfiles);
    saveProfiles(nextProfiles);
    const updatedActive = nextProfiles.find((p) => p.id === activeProfile.id);
    if (updatedActive) {
      saveLocalMyList(updatedActive.watchlistIds);
      syncAll(updatedActive.watchlistIds, servers, iptvConfig, stremioAddons, debridConfigs);
    }
  };

  const handleToggleWatchlist = (item: MediaItem) => {
    const exists = activeProfile.watchlistIds.includes(item.id);
    updateActiveProfileData((p) => {
      const watchlistIds = exists
        ? p.watchlistIds.filter((id) => id !== item.id)
        : [...p.watchlistIds, item.id];
      return { ...p, watchlistIds, updatedAt: Date.now() };
    });
    setToastMessage(exists ? 'Removed from Watchlist' : 'Added to Watchlist');
  };

  const handleRecordContinueWatching = (item: MediaItem) => {
    updateActiveProfileData((p) => {
      const continueWatchingIds = [
        item.id,
        ...p.continueWatchingIds.filter((id) => id !== item.id),
      ].slice(0, 20);
      return { ...p, continueWatchingIds, updatedAt: Date.now() };
    });
  };

  const handleRemoveContinueWatching = (item: MediaItem) => {
    updateActiveProfileData((p) => ({
      ...p,
      continueWatchingIds: p.continueWatchingIds.filter((id) => id !== item.id),
      updatedAt: Date.now(),
    }));
  };

  const handleClearContinueWatching = () => {
    updateActiveProfileData((p) => ({
      ...p,
      continueWatchingIds: [],
      updatedAt: Date.now(),
    }));
  };

  const handleSaveServer = (conn: ServerConnection) => {
    const next = { ...servers, [conn.type]: conn };
    setServers(next);
    saveLocalServers(next);
    syncAll(activeProfile.watchlistIds, next, iptvConfig, stremioAddons, debridConfigs);
  };

  const handleSaveIptv = (cfg: IptvConfig) => {
    setIptvConfig(cfg);
    saveLocalIptv(cfg);
    syncAll(activeProfile.watchlistIds, servers, cfg, stremioAddons, debridConfigs);
  };

  const handleSaveAddons = (addons: StremioAddonConfig[]) => {
    setStremioAddons(addons);
    saveLocalStremioAddons(addons);
    syncAll(activeProfile.watchlistIds, servers, iptvConfig, addons, debridConfigs);
  };

  const handleSaveDebrid = (debrid: Record<DebridServiceId, DebridConfig>) => {
    setDebridConfigs(debrid);
    saveLocalDebrid(debrid);
    syncAll(activeProfile.watchlistIds, servers, iptvConfig, stremioAddons, debrid);
  };

  const handleReceiveTvSetup = useCallback((payload: TvTransferPayload) => {
    if (Array.isArray(payload.profiles) && payload.profiles.length > 0) {
      setProfiles(payload.profiles);
      saveProfiles(payload.profiles);
    }
    if (payload.activeProfileId) {
      setActiveProfileId(payload.activeProfileId);
      setActiveProfileIdState(payload.activeProfileId);
    }
    if (payload.servers) {
      setServers(payload.servers);
      saveLocalServers(payload.servers);
    }
    if (payload.iptv) {
      setIptvConfig(payload.iptv);
      saveLocalIptv(payload.iptv);
    }
    if (Array.isArray(payload.stremioAddons)) {
      setStremioAddons(payload.stremioAddons);
      saveLocalStremioAddons(payload.stremioAddons);
    }
    if (payload.debridConfigs) {
      setDebridConfigs(payload.debridConfigs);
      saveLocalDebrid(payload.debridConfigs);
    }
    if (Array.isArray(payload.watchlistIds)) {
      saveLocalMyList(payload.watchlistIds);
    }
    if (payload.syncId) {
      setCloudSyncId(payload.syncId);
    }
    if (payload.smtp) {
      setSmtpConfig(payload.smtp);
      saveLocalSmtp(payload.smtp);
    }
    if (payload.downloaderCode) {
      saveLocalDownloaderCode(payload.downloaderCode);
    }
    setToastMessage('Setup received from your mobile/tablet!');
  }, []);

  const handleApplyImportedConfig = (
    nextServers: Record<ServerType, ServerConnection>,
    nextIptv: IptvConfig,
    nextAddons: StremioAddonConfig[],
    nextDebrid: Record<DebridServiceId, DebridConfig>,
    nextProfiles?: FloxProfile[],
    nextActiveProfileId?: string,
    nextSmtp?: SmtpConfig
  ) => {
    setServers(nextServers);
    setIptvConfig(nextIptv);
    setStremioAddons(nextAddons);
    setDebridConfigs(nextDebrid);
    saveLocalServers(nextServers);
    saveLocalIptv(nextIptv);
    saveLocalStremioAddons(nextAddons);
    saveLocalDebrid(nextDebrid);
    if (nextProfiles && nextProfiles.length > 0) {
      setProfiles(nextProfiles);
      saveProfiles(nextProfiles);
    }
    if (nextActiveProfileId) {
      setActiveProfileId(nextActiveProfileId);
      setActiveProfileIdState(nextActiveProfileId);
    }
    if (nextSmtp) {
      setSmtpConfig(nextSmtp);
      saveLocalSmtp(nextSmtp);
    }
    syncAll(activeProfile.watchlistIds, nextServers, nextIptv, nextAddons, nextDebrid);
  };

  // Enforce strict profile parental/PIN filtering across all views
  const safeCatalog = useMemo(
    () => filterMediaForProfile(catalog, activeProfile, pinUnlocked),
    [catalog, activeProfile, pinUnlocked]
  );

  const crossSourceCatalog = useMemo(() => {
    const safeConnected = filterMediaForProfile(connectedLibraryItems, activeProfile, pinUnlocked);
    const map = new Map<string, MediaItem>();
    [...safeCatalog, ...safeConnected].forEach((m) => {
      if (!map.has(m.id)) map.set(m.id, m);
    });
    return Array.from(map.values());
  }, [safeCatalog, connectedLibraryItems, activeProfile, pinUnlocked]);

  const movies = useMemo(() => safeCatalog.filter((i) => !i.isSeries), [safeCatalog]);
  const series = useMemo(() => safeCatalog.filter((i) => i.isSeries), [safeCatalog]);
  const animeItems = useMemo(
    () =>
      safeCatalog.filter(
        (i) =>
          i.genres.some((g) => /anim/i.test(g)) ||
          i.languageCode === 'ja' ||
          /anime/i.test(i.sourceName)
      ),
    [safeCatalog]
  );
  const watchlistItems = useMemo(
    () => crossSourceCatalog.filter((i) => activeProfile.watchlistIds.includes(i.id)),
    [crossSourceCatalog, activeProfile.watchlistIds]
  );
  const continueWatchingItems = useMemo(
    () =>
      activeProfile.continueWatchingIds
        .map((id) => crossSourceCatalog.find((i) => i.id === id))
        .filter((x): x is MediaItem => Boolean(x)),
    [crossSourceCatalog, activeProfile.continueWatchingIds]
  );

  const launchPlayer = (
    title: string,
    candidate: StreamCandidate,
    queue: StreamCandidate[],
    mediaContext?: PlayerMediaContext
  ) => {
    const prefs = loadUiPrefs();
    const win = window as unknown as {
      AndroidBridge?: {
        playNative?: (url: string, title: string, source: string, preferredAudioLanguage?: string) => void;
      };
      FluxHubAndroid?: {
        playNative?: (url: string, title: string, source: string, preferredAudioLanguage?: string) => void;
      };
    };
    const androidBridge = win.AndroidBridge || win.FluxHubAndroid;

    if (
      (prefs.playerEngine === 'native' || prefs.playerEngine === 'auto') &&
      typeof androidBridge?.playNative === 'function'
    ) {
      let rawUrl = candidate.url;
      if (rawUrl.startsWith('/api/proxy?url=')) {
        try {
          rawUrl = decodeURIComponent(rawUrl.replace('/api/proxy?url=', ''));
        } catch {
          // keep original url
        }
      }
      androidBridge.playNative(
        rawUrl,
        title,
        candidate.sourceName,
        mediaContext?.preferredAudioLanguage || ''
      );
      return;
    }

    setActivePlayback({ title, candidate, queue, mediaContext });
  };

  const handleUpdateAndReload = useCallback(async () => {
    const win = window as unknown as {
      AndroidBridge?: { downloadAndInstallUpdate?: (apkUrl: string) => void };
      FluxHubAndroid?: { downloadAndInstallUpdate?: (apkUrl: string) => void };
    };
    const nativeDownloader =
      win.AndroidBridge?.downloadAndInstallUpdate ||
      win.FluxHubAndroid?.downloadAndInstallUpdate;

    if (typeof nativeDownloader === 'function' && releaseBanner?.apkUrl) {
      setUpdateError(null);
      setUpdateProgress(5);
      setUpdateStatus('Starting APK download...');
      nativeDownloader(releaseBanner.apkUrl);
      return;
    }

    markReleaseSeen(APP_VERSION);
    setUpdateModalOpen(false);
    try {
      localStorage.setItem(
        RESUME_PROFILE_KEY,
        JSON.stringify({
          profileId: activeProfile.id,
          pinUnlocked,
          ts: Date.now(),
        })
      );
    } catch {
      // ignore storage errors
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('v', String(Date.now()));
    window.location.replace(nextUrl.toString());
  }, [activeProfile.id, pinUnlocked, releaseBanner?.apkUrl]);

  const handleDismissUpdateSession = useCallback(() => {
    if (releaseBanner) {
      dismissedUpdateKeyRef.current = `${releaseBanner.version}#${releaseBanner.build ?? 0}`;
    }
    markReleaseSeen(APP_VERSION);
    setUpdateModalOpen(false);
  }, [releaseBanner]);

  const globalUpdateModal =
    updateModalOpen && releaseBanner?.isUpdateAvailable ? (
      <UpdateDialog
        release={releaseBanner}
        currentVersion={ALIGNED_APP_VERSION}
        currentBuild={ALIGNED_BUILD_NUMBER}
        downloadProgress={updateProgress}
        downloadStatus={updateStatus}
        downloadError={updateError}
        onUpdateNow={handleUpdateAndReload}
        onLater={handleDismissUpdateSession}
        onClose={handleDismissUpdateSession}
        primaryLabel="Update Now"
        laterLabel="Later"
      />
    ) : null;

  if (showSplash) {
    return (
      <button
        type="button"
        tabIndex={0}
        onClick={() => setShowSplash(false)}
        className="fixed inset-0 z-50 flex h-screen w-screen flex-col items-center justify-center bg-[#070B14] px-6 text-center outline-none"
        aria-label="Skip splash screen"
      >
        <div className="relative flex flex-col items-center">
          <div className="pointer-events-none absolute -inset-16 rounded-full bg-[radial-gradient(circle,_rgba(236,72,153,0.22)_0%,_rgba(139,92,246,0.16)_38%,_transparent_70%)] blur-2xl" />
          <img
            src="/omiahub-logo.png"
            alt="OmiaHub"
            className="relative h-24 w-24 rounded-3xl object-contain shadow-[0_0_60px_rgba(236,72,153,0.3)] ring-1 ring-white/15 sm:h-28 sm:w-28"
          />
          <h1 className="relative mt-5 text-3xl font-black tracking-wide text-white sm:text-4xl">
            Omia<span className="bg-gradient-to-r from-[#ff7a6b] via-[#f4439c] to-[#9b5cff] bg-clip-text text-transparent">Hub</span>
          </h1>
          <p className="relative mt-2.5 text-xs font-medium tracking-[0.12em] text-slate-300 sm:text-sm">
            One Vault. Every Source. Your Way.
          </p>
        </div>
      </button>
    );
  }

  if (showProfileSwitcher) {
    return (
      <>
        <ProfilesView
          profiles={profiles}
          onSelectProfile={(prof, unlocked) => {
            setActiveProfileId(prof.id);
            setActiveProfileIdState(prof.id);
            setPinUnlocked(unlocked);
            setShowProfileSwitcher(false);
            setActiveSection('home');
          }}
          onUpdateProfiles={(next) => {
            setProfiles(next);
            saveProfiles(next);
          }}
        />
        {globalUpdateModal}
      </>
    );
  }

  return (
    <div className="relative flex h-screen w-screen overflow-hidden">
      <LeftNavRail
        activeSection={activeSection}
        activeProfile={activeProfile}
        expanded={railExpanded}
        onExpandChange={setRailExpanded}
        onSelect={(sec) => {
          setActiveSection(sec);
          setRailExpanded(false);
        }}
        onSwitchProfile={() => {
          setRailExpanded(false);
          setShowProfileSwitcher(true);
        }}
        onExitRailRight={() => firstPosterRef.current?.focus()}
      />

      <main data-main-content="true" className="flex flex-1 flex-col overflow-hidden">
        {activeSection !== 'settings' && (
          <GlobalTopBar
            activeSection={activeSection}
            activeProfile={activeProfile}
            onSelectSection={(sec) => {
              setActiveSection(sec);
              setRailExpanded(false);
            }}
            onOpenOmAi={() => {
              omAiPrevFocusRef.current = document.activeElement as HTMLElement | null;
              setOmAiOpen(true);
            }}
            onSwitchProfile={() => {
              setRailExpanded(false);
              setShowProfileSwitcher(true);
            }}
          />
        )}

        <div className="min-h-0 flex-1 overflow-hidden">
        {activeSection === 'search' && (
          <SearchView
            catalog={crossSourceCatalog}
            activeProfile={activeProfile}
            pinUnlocked={pinUnlocked}
            watchlistIds={activeProfile.watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'home' && (
          <HomeView
            movies={movies}
            series={series}
            continueWatching={continueWatchingItems}
            watchlist={watchlistItems}
            watchlistIds={activeProfile.watchlistIds}
            providerPrefs={providerPrefs}
            firstPosterRef={firstPosterRef}
            onLeftAtStart={() => setRailExpanded(true)}
            onToggleWatchlist={handleToggleWatchlist}
            onRemoveContinueWatching={handleRemoveContinueWatching}
            onClearContinueWatching={handleClearContinueWatching}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'movies' && (
          <CategoryCatalogView
            title="Movies"
            items={movies}
            watchlistIds={activeProfile.watchlistIds}
            firstPosterRef={firstPosterRef}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'series' && (
          <CategoryCatalogView
            title="Series"
            items={series}
            watchlistIds={activeProfile.watchlistIds}
            firstPosterRef={firstPosterRef}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'anime' && (
          <CategoryCatalogView
            title="Anime"
            items={animeItems}
            watchlistIds={activeProfile.watchlistIds}
            firstPosterRef={firstPosterRef}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'providers' && (
          <ProvidersView
            activeProfile={activeProfile}
            prefs={providerPrefs}
            onUpdatePrefs={(next) => {
              setProviderPrefs(next);
              saveProfileProviderPrefs(activeProfile.id, next);
            }}
          />
        )}

        {activeSection === 'iptv_vod' && (
          <IptvVodView
            iptvConfig={iptvConfig}
            activeProfile={activeProfile}
            pinUnlocked={pinUnlocked}
            watchlistIds={activeProfile.watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            onSaveIptv={handleSaveIptv}
            onSelectMedia={setSelectedMedia}
            onPlayLiveChannel={(ch) => {
              const cand: StreamCandidate = {
                id: ch.id,
                title: ch.title,
                url: ch.streamUrl,
                sourceName: `IPTV · ${ch.category}`,
                qualityLabel: '1080p',
                editionLabel: 'Live TV',
                audioFormat: 'Live',
                fileSizeLabel: 'Stream',
                latencyMs: 50,
                isHls: ch.streamUrl.toLowerCase().includes('.m3u8'),
              };
              launchPlayer(ch.title, cand, [cand]);
            }}
          />
        )}

        {activeSection === 'my_media' && (
          <MyMediaView
            servers={servers}
            activeProfile={activeProfile}
            pinUnlocked={pinUnlocked}
            watchlistIds={activeProfile.watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            onSaveServer={handleSaveServer}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'discover' && (
          <DiscoverView
            catalog={crossSourceCatalog}
            activeProfile={activeProfile}
            pinUnlocked={pinUnlocked}
            watchlistIds={activeProfile.watchlistIds}
            filterState={discoverFilter}
            onFilterChange={setDiscoverFilter}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectMedia={setSelectedMedia}
          />
        )}

        {activeSection === 'watchlist' && (
          <div className="flex h-full flex-col gap-4 overflow-y-auto px-5 pb-12 pt-5 no-scrollbar">
            <h1 className="text-2xl font-extrabold text-white">
              Watchlist · {activeProfile.name} ({watchlistItems.length})
            </h1>
            {watchlistItems.length === 0 ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-slate-400">
                  No titles saved yet. Hover any poster or open Details to click + Watchlist.
                </p>
                <SlantedPill
                  variant="primary"
                  data-initial-focus="true"
                  data-focusable="true"
                  onClick={() => setActiveSection('discover')}
                  className="px-5 py-2 text-xs"
                >
                  <span>Browse Discover</span>
                </SlantedPill>
              </div>
            ) : (
              <PosterShelf
                title="Saved Titles"
                items={watchlistItems}
                watchlistIds={activeProfile.watchlistIds}
                onToggleWatchlist={handleToggleWatchlist}
                onSelect={setSelectedMedia}
              />
            )}
          </div>
        )}

        {activeSection === 'media_hub' && (
          <MediaHubView
            profiles={profiles}
            activeProfileId={activeProfile.id}
            watchlistIds={activeProfile.watchlistIds}
            smtpConfig={smtpConfig}
            servers={servers}
            iptvConfig={iptvConfig}
            stremioAddons={stremioAddons}
            debridConfigs={debridConfigs}
            onSaveAddons={handleSaveAddons}
            onSaveDebrid={handleSaveDebrid}
            onApplyImportedConfig={handleApplyImportedConfig}
            onReceiveTvSetup={handleReceiveTvSetup}
          />
        )}

        {activeSection === 'settings' && (
          <SettingsView
            initialTab={settingsTab}
            profiles={profiles}
            activeProfileId={activeProfile.id}
            watchlistIds={activeProfile.watchlistIds}
            servers={servers}
            iptvConfig={iptvConfig}
            stremioAddons={stremioAddons}
            debridConfigs={debridConfigs}
            smtpConfig={smtpConfig}
            firebaseUser={firebaseUser}
            onSaveServer={handleSaveServer}
            onSaveIptv={handleSaveIptv}
            onSaveAddons={handleSaveAddons}
            onSaveDebrid={handleSaveDebrid}
            onSaveSmtp={(cfg) => {
              setSmtpConfig(cfg);
              saveLocalSmtp(cfg);
            }}
            onOpenProfiles={() => setShowProfileSwitcher(true)}
            onUpdateActiveProfileAudioLanguage={(lang) => {
              const nextProfiles = profiles.map((p) =>
                p.id === activeProfile.id
                  ? { ...p, preferredAudioLanguage: lang, updatedAt: Date.now() }
                  : p
              );
              setProfiles(nextProfiles);
              saveProfiles(nextProfiles);
            }}
            onApplyImportedConfig={handleApplyImportedConfig}
            onReceiveTvSetup={handleReceiveTvSetup}
            onNotify={(msg) => setToastMessage(msg)}
            onSyncNow={async () => {
              if (!firebaseUser) return;
              const synced = await syncWithFirebase(
                firebaseUser,
                activeProfile.watchlistIds,
                servers,
                iptvConfig,
                stremioAddons,
                debridConfigs
              );
              setServers(synced.servers);
              setIptvConfig(synced.iptv);
              setStremioAddons(synced.addons);
              setDebridConfigs(synced.debrid);
            }}
          />
        )}
        </div>
      </main>

      <StatusToast message={toastMessage} />

      {/* Root-level Global OM AI Trigger when GlobalTopBar is hidden (Settings) or modal is open */}
      {(activeSection === 'settings' || Boolean(selectedMedia)) && !omAiOpen && (
        <div className="fixed right-5 top-3 z-[60]">
          <SlantedPill
            variant="primary"
            tabIndex={0}
            data-focusable="true"
            data-om-ai-global-trigger="true"
            onClick={() => {
              omAiPrevFocusRef.current = document.activeElement as HTMLElement | null;
              setOmAiOpen(true);
            }}
            className="px-4 py-1.5 text-xs font-black shadow-[0_0_24px_rgba(0,212,255,0.4)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>✦ OM AI</span>
          </SlantedPill>
        </div>
      )}

      {omAiOpen && (
        <OmAiOverlay
          screenContext={resolveScreenContext(activeSection)}
          activeProfile={activeProfile}
          allowAdult={!isRestrictedMode(activeProfile, pinUnlocked)}
          localCatalog={crossSourceCatalog}
          onNavigateTo={(screen) => {
            setSelectedMedia(null);
            setActiveSection(screen);
          }}
          onOpenSettingsPane={(pane) => {
            setSelectedMedia(null);
            setSettingsTab(pane);
            setActiveSection('settings');
          }}
          onSearchAndOpen={(query, category) => {
            const qLower = query.toLowerCase();
            const match = crossSourceCatalog.find(
              (m) =>
                m.title.toLowerCase().includes(qLower) &&
                (category === 'all' ||
                  category === 'actors' ||
                  (category === 'movies' && !m.isSeries) ||
                  ((category === 'series' || category === 'shows') && m.isSeries))
            );
            if (match) {
              setOmAiOpen(false);
              setSelectedMedia(match);
              return `Opened ${match.title}.`;
            }
            setOmAiOpen(false);
            setActiveSection(category === 'live_sports' ? 'iptv_vod' : 'search');
            return `Opened ${category === 'live_sports' ? 'IPTV Live TV' : 'Search'} for "${query}".`;
          }}
          onManageProvider={(action, name, priority) => {
            const cleanName = name.trim();
            if (action === 'add' && cleanName.startsWith('http')) {
              if (!stremioAddons.some((a) => a.manifestUrl === cleanName)) {
                handleSaveAddons([
                  ...stremioAddons,
                  {
                    id: `addon-${Date.now()}`,
                    name: 'OM AI Added Provider',
                    manifestUrl: cleanName,
                    enabled: true,
                  },
                ]);
                return `Added provider ${cleanName}.`;
              }
              return `Provider ${cleanName} is already configured.`;
            }
            if (action === 'remove' && cleanName) {
              const next = stremioAddons.filter(
                (a) =>
                  !a.name.toLowerCase().includes(cleanName.toLowerCase()) &&
                  !a.manifestUrl.toLowerCase().includes(cleanName.toLowerCase())
              );
              if (next.length !== stremioAddons.length) {
                handleSaveAddons(next);
                return `Removed provider matching "${cleanName}".`;
              }
            }
            if (action === 'reorder' && cleanName && typeof priority === 'number') {
              const idx = stremioAddons.findIndex((a) =>
                a.name.toLowerCase().includes(cleanName.toLowerCase())
              );
              if (idx >= 0) {
                const copy = [...stremioAddons];
                const [moved] = copy.splice(idx, 1);
                const target = Math.max(0, Math.min(copy.length, priority - 1));
                copy.splice(target, 0, moved);
                handleSaveAddons(copy);
                return `Moved ${moved.name} to priority #${target + 1}.`;
              }
            }
            setOmAiOpen(false);
            setSettingsTab('sources');
            setActiveSection('settings');
            return `Opened Sources settings to ${action} "${cleanName}".`;
          }}
          onSelectMedia={(item, preferredLang) => {
            setOmAiOpen(false);
            setOmAiAudioOverride(preferredLang);
            setSelectedMedia(item);
          }}
          onSurprisePlay={async (item, preferredLang) => {
            setOmAiOpen(false);
            setToastMessage(`Resolving 3-Layer Direct Play for ${item.title}...`);
            try {
              const candidates = await resolveStreamsForMedia(
                item,
                servers,
                stremioAddons
              );
              const targetAudio =
                preferredLang || activeProfile.preferredAudioLanguage || 'Original Audio';
              const bundle = selectDirectPlayBundle(
                candidates,
                loadUiPrefs().smartPlayBest,
                targetAudio
              );
              const chosen = bundle.primary || candidates[0];
              if (!chosen) {
                setOmAiAudioOverride(preferredLang);
                setSelectedMedia(item);
                setToastMessage('Opened Details — pick a stream to play.');
                return;
              }
              handleRecordContinueWatching(item);
              launchPlayer(item.title, chosen, bundle.allCandidates, {
                imdbId: item.imdbId,
                tmdbId: item.tmdbId,
                isSeries: item.isSeries,
                stremioAddons,
                preferredAudioLanguage: preferredLang || activeProfile.preferredAudioLanguage,
              });
            } catch {
              setOmAiAudioOverride(preferredLang);
              setSelectedMedia(item);
            }
          }}
          onClose={() => {
            setOmAiOpen(false);
            window.setTimeout(() => omAiPrevFocusRef.current?.focus(), 30);
          }}
        />
      )}

      {selectedMedia && (
        <DetailsModal
          item={selectedMedia}
          inMyList={activeProfile.watchlistIds.includes(selectedMedia.id)}
          servers={servers}
          iptvConfig={iptvConfig}
          stremioAddons={stremioAddons}
          catalog={crossSourceCatalog}
          preferredAudioLanguage={omAiAudioOverride || activeProfile.preferredAudioLanguage}
          onSelectPreferredAudioLanguage={(lang) => {
            setOmAiAudioOverride(undefined);
            recordOmAiSignal(activeProfile.id, { audioLanguage: lang });
            const nextProfiles = profiles.map((p) =>
              p.id === activeProfile.id
                ? { ...p, preferredAudioLanguage: lang, updatedAt: Date.now() }
                : p
            );
            setProfiles(nextProfiles);
            saveProfiles(nextProfiles);
          }}
          onToggleMyList={handleToggleWatchlist}
          onSelectSimilar={(nextItem) => setSelectedMedia(nextItem)}
          onPlay={(candidate, queue, preferredAudioLanguage) => {
            recordOmAiSignal(activeProfile.id, {
              genres: selectedMedia.genres,
              year: selectedMedia.year,
              audioLanguage: preferredAudioLanguage,
              rating: selectedMedia.rating,
            });
            handleRecordContinueWatching(selectedMedia);
            const title = selectedMedia.title;
            const ctx: PlayerMediaContext = {
              imdbId: selectedMedia.imdbId,
              tmdbId: selectedMedia.tmdbId,
              isSeries: selectedMedia.isSeries,
              stremioAddons,
              preferredAudioLanguage,
            };
            setSelectedMedia(null);
            setOmAiAudioOverride(undefined);
            launchPlayer(title, candidate, queue, ctx);
          }}
          onClose={() => {
            setSelectedMedia(null);
            setOmAiAudioOverride(undefined);
          }}
        />
      )}

      {activePlayback && (
        <WebPlayerOverlay
          title={activePlayback.title}
          initialCandidate={activePlayback.candidate}
          queue={activePlayback.queue}
          mediaContext={activePlayback.mediaContext}
          onClose={() => setActivePlayback(null)}
        />
      )}

      {globalUpdateModal}
    </div>
  );
}

export default App;
