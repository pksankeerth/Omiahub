import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { CurvedPanel, SlantedPill } from './SlantedUi';
import {
  countActiveDiscoverFilters,
  DEFAULT_MULTI_DISCOVER_FILTER,
  DISCOVER_LANGUAGES,
  DISCOVER_SORTS,
  DISCOVER_SOURCES,
  DISCOVER_TYPES,
  DISCOVER_YEARS,
  getDiscoverGenreOptions,
  MultiDiscoverFilterState,
} from '../services/discoverFilter';

interface FilterDropdownPillProps {
  label: string;
  value: string;
  options: string[];
  accent?: boolean;
  onSelect: (val: string) => void;
}

const FilterDropdownPill: React.FC<FilterDropdownPillProps> = ({
  label,
  value,
  options,
  accent = false,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [anchorPos, setAnchorPos] = useState<{ top: number; left: number }>({ top: 120, left: 80 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const openDropdown = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const top = Math.min(window.innerHeight - 280, rect.bottom + 6);
      const left = Math.min(window.innerWidth - 236, Math.max(12, rect.left));
      setAnchorPos({ top: Math.max(12, top), left });
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        setTimeout(() => triggerRef.current?.focus(), 20);
      }
    };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => {
      const selected = document.querySelector<HTMLElement>('[data-filter-popover="true"] [data-selected="true"]');
      const first = document.querySelector<HTMLElement>('[data-filter-popover="true"] button');
      (selected || first)?.focus();
    }, 30);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
    };
  }, [open]);

  return (
    <div className="relative">
      <SlantedPill
        ref={triggerRef}
        tabIndex={0}
        data-focusable="true"
        aria-label={label}
        aria-expanded={open}
        onClick={openDropdown}
        className={`px-3 py-1.5 text-xs font-semibold ${accent ? 'border-[#00D4FF]/45 text-[#38E8FF]' : ''}`}
      >
        <span>{value}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-75" />
      </SlantedPill>

      {open &&
        createPortal(
          <div
            data-modal-root="true"
            data-filter-popover="true"
            className="fixed inset-0 z-[9999] bg-black/45"
            onClick={() => {
              setOpen(false);
              setTimeout(() => triggerRef.current?.focus(), 20);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ top: `${anchorPos.top}px`, left: `${anchorPos.left}px` }}
              className="omia-modal fixed flex max-h-[65vh] w-56 flex-col gap-1.5 overflow-y-auto p-3 [overscroll-behavior:contain]"
            >
              <p className="mb-0.5 px-2 text-[10px] font-extrabold uppercase tracking-wider text-[#00D4FF]">
                {label}
              </p>
              {options.map((opt) => {
                const isSelected = opt === value || value === `Type: ${opt}` || value === `Sort: ${opt}`;
                return (
                  <SlantedPill
                    key={opt}
                    tabIndex={0}
                    data-focusable="true"
                    data-selected={isSelected ? 'true' : undefined}
                    active={isSelected}
                    onClick={() => {
                      onSelect(opt);
                      setOpen(false);
                      setTimeout(() => triggerRef.current?.focus(), 20);
                    }}
                    innerClassName="w-full justify-between"
                    className="w-full px-3 py-1.5 text-left text-xs font-semibold"
                  >
                    <span>{opt}</span>
                    {isSelected && <span className="text-[10px] font-black">✓</span>}
                  </SlantedPill>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

interface CompactFilterBarProps {
  filterState: MultiDiscoverFilterState;
  onFilterChange: (next: MultiDiscoverFilterState) => void;
  showSource?: boolean;
  allowAdultGenres?: boolean;
  onReset?: () => void;
}

export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  filterState,
  onFilterChange,
  showSource = false,
  allowAdultGenres = false,
  onReset,
}) => {
  const genreOptions = getDiscoverGenreOptions(allowAdultGenres);
  const activeCount = countActiveDiscoverFilters(filterState, showSource);

  return (
    <CurvedPanel
      tone="subtle"
      className="flex flex-wrap items-center justify-between gap-2.5 p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        {showSource && (
          <FilterDropdownPill
            label="Source"
            value={filterState.source}
            options={DISCOVER_SOURCES}
            onSelect={(val) =>
              onFilterChange({
                ...filterState,
                source: val as MultiDiscoverFilterState['source'],
              })
            }
          />
        )}

        <FilterDropdownPill
          label="Type"
          value={filterState.type === 'All' ? 'Type: All' : filterState.type}
          options={DISCOVER_TYPES}
          onSelect={(val) =>
            onFilterChange({
              ...filterState,
              type: val as MultiDiscoverFilterState['type'],
            })
          }
        />

        <FilterDropdownPill
          label="Genre"
          value={genreOptions.includes(filterState.genre) ? filterState.genre : 'All Genres'}
          options={genreOptions}
          onSelect={(val) => onFilterChange({ ...filterState, genre: val })}
        />

        <FilterDropdownPill
          label="Language"
          value={filterState.language}
          options={DISCOVER_LANGUAGES}
          onSelect={(val) => onFilterChange({ ...filterState, language: val })}
        />

        <FilterDropdownPill
          label="Year"
          value={filterState.year}
          options={DISCOVER_YEARS}
          onSelect={(val) =>
            onFilterChange({
              ...filterState,
              year: val as MultiDiscoverFilterState['year'],
            })
          }
        />

        <FilterDropdownPill
          label="Sort"
          value={`Sort: ${filterState.sort}`}
          options={DISCOVER_SORTS}
          accent
          onSelect={(val) =>
            onFilterChange({
              ...filterState,
              sort: val as MultiDiscoverFilterState['sort'],
            })
          }
        />
      </div>

      {activeCount > 0 && (
        <div className="flex items-center gap-2">
          <span className="omia-badge-glass px-2.5 py-1 text-[11px]">
            <span>{activeCount} Active</span>
          </span>
          <SlantedPill
            variant="secondary"
            tabIndex={0}
            data-focusable="true"
            onClick={() => {
              onFilterChange(DEFAULT_MULTI_DISCOVER_FILTER);
              onReset?.();
            }}
            className="px-3 py-1 text-[11px]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </SlantedPill>
        </div>
      )}
    </CurvedPanel>
  );
};
