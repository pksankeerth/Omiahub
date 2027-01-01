export type NavSection =
  | 'search'
  | 'home'
  | 'movies'
  | 'series'
  | 'anime'
  | 'providers'
  | 'iptv_vod'
  | 'my_media'
  | 'discover'
  | 'watchlist'
  | 'media_hub'
  | 'settings';

export type OmAiScreenContext =
  | 'HOME'
  | 'MOVIES'
  | 'SERIES'
  | 'ANIME'
  | 'PROVIDERS'
  | 'SEARCH'
  | 'DISCOVER'
  | 'IPTV_VOD'
  | 'MY_MEDIA'
  | 'WATCHLIST'
  | 'MEDIA_HUB'
  | 'SETTINGS';

export interface MultiSourceRatings {
  imdb?: string;
  rt?: string;
  metacritic?: string;
  tmdb?: string;
}

export interface OmAiTasteProfile {
  profileId: string;
  genreWeights: Record<string, number>;
  eraWeights: Record<string, number>;
  audioLangCounts: Record<string, number>;
  minRatingHabit: number;
  recentQueries: string[];
  updatedAt: number;
}

export type ProviderCatalogMode =
  | 'merged'
  | 'movies_series'
  | 'hd_regional_dubs'
  | 'anime_sub_dub';

export type HomeRowCategoryId =
  | 'indian'
  | 'hindi'
  | 'series'
  | 'anime'
  | 'asian'
  | 'western_tv'
  | 'kids_movies'
  | 'music'
  | 'turkish'
  | 'arabic'
  | 'indonesian'
  | 'french';

export type ServerType = 'silo' | 'jellyfin' | 'emby' | 'webdav';

export interface MediaItem {
  id: string;
  imdbId?: string;
  tmdbId?: number;
  title: string;
  year: number;
  isSeries: boolean;
  isShort?: boolean;
  isAdult?: boolean;
  genres: string[];
  rating: number;
  ratings?: MultiSourceRatings;
  votes: number;
  runtimeMinutes: number;
  synopsis: string;
  posterUrl?: string;
  backdropUrl?: string;
  sourceName: string;
  qualityBadge: '4K UHD' | '1080p' | '720p';
  language?: string;
  languageCode?: string;
  streamUrl?: string;
  progressPercent?: number;
  episodeLabel?: string;
  remainingLabel?: string;
  isCollection?: boolean;
  dateAdded?: string;
  contentType?: 'Movies' | 'Series' | 'Shows' | 'Soaps' | 'Live TV';
  xtreamSeriesId?: string;
  xtreamVodId?: string;
}

export interface ServerLibraryView {
  id: string;
  name: string;
  collectionType: string;
}

export interface WebDavEntry {
  name: string;
  path: string;
  isFolder: boolean;
  streamUrl?: string;
  sizeLabel?: string;
}

export interface StreamCandidate {
  id: string;
  title: string;
  url: string;
  sourceName: string;
  qualityLabel: '4K' | '1080p' | '720p' | 'SD';
  editionLabel: string;
  audioFormat: string;
  fileSizeLabel: string;
  latencyMs: number;
  isHls: boolean;
  tierGroup?: string;
  providerId?: string;
  throughputMbps?: number;
  probeVerified?: boolean;
  codec?: string;
  container?: string;
  dynamicRange?: string;
  fps?: number;
  resolution?: string;
  language?: string;
}

export type GenreFilterMode = 'any' | 'and' | 'exclude';

export interface DiscoverFilterState {
  sourceFilter: string;
  sortMode: 'Popular' | 'Top rated' | 'Updated' | 'Newest' | 'Most voted' | 'A–Z' | 'Oldest';
  searchQuery: string;
  typeFilter: 'All' | 'Movies' | 'TV Shows' | 'Shorts';
  genreMode: GenreFilterMode;
  includedGenres: string[];
  excludedGenres: string[];
  yearFilter: 'All' | 'This year' | '2020s' | '2010s' | '2000s' | '1990s' | 'Older';
}

export interface ServerConnection {
  type: ServerType;
  name: string;
  serverUrl: string;
  username: string;
  password: string;
  token?: string;
  userId?: string;
  connected: boolean;
  serverInfo?: string;
}

export interface IptvConfig {
  mode: 'm3u' | 'xtream';
  m3uUrl: string;
  xtreamHost: string;
  xtreamUser: string;
  xtreamPass: string;
  epgUrl?: string;
}

export interface IptvVodItem {
  id: string;
  title: string;
  category: string;
  categoryId?: string;
  isSeries: boolean;
  isLive?: boolean;
  contentType?: 'Movies' | 'Series' | 'Shows' | 'Soaps' | 'Live TV';
  posterUrl?: string;
  streamUrl: string;
  xtreamSeriesId?: string;
  xtreamVodId?: string;
}

export interface XtreamEpisode {
  id: string;
  season: number;
  episodeNum: number;
  title: string;
  streamUrl: string;
}

export interface StremioAddonConfig {
  id: string;
  name: string;
  manifestUrl: string;
  enabled: boolean;
  version?: string;
}

export type DebridServiceId = 'real_debrid' | 'torbox' | 'all_debrid' | 'premiumize' | 'easynews';

export interface DebridConfig {
  id: DebridServiceId;
  name: string;
  apiKey: string;
  enabled: boolean;
  statusText?: string;
}

export type ContentRatingLevel = 'kids' | 'pg' | 'pg13' | 'unrestricted';

export interface FloxProfile {
  id: string;
  name: string;
  avatarEmoji: string;
  avatarColor: string;
  isAdmin: boolean;
  isKids: boolean;
  hasPin: boolean;
  pinHash?: string;
  maxRating?: ContentRatingLevel;
  blockedGenres?: string[];
  watchlistIds: string[];
  continueWatchingIds: string[];
  favouriteIds: string[];
  preferredAudioLanguage?: string;
  updatedAt: number;
}

export interface SmtpConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  sender: string;
  recipient: string;
  relayUrl: string;
}

export interface ReleaseNotification {
  version: string;
  build?: number;
  currentVersion?: string;
  currentBuild?: number;
  title: string;
  highlights: string[];
  publishedAt?: string;
  apkUrl?: string;
  isUpdateAvailable: boolean;
}

export type ExternalSourceKind = 'cookie_token' | 'api_key' | 'credential_url';

export type ResolverPriorityOrder = 'external_first' | 'internal_first';

export interface ExternalSourceSlot {
  id: string;
  name: string;
  subtitle: string;
  kind: ExternalSourceKind;
  enabled: boolean;
  tokenOrKey: string;
  endpointUrl?: string;
  username?: string;
  verifyStatus?: 'idle' | 'verifying' | 'verified' | 'saved' | 'error';
  verifyMessage?: string;
  lastVerifiedAt?: number;
}

export interface ExternalSourcesState {
  priorityOrder: ResolverPriorityOrder;
  slots: ExternalSourceSlot[];
}
