import React from 'react';
import { Lock, Sparkles } from 'lucide-react';
import { FloxProfile, NavSection, OmAiScreenContext } from '../types';
import { ProfileAvatarVisual } from './profileAvatars';
import { SlantedPill } from './SlantedUi';

interface GlobalTopBarProps {
  activeSection: NavSection;
  activeProfile: FloxProfile;
  onSelectSection: (section: NavSection) => void;
  onOpenOmAi: () => void;
  onSwitchProfile: () => void;
}

const TOP_TABS: Array<{ id: NavSection; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'providers', label: 'Providers' },
];

export function resolveScreenContext(section: NavSection): OmAiScreenContext {
  if (section === 'movies') return 'MOVIES';
  if (section === 'series') return 'SERIES';
  if (section === 'anime') return 'ANIME';
  if (section === 'providers') return 'PROVIDERS';
  if (section === 'search') return 'SEARCH';
  if (section === 'discover') return 'DISCOVER';
  if (section === 'iptv_vod') return 'IPTV_VOD';
  if (section === 'my_media') return 'MY_MEDIA';
  if (section === 'watchlist') return 'WATCHLIST';
  if (section === 'media_hub') return 'MEDIA_HUB';
  if (section === 'settings') return 'SETTINGS';
  return 'HOME';
}

export const GlobalTopBar: React.FC<GlobalTopBarProps> = ({
  activeSection,
  activeProfile,
  onSelectSection,
  onOpenOmAi,
  onSwitchProfile,
}) => {
  return (
    <header
      data-global-header="true"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#070B14]/85 px-5 py-2.5 backdrop-blur-xl"
    >
      {/* Nav Tabs */}
      <nav className="flex items-center gap-2 overflow-x-auto no-scrollbar" aria-label="Primary sections">
        {TOP_TABS.map((tab) => {
          const isActive = activeSection === tab.id;
          return (
            <SlantedPill
              key={tab.id}
              active={isActive}
              tabIndex={0}
              data-focusable="true"
              onClick={() => onSelectSection(tab.id)}
              className="px-3.5 py-1.5 text-xs font-extrabold"
            >
              <span>{tab.label}</span>
            </SlantedPill>
          );
        })}
      </nav>

      {/* Right Cluster: ✦ OM AI Trigger + Active Profile Avatar */}
      <div className="flex shrink-0 items-center gap-2.5">
        <SlantedPill
          variant="primary"
          tabIndex={0}
          data-focusable="true"
          data-om-ai-trigger="true"
          onClick={onOpenOmAi}
          className="px-4 py-1.5 text-xs font-black"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>✦ OM AI</span>
        </SlantedPill>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-profile-trigger="true"
          onClick={onSwitchProfile}
          title={`Active Profile: ${activeProfile.name} — Switch Profile`}
          aria-label={`Active Profile ${activeProfile.name}`}
          className="omia-card relative flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-left"
        >
          <span
            style={{ backgroundColor: activeProfile.avatarColor }}
            className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs shadow"
          >
            <ProfileAvatarVisual
              avatar={activeProfile.avatarEmoji}
              alt={activeProfile.name}
              imgClassName="h-full w-full object-cover"
              emojiClassName="text-xs leading-none"
            />
            {activeProfile.hasPin && (
              <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-slate-950 ring-1 ring-[#00D4FF]">
                <Lock className="h-1.5 w-1.5 text-[#00D4FF]" />
              </span>
            )}
          </span>
          <span className="hidden max-w-[96px] truncate text-xs font-bold text-white sm:inline">
            {activeProfile.name}
          </span>
        </button>
      </div>
    </header>
  );
};
