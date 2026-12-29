import React, { useMemo, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { MediaItem, ReleaseNotification } from '../types';
import { PosterShelf } from './PosterShelf';
import { CurvedPanel, SlantedPill, UpdateDialog } from './SlantedUi';

interface HomeViewProps {
  movies: MediaItem[];
  series: MediaItem[];
  continueWatching: MediaItem[];
  watchlist: MediaItem[];
  watchlistIds: string[];
  releaseBanner: ReleaseNotification | null;
  firstPosterRef: React.Ref<HTMLButtonElement>;
  onDismissBanner: () => void;
  onUpdateAndReload: () => void;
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
  releaseBanner,
  firstPosterRef,
  onDismissBanner,
  onUpdateAndReload,
  onLeftAtStart,
  onToggleWatchlist,
  onRemoveContinueWatching,
  onClearContinueWatching,
  onSelectMedia,
}) => {
  const [showWhatsNew, setShowWhatsNew] = useState(false);

  const newReleasesMovies = useMemo(
    () => [...movies].sort((a, b) => b.year - a.year || b.rating - a.rating),
    [movies]
  );
  const newReleasesSeries = useMemo(
    () => [...series].sort((a, b) => b.year - a.year || b.rating - a.rating),
    [series]
  );
  const topRatedSeries = useMemo(
    () => [...series].sort((a, b) => b.rating - a.rating || b.votes - a.votes),
    [series]
  );

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-5 pb-12 pt-5 no-scrollbar">
      {releaseBanner && (
        <CurvedPanel
          tone="cyan"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <div className="flex items-center gap-3">
            <span className="omia-badge-slanted px-2.5 py-0.5 text-[11px]">
              <Sparkles className="h-3 w-3" />
              <span>v{releaseBanner.version}</span>
            </span>
            <div>
              <p className="text-xs font-extrabold text-white">{releaseBanner.title}</p>
              <p className="text-[11px] text-slate-300">
                {releaseBanner.highlights[0]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SlantedPill
              variant="secondary"
              onClick={() => setShowWhatsNew(true)}
              className="px-3.5 py-1.5 text-xs"
            >
              <span>What&apos;s New</span>
            </SlantedPill>
            <SlantedPill
              variant="primary"
              onClick={onUpdateAndReload}
              className="px-3.5 py-1.5 text-xs"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Update Now</span>
            </SlantedPill>
            <SlantedPill
              variant="secondary"
              onClick={onDismissBanner}
              className="px-2.5 py-1.5 text-xs"
              aria-label="Dismiss update notification"
            >
              <X className="h-3.5 w-3.5" />
            </SlantedPill>
          </div>
        </CurvedPanel>
      )}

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
        items={movies}
        watchlistIds={watchlistIds}
        onToggleWatchlist={onToggleWatchlist}
        firstCardRef={continueWatching.length === 0 ? firstPosterRef : undefined}
        onLeftAtStart={onLeftAtStart}
        onSelect={onSelectMedia}
      />

      <PosterShelf
        title="Popular · Series"
        items={series}
        watchlistIds={watchlistIds}
        onToggleWatchlist={onToggleWatchlist}
        onLeftAtStart={onLeftAtStart}
        onSelect={onSelectMedia}
      />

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

      {showWhatsNew && releaseBanner && (
        <UpdateDialog
          release={releaseBanner}
          onUpdateNow={onUpdateAndReload}
          onLater={() => {
            setShowWhatsNew(false);
            onDismissBanner();
          }}
          onClose={() => setShowWhatsNew(false)}
          primaryLabel="Update Now"
          laterLabel="Later"
        />
      )}
    </div>
  );
};
