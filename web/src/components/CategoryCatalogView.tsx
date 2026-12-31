import React from 'react';
import { MediaItem } from '../types';
import { PosterCard } from './PosterCard';

interface CategoryCatalogViewProps {
  title: string;
  items: MediaItem[];
  watchlistIds: string[];
  firstPosterRef?: React.Ref<HTMLButtonElement>;
  onToggleWatchlist: (item: MediaItem) => void;
  onSelectMedia: (item: MediaItem) => void;
}

export const CategoryCatalogView: React.FC<CategoryCatalogViewProps> = ({
  title,
  items,
  watchlistIds,
  firstPosterRef,
  onToggleWatchlist,
  onSelectMedia,
}) => {
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-5 pb-12 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-black tracking-tight text-white">{title}</h1>
        <span className="text-xs font-semibold text-slate-400">
          {items.length.toLocaleString()} titles
        </span>
      </div>

      {items.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-400">
          No titles available in this category yet.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {items.map((item, idx) => (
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
