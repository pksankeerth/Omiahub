import React, { useMemo, useState } from 'react';
import { MediaItem } from '../types';
import { PosterCard } from './PosterCard';
import { SlantedPill } from './SlantedUi';

interface CategoryCatalogViewProps {
  title: string;
  items: MediaItem[];
  watchlistIds: string[];
  firstPosterRef?: React.Ref<HTMLButtonElement>;
  onToggleWatchlist: (item: MediaItem) => void;
  onSelectMedia: (item: MediaItem) => void;
}

type CatalogSortMode = 'Popular' | 'Top Rated' | 'Newest' | 'A–Z';

export const CategoryCatalogView: React.FC<CategoryCatalogViewProps> = ({
  title,
  items,
  watchlistIds,
  firstPosterRef,
  onToggleWatchlist,
  onSelectMedia,
}) => {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [sortMode, setSortMode] = useState<CatalogSortMode>('Popular');

  const genrePills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const g of item.genres || []) {
        if (!g) continue;
        counts.set(g, (counts.get(g) || 0) + 1);
      }
    }
    const top = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([g]) => g);
    return ['All', ...top];
  }, [items]);

  const filteredItems = useMemo(() => {
    const base =
      selectedGenre === 'All'
        ? items
        : items.filter((i) =>
            i.genres.some((g) => g.toLowerCase() === selectedGenre.toLowerCase())
          );
    const copy = [...base];
    if (sortMode === 'Top Rated') {
      copy.sort((a, b) => b.rating - a.rating || b.votes - a.votes);
    } else if (sortMode === 'Newest') {
      copy.sort((a, b) => b.year - a.year || b.rating - a.rating);
    } else if (sortMode === 'A–Z') {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    }
    return copy;
  }, [items, selectedGenre, sortMode]);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-5 pb-12 pt-4 [overscroll-behavior:contain]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-black tracking-tight text-white">{title}</h1>
        <span className="text-xs font-semibold text-slate-400">
          {filteredItems.length.toLocaleString()} titles
        </span>
      </div>

      {/* Manual Filter & Sort Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {genrePills.map((g) => (
            <SlantedPill
              key={g}
              active={selectedGenre === g}
              tabIndex={0}
              data-focusable="true"
              onClick={() => setSelectedGenre(g)}
              className="px-3 py-1 text-xs font-bold"
            >
              <span>{g}</span>
            </SlantedPill>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['Popular', 'Top Rated', 'Newest', 'A–Z'] as const).map((s) => (
            <SlantedPill
              key={s}
              active={sortMode === s}
              tabIndex={0}
              data-focusable="true"
              onClick={() => setSortMode(s)}
              className="px-3 py-1 text-[11px] font-bold"
            >
              <span>{s}</span>
            </SlantedPill>
          ))}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-400">
          No titles match the selected filter.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {filteredItems.map((item, idx) => (
            <PosterCard
              key={item.id}
              item={item}
              buttonRef={idx === 0 ? firstPosterRef : undefined}
              inWatchlist={watchlistIds.includes(item.id)}
              onToggleWatchlist={onToggleWatchlist}
              onSelect={onSelectMedia}
            />
          ))}
        </div>
      )}
    </div>
  );
};
