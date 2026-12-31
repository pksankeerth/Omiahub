import React, { useMemo } from 'react';
import { MediaItem } from '../types';
import {
  DEFAULT_PROVIDER_PREFS,
  filterCatalogByProviderMode,
  filterItemsForHomeRow,
  HOME_ROW_CATEGORIES,
  ProfileProviderPrefs,
} from '../services/providerPrefsService';
import { PosterShelf } from './PosterShelf';

interface HomeViewProps {
  movies: MediaItem[];
  series: MediaItem[];
  continueWatching: MediaItem[];
  watchlist: MediaItem[];
  watchlistIds: string[];
  providerPrefs?: ProfileProviderPrefs;
  firstPosterRef: React.Ref<HTMLButtonElement>;
  onLeftAtStart: () => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onRemoveContinueWatching?: (item: MediaItem) => void;
  onClearContinueWatching?: () => void;
  onSelectMedia: (item: MediaItem) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  movies,
  series,
  continueWatching,
  watchlist,
  watchlistIds,
  providerPrefs = DEFAULT_PROVIDER_PREFS,
  firstPosterRef,
  onLeftAtStart,
  onToggleWatchlist,
  onRemoveContinueWatching,
  onClearContinueWatching,
  onSelectMedia,
}) => {
  const filteredMovies = useMemo(
    () => filterCatalogByProviderMode(movies, providerPrefs.mode),
    [movies, providerPrefs.mode]
  );
  const filteredSeries = useMemo(
    () => filterCatalogByProviderMode(series, providerPrefs.mode),
    [series, providerPrefs.mode]
  );
  const combinedCatalog = useMemo(
    () => [...filteredMovies, ...filteredSeries],
    [filteredMovies, filteredSeries]
  );

  const newReleasesMovies = useMemo(
    () => [...filteredMovies].sort((a, b) => b.year - a.year || b.rating - a.rating),
    [filteredMovies]
  );
  const newReleasesSeries = useMemo(
    () => [...filteredSeries].sort((a, b) => b.year - a.year || b.rating - a.rating),
    [filteredSeries]
  );
  const topRatedSeries = useMemo(
    () => [...filteredSeries].sort((a, b) => b.rating - a.rating || b.votes - a.votes),
    [filteredSeries]
  );

  const enabledCategoryShelves = useMemo(() => {
    return HOME_ROW_CATEGORIES.filter((cat) => providerPrefs.visibleHomeRows[cat.id])
      .map((cat) => ({
        id: cat.id,
        label: cat.label,
        items: filterItemsForHomeRow(combinedCatalog, cat.id),
      }))
      .filter((shelf) => shelf.items.length > 0);
  }, [combinedCatalog, providerPrefs.visibleHomeRows]);

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-5 pb-12 pt-5">
      {continueWatching.length > 0 && (
        <PosterShelf
          title="Continue Watching"
          items={continueWatching}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onRemoveItem={onRemoveContinueWatching}
          onClearAll={onClearContinueWatching}
          firstCardRef={firstPosterRef}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      )}

      <PosterShelf
        title="Popular · Movies"
        items={filteredMovies}
        watchlistIds={watchlistIds}
        onToggleWatchlist={onToggleWatchlist}
        firstCardRef={continueWatching.length === 0 ? firstPosterRef : undefined}
        onLeftAtStart={onLeftAtStart}
        onSelect={onSelectMedia}
      />

      <PosterShelf
        title="Popular · Series"
        items={filteredSeries}
        watchlistIds={watchlistIds}
        onToggleWatchlist={onToggleWatchlist}
        onLeftAtStart={onLeftAtStart}
        onSelect={onSelectMedia}
      />

      {enabledCategoryShelves.map((shelf) => (
        <PosterShelf
          key={shelf.id}
          title={shelf.label}
          items={shelf.items}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      ))}

      {newReleasesMovies.length > 0 && (
        <PosterShelf
          title="New Releases · Movies"
          items={newReleasesMovies}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      )}

      {newReleasesSeries.length > 0 && (
        <PosterShelf
          title="New Releases · Series"
          items={newReleasesSeries}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      )}

      {topRatedSeries.length > 0 && (
        <PosterShelf
          title="Top Rated · Series"
          items={topRatedSeries}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      )}

      {watchlist.length > 0 && (
        <PosterShelf
          title="Watchlist"
          items={watchlist}
          watchlistIds={watchlistIds}
          onToggleWatchlist={onToggleWatchlist}
          onLeftAtStart={onLeftAtStart}
          onSelect={onSelectMedia}
        />
      )}
    </div>
  );
};
