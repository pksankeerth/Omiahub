import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Film, Play, Plus, Server, SlidersHorizontal, Tv, X } from 'lucide-react';
import {
  IptvConfig,
  MediaItem,
  ServerConnection,
  ServerType,
  StreamCandidate,
  StremioAddonConfig,
  XtreamEpisode,
} from '../types';
import {
  fetchXtreamSeriesInfo,
  fetchXtreamVodInfo,
  resolveStreamsForMedia,
  selectDirectPlayBundle,
} from '../services/streamResolver';
import { EpisodeMeta, fetchSeriesEpisodes, normalizePosterUrl, resolveExternalImdbId } from '../services/catalogService';
import { fetchRichMediaDetails, RichMediaDetails } from '../services/discoverFilter';
import { PosterCard } from './PosterCard';
import { SlantedPill, SlantedToggle } from './SlantedUi';
import { loadUiPrefs, resolveSmartBestCandidate } from '../services/sourcesRegistry';
import { computeMultiSourceRatings } from '../services/omAiService';

interface DetailsModalProps {
  item: MediaItem;
  inMyList: boolean;
  servers: Record<ServerType, ServerConnection>;
  iptvConfig?: IptvConfig;
  stremioAddons?: StremioAddonConfig[];
  catalog?: MediaItem[];
  preferredAudioLanguage?: string;
  onSelectPreferredAudioLanguage?: (lang: string) => void;
  onToggleMyList: (item: MediaItem) => void;
  onSelectSimilar?: (item: MediaItem) => void;
  onPlay: (candidate: StreamCandidate, queue: StreamCandidate[], preferredAudioLanguage?: string) => void;
  onClose: () => void;
}

const STANDARD_AUDIO_LANGUAGES = [
  'Original Audio',
  'Hindi dub',
  'Kannada dub',
  'Telugu dub',
  'Tamil dub',
  'Malayalam dub',
] as const;

function matchesAudioLanguage(candidate: StreamCandidate, lang: string): boolean {
  const norm = lang.toLowerCase().replace(/\s*dub\s*$/i, '').trim();
  if (!norm || norm === 'original audio' || norm === 'original') return false;
  const hay = `${candidate.title} ${candidate.editionLabel} ${candidate.audioFormat} ${candidate.sourceName}`.toLowerCase();
  if (norm === 'hindi') return /\b(hindi|hin|hi)\b/.test(hay);
  if (norm === 'kannada') return /\b(kannada|kan|kn)\b/.test(hay);
  if (norm === 'telugu') return /\b(telugu|tel|te)\b/.test(hay);
  if (norm === 'tamil') return /\b(tamil|tam|ta)\b/.test(hay);
  if (norm === 'malayalam') return /\b(malayalam|mal|ml)\b/.test(hay);
  if (norm === 'english') return /\b(english|eng|en)\b/.test(hay);
  return hay.includes(norm);
}

function reorderCandidatesForLanguage(
  chosen: StreamCandidate,
  queue: StreamCandidate[],
  lang: string,
  preferBestMatch: boolean
): { candidate: StreamCandidate; queue: StreamCandidate[] } {
  const norm = lang.toLowerCase();
  if (!norm || norm.includes('original')) {
    return { candidate: chosen, queue };
  }
  const matching = queue.filter((c) => matchesAudioLanguage(c, lang));
  if (matching.length === 0) {
    return { candidate: chosen, queue };
  }
  const rest = queue.filter((c) => !matchesAudioLanguage(c, lang));
  const reordered = [...matching, ...rest];
  return {
    candidate: preferBestMatch ? reordered[0] : chosen,
    queue: reordered,
  };
}

function extractDetectedTracks(candidate: StreamCandidate | null): string[] {
  if (!candidate) return [];
  const hay = `${candidate.audioFormat} ${candidate.title} ${candidate.editionLabel}`;
  const candidates: Array<{ label: string; re: RegExp }> = [
    { label: 'English', re: /\b(eng|english)\b/i },
    { label: 'Dual Audio', re: /\b(dual[\s.-]?audio|multi[\s.-]?audio|multi)\b/i },
    { label: 'Japanese', re: /\b(jap|japanese|jpn)\b/i },
    { label: 'Korean', re: /\b(kor|korean)\b/i },
    { label: 'Dolby Atmos', re: /\b(atmos)\b/i },
    { label: 'DTS / TrueHD', re: /\b(dts|truehd)\b/i },
  ];
  const detected: string[] = [];
  for (const entry of candidates) {
    if (entry.re.test(hay)) {
      detected.push(entry.label);
    }
  }
  return detected;
}

type QualityFilter = 'All' | '4K' | '1080p' | 'Cached Debrid';
type LanguageFilter = 'All' | 'English' | 'Hindi' | 'Telugu' | 'Tamil' | 'Multi';
type AudioFilter = 'All' | 'AAC' | 'AC3 / EAC3' | 'Atmos' | 'DTS';
type SizeFilter = 'All' | 'Under 2 GB' | '2 – 5 GB' | '5 – 15 GB' | '15 GB+';

interface StreamFilterState {
  quality: QualityFilter;
  language: LanguageFilter;
  audio: AudioFilter;
  size: SizeFilter;
  exactTitleOnly: boolean;
}

const DEFAULT_STREAM_FILTERS: StreamFilterState = {
  quality: 'All',
  language: 'All',
  audio: 'All',
  size: 'All',
  exactTitleOnly: false,
};

function parseSizeGb(label: string): number | null {
  const m = label.match(/(\d+(?:\.\d+)?)\s*(gb|mb|tb)/i);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'tb') return val * 1024;
  if (unit === 'mb') return val / 1024;
  return val;
}

export const DetailsModal: React.FC<DetailsModalProps> = ({
  item,
  inMyList,
  servers,
  iptvConfig,
  stremioAddons = [],
  catalog = [],
  preferredAudioLanguage,
  onSelectPreferredAudioLanguage,
  onToggleMyList,
  onSelectSimilar,
  onPlay,
  onClose,
}) => {
  const [candidates, setCandidates] = useState<StreamCandidate[]>([]);
  const [resolving, setResolving] = useState(true);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [xtreamEpisodes, setXtreamEpisodes] = useState<XtreamEpisode[]>([]);
  const [seriesSeasons, setSeriesSeasons] = useState<number[]>([]);
  const [episodesBySeason, setEpisodesBySeason] = useState<Record<number, EpisodeMeta[]>>({});
  const [rich, setRich] = useState<RichMediaDetails | null>(null);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showSourcesPlayModal, setShowSourcesPlayModal] = useState(false);
  const [sourcesTierFilter, setSourcesTierFilter] = useState<string>('All');
  const [streamFilters, setStreamFilters] = useState<StreamFilterState>(DEFAULT_STREAM_FILTERS);
  const [pendingPlay, setPendingPlay] = useState<{
    candidate: StreamCandidate;
    queue: StreamCandidate[];
    fromPlayBest: boolean;
  } | null>(null);

  const playBestRef = useRef<HTMLButtonElement | null>(null);
  const firstSourceRef = useRef<HTMLButtonElement | null>(null);
  const preferredLangBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let active = true;
    setRich(null);
    fetchRichMediaDetails(item).then((details) => {
      if (active) setRich(details);
    });
    return () => {
      active = false;
    };
  }, [item]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (item.xtreamSeriesId && iptvConfig) {
      fetchXtreamSeriesInfo(iptvConfig, item.xtreamSeriesId).then((eps) => {
        if (!active || eps.length === 0) return;
        setXtreamEpisodes(eps);
        setSeason(eps[0].season);
        setEpisode(eps[0].episodeNum);
      });
    } else {
      setXtreamEpisodes([]);
    }

    if (item.isSeries) {
      setSeriesSeasons([]);
      setEpisodesBySeason({});
      fetchSeriesEpisodes({
        imdbId: item.imdbId,
        tmdbId: item.tmdbId,
        title: item.title,
        signal: controller.signal,
      }).then((res) => {
        if (!active || controller.signal.aborted) return;
        if (res.seasons.length > 0) {
          setSeriesSeasons(res.seasons);
          setEpisodesBySeason(res.episodesBySeason);
          if (!res.seasons.includes(1)) {
            setSeason(res.seasons[0]);
            const firstEp = res.episodesBySeason[res.seasons[0]]?.[0];
            if (firstEp) setEpisode(firstEp.episode);
          }
        }
      });
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [item.isSeries, item.imdbId, item.tmdbId, item.title, item.xtreamSeriesId, iptvConfig]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setResolving(true);
    const run = async () => {
      let queryItem = item;
      if (xtreamEpisodes.length > 0) {
        const matched =
          xtreamEpisodes.find((e) => e.season === season && e.episodeNum === episode) ||
          xtreamEpisodes[0];
        if (matched) {
          queryItem = {
            ...item,
            title: `${item.title} · S${matched.season}E${matched.episodeNum}`,
            streamUrl: matched.streamUrl,
          };
        }
      } else if (item.xtreamVodId && iptvConfig) {
        const direct = await fetchXtreamVodInfo(iptvConfig, item.xtreamVodId);
        if (direct) {
          queryItem = { ...item, streamUrl: direct };
        }
      }
      if (!queryItem.imdbId?.startsWith('tt') && !queryItem.streamUrl) {
        const resolvedImdb = await resolveExternalImdbId(queryItem, controller.signal);
        if (resolvedImdb) {
          queryItem = { ...queryItem, imdbId: resolvedImdb };
        }
      }
      if (controller.signal.aborted) return;
      const res = await resolveStreamsForMedia(queryItem, servers, stremioAddons, season, episode, controller.signal);
      if (!active || controller.signal.aborted) return;
      setCandidates(res);
      setResolving(false);
    };
    run();
    return () => {
      active = false;
      controller.abort();
    };
  }, [item, servers, iptvConfig, stremioAddons, season, episode, xtreamEpisodes]);

  const activePreferredLang = useMemo(() => {
    const raw = (preferredAudioLanguage || loadUiPrefs().defaultAudioLang || 'Original Audio').trim();
    if (raw.toLowerCase() === 'original') return 'Original Audio';
    if (raw.toLowerCase() === 'hindi') return 'Hindi dub';
    return raw;
  }, [preferredAudioLanguage]);

  const initiatePlayback = (
    candidate: StreamCandidate,
    queue: StreamCandidate[],
    fromPlayBest: boolean
  ) => {
    const prefs = loadUiPrefs();
    if (prefs.audioLanguagePromptMode === 'auto_play_preferred') {
      const resolved = reorderCandidatesForLanguage(
        candidate,
        queue,
        activePreferredLang,
        fromPlayBest
      );
      onPlay(resolved.candidate, resolved.queue, activePreferredLang);
      return;
    }
    setPendingPlay({ candidate, queue, fromPlayBest });
  };

  useEffect(() => {
    if (!pendingPlay) return;
    const t = window.setTimeout(() => {
      preferredLangBtnRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(t);
  }, [pendingPlay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (pendingPlay) {
          setPendingPlay(null);
        } else if (showSourcesPlayModal) {
          setShowSourcesPlayModal(false);
        } else if (showFilterModal) {
          setShowFilterModal(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => {
      playBestRef.current?.focus();
    }, 60);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
    };
  }, [onClose, showFilterModal, pendingPlay]);

  const poster = normalizePosterUrl(item.posterUrl, item.backdropUrl, item.imdbId);
  const backdrop = rich?.backdropUrl || item.backdropUrl || poster;
  const displayGenres = rich?.genres?.length ? rich.genres : item.genres;
  const displayRuntime = rich?.runtimeMinutes || item.runtimeMinutes;

  const activeFilterCount =
    (streamFilters.quality !== 'All' ? 1 : 0) +
    (streamFilters.language !== 'All' ? 1 : 0) +
    (streamFilters.audio !== 'All' ? 1 : 0) +
    (streamFilters.size !== 'All' ? 1 : 0) +
    (streamFilters.exactTitleOnly ? 1 : 0);

  const filteredCandidates = useMemo(() => {
    const normTitle = item.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return candidates.filter((c) => {
      const hay = `${c.title} ${c.sourceName} ${c.editionLabel} ${c.audioFormat}`.toLowerCase();

      if (streamFilters.quality === '4K' && c.qualityLabel !== '4K') return false;
      if (streamFilters.quality === '1080p' && c.qualityLabel !== '1080p') return false;
      if (
        streamFilters.quality === 'Cached Debrid' &&
        !/(cached|debrid|real-debrid|torbox|alldebrid|premiumize|\[\s*rd\s*\+\s*\]|\[\s*tb\s*\+\s*\])/i.test(
          hay
        )
      ) {
        return false;
      }

      if (streamFilters.language !== 'All') {
        const langMap: Record<Exclude<LanguageFilter, 'All'>, RegExp> = {
          English: /\b(eng|english)\b/i,
          Hindi: /\b(hin|hindi)\b/i,
          Telugu: /\b(tel|telugu)\b/i,
          Tamil: /\b(tam|tamil)\b/i,
          Multi: /\b(multi|dual[\s.-]?audio)\b/i,
        };
        if (!langMap[streamFilters.language].test(hay)) return false;
      }

      if (streamFilters.audio !== 'All') {
        const audioMap: Record<Exclude<AudioFilter, 'All'>, RegExp> = {
          AAC: /\b(aac)\b/i,
          'AC3 / EAC3': /\b(ac3|eac3|ddp|dd\+)\b/i,
          Atmos: /\b(atmos)\b/i,
          DTS: /\b(dts|dts-hd|truehd)\b/i,
        };
        if (!audioMap[streamFilters.audio].test(hay)) return false;
      }

      if (streamFilters.size !== 'All') {
        const gb = parseSizeGb(c.fileSizeLabel || c.title);
        if (gb === null) return false;
        if (streamFilters.size === 'Under 2 GB' && gb >= 2) return false;
        if (streamFilters.size === '2 – 5 GB' && (gb < 2 || gb > 5)) return false;
        if (streamFilters.size === '5 – 15 GB' && (gb <= 5 || gb > 15)) return false;
        if (streamFilters.size === '15 GB+' && gb <= 15) return false;
      }

      if (streamFilters.exactTitleOnly && normTitle) {
        const normCand = c.title
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!normCand.includes(normTitle)) return false;
      }

      return true;
    });
  }, [candidates, streamFilters, item.title]);

  const smartBest = useMemo(() => {
    const prefs = loadUiPrefs();
    const isWebContext =
      prefs.playerEngine === 'web' ||
      typeof (window as unknown as { FluxHubAndroid?: unknown }).FluxHubAndroid === 'undefined';
    const bundle = selectDirectPlayBundle(
      filteredCandidates,
      prefs.smartPlayBest,
      activePreferredLang,
      isWebContext
    );
    if (bundle.primary) {
      return {
        candidate: bundle.primary,
        queue: bundle.allCandidates,
        cappedLabel: bundle.cappedLabel,
      };
    }
    const fallback = resolveSmartBestCandidate(filteredCandidates, prefs.smartPlayBest, isWebContext);
    return {
      candidate: fallback.candidate,
      queue: filteredCandidates,
      cappedLabel: fallback.cappedLabel,
    };
  }, [filteredCandidates, activePreferredLang]);

  const groupedByTier = useMemo(() => {
    const groups = new Map<string, StreamCandidate[]>();
    for (const cand of filteredCandidates) {
      const key = cand.tierGroup || 'Priority 4K/HD';
      const arr = groups.get(key) || [];
      arr.push(cand);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [filteredCandidates]);

  const similarTitles = useMemo(() => {
    if (rich?.recommendations && rich.recommendations.length > 0) {
      return rich.recommendations;
    }
    const gSet = new Set(displayGenres.map((g) => g.toLowerCase()));
    return catalog
      .filter(
        (c) =>
          c.id !== item.id &&
          c.isSeries === item.isSeries &&
          c.genres.some((g) => gSet.has(g.toLowerCase()))
      )
      .slice(0, 10);
  }, [rich?.recommendations, catalog, item.id, item.isSeries, displayGenres]);

  const seasons = useMemo(() => {
    if (xtreamEpisodes.length > 0) {
      return Array.from(new Set(xtreamEpisodes.map((e) => e.season))).sort((a, b) => a - b);
    }
    if (seriesSeasons.length > 0) return seriesSeasons;
    return [1, 2, 3, 4, 5];
  }, [xtreamEpisodes, seriesSeasons]);

  const epsForSeason = useMemo(() => {
    if (xtreamEpisodes.length > 0) {
      return xtreamEpisodes
        .filter((e) => e.season === season)
        .map((e) => ({
          id: e.id,
          season: e.season,
          episodeNum: e.episodeNum,
          title: e.title,
          overview: undefined as string | undefined,
          thumbnailUrl: undefined as string | undefined,
          airDate: undefined as string | undefined,
        }));
    }
    const fetched = episodesBySeason[season];
    if (fetched && fetched.length > 0) {
      return fetched.map((ep) => ({
        id: `s${ep.season}-e${ep.episode}`,
        season: ep.season,
        episodeNum: ep.episode,
        title: ep.title,
        overview: ep.overview,
        thumbnailUrl: ep.thumbnailUrl,
        airDate: ep.airDate,
      }));
    }
    return Array.from({ length: 12 }, (_, i) => ({
      id: String(i + 1),
      season,
      episodeNum: i + 1,
      title: `Episode ${i + 1}`,
      overview: undefined as string | undefined,
      thumbnailUrl: undefined as string | undefined,
      airDate: undefined as string | undefined,
    }));
  }, [xtreamEpisodes, episodesBySeason, season]);

  return (
    <div
      data-modal-root="true"
      className="fixed inset-0 z-40 flex flex-col bg-[#050912] md:flex-row"
    >
      {/* LEFT COLUMN: Scrollable Verified Sources / Addons / Releases */}
      <aside className="flex h-[42vh] w-full shrink-0 flex-col border-b border-white/10 bg-[#070c18]/95 p-5 md:h-full md:w-[42%] md:border-b-0 md:border-r">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={onClose}
              aria-label="Back"
              className="px-2.5 py-2"
            >
              <ArrowLeft className="h-4 w-4" />
            </SlantedPill>
            <div>
              <h2 className="text-lg font-extrabold text-white">Sources</h2>
              <p className="text-[11px] font-semibold text-slate-400">
                {resolving
                  ? 'Scanning enabled providers...'
                  : `${filteredCandidates.length} verified stream${filteredCandidates.length === 1 ? '' : 's'}${
                      activeFilterCount > 0 ? ` (of ${candidates.length})` : ''
                    }`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SlantedPill
              tabIndex={0}
              data-focusable="true"
              active={activeFilterCount > 0}
              onClick={() => setShowFilterModal(true)}
              className="px-3 py-1 text-[11px] font-extrabold"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </SlantedPill>
            <span className="omia-badge-glass px-3 py-1 text-[11px]">
              <span>{item.isSeries ? `S${season} · E${episode}` : item.qualityBadge}</span>
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1 no-scrollbar">
          {resolving && candidates.length === 0 ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-2xl border border-white/10 bg-white/5"
              />
            ))
          ) : filteredCandidates.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5 text-xs text-slate-300">
              <p className="text-sm font-extrabold text-white">
                {activeFilterCount > 0 ? 'No streams match your filters' : 'No streams indexed yet'}
              </p>
              <p className="mt-1.5 leading-relaxed text-slate-400">
                {activeFilterCount > 0
                  ? 'Try resetting one or more stream filters to see all verified sources.'
                  : 'Check your enabled Sources, Stremio Addons, Debrid keys, My Media Hub, or IPTV VOD playlists.'}
              </p>
            </div>
          ) : (
            filteredCandidates.map((c, idx) => (
              <button
                key={c.id}
                ref={idx === 0 ? firstSourceRef : undefined}
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => initiatePlayback(c, filteredCandidates, false)}
                className="omia-card flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-white">{c.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="rounded bg-[#00E5FF]/20 px-1.5 py-0.5 text-[#00E5FF]">
                      {c.qualityLabel}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                      {c.editionLabel}
                    </span>
                    <span className="text-slate-300">{c.sourceName}</span>
                    <span className="text-slate-400">· {c.audioFormat} · {c.latencyMs}ms</span>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[11px] font-extrabold text-white">
                  Play
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* RIGHT COLUMN: Full-Bleed Backdrop, Metadata, Play best & FluxHub servers */}
      <section className="relative flex flex-1 flex-col overflow-y-auto no-scrollbar">
        {backdrop && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-80 overflow-hidden">
            <img src={backdrop} alt={item.title} decoding="async" className="h-full w-full object-cover opacity-45" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-[#050912]/80 to-[#050912]" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#050912]/85 via-transparent to-transparent" />
          </div>
        )}

        <div className="relative z-10 flex flex-col gap-5 p-6 md:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
            {poster && (
              <div className="aspect-[2/3] w-32 shrink-0 overflow-hidden rounded-2xl border border-white/20 bg-slate-900 shadow-2xl">
                <img src={poster} alt={item.title} decoding="async" className="h-full w-full object-cover" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#00E5FF]/20 px-2.5 py-0.5 text-[10px] font-extrabold text-[#00E5FF]">
                  {item.sourceName}
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-slate-200">
                  {item.isSeries ? 'Series' : 'Movie'}
                </span>
                <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                  IMDb {computeMultiSourceRatings(item).imdb}
                </span>
                <span className="rounded-full bg-rose-400/20 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-300">
                  RT {computeMultiSourceRatings(item).rt}
                </span>
                <span className="rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-300">
                  MC {computeMultiSourceRatings(item).metacritic}
                </span>
                <span className="rounded-full bg-cyan-400/20 px-2.5 py-0.5 text-[10px] font-extrabold text-cyan-300">
                  TMDB {computeMultiSourceRatings(item).tmdb}
                </span>
              </div>

              <h1 className="text-3xl font-black tracking-tight text-white">{item.title}</h1>
              <p className="mt-1.5 text-xs font-medium text-slate-300">
                {item.year} · {displayRuntime}m · {displayGenres.join(' · ')}
              </p>
              <p className="mt-3 line-clamp-4 max-w-2xl text-sm leading-relaxed text-slate-200">
                {item.synopsis}
              </p>
            </div>
          </div>

          {/* Series Season / Episode Cyclers */}
          {item.isSeries && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  const idx = seasons.indexOf(season);
                  const nextS = seasons[(idx + 1) % seasons.length];
                  setSeason(nextS);
                  const firstEp = xtreamEpisodes.find((ep) => ep.season === nextS);
                  setEpisode(firstEp ? firstEp.episodeNum : 1);
                }}
                className="rounded-xl border border-white/15 bg-slate-900/90 px-3.5 py-2 text-xs font-bold text-white outline-none transition hover:border-[#00E5FF] focus:ring-2 focus:ring-[#00E5FF]"
              >
                Season {season} ▾
              </button>
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  const idx = epsForSeason.findIndex((ep) => ep.episodeNum === episode);
                  const nextEp = epsForSeason[(idx + 1) % epsForSeason.length];
                  if (nextEp) setEpisode(nextEp.episodeNum);
                }}
                className="max-w-sm truncate rounded-xl border border-white/15 bg-slate-900/90 px-3.5 py-2 text-xs font-bold text-white outline-none transition hover:border-[#00E5FF] focus:ring-2 focus:ring-[#00E5FF]"
              >
                E{episode} · {epsForSeason.find((e) => e.episodeNum === episode)?.title || `Episode ${episode}`} ▾
              </button>
            </div>
          )}

          {/* Primary & Secondary Action Cluster */}
          <div className="flex flex-wrap items-center gap-3">
            <SlantedPill
              ref={playBestRef}
              variant="primary"
              tabIndex={0}
              data-details-play="true"
              data-focusable="true"
              onClick={() => {
                if (smartBest.candidate) {
                  initiatePlayback(smartBest.candidate, smartBest.queue, true);
                } else {
                  firstSourceRef.current?.focus();
                }
              }}
              className="px-6 py-3 text-sm"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {resolving
                  ? 'Resolving Direct Play...'
                  : smartBest.candidate
                  ? `Direct Play (${smartBest.cappedLabel || smartBest.candidate.qualityLabel})`
                  : 'No streams indexed yet'}
              </span>
            </SlantedPill>

            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => {
                setSourcesTierFilter('All');
                setShowSourcesPlayModal(true);
              }}
              className="px-5 py-3 text-xs"
            >
              <Server className="h-4 w-4 text-[#00D4FF]" />
              <span>Sources Play · {filteredCandidates.length}</span>
            </SlantedPill>

            {rich?.trailerUrl && (
              <a
                href={rich.trailerUrl}
                target="_blank"
                rel="noreferrer"
                tabIndex={0}
                data-focusable="true"
                className="omia-pill omia-pill-secondary px-4 py-3 text-xs text-amber-200"
              >
                <span className="omia-pill-inner">
                  <Film className="h-4 w-4" />
                  <span>Official Trailer</span>
                </span>
              </a>
            )}

            <SlantedPill
              tabIndex={0}
              data-focusable="true"
              active={inMyList}
              variant={inMyList ? 'active' : 'secondary'}
              onClick={() => onToggleMyList(item)}
              className="px-4 py-3 text-xs"
            >
              {inMyList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              <span>{inMyList ? 'In Watchlist' : 'Watchlist'}</span>
            </SlantedPill>
          </div>

          {/* Seasons Pills + Visual Episode Selector Carousel */}
          {item.isSeries && (
            <div className="flex flex-col gap-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                  Seasons &amp; Episodes
                </p>
                <span className="text-[11px] font-bold text-[#00E5FF]">
                  S{String(season).padStart(2, '0')} · E{String(episode).padStart(2, '0')}
                </span>
              </div>

              {/* Horizontal Seasons Pills */}
              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {seasons.map((sNum) => {
                  const isActive = sNum === season;
                  return (
                    <button
                      key={`season-pill-${sNum}`}
                      type="button"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        setSeason(sNum);
                        const firstInSeason =
                          xtreamEpisodes.find((ep) => ep.season === sNum)?.episodeNum ??
                          episodesBySeason[sNum]?.[0]?.episode ??
                          1;
                        setEpisode(firstInSeason);
                      }}
                      className={`omia-pill px-3.5 py-1.5 text-xs font-extrabold ${
                        isActive ? 'omia-pill-active' : 'omia-pill-secondary'
                      }`}
                    >
                      <span className="omia-pill-inner">
                        {isActive && <Check className="h-3.5 w-3.5" />}
                        <span>Season {sNum}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Horizontal Episodes Carousel */}
              <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                {epsForSeason.map((ep) => {
                  const isSelected = ep.episodeNum === episode;
                  const thumb = ep.thumbnailUrl || backdrop || poster;
                  const codeLabel = `S${String(season).padStart(2, '0')} E${String(ep.episodeNum).padStart(2, '0')}`;
                  return (
                    <button
                      key={`ep-card-${season}-${ep.episodeNum}`}
                      type="button"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => setEpisode(ep.episodeNum)}
                      className={`omia-card group flex w-60 shrink-0 flex-col overflow-hidden text-left ${
                        isSelected ? '!border-2 !border-[#00D4FF] bg-[#00D4FF]/10 shadow-lg shadow-cyan-500/15' : ''
                      }`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                        {thumb && (
                          <img
                            src={thumb}
                            alt={ep.title}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                        )}
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2.5 pb-1.5 pt-4">
                          <span className="rounded bg-[#00E5FF] px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                            {codeLabel}
                          </span>
                          {ep.airDate && (
                            <span className="text-[10px] font-semibold text-slate-200">
                              {ep.airDate}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-1 flex-col gap-1 p-3">
                        <p className="line-clamp-1 text-xs font-bold text-white">{ep.title}</p>
                        {ep.overview && (
                          <p className="line-clamp-2 text-[11px] leading-snug text-slate-400 group-hover:text-slate-200 group-focus:text-slate-200">
                            {ep.overview}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Watch Options */}
          {rich && rich.watchProviders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
              <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Tv className="h-3.5 w-3.5 text-[#00E5FF]" />
                Watch Options:
              </span>
              {rich.watchProviders.map((wp) => (
                <span
                  key={wp}
                  className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200"
                >
                  {wp}
                </span>
              ))}
            </div>
          )}

          {/* Cast Row */}
          {rich && rich.cast.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Cast</p>
              <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                {rich.cast.map((c, idx) => (
                  <div
                    key={`${c.name}-${idx}`}
                    className="flex w-28 shrink-0 flex-col rounded-xl border border-white/10 bg-white/5 p-2"
                  >
                    <p className="truncate text-[11px] font-bold text-white">{c.name}</p>
                    {c.character && (
                      <p className="truncate text-[10px] text-slate-400">{c.character}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* More Like This Recommendations */}
          {similarTitles.length > 0 && (
            <div className="flex flex-col gap-2.5 border-t border-white/10 pt-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                More Like This
              </p>
              <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                {similarTitles.map((sim) => (
                  <PosterCard
                    key={`sim-${sim.id}`}
                    item={sim}
                    onSelect={(nextItem) => onSelectSimilar?.(nextItem)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {showFilterModal && (
        <div
          onClick={() => setShowFilterModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="omia-modal flex w-full max-w-lg flex-col gap-4 p-6"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#00D4FF]" />
                <h3 className="text-base font-extrabold text-white">Filter Streams</h3>
              </div>
              <SlantedPill
                variant="secondary"
                data-focusable="true"
                onClick={() => setShowFilterModal(false)}
                aria-label="Close Filter Modal"
                className="px-2 py-1.5"
              >
                <X className="h-3.5 w-3.5" />
              </SlantedPill>
            </div>

            <div className="flex flex-col gap-3">
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Quality &amp; Cache
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', '4K', '1080p', 'Cached Debrid'] as QualityFilter[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      data-focusable="true"
                      onClick={() => setStreamFilters((f) => ({ ...f, quality: opt }))}
                      className={`omia-pill px-3 py-1.5 text-xs font-bold ${
                        streamFilters.quality === opt ? 'omia-pill-active' : 'omia-pill-secondary'
                      }`}
                    >
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Language
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'English', 'Hindi', 'Telugu', 'Tamil', 'Multi'] as LanguageFilter[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      data-focusable="true"
                      onClick={() => setStreamFilters((f) => ({ ...f, language: opt }))}
                      className={`omia-pill px-3 py-1.5 text-xs font-bold ${
                        streamFilters.language === opt ? 'omia-pill-active' : 'omia-pill-secondary'
                      }`}
                    >
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Audio
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'AAC', 'AC3 / EAC3', 'Atmos', 'DTS'] as AudioFilter[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      data-focusable="true"
                      onClick={() => setStreamFilters((f) => ({ ...f, audio: opt }))}
                      className={`omia-pill px-3 py-1.5 text-xs font-bold ${
                        streamFilters.audio === opt ? 'omia-pill-active' : 'omia-pill-secondary'
                      }`}
                    >
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Size
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'Under 2 GB', '2 – 5 GB', '5 – 15 GB', '15 GB+'] as SizeFilter[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      data-focusable="true"
                      onClick={() => setStreamFilters((f) => ({ ...f, size: opt }))}
                      className={`omia-pill px-3 py-1.5 text-xs font-bold ${
                        streamFilters.size === opt ? 'omia-pill-active' : 'omia-pill-secondary'
                      }`}
                    >
                      <span>{opt}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-white">
                <span>Exact title match only</span>
                <SlantedToggle
                  checked={streamFilters.exactTitleOnly}
                  label="Exact title match only"
                  onChange={(next) =>
                    setStreamFilters((f) => ({ ...f, exactTitleOnly: next }))
                  }
                />
              </div>
            </div>

            <div className="mt-1 flex items-center justify-end gap-2.5 border-t border-white/10 pt-3">
              <SlantedPill
                variant="secondary"
                data-focusable="true"
                onClick={() => setStreamFilters(DEFAULT_STREAM_FILTERS)}
                className="px-4 py-2 text-xs"
              >
                <span>Reset all</span>
              </SlantedPill>
              <SlantedPill
                variant="primary"
                data-focusable="true"
                onClick={() => setShowFilterModal(false)}
                className="px-5 py-2 text-xs"
              >
                <span>Done</span>
              </SlantedPill>
            </div>
          </div>
        </div>
      )}
      {pendingPlay && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setPendingPlay(null)}
        >
          <div
            role="dialog"
            aria-label="Audio Language"
            className="flex h-full w-full max-w-sm flex-col border-l border-[#00D4FF]/35 bg-[#070d1a]/95 p-6 shadow-2xl backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-white">Audio Language</h3>
                <p className="text-[11px] text-slate-400">
                  Choose playback audio track &amp; stream preference
                </p>
              </div>
              <SlantedPill
                variant="secondary"
                data-focusable="true"
                aria-label="Close audio language drawer"
                onClick={() => setPendingPlay(null)}
                className="px-2.5 py-1.5"
              >
                <X className="h-4 w-4" />
              </SlantedPill>
            </div>

            <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
              {(() => {
                const detected = extractDetectedTracks(pendingPlay.candidate);
                const allOptions = [
                  ...STANDARD_AUDIO_LANGUAGES,
                  ...detected.filter(
                    (d) =>
                      !STANDARD_AUDIO_LANGUAGES.some(
                        (s) => s.toLowerCase() === d.toLowerCase()
                      )
                  ),
                ];
                return allOptions.map((lang) => {
                  const isPreferred =
                    lang.toLowerCase() === activePreferredLang.toLowerCase();
                  return (
                    <SlantedPill
                      key={lang}
                      ref={isPreferred ? preferredLangBtnRef : undefined}
                      active={isPreferred}
                      variant={isPreferred ? 'primary' : 'secondary'}
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        onSelectPreferredAudioLanguage?.(lang);
                        const resolved = reorderCandidatesForLanguage(
                          pendingPlay.candidate,
                          pendingPlay.queue,
                          lang,
                          pendingPlay.fromPlayBest
                        );
                        setPendingPlay(null);
                        onPlay(resolved.candidate, resolved.queue, lang);
                      }}
                      innerClassName="w-full justify-between gap-2"
                      className="w-full px-4 py-3 text-xs font-bold"
                    >
                      <span>{lang}</span>
                      {isPreferred && (
                        <span className="rounded-full bg-[#06121E]/20 px-2 py-0.5 text-[10px] font-extrabold">
                          Preferred
                        </span>
                      )}
                    </SlantedPill>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Filterable Sources Play Modal grouped by tier/provider */}
      {showSourcesPlayModal && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={() => setShowSourcesPlayModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-cyan-400/35 bg-[#081020] shadow-2xl"
          >
            {/* Sticky Header */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-extrabold text-white">Sources Play · Manual Picker</h3>
                <p className="text-[11px] text-slate-400">
                  All resolved streams grouped by tier & provider ({filteredCandidates.length} total)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => setShowFilterModal(true)}
                  className="px-3 py-1.5 text-[11px] font-bold"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#00D4FF]" />
                  <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                </SlantedPill>
                <SlantedPill
                  variant="secondary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => setShowSourcesPlayModal(false)}
                  aria-label="Close Sources Play"
                  className="px-2.5 py-1.5"
                >
                  <X className="h-4 w-4" />
                </SlantedPill>
              </div>
            </div>

            {/* Tier Filter Pills */}
            <div className="flex shrink-0 flex-wrap gap-2 border-b border-white/10 bg-black/20 px-6 py-3">
              {['All', ...groupedByTier.map(([tier]) => tier)].map((tier) => (
                <SlantedPill
                  key={tier}
                  tabIndex={0}
                  data-focusable="true"
                  active={sourcesTierFilter === tier}
                  onClick={() => setSourcesTierFilter(tier)}
                  className="px-3 py-1 text-[11px] font-bold"
                >
                  <span>{tier}</span>
                </SlantedPill>
              ))}
            </div>

            {/* Scrollable Body with Visible Cyan Scrollbar */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
              {groupedByTier
                .filter(([tier]) => sourcesTierFilter === 'All' || tier === sourcesTierFilter)
                .map(([tier, items]) => (
                  <div key={tier} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                        {tier}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">
                        {items.length} stream{items.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {items.map((cand) => (
                        <button
                          key={`sp-${cand.id}`}
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          onClick={() => {
                            setShowSourcesPlayModal(false);
                            initiatePlayback(cand, filteredCandidates, false);
                          }}
                          className="omia-card flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-white">{cand.title}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                              <span className="rounded bg-[#00D4FF]/20 px-1.5 py-0.5 text-[#38E8FF]">
                                {cand.qualityLabel}
                              </span>
                              {cand.container && (
                                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                                  {cand.container}
                                </span>
                              )}
                              {cand.dynamicRange && cand.dynamicRange !== 'SDR' && (
                                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-amber-300">
                                  {cand.dynamicRange}
                                </span>
                              )}
                              <span className="text-slate-300">{cand.sourceName}</span>
                              <span className="text-slate-400">
                                · {cand.audioFormat}
                                {cand.throughputMbps ? ` · ${cand.throughputMbps} Mbps` : ` · ${cand.latencyMs}ms`}
                              </span>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#00D4FF] px-3 py-1 text-[11px] font-extrabold text-[#06121E]">
                            Play
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

              {filteredCandidates.length === 0 && (
                <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-xs text-slate-300">
                  No streams match your current filter. Adjust filters or check External Sources in Settings.
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-white/10 bg-[#070d1a] px-6 py-3.5">
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setShowSourcesPlayModal(false)}
                className="px-5 py-2 text-xs"
              >
                <span>Close</span>
              </SlantedPill>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
