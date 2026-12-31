import React, { useEffect, useRef } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { ReleaseNotification } from '../types';

export type SlantedPillVariant = 'default' | 'primary' | 'secondary' | 'active' | 'danger';

export interface SlantedPillProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SlantedPillVariant;
  active?: boolean;
  innerClassName?: string;
}

export const SlantedPill = React.forwardRef<HTMLButtonElement, SlantedPillProps>(
  (
    {
      variant = 'default',
      active = false,
      className = '',
      innerClassName = '',
      children,
      type = 'button',
      ...rest
    },
    ref
  ) => {
    const resolvedVariant: SlantedPillVariant = active ? 'active' : variant;
    const variantClass =
      resolvedVariant === 'active'
        ? 'omia-pill-active'
        : resolvedVariant === 'primary'
          ? 'omia-pill-primary'
          : resolvedVariant === 'secondary'
            ? 'omia-pill-secondary'
            : resolvedVariant === 'danger'
              ? 'omia-pill-danger'
              : '';

    return (
      <button
        ref={ref}
        type={type}
        data-active={active ? 'true' : undefined}
        className={`omia-pill ${variantClass} ${className}`}
        {...rest}
      >
        <span className={`omia-pill-inner ${innerClassName}`}>{children}</span>
      </button>
    );
  }
);
SlantedPill.displayName = 'SlantedPill';

export interface CurvedPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: 'default' | 'subtle' | 'cyan';
}

export const CurvedPanel: React.FC<CurvedPanelProps> = ({
  tone = 'default',
  className = '',
  children,
  ...rest
}) => {
  const toneClass =
    tone === 'cyan'
      ? 'omia-panel-cyan'
      : tone === 'subtle'
        ? 'omia-panel-subtle'
        : 'omia-panel';

  return (
    <div className={`${toneClass} ${className}`} {...rest}>
      {children}
    </div>
  );
};

export interface SlantedToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  className?: string;
}

export const SlantedToggle: React.FC<SlantedToggleProps> = ({
  checked,
  onChange,
  label,
  className = '',
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      tabIndex={0}
      data-focusable="true"
      data-checked={checked ? 'true' : 'false'}
      onClick={() => onChange(!checked)}
      className={`omia-toggle ${className}`}
    >
      <span className="omia-toggle-thumb" />
    </button>
  );
};

export interface UpdateDialogProps {
  release: ReleaseNotification;
  currentVersion?: string;
  currentBuild?: number;
  downloadProgress?: number | null;
  downloadStatus?: string | null;
  downloadError?: string | null;
  onUpdateNow: () => void;
  onLater: () => void;
  onClose?: () => void;
  primaryLabel?: string;
  laterLabel?: string;
}

export const UpdateDialog: React.FC<UpdateDialogProps> = ({
  release,
  currentVersion,
  currentBuild,
  downloadProgress = null,
  downloadStatus = null,
  downloadError = null,
  onUpdateNow,
  onLater,
  onClose,
  primaryLabel = 'Update Now',
  laterLabel = 'Later',
}) => {
  const updateBtnRef = useRef<HTMLButtonElement | null>(null);
  const isDownloading = downloadProgress !== null && downloadProgress >= 0 && downloadProgress < 100 && !downloadError;

  useEffect(() => {
    const t = window.setTimeout(() => {
      updateBtnRef.current?.focus();
    }, 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDownloading) {
        e.preventDefault();
        (onClose || onLater)();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, onLater, isDownloading]);

  const versionTransition = currentVersion
    ? `v${currentVersion}${currentBuild ? ` (Build ${currentBuild})` : ''} → v${release.version}${release.build ? ` (Build ${release.build})` : ''}`
    : `v${release.version}${release.build ? ` (Build ${release.build})` : ''}`;

  return (
    <div
      data-modal-root="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={() => {
        if (!isDownloading) (onClose || onLater)();
      }}
    >
      <div
        className="omia-modal w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="omia-badge-slanted px-2.5 py-0.5 text-[11px]">
              <Sparkles className="h-3 w-3" />
              <span>v{release.version}</span>
            </span>
            <h3 className="text-lg font-extrabold text-white">Update Available</h3>
          </div>
          <SlantedPill
            variant="secondary"
            aria-label="Close update dialog"
            onClick={() => {
              if (!isDownloading) (onClose || onLater)();
            }}
            className="px-2 py-1.5"
          >
            <X className="h-3.5 w-3.5" />
          </SlantedPill>
        </div>

        <p className="mb-2 text-xs font-extrabold text-[#00D4FF]">{versionTransition}</p>

        <ul className="mb-4 flex max-h-52 flex-col gap-2 overflow-y-auto pr-1 text-xs text-slate-200">
          {release.highlights.map((h, i) => (
            <li
              key={i}
              className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 leading-snug"
            >
              • {h}
            </li>
          ))}
        </ul>

        {(downloadProgress !== null || downloadStatus || downloadError) && (
          <div className="mb-4 rounded-xl border border-[#00D4FF]/30 bg-[#00D4FF]/10 p-3">
            {downloadProgress !== null && (
              <div className="mb-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-900/90">
                <div
                  className="h-full rounded-full bg-[#00D4FF] transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, downloadProgress))}%` }}
                />
              </div>
            )}
            {downloadStatus && (
              <p className="text-[11px] font-semibold text-cyan-200">{downloadStatus}</p>
            )}
            {downloadError && (
              <p className="text-[11px] font-semibold text-rose-300">{downloadError}</p>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5">
          <SlantedPill
            variant="secondary"
            data-focusable="true"
            disabled={isDownloading}
            onClick={onLater}
            className="px-4 py-2 text-xs"
          >
            <span>{laterLabel}</span>
          </SlantedPill>
          <SlantedPill
            ref={updateBtnRef}
            variant="primary"
            data-focusable="true"
            disabled={isDownloading}
            onClick={onUpdateNow}
            className="px-5 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isDownloading ? 'animate-spin' : ''}`} />
            <span>{isDownloading ? 'Downloading...' : primaryLabel}</span>
          </SlantedPill>
        </div>
      </div>
    </div>
  );
};

export const StatusToast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return (
    <div
      tabIndex={-1}
      aria-live="polite"
      className="omia-toast pointer-events-none fixed bottom-6 right-6 z-50 px-4 py-2 text-xs font-bold"
    >
      <span>{message}</span>
    </div>
  );
};
