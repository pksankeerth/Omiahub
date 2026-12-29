import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '../types';
import { PosterCard } from './PosterCard';
import { SlantedPill } from './SlantedUi';

interface PosterShelfProps {
  title: string;
  items: MediaItem[];
  watchlistIds?: string[];
  onToggleWatchlist?: (item: MediaItem) => void;
  onRemoveItem?: (item: MediaItem) => void;
  onClearAll?: () => void;
  onSelect: (item: MediaItem) => void;
  firstCardRef?: React.Ref<HTMLButtonElement>;
  onLeftAtStart?: () => void;
}

export const PosterShelf: React.FC<PosterShelfProps> = ({
  title,
  items,
  watchlistIds = [],
  onToggleWatchlist,
  onRemoveItem,
  onClearAll,
  onSelect,
  firstCardRef,
  onLeftAtStart,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);

  const scrollRow = (dir: -1 | 1) => {
    rowRef.current?.scrollBy({ left: dir * 520, behavior: 'smooth' });
  };

  if (items.length === 0) return null;

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between pr-2">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-bold tracking-tight text-white">{title}</h2>
          {onClearAll && (
            <SlantedPill
              variant="secondary"
              data-focusable="true"
              onClick={onClearAll}
              className="px-2.5 py-0.5 text-[11px]"
            >
              <span>Clear all</span>
            </SlantedPill>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <SlantedPill
            variant="secondary"
            onClick={() => scrollRow(-1)}
            className="px-2 py-1"
            aria-label={`Scroll ${title} left`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </SlantedPill>
          <SlantedPill
            variant="secondary"
            onClick={() => scrollRow(1)}
            className="px-2 py-1"
            aria-label={`Scroll ${title} right`}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </SlantedPill>
        </div>
      </div>

      <div
        ref={rowRef}
        className="flex gap-4 overflow-x-auto pb-2 pt-1 pl-1 no-scrollbar"
      >
        {items.map((item, idx) => (
          <PosterCard
            key={`${title}_${item.id}`}
            item={item}
            inWatchlist={watchlistIds.includes(item.id)}
            onToggleWatchlist={onToggleWatchlist}
            onRemove={onRemoveItem}
            buttonRef={idx === 0 ? firstCardRef : undefined}
            onSelect={onSelect}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' && idx === 0 && onLeftAtStart) {
                e.preventDefault();
                onLeftAtStart();
              }
            }}
          />
        ))}
      </div>
    </section>
  );
};
