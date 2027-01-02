import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  KeyRound,
  Mic,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  FloxProfile,
  MediaItem,
  NavSection,
  OmAiScreenContext,
} from '../types';
import {
  buildGuidedQuestions,
  computeMultiSourceRatings,
  DEFAULT_GEMINI_MODEL,
  extractOmAiConstraints,
  getOmAiLlmKey,
  getTopTasteSummary,
  loadOmAiTasteProfile,
  OmAiConstraints,
  recordOmAiSignal,
  resetOmAiGeminiModel,
  runOmAiDiscovery,
} from '../services/omAiService';
import {
  OmAiSearchCategory,
  OmAiSettingsPane,
  OmAiToolExecutionLog,
  resolveSettingHelp,
  runOmAiAgentTurn,
} from '../services/omAiAgentService';
import { speakOmAi, stopOmAiSpeaking } from '../services/omAiVoiceService';
import { SlantedPill } from './SlantedUi';
import { normalizePosterUrl } from '../services/catalogService';

interface OmAiOverlayProps {
  screenContext: OmAiScreenContext;
  activeProfile: FloxProfile;
  allowAdult: boolean;
  localCatalog: MediaItem[];
  onSelectMedia: (item: MediaItem, preferredAudioLanguage?: string) => void;
  onSurprisePlay: (item: MediaItem, preferredAudioLanguage?: string) => void;
  onNavigateTo?: (screen: NavSection) => void;
  onSearchAndOpen?: (query: string, category: OmAiSearchCategory) => string;
  onManageProvider?: (
    action: 'add' | 'remove' | 'reorder',
    name: string,
    priority?: number
  ) => string;
  onOpenSettingsPane?: (pane: OmAiSettingsPane) => void;
  onClose: () => void;
}

const CONTEXT_BADGE: Record<OmAiScreenContext, string> = {
  HOME: 'Home Universe',
  MOVIES: 'Movies Mode',
  SERIES: 'Series Mode',
  ANIME: 'Anime Mode',
  PROVIDERS: 'Providers Mode',
  SEARCH: 'Search Mode',
  DISCOVER: 'Discover Mode',
  IPTV_VOD: 'IPTV Mode',
  MY_MEDIA: 'My Media Mode',
  WATCHLIST: 'Watchlist Mode',
  MEDIA_HUB: 'Media Hub Mode',
  SETTINGS: 'Settings Helper',
};

const PIVOT_GENRES = ['Sci-Fi', 'Thriller', 'Mystery', 'Comedy', 'Action', 'Fantasy', 'Crime'];

export const OmAiOverlay: React.FC<OmAiOverlayProps> = ({
  screenContext,
  activeProfile,
  allowAdult,
  localCatalog,
  onSelectMedia,
  onSurprisePlay,
  onNavigateTo,
  onSearchAndOpen,
  onManageProvider,
  onOpenSettingsPane,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('');
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'processing' | 'speaking'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsMuted, setTtsMuted] = useState(false);
  const [agentReply, setAgentReply] = useState<string | null>(null);
  const [agentNeedsKey, setAgentNeedsKey] = useState<boolean>(() => !getOmAiLlmKey());
  const [modelNotFoundError, setModelNotFoundError] = useState<string | null>(null);
  const [agentToolLogs, setAgentToolLogs] = useState<OmAiToolExecutionLog[]>([]);
  const [constraints, setConstraints] = useState<OmAiConstraints>(() =>
    extractOmAiConstraints('', screenContext)
  );
  const [results, setResults] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const voiceBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const taste = useMemo(
    () => loadOmAiTasteProfile(activeProfile.id),
    [activeProfile.id]
  );
  const tasteSummary = useMemo(() => getTopTasteSummary(taste), [taste]);
  const guidedCards = useMemo(() => buildGuidedQuestions(constraints), [constraints]);

  useEffect(() => {
    const t = window.setTimeout(() => voiceBtnRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(t);
      stopOmAiSpeaking();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const active = document.activeElement as HTMLElement | null;
        if (active?.getAttribute('data-tv-editing') === 'true') return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const executeDiscovery = useCallback(
    async (nextConstraints: OmAiConstraints, recordQuery?: string) => {
      setConstraints(nextConstraints);
      setHasSearched(true);
      setLoading(true);
      if (recordQuery) {
        recordOmAiSignal(activeProfile.id, {
          query: recordQuery,
          genres: nextConstraints.genre ? [nextConstraints.genre] : undefined,
          audioLanguage: nextConstraints.audioLanguage,
          rating: nextConstraints.minRating,
        });
      }
      const controller = new AbortController();
      try {
        const found = await runOmAiDiscovery({
          constraints: nextConstraints,
          localCatalog,
          allowAdult,
          signal: controller.signal,
        });
        setResults(found);
      } finally {
        setLoading(false);
      }
    },
    [activeProfile.id, allowAdult, localCatalog]
  );

  // Initial context-aware discovery preview
  useEffect(() => {
    const initial = extractOmAiConstraints('', screenContext);
    void executeDiscovery(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenContext]);

  const sayReply = useCallback(
    async (text: string) => {
      if (ttsMuted || !text.trim()) return;
      setVoiceState('speaking');
      try {
        await speakOmAi(text);
      } finally {
        setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
      }
    },
    [ttsMuted]
  );

  const handleSubmitPrompt = useCallback(
    (rawText?: string, viaVoice = false) => {
      const text = (rawText ?? prompt).trim();
      const parsed = extractOmAiConstraints(text, screenContext);
      void executeDiscovery(parsed, text || undefined);

      if (!text) return;

      const hasKey = Boolean(getOmAiLlmKey());
      setAgentNeedsKey(!hasKey);

      if (!hasKey) {
        const msg =
          'Add your Gemini API key in Settings → Playback → OM AI Voice & Gemini Key to unlock live voice reasoning and tool actions.';
        setAgentReply(msg);
        setAgentToolLogs([]);
        if (viaVoice) void sayReply('Please add your Gemini API key in Settings to use voice commands.');
        return;
      }

      setVoiceState('processing');
      setModelNotFoundError(null);
      setAgentToolLogs([]);
      void runOmAiAgentTurn({
        userMessage: text,
        screenContext,
        activeProfileName: activeProfile.name,
        handlers: {
          navigate_to: (screen) => {
            if (onNavigateTo) {
              onClose();
              onNavigateTo(screen);
              return `Navigated to ${screen}.`;
            }
            return `Ready to navigate to ${screen}.`;
          },
          search_and_open: (q, category) => {
            if (onSearchAndOpen) {
              return onSearchAndOpen(q, category);
            }
            const nextC = extractOmAiConstraints(q, screenContext);
            void executeDiscovery(nextC, q);
            return `Searching ${category} for ${q}.`;
          },
          manage_provider: (action, name, priority) => {
            if (onManageProvider) {
              return onManageProvider(action, name, priority);
            }
            return `Provider action "${action}" for "${name}" noted. Open Settings → Sources to manage providers.`;
          },
          help_with_setting: (question) => {
            const help = resolveSettingHelp(question);
            if (onOpenSettingsPane && help.pane) {
              onClose();
              onOpenSettingsPane(help.pane);
            }
            return help;
          },
        },
      }).then((resp) => {
        setAgentNeedsKey(Boolean(resp.needsApiKey));
        if (resp.modelNotFound) {
          setModelNotFoundError(resp.replyText);
          setAgentReply(null);
        } else {
          setModelNotFoundError(null);
          setAgentReply(resp.replyText);
        }
        setAgentToolLogs(resp.toolLogs);
        setVoiceState('idle');
        if (resp.spokenConfirmation) {
          void sayReply(resp.spokenConfirmation);
        }
      });
    },
    [
      activeProfile.name,
      executeDiscovery,
      onClose,
      onManageProvider,
      onNavigateTo,
      onOpenSettingsPane,
      onSearchAndOpen,
      prompt,
      sayReply,
      screenContext,
    ]
  );

  // Wire Android native SpeechRecognizer callbacks
  useEffect(() => {
    const win = window as unknown as {
      __omAiVoiceResult?: (transcript: string) => void;
      __omAiVoiceError?: (msg: string) => void;
      __omAiVoiceState?: (state: 'idle' | 'listening' | 'processing') => void;
    };
    win.__omAiVoiceResult = (transcript: string) => {
      setVoiceState('idle');
      setVoiceError(null);
      setPrompt(transcript);
      handleSubmitPrompt(transcript, true);
    };
    win.__omAiVoiceError = (msg: string) => {
      setVoiceState('idle');
      setVoiceError(msg);
    };
    win.__omAiVoiceState = (st) => {
      setVoiceState(st);
    };
    return () => {
      delete win.__omAiVoiceResult;
      delete win.__omAiVoiceError;
      delete win.__omAiVoiceState;
    };
  }, [handleSubmitPrompt]);

  const handleStartVoice = () => {
    setVoiceError(null);
    const win = window as unknown as {
      AndroidBridge?: { startVoiceRecognition?: () => void };
      FluxHubAndroid?: { startVoiceRecognition?: () => void };
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (ev: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (ev: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
    };

    const nativeStart =
      win.AndroidBridge?.startVoiceRecognition ||
      win.FluxHubAndroid?.startVoiceRecognition;

    if (typeof nativeStart === 'function') {
      setVoiceState('listening');
      nativeStart();
      return;
    }

    const WebSpeech = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (WebSpeech) {
      try {
        const rec = new WebSpeech();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        setVoiceState('listening');
        rec.onresult = (ev) => {
          const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
          setVoiceState('idle');
          if (transcript) {
            setPrompt(transcript);
            handleSubmitPrompt(transcript, true);
          }
        };
        rec.onerror = (ev) => {
          setVoiceState('idle');
          setVoiceError(`Voice input unavailable (${ev.error}). Use Search below.`);
        };
        rec.onend = () => {
          setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
        };
        rec.start();
        return;
      } catch {
        setVoiceState('idle');
      }
    }

    setVoiceError('Voice microphone is available on Android / Fire TV or supported browsers.');
  };

  const handleForYourVibe = () => {
    const next: OmAiConstraints = {
      rawQuery: `For ${activeProfile.name}'s Vibe`,
      queryType: 'genre',
      genre: tasteSummary.topGenre,
      year: tasteSummary.topEra === '2026 Releases' ? '2026' : undefined,
      audioLanguage: tasteSummary.topAudio,
      minRating: taste.minRatingHabit,
    };
    setPrompt(`${tasteSummary.topGenre} · ${tasteSummary.topEra}`);
    void executeDiscovery(next);
  };

  const handleMoodPivot = () => {
    const candidates = PIVOT_GENRES.filter((g) => g !== tasteSummary.topGenre);
    const pivot = candidates[Math.floor(Math.random() * candidates.length)] || 'Mystery';
    const next: OmAiConstraints = {
      rawQuery: `Mood Pivot: ${pivot}`,
      queryType: 'genre',
      genre: pivot,
      minRating: 7.5,
      ratingLabel: 'IMDb 7.5+',
    };
    setPrompt(`Something Different: ${pivot}`);
    void executeDiscovery(next);
  };

  const handleSurpriseMe = () => {
    const topPick = results[0] || localCatalog[0];
    if (!topPick) return;
    recordOmAiSignal(activeProfile.id, {
      genres: topPick.genres,
      year: topPick.year,
      audioLanguage: constraints.audioLanguage || activeProfile.preferredAudioLanguage,
      rating: topPick.rating,
    });
    onSurprisePlay(topPick, constraints.audioLanguage || activeProfile.preferredAudioLanguage);
  };

  return (
    <div
      data-modal-root="true"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
    >
      <div className="omia-modal flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#00D4FF]/35 bg-[#070B14]/95 shadow-[0_0_60px_rgba(0,212,255,0.2)]">
        {/* Sticky Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#00D4FF] text-[#06121E] shadow-[0_0_24px_rgba(0,212,255,0.5)]">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black tracking-tight text-white">OM AI</h2>
                <span className="rounded-full border border-[#00D4FF]/35 bg-[#00D4FF]/10 px-2.5 py-0.5 text-[10px] font-extrabold text-[#38E8FF]">
                  {CONTEXT_BADGE[screenContext]}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Welcome back, <strong className="text-[#00D4FF]">{activeProfile.name}</strong>. What universe are we building tonight?
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => {
                const next = !ttsMuted;
                setTtsMuted(next);
                if (next) stopOmAiSpeaking();
              }}
              aria-label={ttsMuted ? 'Unmute voice output' : 'Mute voice output'}
              className="px-3 py-1.5 text-xs"
            >
              {ttsMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              <span>{ttsMuted ? 'Muted' : 'TTS On'}</span>
            </SlantedPill>

            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => {
                stopOmAiSpeaking();
                onClose();
              }}
              className="px-3.5 py-1.5 text-xs"
            >
              <X className="h-3.5 w-3.5" />
              <span>Back</span>
            </SlantedPill>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 [overscroll-behavior:contain]">
          {/* 2-Button Entry + TV-Safe Search Box */}
          <div className="flex flex-wrap items-center gap-2.5">
            <SlantedPill
              ref={voiceBtnRef}
              variant="primary"
              tabIndex={0}
              data-focusable="true"
              onClick={handleStartVoice}
              className="px-5 py-2.5 text-xs font-black"
            >
              <Mic className={`h-4 w-4 ${voiceState === 'listening' ? 'animate-pulse' : ''}`} />
              <span>{voiceState === 'listening' ? 'Listening...' : 'Voice'}</span>
            </SlantedPill>

            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => searchInputRef.current?.focus()}
              className="px-4 py-2.5 text-xs font-bold"
            >
              <Search className="h-4 w-4" />
              <span>Search</span>
            </SlantedPill>

            <div className="flex min-w-[240px] flex-1 items-center gap-2">
              <input
                ref={searchInputRef}
                type="text"
                tabIndex={0}
                data-focusable="true"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.currentTarget.getAttribute('data-tv-editing') === 'true') {
                    e.preventDefault();
                    handleSubmitPrompt();
                  }
                }}
                placeholder="e.g. 2026 sci-fi IMDb 8+ or Kannada dub thriller..."
                className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white placeholder:text-slate-400 focus:border-[#00D4FF] focus:outline-none"
              />
              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => handleSubmitPrompt()}
                className="px-4 py-2 text-xs font-extrabold"
              >
                <span>Go</span>
              </SlantedPill>
            </div>
          </div>

          {/* Pulsing Voice Waveform Indicator */}
          {voiceState !== 'idle' && (
            <div className="mt-3 flex items-center gap-3 rounded-2xl border border-[#00D4FF]/40 bg-[#00D4FF]/10 px-4 py-2.5">
              <div className="flex items-end gap-1">
                {[12, 20, 14, 24, 16, 22, 10].map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}px`, animationDelay: `${i * 90}ms` }}
                    className="w-1 animate-pulse rounded-full bg-[#00D4FF]"
                  />
                ))}
              </div>
              <span className="text-xs font-bold text-[#38E8FF]">
                {voiceState === 'listening'
                  ? 'Listening — speak your mood, command, or search...'
                  : voiceState === 'speaking'
                    ? 'Speaking response...'
                    : 'Thinking with Gemini...'}
              </span>
            </div>
          )}

          {voiceError && (
            <p className="mt-2 text-xs font-semibold text-amber-300">{voiceError}</p>
          )}

          {/* Missing Gemini Key Notice OR Live Agent Response */}
          {agentNeedsKey ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div>
                  <p className="font-extrabold text-white">Gemini API Key Not Configured</p>
                  <p className="mt-0.5 text-[11px] text-amber-100/90">
                    Add your Gemini API key in Settings → Playback to unlock live Om AI voice conversations and tool actions (navigate, search, providers, help).
                  </p>
                </div>
              </div>
              {onOpenSettingsPane && (
                <SlantedPill
                  variant="primary"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => {
                    onClose();
                    onOpenSettingsPane('playback');
                  }}
                  className="px-3.5 py-1.5 text-[11px] font-extrabold"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Open Settings</span>
                </SlantedPill>
              )}
            </div>
          ) : modelNotFoundError ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
              <div className="min-w-0 flex-1">
                <p className="font-extrabold text-white">Gemini Model Unavailable</p>
                <p className="mt-0.5 text-[11px] text-amber-100/90">{modelNotFoundError}</p>
              </div>
              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => {
                  resetOmAiGeminiModel();
                  setModelNotFoundError(null);
                  setAgentReply(`Reset Gemini model to ${DEFAULT_GEMINI_MODEL}.`);
                }}
                className="px-3.5 py-1.5 text-[11px] font-extrabold"
              >
                <span>Reset to {DEFAULT_GEMINI_MODEL}</span>
              </SlantedPill>
            </div>
          ) : agentReply ? (
            <div className="mt-3 rounded-2xl border border-[#00D4FF]/35 bg-[#00D4FF]/10 px-4 py-3 text-xs text-slate-100">
              <p className="font-semibold text-white">{agentReply}</p>
              {agentToolLogs.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {agentToolLogs.map((log, idx) => (
                    <span
                      key={idx}
                      className="rounded-full border border-[#00D4FF]/30 bg-black/30 px-2.5 py-0.5 text-[10px] font-bold text-[#38E8FF]"
                    >
                      {log.name} → {log.result}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* For Your Vibe + Mood Pivot + Surprise Me */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              onClick={handleForYourVibe}
              className="omia-card flex items-center gap-3 rounded-2xl border border-[#00D4FF]/25 bg-[#00D4FF]/10 p-3 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00D4FF] text-[#06121E]">
                <Wand2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">For Your Vibe</p>
                <p className="truncate text-[11px] text-cyan-200">
                  {tasteSummary.topGenre} · {tasteSummary.topEra} · {tasteSummary.topAudio}
                </p>
              </div>
            </button>

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              onClick={handleMoodPivot}
              className="omia-card flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#00D4FF]">
                <Compass className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">Mood Pivot</p>
                <p className="truncate text-[11px] text-slate-400">Something Different</p>
              </div>
            </button>

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              onClick={handleSurpriseMe}
              disabled={results.length === 0 && localCatalog.length === 0}
              className="omia-card flex items-center gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-left disabled:opacity-50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400 text-[#06121E]">
                <Play className="h-4 w-4 fill-current" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">Surprise Me (Play Now)</p>
                <p className="truncate text-[11px] text-emerald-200">
                  Instant 3-Layer Direct Play
                </p>
              </div>
            </button>
          </div>

          {/* 1-2 Concise Guided Question Cards */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {guidedCards.slice(0, 2).map((card) => (
              <div
                key={card.id}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
              >
                <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
                  {card.question}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {card.choices.slice(0, 4).map((choice) => {
                    const isSelected =
                      (choice.patch.genre && constraints.genre === choice.patch.genre) ||
                      (choice.patch.year && constraints.year === choice.patch.year) ||
                      (choice.patch.audioLanguage &&
                        constraints.audioLanguage === choice.patch.audioLanguage) ||
                      (choice.patch.minRating &&
                        constraints.minRating === choice.patch.minRating) ||
                      (choice.patch.format && constraints.format === choice.patch.format);
                    return (
                      <SlantedPill
                        key={choice.label}
                        active={Boolean(isSelected)}
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => {
                          const merged: OmAiConstraints = {
                            ...constraints,
                            ...choice.patch,
                          };
                          void executeDiscovery(merged, choice.label);
                        }}
                        className="px-3 py-1 text-[11px] font-bold"
                      >
                        <span>{choice.label}</span>
                      </SlantedPill>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Results Grid with Multi-Source Ratings */}
          <div className="mt-5">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#38E8FF]">
                {loading
                  ? 'Curating Live Matches...'
                  : hasSearched
                    ? `Verified Matches (${results.length})`
                    : 'Recommended For You'}
              </p>
              {constraints.audioLanguage && (
                <span className="rounded-full bg-[#00D4FF]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#38E8FF]">
                  Pre-matched Audio: {constraints.audioLanguage}
                </span>
              )}
            </div>

            {loading ? (
              <div className="flex h-36 items-center justify-center gap-2 text-xs text-slate-300">
                <RefreshCw className="h-4 w-4 animate-spin text-[#00D4FF]" />
                <span>Hydrating live TMDB &amp; library matches...</span>
              </div>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No matches found. Try another prompt or tap Mood Pivot.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {results.map((item) => {
                  const r = computeMultiSourceRatings(item);
                  const poster = normalizePosterUrl(item.posterUrl, item.backdropUrl, item.imdbId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => {
                        recordOmAiSignal(activeProfile.id, {
                          genres: item.genres,
                          year: item.year,
                          audioLanguage:
                            constraints.audioLanguage || activeProfile.preferredAudioLanguage,
                          rating: item.rating,
                        });
                        onSelectMedia(
                          item,
                          constraints.audioLanguage || activeProfile.preferredAudioLanguage
                        );
                      }}
                      className="omia-poster-btn flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-2 text-left"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-slate-900">
                        {poster ? (
                          <img
                            src={poster}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] font-bold text-slate-300">
                            {item.title}
                          </div>
                        )}
                      </div>
                      <p className="mt-2 truncate text-xs font-bold text-white">{item.title}</p>
                      <p className="text-[10px] text-slate-400">
                        {item.year} · {item.isSeries ? 'Series' : 'Movie'}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1 text-[9px] font-bold">
                        {r.imdb && (
                          <span className="rounded bg-amber-400/20 px-1 py-0.5 text-amber-300">
                            IMDb {r.imdb}
                          </span>
                        )}
                        {r.rt && (
                          <span className="rounded bg-rose-400/20 px-1 py-0.5 text-rose-300">
                            RT {r.rt}
                          </span>
                        )}
                        {r.tmdb && (
                          <span className="rounded bg-cyan-400/20 px-1 py-0.5 text-cyan-300">
                            TMDB {r.tmdb}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-white/10 px-6 py-3">
          <span className="text-[11px] text-slate-400">
            Taste Profile isolated to <strong className="text-white">{activeProfile.name}</strong>
          </span>
          <div className="flex items-center gap-2">
            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={onClose}
              className="px-4 py-1.5 text-xs"
            >
              <span>Cancel</span>
            </SlantedPill>
            <SlantedPill
              variant="primary"
              tabIndex={0}
              data-focusable="true"
              onClick={handleSurpriseMe}
              className="px-4 py-1.5 text-xs font-extrabold"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Surprise Me</span>
            </SlantedPill>
          </div>
        </div>
      </div>
    </div>
  );
};
