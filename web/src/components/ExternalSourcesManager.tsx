import React, { useState } from 'react';
import {
  ArrowDownUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  KeyRound,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ExternalSourceSlot, ExternalSourcesState, ResolverPriorityOrder } from '../types';
import {
  loadExternalSources,
  saveExternalSources,
  TOKEN_EXTRACTION_SNIPPET,
  verifyExternalSlot,
} from '../services/externalSourcesService';
import { CurvedPanel, SlantedPill, SlantedToggle } from './SlantedUi';

export const ExternalSourcesManager: React.FC = () => {
  const [state, setState] = useState<ExternalSourcesState>(() => loadExternalSources());
  const [visibleMap, setVisibleMap] = useState<Record<string, boolean>>({});
  const [showTokenGuide, setShowTokenGuide] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const persist = (next: ExternalSourcesState) => {
    setState(next);
    saveExternalSources(next);
  };

  const updateSlot = (id: string, patch: Partial<ExternalSourceSlot>) => {
    const nextSlots = state.slots.map((slot) => (slot.id === id ? { ...slot, ...patch } : slot));
    persist({ ...state, slots: nextSlots });
  };

  const handlePriorityChange = (order: ResolverPriorityOrder) => {
    persist({ ...state, priorityOrder: order });
  };

  const handleVerify = async (slot: ExternalSourceSlot) => {
    updateSlot(slot.id, { verifyStatus: 'verifying', verifyMessage: 'Testing connection...' });
    const res = await verifyExternalSlot(slot);
    updateSlot(slot.id, {
      verifyStatus: res.status,
      verifyMessage: res.message,
      enabled: res.ok ? true : slot.enabled,
      lastVerifiedAt: res.ok ? Date.now() : slot.lastVerifiedAt,
    });
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(TOKEN_EXTRACTION_SNIPPET);
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 2200);
    } catch {
      setCopiedSnippet(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Priority Ordering Card */}
      <CurvedPanel tone="cyan" className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <ArrowDownUp className="h-5 w-5 text-[#00D4FF]" />
          <div>
            <p className="text-sm font-extrabold text-white">Resolver Priority Order</p>
            <p className="text-[11px] text-slate-300">
              Default queries enabled external accounts first, then sweeps the 77+ Internal Direct Servers.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <SlantedPill
            tabIndex={0}
            data-focusable="true"
            active={state.priorityOrder === 'external_first'}
            onClick={() => handlePriorityChange('external_first')}
            className="px-3.5 py-1.5 text-xs font-bold"
          >
            <span>External Accounts First</span>
          </SlantedPill>
          <SlantedPill
            tabIndex={0}
            data-focusable="true"
            active={state.priorityOrder === 'internal_first'}
            onClick={() => handlePriorityChange('internal_first')}
            className="px-3.5 py-1.5 text-xs font-bold"
          >
            <span>Internal 77+ First</span>
          </SlantedPill>
        </div>
      </CurvedPanel>

      {/* Modular Toggleable External Source Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {state.slots.map((slot) => {
          const isVisible = Boolean(visibleMap[slot.id]);
          const isVerifying = slot.verifyStatus === 'verifying';
          const statusColor =
            slot.verifyStatus === 'verified'
              ? 'text-emerald-300'
              : slot.verifyStatus === 'saved'
              ? 'text-cyan-300'
              : slot.verifyStatus === 'error'
              ? 'text-rose-300'
              : 'text-slate-400';

          return (
            <CurvedPanel key={slot.id} tone="subtle" className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {slot.kind === 'cookie_token' ? (
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#00D4FF]" />
                    ) : slot.kind === 'credential_url' ? (
                      <Globe className="h-4 w-4 shrink-0 text-[#00D4FF]" />
                    ) : (
                      <KeyRound className="h-4 w-4 shrink-0 text-[#00D4FF]" />
                    )}
                    <h3 className="truncate text-sm font-extrabold text-white">{slot.name}</h3>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">{slot.subtitle}</p>
                </div>

                <SlantedToggle
                  checked={slot.enabled}
                  label={`Toggle ${slot.name}`}
                  onChange={(next) => updateSlot(slot.id, { enabled: next })}
                />
              </div>

              {slot.kind === 'credential_url' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={slot.endpointUrl || ''}
                    onChange={(e) => updateSlot(slot.id, { endpointUrl: e.target.value })}
                    data-focusable="true"
                    placeholder="https://node.example.com"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                  />
                  <input
                    value={slot.username || ''}
                    onChange={(e) => updateSlot(slot.id, { username: e.target.value })}
                    data-focusable="true"
                    placeholder="Username (optional)"
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white outline-none focus:border-[#00D4FF]"
                  />
                </div>
              )}

              <div className="relative">
                <input
                  type={isVisible ? 'text' : 'password'}
                  value={slot.tokenOrKey}
                  onChange={(e) =>
                    updateSlot(slot.id, {
                      tokenOrKey: e.target.value,
                      verifyStatus: 'idle',
                      verifyMessage: undefined,
                    })
                  }
                  data-focusable="true"
                  placeholder={
                    slot.kind === 'cookie_token'
                      ? 'Paste session cookie or bearer token...'
                      : slot.kind === 'credential_url'
                      ? 'Password or access token (optional)...'
                      : 'Paste API key...'
                  }
                  className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 pr-9 text-xs text-white outline-none focus:border-[#00D4FF]"
                />
                <button
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  onClick={() => setVisibleMap((m) => ({ ...m, [slot.id]: !isVisible }))}
                  aria-label={isVisible ? 'Hide secret' : 'Show secret'}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-white"
                >
                  {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className={`min-w-0 flex-1 truncate text-[11px] font-semibold ${statusColor}`}>
                  {slot.verifyMessage || (slot.enabled ? 'Enabled on-device' : 'Disabled')}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  {slot.kind === 'cookie_token' && (
                    <SlantedPill
                      variant="secondary"
                      tabIndex={0}
                      data-focusable="true"
                      onClick={() => setShowTokenGuide(true)}
                      className="px-3 py-1.5 text-[11px] font-bold"
                    >
                      <HelpCircle className="h-3.5 w-3.5 text-[#00D4FF]" />
                      <span>How to get token?</span>
                    </SlantedPill>
                  )}

                  <SlantedPill
                    variant="primary"
                    tabIndex={0}
                    data-focusable="true"
                    disabled={isVerifying}
                    onClick={() => handleVerify(slot)}
                    className="px-3.5 py-1.5 text-[11px] font-extrabold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{isVerifying ? 'Verifying...' : 'Verify Key'}</span>
                  </SlantedPill>
                </div>
              </div>
            </CurvedPanel>
          );
        })}
      </div>

      {/* 3-Step "How to get token?" Helper Modal with Sticky Header & Footer */}
      {showTokenGuide && (
        <div
          data-modal-root="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={() => setShowTokenGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-cyan-400/35 bg-[#081020] shadow-2xl"
          >
            {/* Sticky Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <HelpCircle className="h-5 w-5 text-[#00D4FF]" />
                <h3 className="text-base font-extrabold text-white">How to get your session token</h3>
              </div>
              <SlantedPill
                variant="secondary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setShowTokenGuide(false)}
                aria-label="Close helper"
                className="px-2.5 py-1.5"
              >
                <X className="h-4 w-4" />
              </SlantedPill>
            </div>

            {/* Scrollable Body with Visible Cyan Scrollbar */}
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs text-slate-200">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                <p className="font-extrabold text-[#38E8FF]">Step 1 · Sign in on Mobile or Desktop</p>
                <p className="mt-1 leading-relaxed text-slate-300">
                  Open your cloud storage or media provider portal in a mobile or desktop browser and sign in normally.
                </p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                <p className="font-extrabold text-[#38E8FF]">Step 2 · Run the 1-Tap Mobile Snippet</p>
                <p className="mt-1 leading-relaxed text-slate-300">
                  Copy the snippet below, paste it into your browser address bar or console while signed in, and copy the extracted token.
                </p>
                <div className="mt-2.5 rounded-xl border border-cyan-400/25 bg-black/50 p-2.5 font-mono text-[10px] text-cyan-200 break-all">
                  {TOKEN_EXTRACTION_SNIPPET}
                </div>
                <div className="mt-2.5 flex justify-end">
                  <SlantedPill
                    variant="secondary"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={handleCopySnippet}
                    className="px-3.5 py-1.5 text-[11px] font-bold"
                  >
                    {copiedSnippet ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5 text-[#00D4FF]" />}
                    <span>{copiedSnippet ? 'Copied!' : 'Copy Mobile Snippet'}</span>
                  </SlantedPill>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                <p className="font-extrabold text-[#38E8FF]">Step 3 · Paste & Verify</p>
                <p className="mt-1 leading-relaxed text-slate-300">
                  Paste the token into the Cloud Session Token card (or send it from your phone using TV Transfer) and click Verify Key.
                </p>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-white/10 bg-[#070d1a] px-6 py-4">
              <SlantedPill
                variant="primary"
                tabIndex={0}
                data-focusable="true"
                onClick={() => setShowTokenGuide(false)}
                className="px-5 py-2 text-xs"
              >
                <span>Done</span>
              </SlantedPill>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
