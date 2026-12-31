import { HomeRowCategoryId, MediaItem, ProviderCatalogMode } from '../types';

export interface ProfileProviderPrefs {
  mode: ProviderCatalogMode;
  visibleHomeRows: Record<HomeRowCategoryId, boolean>;
}

export interface HomeRowCategoryMeta {
  id: HomeRowCategoryId;
  label: string;
}

export const HOME_ROW_CATEGORIES: HomeRowCategoryMeta[] = [
  { id: 'indian', label: 'Indian' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'series', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'asian', label: 'Asian' },
  { id: 'western_tv', label: 'Western TV Series' },
  { id: 'kids_movies', label: 'Kids Movies' },
  { id: 'music', label: 'Music' },
  { id: 'turkish', label: 'Turkish' },
  { id: 'arabic', label: 'Arabic' },
  { id: 'indonesian', label: 'Indonesian' },
  { id: 'french', label: 'French' },
];

export const DEFAULT_VISIBLE_HOME_ROWS: Record<HomeRowCategoryId, boolean> = {
  indian: true,
  hindi: true,
  series: true,
  anime: true,
  asian: true,
  western_tv: true,
  kids_movies: true,
  music: true,
  turkish: true,
  arabic: true,
  indonesian: true,
  french: true,
};

export const DEFAULT_PROVIDER_PREFS: ProfileProviderPrefs = {
  mode: 'merged',
  visibleHomeRows: { ...DEFAULT_VISIBLE_HOME_ROWS },
};

function storageKey(profileId: string): string {
  return `omiahub_provider_prefs_${profileId || 'default'}_v1`;
}

export function loadProfileProviderPrefs(profileId: string): ProfileProviderPrefs {
  try {
    const raw = localStorage.getItem(storageKey(profileId));
    if (!raw) return { ...DEFAULT_PROVIDER_PREFS, visibleHomeRows: { ...DEFAULT_VISIBLE_HOME_ROWS } };
    const parsed = JSON.parse(raw) as Partial<ProfileProviderPrefs>;
    const mode: ProviderCatalogMode =
      parsed.mode === 'movies_series' ||
      parsed.mode === 'hd_regional_dubs' ||
      parsed.mode === 'anime_sub_dub' ||
      parsed.mode === 'merged'
        ? parsed.mode
        : 'merged';
    return {
      mode,
      visibleHomeRows: {
        ...DEFAULT_VISIBLE_HOME_ROWS,
        ...(parsed.visibleHomeRows || {}),
      },
    };
  } catch {
    return { ...DEFAULT_PROVIDER_PREFS, visibleHomeRows: { ...DEFAULT_VISIBLE_HOME_ROWS } };
  }
}

export function saveProfileProviderPrefs(profileId: string, prefs: ProfileProviderPrefs): void {
  try {
    localStorage.setItem(storageKey(profileId), JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function filterCatalogByProviderMode(
  items: MediaItem[],
  mode: ProviderCatalogMode
): MediaItem[] {
  if (mode === 'merged') return items;

  if (mode === 'anime_sub_dub') {
    const animeItems = items.filter((item) => {
      const hay = `${item.title} ${item.genres.join(' ')} ${item.language || ''} ${item.sourceName}`.toLowerCase();
      return /anime|animation|sub|dub|crunchy|myanimelist|anilist|japanese|\bja\b/.test(hay);
    });
    return animeItems.length > 0 ? animeItems : items;
  }

  if (mode === 'hd_regional_dubs') {
    const regional = items.filter((item) => {
      const hay = `${item.title} ${item.genres.join(' ')} ${item.language || ''} ${item.languageCode || ''}`.toLowerCase();
      return (
        item.qualityBadge === '4K UHD' ||
        /hindi|kannada|telugu|tamil|malayalam|indian|bollywood|tollywood|kollywood|dub|multi/.test(hay)
      );
    });
    return regional.length > 0 ? regional : items;
  }

  // 'movies_series'
  return items.filter((item) => item.contentType !== 'Live TV');
}

export function filterItemsForHomeRow(
  items: MediaItem[],
  rowId: HomeRowCategoryId
): MediaItem[] {
  const match = (item: MediaItem, re: RegExp) => {
    const hay = `${item.title} ${item.genres.join(' ')} ${item.language || ''} ${item.languageCode || ''} ${item.synopsis} ${item.sourceName}`.toLowerCase();
    return re.test(hay);
  };

  switch (rowId) {
    case 'indian':
      return items.filter((i) => match(i, /\b(india|indian|hindi|tamil|telugu|kannada|malayalam|bollywood|marathi|punjabi|bengali)\b/));
    case 'hindi':
      return items.filter((i) => match(i, /\b(hindi|hi|bollywood)\b/));
    case 'series':
      return items.filter((i) => i.isSeries);
    case 'anime':
      return items.filter((i) => match(i, /\b(anime|animation|manga|shonen|seinen|isekai)\b/));
    case 'asian':
      return items.filter((i) => match(i, /\b(asian|korean|japanese|chinese|thai|k-drama|kdrama|j-drama|c-drama|ko|ja|zh)\b/));
    case 'western_tv':
      return items.filter((i) => i.isSeries && !match(i, /\b(anime|hindi|indian|korean|turkish|arabic|indonesian)\b/));
    case 'kids_movies':
      return items.filter((i) => !i.isSeries && match(i, /\b(kids|family|children|animation|pixar|disney)\b/));
    case 'music':
      return items.filter((i) => match(i, /\b(music|musical|concert|soundtrack)\b/));
    case 'turkish':
      return items.filter((i) => match(i, /\b(turkish|turkey|tr|dizi)\b/));
    case 'arabic':
      return items.filter((i) => match(i, /\b(arabic|arab|ar|egyptian|khaleeji)\b/));
    case 'indonesian':
      return items.filter((i) => match(i, /\b(indonesian|indonesia|id|bahasa)\b/));
    case 'french':
      return items.filter((i) => match(i, /\b(french|france|fr)\b/));
    default:
      return [];
  }
}
