import React from 'react';
import { Check, Film, Layers, Plus, Sparkles, Tv } from 'lucide-react';
import { FloxProfile, HomeRowCategoryId, ProviderCatalogMode } from '../types';
import {
  HOME_ROW_CATEGORIES,
  ProfileProviderPrefs,
} from '../services/providerPrefsService';
import { CurvedPanel, SlantedPill } from './SlantedUi';

interface ProvidersViewProps {
  activeProfile: FloxProfile;
  prefs: ProfileProviderPrefs;
  onUpdatePrefs: (next: ProfileProviderPrefs) => void;
}

interface ProviderCardDef {
  id: ProviderCatalogMode;
  title: string;
  subtitle: string;
  badge: string;
  icon: React.ReactNode;
}

const PROVIDER_CARDS: ProviderCardDef[] = [
  {
    id: 'movies_series',
    title: 'Movies & Series',
    subtitle: 'Curated global cinema, episodic series, and trending releases.',
    badge: 'Core Catalog',
    icon: <Film className="h-5 w-5" />,
  },
  {
    id: 'hd_regional_dubs',
    title: 'HD/4K & Regional Dubs',
    subtitle: 'Prioritize 4K UHD streams and Hindi, Kannada, Telugu, Tamil & Malayalam dubs.',
    badge: '4K & Dubs',
    icon: <Tv className="h-5 w-5" />,
  },
  {
    id: 'anime_sub_dub',
    title: 'Anime Sub & Dub',
    subtitle: 'Dedicated anime catalog with subbed and dubbed audio tracks.',
    badge: 'Anime',
    icon: <Sparkles className="h-5 w-5" />,
  },
];

export const ProvidersView: React.FC<ProvidersViewProps> = ({
  activeProfile,
  prefs,
  onUpdatePrefs,
}) => {
  const selectMode = (mode: ProviderCatalogMode) => {
    onUpdatePrefs({ ...prefs, mode });
  };

  const toggleRow = (rowId: HomeRowCategoryId) => {
    onUpdatePrefs({
      ...prefs,
      visibleHomeRows: {
        ...prefs.visibleHomeRows,
        [rowId]: !prefs.visibleHomeRows[rowId],
      },
    });
  };

  const setAllRows = (visible: boolean) => {
    const nextRows = { ...prefs.visibleHomeRows };
    for (const cat of HOME_ROW_CATEGORIES) {
      nextRows[cat.id] = visible;
    }
    onUpdatePrefs({ ...prefs, visibleHomeRows: nextRows });
  };

  const visibleCount = HOME_ROW_CATEGORIES.filter((c) => prefs.visibleHomeRows[c.id]).length;

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-6 pb-14 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white">Providers</h1>
          <p className="text-xs text-slate-400">
            Catalog source mode and Home row visibility for{' '}
            <span className="font-bold text-[#00D4FF]">{activeProfile.name}</span>.
          </p>
        </div>

        <SlantedPill
          active={prefs.mode === 'merged'}
          tabIndex={0}
          data-focusable="true"
          onClick={() => selectMode('merged')}
          className="px-4 py-2 text-xs font-extrabold"
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Merged All-in-One</span>
        </SlantedPill>
      </div>

      {/* Top Row: 3 Selectable D-pad Cards */}
      <section aria-label="Provider catalog modes">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#00D4FF]">
            Catalog Provider Mode
          </h2>
          <span className="text-[11px] font-semibold text-slate-400">
            Active:{' '}
            <strong className="text-white">
              {prefs.mode === 'merged'
                ? 'Merged All-in-One'
                : PROVIDER_CARDS.find((c) => c.id === prefs.mode)?.title}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {PROVIDER_CARDS.map((card) => {
            const isActive = prefs.mode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => selectMode(card.id)}
                className={`omia-card flex flex-col justify-between gap-4 p-5 text-left transition ${
                  isActive
                    ? 'border-[#00D4FF] bg-[#00D4FF]/15 ring-2 ring-[#00D4FF]'
                    : 'border-white/10 bg-white/[0.04]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                      isActive
                        ? 'bg-[#00D4FF] text-[#06121E]'
                        : 'bg-white/10 text-[#00D4FF]'
                    }`}
                  >
                    {card.icon}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                      isActive
                        ? 'bg-[#00D4FF] text-[#06121E]'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {isActive ? 'Selected' : card.badge}
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white">{card.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{card.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom Grid: 4-Column Toggle Pills Controlling Home Rows */}
      <CurvedPanel tone="subtle" className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-white">Home Row Visibility</h2>
            <p className="text-xs text-slate-400">
              {visibleCount} of {HOME_ROW_CATEGORIES.length} Home rows shown for {activeProfile.name}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => setAllRows(true)}
              className="px-3 py-1.5 text-[11px]"
            >
              <span>Show All</span>
            </SlantedPill>
            <SlantedPill
              variant="secondary"
              tabIndex={0}
              data-focusable="true"
              onClick={() => setAllRows(false)}
              className="px-3 py-1.5 text-[11px]"
            >
              <span>Hide All</span>
            </SlantedPill>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HOME_ROW_CATEGORIES.map((cat) => {
            const shown = Boolean(prefs.visibleHomeRows[cat.id]);
            return (
              <SlantedPill
                key={cat.id}
                active={shown}
                variant={shown ? 'primary' : 'secondary'}
                tabIndex={0}
                data-focusable="true"
                onClick={() => toggleRow(cat.id)}
                innerClassName="w-full justify-between gap-2"
                className="w-full px-4 py-2.5 text-xs font-bold"
              >
                <span className="truncate">{cat.label}</span>
                <span className="flex shrink-0 items-center gap-1 text-[11px] font-extrabold">
                  {shown ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{shown ? 'Show' : 'Hide'}</span>
                </span>
              </SlantedPill>
            );
          })}
        </div>
      </CurvedPanel>
    </div>
  );
};
