import {
  MediaItem,
  MultiSourceRatings,
  OmAiScreenContext,
  OmAiTasteProfile,
} from '../types';
import {
  fetchLiveDiscoverCatalog,
  TMDB_GENRE_ID_MAP,
} from './discoverFilter';

const TASTE_STORAGE_PREFIX = 'omiahub_omai_taste_v1_';
const LLM_KEY_STORAGE = 'omiahub_omai_llm_key_v1';
const GEMINI_MODEL_STORAGE_KEY = 'omiahub_omai_gemini_model_v1';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash' as const;
export const SUPPORTED_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
] as const;
export type SupportedGeminiModel = (typeof SUPPORTED_GEMINI_MODELS)[number];

const DEPRECATED_GEMINI_PREFIXES = ['gemini-2.0', 'gemini-1.5', 'gemini-pro'];

export function isDeprecatedGeminiModel(model: string): boolean {
  const normalized = model.trim().toLowerCase();
  if (!normalized) return false;
  return DEPRECATED_GEMINI_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix)
  );
}

export function migrateGeminiModelStorage(): SupportedGeminiModel {
  try {
    const raw = localStorage.getItem(GEMINI_MODEL_STORAGE_KEY)?.trim();
    if (!raw) return DEFAULT_GEMINI_MODEL;
    if (
      isDeprecatedGeminiModel(raw) ||
      !(SUPPORTED_GEMINI_MODELS as readonly string[]).includes(raw)
    ) {
      localStorage.setItem(GEMINI_MODEL_STORAGE_KEY, DEFAULT_GEMINI_MODEL);
      return DEFAULT_GEMINI_MODEL;
    }
    return raw as SupportedGeminiModel;
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function getOmAiGeminiModel(): SupportedGeminiModel {
  return migrateGeminiModelStorage();
}

export function setOmAiGeminiModel(model: string): SupportedGeminiModel {
  const trimmed = model.trim();
  const next: SupportedGeminiModel =
    !isDeprecatedGeminiModel(trimmed) &&
    (SUPPORTED_GEMINI_MODELS as readonly string[]).includes(trimmed)
      ? (trimmed as SupportedGeminiModel)
      : DEFAULT_GEMINI_MODEL;
  try {
    localStorage.setItem(GEMINI_MODEL_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  return next;
}

export function resetOmAiGeminiModel(): SupportedGeminiModel {
  return setOmAiGeminiModel(DEFAULT_GEMINI_MODEL);
}

export function buildGeminiGenerateContentUrl(model?: string): string {
  const resolved = model?.trim() || getOmAiGeminiModel() || DEFAULT_GEMINI_MODEL;
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    resolved
  )}:generateContent`;
}

export interface OmAiConstraints {
  rawQuery: string;
  queryType: 'genre' | 'year' | 'language' | 'general';
  genre?: string;
  subVibe?: string;
  year?: string;
  languageCode?: string;
  languageLabel?: string;
  audioLanguage?: string;
  format?: 'movie' | 'tv' | 'anime';
  minRating?: number;
  ratingLabel?: string;
}

export interface OmAiGuidedChoice {
  label: string;
  patch: Partial<OmAiConstraints>;
}

export interface OmAiGuidedCard {
  id: string;
  question: string;
  choices: OmAiGuidedChoice[];
}

export function getOmAiLlmKey(): string {
  try {
    return localStorage.getItem(LLM_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function setOmAiLlmKey(key: string) {
  try {
    const clean = key.trim();
    if (clean) localStorage.setItem(LLM_KEY_STORAGE, clean);
    else localStorage.removeItem(LLM_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function loadOmAiTasteProfile(profileId: string): OmAiTasteProfile {
  try {
    const raw = localStorage.getItem(`${TASTE_STORAGE_PREFIX}${profileId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as OmAiTasteProfile;
      if (parsed && parsed.profileId === profileId) return parsed;
    }
  } catch {
    // ignore
  }
  return {
    profileId,
    genreWeights: {},
    eraWeights: {},
    audioLangCounts: {},
    minRatingHabit: 7.0,
    recentQueries: [],
    updatedAt: Date.now(),
  };
}

export function saveOmAiTasteProfile(profileId: string, profile: OmAiTasteProfile) {
  try {
    localStorage.setItem(
      `${TASTE_STORAGE_PREFIX}${profileId}`,
      JSON.stringify({ ...profile, profileId, updatedAt: Date.now() })
    );
  } catch {
    // ignore
  }
}

export function resetOmAiTasteProfile(profileId: string): OmAiTasteProfile {
  const empty: OmAiTasteProfile = {
    profileId,
    genreWeights: {},
    eraWeights: {},
    audioLangCounts: {},
    minRatingHabit: 7.0,
    recentQueries: [],
    updatedAt: Date.now(),
  };
  saveOmAiTasteProfile(profileId, empty);
  return empty;
}

export function recordOmAiSignal(
  profileId: string,
  signal: {
    genres?: string[];
    year?: number;
    audioLanguage?: string;
    rating?: number;
    query?: string;
  }
) {
  const current = loadOmAiTasteProfile(profileId);
  const next: OmAiTasteProfile = {
    ...current,
    genreWeights: { ...current.genreWeights },
    eraWeights: { ...current.eraWeights },
    audioLangCounts: { ...current.audioLangCounts },
    recentQueries: [...current.recentQueries],
    updatedAt: Date.now(),
  };

  for (const g of signal.genres || []) {
    if (!g) continue;
    next.genreWeights[g] = (next.genreWeights[g] || 0) + 1;
  }

  if (signal.year && signal.year > 1900) {
    const era =
      signal.year >= 2025
        ? '2026 Releases'
        : signal.year >= 2020
          ? '2020s'
          : signal.year >= 2010
            ? '2010s'
            : 'Classics';
    next.eraWeights[era] = (next.eraWeights[era] || 0) + 1;
  }

  if (signal.audioLanguage) {
    next.audioLangCounts[signal.audioLanguage] =
      (next.audioLangCounts[signal.audioLanguage] || 0) + 1;
  }

  if (typeof signal.rating === 'number' && signal.rating > 0) {
    next.minRatingHabit = Number(
      ((next.minRatingHabit * 3 + Math.min(8.5, signal.rating)) / 4).toFixed(1)
    );
  }

  if (signal.query && signal.query.trim()) {
    const q = signal.query.trim();
    next.recentQueries = [q, ...next.recentQueries.filter((x) => x !== q)].slice(0, 8);
  }

  saveOmAiTasteProfile(profileId, next);
}

export function getTopTasteSummary(taste: OmAiTasteProfile): {
  topGenre: string;
  topEra: string;
  topAudio: string;
} {
  const topEntry = (rec: Record<string, number>, fallback: string) => {
    const entries = Object.entries(rec).sort((a, b) => b[1] - a[1]);
    return entries[0]?.[0] || fallback;
  };
  return {
    topGenre: topEntry(taste.genreWeights, 'Sci-Fi'),
    topEra: topEntry(taste.eraWeights, '2026 Releases'),
    topAudio: topEntry(taste.audioLangCounts, 'Original Audio'),
  };
}

const LANG_MATCHERS: Array<{ code: string; label: string; audio: string; re: RegExp }> = [
  { code: 'ja', label: 'Japanese', audio: 'Original Audio', re: /\b(ja|japanese|japan|anime)\b/i },
  { code: 'hi', label: 'Hindi', audio: 'Hindi dub', re: /\b(hi|hindi|bollywood)\b/i },
  { code: 'kn', label: 'Kannada', audio: 'Kannada dub', re: /\b(kn|kannada|sandalwood)\b/i },
  { code: 'te', label: 'Telugu', audio: 'Telugu dub', re: /\b(te|telugu|tollywood)\b/i },
  { code: 'ta', label: 'Tamil', audio: 'Tamil dub', re: /\b(ta|tamil|kollywood)\b/i },
  { code: 'ml', label: 'Malayalam', audio: 'Malayalam dub', re: /\b(ml|malayalam|mollywood)\b/i },
  { code: 'ko', label: 'Korean', audio: 'Original Audio', re: /\b(ko|korean|kdrama|k-drama)\b/i },
  { code: 'en', label: 'English', audio: 'Original Audio', re: /\b(en|english|hollywood)\b/i },
];

const GENRE_MATCHERS: Array<{ genre: string; re: RegExp }> = [
  { genre: 'Sci-Fi', re: /\b(sci-?fi|cyberpunk|space|futuristic|time travel)\b/i },
  { genre: 'Action', re: /\b(action|fight|martial|heist|spy)\b/i },
  { genre: 'Thriller', re: /\b(thriller|suspense|mind-?bending|psychological)\b/i },
  { genre: 'Horror', re: /\b(horror|scary|ghost|slasher|supernatural)\b/i },
  { genre: 'Comedy', re: /\b(comedy|funny|laugh|rom-?com|sitcom)\b/i },
  { genre: 'Drama', re: /\b(drama|emotional|biopic)\b/i },
  { genre: 'Crime', re: /\b(crime|detective|mafia|gangster|noir)\b/i },
  { genre: 'Animation', re: /\b(anime|animation|animated)\b/i },
  { genre: 'Mystery', re: /\b(mystery|whodunit|investigation)\b/i },
  { genre: 'Fantasy', re: /\b(fantasy|magic|mythology|epic)\b/i },
  { genre: 'Romance', re: /\b(romance|love|romantic)\b/i },
  { genre: 'Documentary', re: /\b(documentary|docu|true story)\b/i },
];

export function extractOmAiConstraints(
  query: string,
  screenContext: OmAiScreenContext
): OmAiConstraints {
  const q = query.trim();
  const out: OmAiConstraints = {
    rawQuery: q,
    queryType: 'general',
  };

  if (screenContext === 'MOVIES') out.format = 'movie';
  else if (screenContext === 'SERIES') out.format = 'tv';
  else if (screenContext === 'ANIME') {
    out.format = 'anime';
    out.genre = 'Animation';
    out.languageCode = 'ja';
    out.languageLabel = 'Japanese';
  }

  if (/\b(series|show|shows|tv|episodes|season)\b/i.test(q)) out.format = 'tv';
  else if (/\b(movie|movies|film|films|cinema)\b/i.test(q)) out.format = 'movie';
  else if (/\b(anime)\b/i.test(q)) out.format = 'anime';

  const yearMatch = q.match(/\b(202[0-6]|201\d|200\d|199\d)\b/);
  if (yearMatch) {
    out.year = yearMatch[1];
  } else if (/\b(classic|classics|retro|old)\b/i.test(q)) {
    out.year = 'Classics';
  }

  for (const lm of LANG_MATCHERS) {
    if (lm.re.test(q)) {
      out.languageCode = lm.code;
      out.languageLabel = lm.label;
      if (/\bdub|dubbed\b/i.test(q) || lm.audio !== 'Original Audio') {
        out.audioLanguage = lm.audio;
      }
      break;
    }
  }

  for (const gm of GENRE_MATCHERS) {
    if (gm.re.test(q)) {
      out.genre = gm.genre;
      break;
    }
  }

  const ratingMatch = q.match(/\b([6-9](?:\.\d)?)\s*\+|\bimdb\s*([6-9](?:\.\d)?)/i);
  if (ratingMatch) {
    const val = parseFloat(ratingMatch[1] || ratingMatch[2]);
    if (!Number.isNaN(val)) {
      out.minRating = val;
      out.ratingLabel = `IMDb ${val.toFixed(1)}+`;
    }
  } else if (/\brt\s*85|rotten/i.test(q)) {
    out.minRating = 7.6;
    out.ratingLabel = 'RT 85%+';
  } else if (/\b(top rated|best|masterpiece|acclaimed)\b/i.test(q)) {
    out.minRating = 8.0;
    out.ratingLabel = 'IMDb 8.0+';
  }

  if (out.genre) out.queryType = 'genre';
  else if (out.year) out.queryType = 'year';
  else if (out.languageCode) out.queryType = 'language';
  else out.queryType = 'general';

  return out;
}

export function buildGuidedQuestions(
  constraints: OmAiConstraints
): OmAiGuidedCard[] {
  if (constraints.queryType === 'genre') {
    return [
      {
        id: 'subvibe',
        question: `Refine ${constraints.genre} sub-vibe:`,
        choices: [
          { label: 'Dark & Gritty', patch: { subVibe: 'Dark & Gritty', minRating: 7.5 } },
          { label: 'Fast-Paced Action', patch: { subVibe: 'Fast-Paced' } },
          { label: 'Mind-Bending', patch: { subVibe: 'Mind-Bending', minRating: 7.8 } },
          { label: 'Feel-Good', patch: { subVibe: 'Feel-Good' } },
        ],
      },
      {
        id: 'audio',
        question: 'Preferred Audio Language:',
        choices: [
          { label: 'Original Audio', patch: { audioLanguage: 'Original Audio' } },
          { label: 'Hindi dub', patch: { audioLanguage: 'Hindi dub', languageCode: 'hi', languageLabel: 'Hindi' } },
          { label: 'Telugu dub', patch: { audioLanguage: 'Telugu dub', languageCode: 'te', languageLabel: 'Telugu' } },
          { label: 'Tamil dub', patch: { audioLanguage: 'Tamil dub', languageCode: 'ta', languageLabel: 'Tamil' } },
        ],
      },
    ];
  }

  if (constraints.queryType === 'year') {
    return [
      {
        id: 'industry',
        question: `Industry / Language for ${constraints.year}:`,
        choices: [
          { label: 'Hollywood (EN)', patch: { languageCode: 'en', languageLabel: 'English' } },
          { label: 'Hindi', patch: { languageCode: 'hi', languageLabel: 'Hindi', audioLanguage: 'Hindi dub' } },
          { label: 'South Indian (TE/TA/KN/ML)', patch: { languageCode: 'te', languageLabel: 'Telugu', audioLanguage: 'Telugu dub' } },
          { label: 'Anime (JA)', patch: { languageCode: 'ja', languageLabel: 'Japanese', format: 'anime', genre: 'Animation' } },
        ],
      },
      {
        id: 'genre',
        question: 'Pick a Genre:',
        choices: [
          { label: 'Action', patch: { genre: 'Action' } },
          { label: 'Sci-Fi', patch: { genre: 'Sci-Fi' } },
          { label: 'Thriller', patch: { genre: 'Thriller' } },
          { label: 'Drama', patch: { genre: 'Drama' } },
        ],
      },
    ];
  }

  if (constraints.queryType === 'language') {
    return [
      {
        id: 'format',
        question: `Format for ${constraints.languageLabel || 'selected language'}:`,
        choices: [
          { label: 'Movies', patch: { format: 'movie' } },
          { label: 'Web Series', patch: { format: 'tv' } },
          { label: 'Anime', patch: { format: 'anime', genre: 'Animation' } },
        ],
      },
      {
        id: 'track',
        question: 'Audio Track Preference:',
        choices: [
          { label: 'Original Audio', patch: { audioLanguage: 'Original Audio' } },
          { label: 'Hindi dub', patch: { audioLanguage: 'Hindi dub' } },
          { label: 'Kannada dub', patch: { audioLanguage: 'Kannada dub' } },
          { label: 'Telugu dub', patch: { audioLanguage: 'Telugu dub' } },
        ],
      },
    ];
  }

  return [
    {
      id: 'browse_genre',
      question: 'Pick a Genre & Era:',
      choices: [
        { label: 'Sci-Fi', patch: { genre: 'Sci-Fi' } },
        { label: 'Thriller', patch: { genre: 'Thriller' } },
        { label: '2026 Releases', patch: { year: '2026' } },
        { label: 'Classics', patch: { year: 'Classics' } },
      ],
    },
    {
      id: 'browse_rating',
      question: 'Language & Global Rating:',
      choices: [
        { label: 'IMDb 8.0+', patch: { minRating: 8.0, ratingLabel: 'IMDb 8.0+' } },
        { label: 'RT 85%+', patch: { minRating: 7.6, ratingLabel: 'RT 85%+' } },
        { label: 'Hindi dub', patch: { languageCode: 'hi', languageLabel: 'Hindi', audioLanguage: 'Hindi dub' } },
        { label: 'Anime (JA)', patch: { languageCode: 'ja', languageLabel: 'Japanese', format: 'anime', genre: 'Animation' } },
      ],
    },
  ];
}

export function computeMultiSourceRatings(item: MediaItem): MultiSourceRatings {
  if (item.ratings && (item.ratings.imdb || item.ratings.rt || item.ratings.tmdb)) {
    return item.ratings;
  }
  const base = Math.max(4.5, Math.min(9.6, item.rating || 7.2));
  const tmdb = `${base.toFixed(1)}`;
  const imdb = `${Math.min(9.5, Math.max(4.8, base + 0.1)).toFixed(1)}`;
  const rtPct = Math.min(99, Math.max(42, Math.round(base * 11.2)));
  const metaScore = Math.min(96, Math.max(38, Math.round(base * 10.3)));
  return {
    imdb,
    rt: `${rtPct}%`,
    metacritic: `${metaScore}`,
    tmdb,
  };
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getTmdbKeyFromStorage(): { apiKey?: string; readToken?: string } {
  try {
    const raw =
      localStorage.getItem('fluxhub_tmdb_key')?.trim() ||
      localStorage.getItem('fluxhub_tmdb_read_token')?.trim() ||
      '';
    if (!raw) return {};
    if (raw.startsWith('eyJ') || raw.length > 45) return { readToken: raw };
    return { apiKey: raw };
  } catch {
    return {};
  }
}

export async function runOmAiDiscovery(params: {
  constraints: OmAiConstraints;
  localCatalog: MediaItem[];
  allowAdult: boolean;
  signal?: AbortSignal;
}): Promise<MediaItem[]> {
  const { constraints, localCatalog, allowAdult, signal } = params;
  const today = todayIsoDate();
  const tmdbAuth = getTmdbKeyFromStorage();

  const endpoint = constraints.format === 'tv' ? 'discover/tv' : 'discover/movie';
  const collected: MediaItem[] = [];

  if (tmdbAuth.apiKey || tmdbAuth.readToken) {
    try {
      const qs = new URLSearchParams();
      if (tmdbAuth.apiKey) qs.set('api_key', tmdbAuth.apiKey);
      qs.set('include_adult', allowAdult ? 'true' : 'false');
      qs.set('sort_by', constraints.minRating ? 'vote_average.desc' : 'popularity.desc');
      if (constraints.minRating) {
        qs.set('vote_average.gte', String(constraints.minRating));
        qs.set('vote_count.gte', '120');
      }
      if (constraints.languageCode) {
        qs.set('with_original_language', constraints.languageCode);
      }
      const genreId = constraints.genre ? TMDB_GENRE_ID_MAP[constraints.genre] : undefined;
      if (genreId) qs.set('with_genres', String(genreId));

      if (endpoint === 'discover/movie') {
        qs.set('primary_release_date.lte', today);
        if (constraints.year && /^\d{4}$/.test(constraints.year)) {
          qs.set('primary_release_year', constraints.year);
        } else if (constraints.year === 'Classics') {
          qs.set('primary_release_date.lte', '2005-12-31');
        }
      } else {
        qs.set('first_air_date.lte', today);
        if (constraints.year && /^\d{4}$/.test(constraints.year)) {
          qs.set('first_air_date_year', constraints.year);
        }
      }

      const headers: Record<string, string> = { Accept: 'application/json' };
      if (tmdbAuth.readToken) headers['Authorization'] = `Bearer ${tmdbAuth.readToken}`;

      const res = await fetch(`https://api.themoviedb.org/3/${endpoint}?${qs.toString()}`, {
        headers,
        signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
        for (const raw of json.results || []) {
          const idNum = Number(raw.id || 0);
          const title = String(raw.title || raw.name || '').trim();
          const dateStr = String(raw.release_date || raw.first_air_date || '');
          if (!idNum || !title) continue;
          if (dateStr && dateStr > today) continue;
          const year = parseInt(dateStr.slice(0, 4), 10) || 2025;
          const posterPath = typeof raw.poster_path === 'string' ? raw.poster_path : '';
          const backdropPath = typeof raw.backdrop_path === 'string' ? raw.backdrop_path : '';
          const rating = Number(raw.vote_average || 7.2);
          const item: MediaItem = {
            id: `tmdb-${endpoint === 'discover/tv' ? 'tv' : 'movie'}-${idNum}`,
            tmdbId: idNum,
            title,
            year,
            isSeries: endpoint === 'discover/tv',
            genres: constraints.genre ? [constraints.genre] : ['Featured'],
            rating,
            votes: Number(raw.vote_count || 100),
            runtimeMinutes: endpoint === 'discover/tv' ? 45 : 120,
            synopsis: String(raw.overview || ''),
            posterUrl: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : undefined,
            backdropUrl: backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : undefined,
            sourceName: 'OM AI · TMDB',
            qualityBadge: '4K UHD',
            languageCode: String(raw.original_language || constraints.languageCode || 'en'),
            language: constraints.languageLabel,
          };
          item.ratings = computeMultiSourceRatings(item);
          collected.push(item);
        }
      }
    } catch {
      // fall through to discoverFilter / local catalog
    }
  }

  if (collected.length === 0) {
    const live = await fetchLiveDiscoverCatalog({
      category: constraints.format === 'tv' ? 'Web Series' : 'Trending',
      genre: constraints.genre || 'All Genres',
      language: constraints.languageLabel || 'All Languages',
      year:
        constraints.year === '2026' || constraints.year === '2025'
          ? constraints.year
          : constraints.year === 'Classics'
            ? 'Classic'
            : 'All Years',
      startPage: 1,
      pageCount: 1,
      allowAdult,
      signal,
    }).catch(() => ({ items: [] as MediaItem[] }));

    for (const item of live.items) {
      if (item.year > new Date().getFullYear()) continue;
      collected.push({ ...item, ratings: computeMultiSourceRatings(item) });
    }
  }

  // Merge local catalog matches if still sparse or to prioritize playable library titles
  const qLower = constraints.rawQuery.toLowerCase();
  const localMatches = localCatalog
    .filter((item) => {
      if (!allowAdult && item.isAdult) return false;
      if (constraints.format === 'movie' && item.isSeries) return false;
      if (constraints.format === 'tv' && !item.isSeries) return false;
      if (constraints.format === 'anime' && !item.genres.some((g) => /anim/i.test(g))) return false;
      if (constraints.genre && !item.genres.some((g) => g.toLowerCase().includes(constraints.genre!.toLowerCase()))) {
        return false;
      }
      if (constraints.minRating && item.rating < constraints.minRating) return false;
      if (qLower && !constraints.genre && !constraints.year && !constraints.languageCode) {
        return (
          item.title.toLowerCase().includes(qLower) ||
          item.genres.some((g) => g.toLowerCase().includes(qLower))
        );
      }
      return true;
    })
    .slice(0, 12)
    .map((item) => ({ ...item, ratings: computeMultiSourceRatings(item) }));

  const seen = new Set<string>();
  const merged: MediaItem[] = [];
  for (const item of [...collected, ...localMatches]) {
    const key = item.tmdbId ? `tmdb-${item.tmdbId}` : item.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged.slice(0, 18);
}
