import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Activity,
  ArrowLeft,
  Captions,
  ExternalLink,
  Info,
  Maximize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Server,
  X,
} from 'lucide-react';
import { StreamCandidate, StremioAddonConfig } from '../types';
import {
  ExternalSubtitleTrack,
  fetchExternalSubtitles,
  loadSubtitleAsVttBlobUrl,
} from '../services/subtitleService';
import { probeStreamCandidate } from '../services/streamResolver';
import { SlantedPill } from './SlantedUi';

export interface PlayerMediaContext {
  imdbId?: string;
  tmdbId?: number;
  isSeries?: boolean;
  season?: number;
  episode?: number;
  stremioAddons?: StremioAddonConfig[];
  preferredAudioLanguage?: string;
}

interface WebPlayerOverlayProps {
  title: string;
  initialCandidate: StreamCandidate;
  queue: StreamCandidate[];
  mediaContext?: PlayerMediaContext;
  onClose: () => void;
}

function formatWebPlaybackError(candidate: StreamCandidate, fallbackReason: string): string {
  const lowerUrl = candidate.url.toLowerCase();
  const lowerSource = candidate.sourceName.toLowerCase();
  const isHttpOrIptv =
    lowerUrl.startsWith('http://') ||
    lowerUrl.includes('http%3a%2f%2f') ||
    /\.ts(\?|$)|\.mkv(\?|$)/i.test(lowerUrl) ||
    lowerSource.includes('iptv') ||
    lowerSource.includes('live');
  if (isHttpOrIptv) {
    return "This stream format or HTTP source isn't supported in WebView/browser. Play it in the OmiaHub Fire TV / Android app (native Media3 player).";
  }
  return fallbackReason;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const WebPlayerOverlay: React.FC<WebPlayerOverlayProps> = ({
  title,
  initialCandidate,
  queue,
  mediaContext,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [activeQueue, setActiveQueue] = useState<StreamCandidate[]>(() =>
    queue.length > 0 ? queue : [initialCandidate]
  );
  const [queueIndex, setQueueIndex] = useState(() =>
    Math.max(0, (queue.length > 0 ? queue : [initialCandidate]).findIndex((c) => c.id === initialCandidate.id))
  );
  const activeCandidate = activeQueue[queueIndex] || initialCandidate;

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hudVisible, setHudVisible] = useState(true);
  const [centerFeedback, setCenterFeedback] = useState<string | null>(null);
  const [showStreamsMenu, setShowStreamsMenu] = useState(false);
  const [showStreamInfo, setShowStreamInfo] = useState(false);
  const [streamInfoTab, setStreamInfoTab] = useState<'stream' | 'report'>('stream');
  const [selectedTier, setSelectedTier] = useState<string>(
    () => initialCandidate.tierGroup || 'External Accounts'
  );
  const [retryingTier, setRetryingTier] = useState<string | null>(null);
  const [stallCount, setStallCount] = useState(0);
  const [audioTracks, setAudioTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [activeAudio, setActiveAudio] = useState<number>(-1);
  const [activeSub, setActiveSub] = useState<number>(-1);
  const [showTrackMenu, setShowTrackMenu] = useState<'audio' | 'sub' | null>(null);
  const [isBuffering, setIsBuffering] = useState(true);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [aspectMode, setAspectMode] = useState<'fit' | 'fill'>('fit');
  const [externalSubs, setExternalSubs] = useState<ExternalSubtitleTrack[]>([]);
  const [loadingExtSubs, setLoadingExtSubs] = useState(false);
  const [activeExtSubId, setActiveExtSubId] = useState<string | null>(null);
  const [loadingSubId, setLoadingSubId] = useState<string | null>(null);

  const hideTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const hotswapStallTimerRef = useRef<number | null>(null);
  const resumeTimestampRef = useRef<number>(0);
  const extBlobUrlsRef = useRef<string[]>([]);

  const orderedTiers = useMemo(
    () => [
      'External Accounts',
      'Personal Media',
      'IPTV VOD',
      'Catalog Providers',
      'Priority 4K/HD',
      'Internal 77+ Servers',
    ],
    []
  );

  const tierMap = useMemo(() => {
    const map = new Map<string, StreamCandidate[]>();
    for (const tier of orderedTiers) map.set(tier, []);
    for (const cand of activeQueue) {
      const key = cand.tierGroup || 'Priority 4K/HD';
      const arr = map.get(key) || [];
      arr.push(cand);
      map.set(key, arr);
    }
    return map;
  }, [activeQueue, orderedTiers]);

  const switchToCandidate = (targetIdx: number, preserveTimestamp = true, reason?: string) => {
    if (targetIdx < 0 || targetIdx >= activeQueue.length) return;
    if (preserveTimestamp && videoRef.current && videoRef.current.currentTime > 1) {
      resumeTimestampRef.current = videoRef.current.currentTime;
    }
    setQueueIndex(targetIdx);
    setPlaybackError(null);
    setIsBuffering(true);
    if (reason) setCenterFeedback(reason);
  };

  const revealHud = () => {
    setHudVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!showStreamsMenu && !showTrackMenu && !showStreamInfo) {
        setHudVisible(false);
      }
    }, 3000);
  };

  useEffect(() => {
    revealHud();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [showStreamsMenu, showTrackMenu, showStreamInfo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    hlsRef.current?.destroy();
    hlsRef.current = null;
    if (stallTimerRef.current) window.clearTimeout(stallTimerRef.current);

    setIsBuffering(true);
    setPlaybackError(null);
    video.muted = false;
    video.volume = 1;

    let started = false;
    const markStarted = () => {
      started = true;
      setIsBuffering(false);
      setPlaybackError(null);
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };

    stallTimerRef.current = window.setTimeout(() => {
      if (!started) {
        setIsBuffering(false);
        setPlaybackError(
          formatWebPlaybackError(
            activeCandidate,
            'Playback stalled or timed out after 10 seconds.'
          )
        );
        setHudVisible(true);
      }
    }, 10_000);

    const onPlaying = () => {
      markStarted();
      if (hotswapStallTimerRef.current) {
        window.clearTimeout(hotswapStallTimerRef.current);
        hotswapStallTimerRef.current = null;
      }
    };
    const onCanPlay = () => {
      markStarted();
      if (resumeTimestampRef.current > 1 && video.currentTime < 1) {
        try {
          video.currentTime = resumeTimestampRef.current;
        } catch {
          // ignore seek error before metadata
        }
        resumeTimestampRef.current = 0;
      }
    };
    const onWaitingOrStalled = () => {
      if (!started || video.paused) return;
      setIsBuffering(true);
      if (hotswapStallTimerRef.current) return;
      hotswapStallTimerRef.current = window.setTimeout(() => {
        hotswapStallTimerRef.current = null;
        if (queueIndex + 1 < activeQueue.length) {
          setStallCount((c) => c + 1);
          switchToCandidate(
            queueIndex + 1,
            true,
            `Stall > 3s · Hot-swapped to ${activeQueue[queueIndex + 1].sourceName}`
          );
        }
      }, 3000);
    };

    video.addEventListener('playing', onPlaying);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('waiting', onWaitingOrStalled);
    video.addEventListener('stalled', onWaitingOrStalled);

    const src = activeCandidate.url;
    if (Hls.isSupported() && (activeCandidate.isHls || src.toLowerCase().includes('.m3u8'))) {
      const hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.muted = false;
        video.play().catch(() => undefined);
        const mappedAudio = hls.audioTracks.map((t, i) => ({
          id: i,
          name: t.name || t.lang || `Audio ${i + 1}`,
        }));
        setAudioTracks(mappedAudio);
        setSubtitleTracks(hls.subtitleTracks.map((t, i) => ({ id: i, name: t.name || t.lang || `Sub ${i + 1}` })));

        const prefLang = (mediaContext?.preferredAudioLanguage || '').trim().toLowerCase();
        if (prefLang && !prefLang.includes('original') && hls.audioTracks.length > 1) {
          const token = prefLang.replace(/\s*dub\s*$/i, '').trim();
          const matchIdx = hls.audioTracks.findIndex((t) => {
            const hay = `${t.name || ''} ${t.lang || ''}`.toLowerCase();
            return hay.includes(token) || (token.length >= 2 && hay.startsWith(token.slice(0, 2)));
          });
          if (matchIdx >= 0) {
            hls.audioTrack = matchIdx;
            setActiveAudio(matchIdx);
          }
        }
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          if (queueIndex + 1 < activeQueue.length) {
            setStallCount((c) => c + 1);
            switchToCandidate(queueIndex + 1, true, `Switched to ${activeQueue[queueIndex + 1].sourceName}`);
          } else {
            setIsBuffering(false);
            setPlaybackError(
              formatWebPlaybackError(
                activeCandidate,
                `HLS playback error (${data.details || 'stream failed'}).`
              )
            );
            setHudVisible(true);
          }
        }
      });
    } else {
      video.src = src;
      video.play().catch(() => undefined);
    }

    return () => {
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('waiting', onWaitingOrStalled);
      video.removeEventListener('stalled', onWaitingOrStalled);
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      if (hotswapStallTimerRef.current) {
        window.clearTimeout(hotswapStallTimerRef.current);
        hotswapStallTimerRef.current = null;
      }
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [activeCandidate.url, activeCandidate.isHls, queueIndex, activeQueue.length]);

  useEffect(() => {
    const hasEmbeddedSubs = subtitleTracks.length > 0;
    if (hasEmbeddedSubs || (!mediaContext?.imdbId && !mediaContext?.tmdbId)) {
      return;
    }
    const controller = new AbortController();
    setLoadingExtSubs(true);
    fetchExternalSubtitles({
      imdbId: mediaContext?.imdbId,
      tmdbId: mediaContext?.tmdbId,
      isSeries: mediaContext?.isSeries,
      season: mediaContext?.season,
      episode: mediaContext?.episode,
      addons: mediaContext?.stremioAddons,
      signal: controller.signal,
    })
      .then((tracks) => {
        if (!controller.signal.aborted) {
          setExternalSubs(tracks);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingExtSubs(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    subtitleTracks.length,
    mediaContext?.imdbId,
    mediaContext?.tmdbId,
    mediaContext?.isSeries,
    mediaContext?.season,
    mediaContext?.episode,
    mediaContext?.stremioAddons,
  ]);

  useEffect(() => {
    return () => {
      for (const u of extBlobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      extBlobUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    const selectedTrack = externalSubs.find((t) => t.id === activeExtSubId);
    for (let i = 0; i < video.textTracks.length; i++) {
      const tt = video.textTracks[i];
      if (selectedTrack && tt.label === selectedTrack.label) {
        tt.mode = 'showing';
      } else {
        tt.mode = 'disabled';
      }
    }
  }, [activeExtSubId, externalSubs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const video = videoRef.current;
      if (!video) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (showStreamsMenu || showTrackMenu || showStreamInfo) {
          setShowStreamsMenu(false);
          setShowTrackMenu(null);
          setShowStreamInfo(false);
        } else if (hudVisible) {
          setHudVisible(false);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
        setCenterFeedback('-10s');
        revealHud();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || video.currentTime + 10, video.currentTime + 10);
        setCenterFeedback('+10s');
        revealHud();
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (video.paused) {
          video.play().catch(() => undefined);
          setCenterFeedback('Playing');
        } else {
          video.pause();
          setCenterFeedback('Paused');
        }
        revealHud();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        revealHud();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hudVisible, showStreamsMenu, showTrackMenu, showStreamInfo, onClose]);

  useEffect(() => {
    if (!centerFeedback) return;
    const t = window.setTimeout(() => setCenterFeedback(null), 1000);
    return () => window.clearTimeout(t);
  }, [centerFeedback]);

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleSeekBy = (deltaSeconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const maxTime = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : video.currentTime + Math.max(0, deltaSeconds);
    video.currentTime = Math.max(0, Math.min(maxTime, video.currentTime + deltaSeconds));
    setCenterFeedback(deltaSeconds < 0 ? `${deltaSeconds}s` : `+${deltaSeconds}s`);
    revealHud();
  };

  const handleTogglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
      setCenterFeedback('Playing');
    } else {
      video.pause();
      setCenterFeedback('Paused');
    }
    revealHud();
  };

  const getDirectStreamUrl = (url: string): string => {
    if (url.startsWith('/api/proxy?url=')) {
      try {
        return decodeURIComponent(url.slice('/api/proxy?url='.length));
      } catch {
        return url;
      }
    }
    return url;
  };

  const handleOpenInVlc = () => {
    const directUrl = getDirectStreamUrl(activeCandidate.url);
    navigator.clipboard?.writeText(directUrl).catch(() => undefined);
    try {
      window.open(`vlc://${directUrl}`, '_blank');
    } catch {
      // Clipboard copy fallback already handled
    }
    setCenterFeedback('Opened in VLC · URL copied');
    revealHud();
  };

  const handleSelectExternalSub = async (track: ExternalSubtitleTrack) => {
    if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
    setActiveSub(-1);
    if (track.blobUrl) {
      setActiveExtSubId(track.id);
      setShowTrackMenu(null);
      return;
    }
    setLoadingSubId(track.id);
    try {
      const blobUrl = await loadSubtitleAsVttBlobUrl(track.url);
      extBlobUrlsRef.current.push(blobUrl);
      setExternalSubs((prev) =>
        prev.map((t) => (t.id === track.id ? { ...t, blobUrl } : t))
      );
      setActiveExtSubId(track.id);
      setShowTrackMenu(null);
    } catch {
      setCenterFeedback('Failed to load subtitle');
    } finally {
      setLoadingSubId(null);
    }
  };

  return (
    <div
      data-player-overlay="true"
      data-hud-visible={hudVisible ? 'true' : 'false'}
      data-modal-root="true"
      onMouseMove={revealHud}
      onClick={revealHud}
      style={{ backgroundColor: '#000000' }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]"
    >
      <video
        ref={videoRef}
        autoPlay
        muted={false}
        playsInline
        controls={false}
        onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime || 0)}
        onLoadedMetadata={() => setDuration(videoRef.current?.duration || 0)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          if (queueIndex + 1 < activeQueue.length) {
            setStallCount((c) => c + 1);
            switchToCandidate(queueIndex + 1, true, `Switched to ${activeQueue[queueIndex + 1].sourceName}`);
          } else {
            setIsBuffering(false);
            setPlaybackError(
              formatWebPlaybackError(
                activeCandidate,
                'Unable to play this stream in WebView.'
              )
            );
            setHudVisible(true);
          }
        }}
        style={{ backgroundColor: '#000000' }}
        className={`h-full w-full bg-[#000000] ${
          aspectMode === 'fill' ? 'object-cover' : 'object-contain'
        }`}
      >
        {externalSubs
          .filter((t) => Boolean(t.blobUrl))
          .map((t) => (
            <track
              key={t.id}
              kind="subtitles"
              label={t.label}
              srcLang={t.lang}
              src={t.blobUrl}
              default={activeExtSubId === t.id}
            />
          ))}
      </video>

      {isBuffering && !playbackError && (
        <div className="pointer-events-none absolute flex items-center gap-2.5 rounded-full bg-black/80 px-5 py-2.5 text-xs font-bold text-cyan-300 backdrop-blur-md">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" />
          <span>Loading {activeCandidate.sourceName}...</span>
        </div>
      )}

      {playbackError && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute z-20 flex max-w-md flex-col items-center gap-3 rounded-3xl border border-white/15 bg-[#0b1324]/95 p-6 text-center shadow-2xl backdrop-blur-md"
        >
          <p className="text-base font-extrabold text-white">Playback Unavailable</p>
          <p className="text-xs text-slate-300">{playbackError}</p>
          <div className="mt-1 flex flex-wrap justify-center gap-2.5">
            {activeQueue.length > 1 && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => {
                  switchToCandidate((queueIndex + 1) % activeQueue.length, true);
                }}
                className="rounded-full bg-cyan-400 px-5 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-300 focus:ring-2 focus:ring-cyan-400"
              >
                Try next server
              </button>
            )}
            <button
              type="button"
              data-focusable="true"
              onClick={handleOpenInVlc}
              className="rounded-full border border-cyan-400/50 bg-cyan-400/15 px-5 py-2 text-xs font-extrabold text-cyan-300 hover:bg-cyan-400/25 focus:ring-2 focus:ring-cyan-400"
            >
              Open in VLC
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={onClose}
              className="rounded-full bg-white/15 px-5 py-2 text-xs font-bold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {centerFeedback && !hudVisible && (
        <div className="pointer-events-none absolute flex items-center gap-2 rounded-full bg-black/70 px-5 py-2.5 text-sm font-bold text-white backdrop-blur-md">
          {centerFeedback === 'Paused' ? (
            <Pause className="h-4 w-4 text-cyan-400" />
          ) : (
            <Play className="h-4 w-4 text-cyan-400" />
          )}
          <span>{centerFeedback}</span>
        </div>
      )}

      {/* Center Transport Controls (-10s, Play/Pause, +10s) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute flex items-center gap-6 transition-opacity duration-300 ${
          hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSeekBy(-10)}
          aria-label="Rewind 10 seconds"
          className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition hover:scale-105 hover:border-cyan-400/70 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          <RotateCcw className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-bold leading-none">-10s</span>
        </button>

        <button
          type="button"
          onClick={handleTogglePlayPause}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex h-16 w-16 items-center justify-center rounded-full border border-cyan-300/40 bg-white/90 text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:scale-105 hover:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          {isPlaying ? <Pause className="h-7 w-7 fill-current" /> : <Play className="ml-0.5 h-7 w-7 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => handleSeekBy(10)}
          aria-label="Forward 10 seconds"
          className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition hover:scale-105 hover:border-cyan-400/70 hover:bg-black/75 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          <RotateCw className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-bold leading-none">+10s</span>
        </button>
      </div>

      {/* Top Gradient HUD */}
      <div
        className={`absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/40 to-transparent px-6 py-5 transition-opacity duration-300 ${
          hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h2 className="text-base font-bold text-white">{title}</h2>
          <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-bold text-cyan-300">
            {activeCandidate.qualityLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-focusable="true"
            onClick={() => {
              setShowStreamInfo(false);
              setShowTrackMenu(null);
              setSelectedTier(activeCandidate.tierGroup || 'Priority 4K/HD');
              setShowStreamsMenu((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
          >
            <Server className="h-3.5 w-3.5 text-[#00D4FF]" />
            <span>Sources</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => {
              setShowStreamsMenu(false);
              setShowTrackMenu(null);
              setShowStreamInfo((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
          >
            <Info className="h-3.5 w-3.5 text-[#00D4FF]" />
            <span>Stream info</span>
          </button>
        </div>
      </div>

      {/* Bottom Gradient HUD */}
      <div
        className={`absolute inset-x-0 bottom-0 flex flex-col gap-3 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-6 py-5 transition-opacity duration-300 ${
          hudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            if (videoRef.current && duration > 0) {
              videoRef.current.currentTime = ratio * duration;
            }
          }}
          className="h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-white/25"
        >
          <div
            style={{ width: `${progress}%` }}
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-white"
          />
        </div>

        <div className="flex items-center justify-between text-xs text-slate-200">
          <span className="font-medium">
            {formatTime(currentTime)} / {formatTime(duration)} · {isPlaying ? 'Playing' : 'Paused'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setAspectMode((m) => (m === 'fit' ? 'fill' : 'fit'))}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Aspect: {aspectMode === 'fit' ? 'Fit' : 'Fill'}</span>
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={handleOpenInVlc}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
            >
              <ExternalLink className="h-3.5 w-3.5 text-cyan-300" />
              <span>Open in VLC</span>
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={() => setShowTrackMenu(showTrackMenu === 'audio' ? null : 'audio')}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
            >
              <Music className="h-3.5 w-3.5" />
              <span>Audio</span>
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={() => setShowTrackMenu(showTrackMenu === 'sub' ? null : 'sub')}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 font-semibold text-white hover:bg-white/25 focus:ring-2 focus:ring-cyan-400"
            >
              <Captions className="h-3.5 w-3.5" />
              <span>
                Subtitles
                {activeExtSubId || activeSub >= 0 ? ' · On' : ''}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Two-Column Sources Switcher Overlay */}
      {showStreamsMenu && (
        <div
          data-modal-root="true"
          onClick={(e) => {
            e.stopPropagation();
            setShowStreamsMenu(false);
          }}
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-[78vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-cyan-400/35 bg-[#07101f]/90 shadow-2xl backdrop-blur-2xl"
          >
            {/* Active Header Badge */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-6 py-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-full bg-[#00D4FF] px-3.5 py-1 text-xs font-extrabold text-[#06121E]">
                  Sources • {activeCandidate.qualityLabel} • {activeCandidate.sourceName}
                </span>
                <span className="text-xs font-semibold text-slate-400">
                  {activeQueue.length} verified node{activeQueue.length === 1 ? '' : 's'}
                </span>
              </div>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setShowStreamsMenu(false)}
                aria-label="Close Sources"
                className="px-2.5 py-1.5"
              >
                <X className="h-4 w-4" />
              </SlantedPill>
            </div>

            {/* Two-Column Body */}
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              {/* Left Pane: In your order */}
              <div className="w-full shrink-0 border-b border-white/10 bg-black/25 p-4 md:w-64 md:border-b-0 md:border-r overflow-y-auto">
                <p className="mb-3 px-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  In your order
                </p>
                <div className="flex flex-col gap-1.5">
                  {Array.from(tierMap.entries()).map(([tier, items]) => {
                    const isSelected = selectedTier === tier;
                    return (
                      <div
                        key={tier}
                        className={`rounded-2xl border p-2.5 transition ${
                          isSelected
                            ? 'border-[#00D4FF]/60 bg-[#00D4FF]/14'
                            : 'border-white/10 bg-white/5 hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          onClick={() => setSelectedTier(tier)}
                          className="flex w-full items-center justify-between gap-2 text-left"
                        >
                          <span
                            className={`text-xs font-extrabold ${
                              isSelected ? 'text-[#38E8FF]' : 'text-white'
                            }`}
                          >
                            {tier}
                          </span>
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                            {items.length}
                          </span>
                        </button>

                        {items.length === 0 && (
                          <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                            <span className="text-[10px] text-slate-400">
                              Nothing for this one
                            </span>
                            <button
                              type="button"
                              tabIndex={0}
                              data-focusable="true"
                              disabled={retryingTier === tier}
                              onClick={async () => {
                                setRetryingTier(tier);
                                await Promise.allSettled(
                                  activeQueue.slice(0, 3).map((c) => probeStreamCandidate(c.url))
                                );
                                setRetryingTier(null);
                                setCenterFeedback(`Looked again in ${tier}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-cyan-400/15 px-2 py-0.5 text-[10px] font-bold text-[#38E8FF] hover:bg-cyan-400/25"
                            >
                              <RefreshCw
                                className={`h-2.5 w-2.5 ${retryingTier === tier ? 'animate-spin' : ''}`}
                              />
                              <span>look again</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Pane: Stream Nodes / Files */}
              <div className="flex-1 overflow-y-auto p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-extrabold text-[#38E8FF]">{selectedTier}</p>
                  <span className="text-[11px] text-slate-400">
                    Click any node for timestamp-preserved hot-swap
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  {(tierMap.get(selectedTier) || []).length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-xs text-slate-300">
                      Nothing for this one • click <strong className="text-[#38E8FF]">look again</strong> in the left pane to run a targeted retry.
                    </div>
                  ) : (
                    (tierMap.get(selectedTier) || []).map((cand) => {
                      const idxInQueue = activeQueue.findIndex((q) => q.id === cand.id);
                      const isCurrent = cand.id === activeCandidate.id;
                      return (
                        <button
                          key={`node-${cand.id}`}
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          onClick={() => {
                            if (idxInQueue >= 0) {
                              switchToCandidate(
                                idxInQueue,
                                true,
                                `Hot-swapped to ${cand.sourceName}`
                              );
                            }
                            setShowStreamsMenu(false);
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                            isCurrent
                              ? 'border-[#00D4FF] bg-[#00D4FF]/15'
                              : 'border-white/10 bg-white/5 hover:border-cyan-400/50 hover:bg-white/10'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {isCurrent && (
                                <span className="inline-flex h-3.5 items-end gap-0.5" aria-hidden="true">
                                  <span className="omia-eq-bar-1 h-3 w-0.5 rounded-full bg-[#00D4FF]" />
                                  <span className="omia-eq-bar-2 h-3 w-0.5 rounded-full bg-[#00D4FF]" />
                                  <span className="omia-eq-bar-3 h-3 w-0.5 rounded-full bg-[#00D4FF]" />
                                </span>
                              )}
                              <p className="truncate text-xs font-extrabold text-white">
                                {cand.title}
                              </p>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                              <span className="rounded bg-[#00D4FF]/20 px-1.5 py-0.5 text-[#38E8FF]">
                                {cand.qualityLabel}
                              </span>
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                                {cand.container || (cand.isHls ? 'HLS' : 'MP4')}
                              </span>
                              {cand.codec && (
                                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                                  {cand.codec}
                                </span>
                              )}
                              {cand.dynamicRange && cand.dynamicRange !== 'SDR' && (
                                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-amber-300">
                                  {cand.dynamicRange}
                                </span>
                              )}
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                                {cand.audioFormat}
                              </span>
                              <span className="text-slate-400">
                                {cand.sourceName}
                                {cand.throughputMbps
                                  ? ` · ${cand.throughputMbps} Mbps`
                                  : ` · ${cand.latencyMs}ms`}
                              </span>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-extrabold ${
                              isCurrent
                                ? 'bg-[#00D4FF] text-[#06121E]'
                                : 'bg-white/10 text-slate-200'
                            }`}
                          >
                            {isCurrent ? 'Playing now' : 'Switch'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stream Info Overlay */}
      {showStreamInfo && (
        <div
          data-modal-root="true"
          onClick={(e) => {
            e.stopPropagation();
            setShowStreamInfo(false);
          }}
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-cyan-400/35 bg-[#07101f]/92 shadow-2xl backdrop-blur-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <Activity className="h-5 w-5 text-[#00D4FF]" />
                <h3 className="text-base font-extrabold text-white">Stream info</h3>
              </div>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setShowStreamInfo(false)}
                aria-label="Close Stream info"
                className="px-2.5 py-1.5"
              >
                <X className="h-4 w-4" />
              </SlantedPill>
            </div>

            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              {/* Left Tabs */}
              <div className="flex w-full shrink-0 flex-row gap-2 border-b border-white/10 bg-black/25 p-4 md:w-48 md:flex-col md:border-b-0 md:border-r">
                <SlantedPill
                  tabIndex={0}
                  data-focusable="true"
                  active={streamInfoTab === 'stream'}
                  variant={streamInfoTab === 'stream' ? 'primary' : 'secondary'}
                  onClick={() => setStreamInfoTab('stream')}
                  className="px-4 py-2 text-xs font-extrabold"
                >
                  <span>Stream</span>
                </SlantedPill>
                <SlantedPill
                  tabIndex={0}
                  data-focusable="true"
                  active={streamInfoTab === 'report'}
                  variant={streamInfoTab === 'report' ? 'primary' : 'secondary'}
                  onClick={() => setStreamInfoTab('report')}
                  className="px-4 py-2 text-xs font-extrabold"
                >
                  <span>Report card</span>
                </SlantedPill>
              </div>

              {/* 3-Column Metrics Grid */}
              <div className="flex-1 overflow-y-auto p-6">
                {(() => {
                  const v = videoRef.current;
                  const liveRes =
                    v && v.videoWidth > 0 && v.videoHeight > 0
                      ? `${v.videoWidth}×${v.videoHeight}`
                      : activeCandidate.resolution || '—';
                  const playbackQual = v?.getVideoPlaybackQuality?.();
                  const droppedFrames =
                    playbackQual && typeof playbackQual.droppedVideoFrames === 'number'
                      ? String(playbackQual.droppedVideoFrames)
                      : '—';
                  let bufferAhead = '—';
                  if (v && v.buffered && v.buffered.length > 0) {
                    const end = v.buffered.end(v.buffered.length - 1);
                    bufferAhead = `${Math.max(0, end - v.currentTime).toFixed(1)}s`;
                  }
                  const activeAudioName =
                    audioTracks.find((t) => t.id === activeAudio)?.name ||
                    mediaContext?.preferredAudioLanguage ||
                    '—';
                  const activeSubName =
                    externalSubs.find((s) => s.id === activeExtSubId)?.label ||
                    subtitleTracks.find((s) => s.id === activeSub)?.name ||
                    'Off';

                  if (streamInfoTab === 'report') {
                    return (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <p className="text-[11px] font-extrabold uppercase text-[#38E8FF]">
                            Playback Health
                          </p>
                          <p className="mt-2 text-2xl font-black text-white">
                            {stallCount === 0 ? 'Optimal' : `${stallCount} Stall${stallCount === 1 ? '' : 's'}`}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            Auto hot-swap triggers if buffering exceeds 3s.
                          </p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <p className="text-[11px] font-extrabold uppercase text-[#38E8FF]">
                            Probe Status
                          </p>
                          <p className="mt-2 text-2xl font-black text-white">
                            {activeCandidate.probeVerified ? 'Verified' : 'Direct'}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            Throughput:{' '}
                            {activeCandidate.throughputMbps
                              ? `${activeCandidate.throughputMbps} Mbps`
                              : '—'}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <p className="text-[11px] font-extrabold uppercase text-[#38E8FF]">
                            Failover Pool
                          </p>
                          <p className="mt-2 text-2xl font-black text-white">
                            {Math.max(0, activeQueue.length - 1)} Backups
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            Ready in memory for instant switch.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {/* Column 1: Source & Player Engine */}
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                        <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                          Source & Player Engine
                        </h4>
                        <dl className="space-y-2 text-xs">
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Tier</dt>
                            <dd className="font-bold text-white">{activeCandidate.tierGroup || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Node</dt>
                            <dd className="truncate font-bold text-white">{activeCandidate.sourceName || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Container</dt>
                            <dd className="font-bold text-white">{activeCandidate.container || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Engine</dt>
                            <dd className="font-bold text-white">
                              {hlsRef.current ? 'HLS.js' : 'HTML5 Video'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Throughput</dt>
                            <dd className="font-bold text-white">
                              {activeCandidate.throughputMbps ? `${activeCandidate.throughputMbps} Mbps` : '—'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Latency</dt>
                            <dd className="font-bold text-white">
                              {activeCandidate.latencyMs ? `${activeCandidate.latencyMs} ms` : '—'}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* Column 2: Video */}
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                        <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                          Video
                        </h4>
                        <dl className="space-y-2 text-xs">
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Resolution</dt>
                            <dd className="font-bold text-white">{liveRes}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Quality Tier</dt>
                            <dd className="font-bold text-white">{activeCandidate.qualityLabel || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Codec</dt>
                            <dd className="font-bold text-white">{activeCandidate.codec || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Dynamic Range</dt>
                            <dd className="font-bold text-white">{activeCandidate.dynamicRange || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Frame Rate</dt>
                            <dd className="font-bold text-white">
                              {activeCandidate.fps ? `${activeCandidate.fps} fps` : '—'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Dropped Frames</dt>
                            <dd className="font-bold text-white">{droppedFrames}</dd>
                          </div>
                        </dl>
                      </div>

                      {/* Column 3: Audio & Subtitle */}
                      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                        <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                          Audio & Subtitle
                        </h4>
                        <dl className="space-y-2 text-xs">
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Format</dt>
                            <dd className="font-bold text-white">{activeCandidate.audioFormat || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Audio Track</dt>
                            <dd className="truncate font-bold text-white">{activeAudioName}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Language</dt>
                            <dd className="font-bold text-white">{activeCandidate.language || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Subtitle</dt>
                            <dd className="truncate font-bold text-white">{activeSubName}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">External Subs</dt>
                            <dd className="font-bold text-white">
                              {externalSubs.length > 0 ? String(externalSubs.length) : '—'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-slate-400">Buffer Ahead</dt>
                            <dd className="font-bold text-white">{bufferAhead}</dd>
                          </div>
                        </dl>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {showTrackMenu && (
        <div className="absolute bottom-20 right-6 w-60 rounded-2xl border border-white/15 bg-[#091122]/95 p-3 shadow-2xl backdrop-blur-xl">
          <p className="mb-2 text-xs font-bold text-slate-400">
            {showTrackMenu === 'audio' ? 'Audio Tracks' : 'Subtitles'}
          </p>
          {showTrackMenu === 'audio' ? (
            audioTracks.length === 0 ? (
              <p className="text-xs text-slate-400">Default stream audio</p>
            ) : (
              audioTracks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (hlsRef.current) hlsRef.current.audioTrack = t.id;
                    setActiveAudio(t.id);
                    setShowTrackMenu(null);
                  }}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs ${
                    activeAudio === t.id ? 'bg-cyan-400/20 text-cyan-300' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {t.name}
                </button>
              ))
            )
          ) : (
            <div className="flex max-h-60 flex-col gap-1 overflow-y-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  if (hlsRef.current) hlsRef.current.subtitleTrack = -1;
                  setActiveSub(-1);
                  setActiveExtSubId(null);
                  setShowTrackMenu(null);
                }}
                className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs ${
                  activeSub === -1 && !activeExtSubId
                    ? 'bg-cyan-400/20 text-cyan-300'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                Off
              </button>
              {subtitleTracks.map((t) => (
                <button
                  key={`emb-${t.id}`}
                  type="button"
                  onClick={() => {
                    if (hlsRef.current) hlsRef.current.subtitleTrack = t.id;
                    setActiveExtSubId(null);
                    setActiveSub(t.id);
                    setShowTrackMenu(null);
                  }}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs ${
                    activeSub === t.id ? 'bg-cyan-400/20 text-cyan-300' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {t.name}
                </button>
              ))}
              {loadingExtSubs && (
                <p className="px-3 py-1.5 text-[11px] text-cyan-300">
                  Fetching external subtitles...
                </p>
              )}
              {!loadingExtSubs && subtitleTracks.length === 0 && externalSubs.length === 0 && (
                <p className="px-3 py-1.5 text-[11px] text-slate-400">
                  No external subtitles found
                </p>
              )}
              {externalSubs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectExternalSub(t)}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs ${
                    activeExtSubId === t.id
                      ? 'bg-cyan-400/20 text-cyan-300'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {loadingSubId === t.id ? `Loading ${t.label}...` : t.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
