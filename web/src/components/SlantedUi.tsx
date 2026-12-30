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
  onUpdateNow: () => void;
  onLater: () => void;
  onClose?: () => void;
  primaryLabel?: string;
  laterLabel?: string;
}

export const UpdateDialog: React.FC<UpdateDialogProps> = ({
  release,
  onUpdateNow,
  onLater,
  onClose,
  primaryLabel = 'Update Now',
  laterLabel = 'Later',
}) => {
  const updateBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      updateBtnRef.current?.focus();
    }, 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        (onClose || onLater)();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, onLater]);

  return (
    <div
      data-modal-root="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      onClick={onClose || onLater}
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
            onClick={onClose || onLater}
            className="px-2 py-1.5"
          >
            <X className="h-3.5 w-3.5" />
          </SlantedPill>
        </div>

        <p className="mb-1.5 text-xs font-bold text-slate-200">{release.title}</p>
        {(release.currentVersion || release.currentBuild || release.build) && (
          <p className="mb-3 text-xs font-extrabold text-[#38E8FF]">
            {release.currentVersion ? `v${release.currentVersion}` : 'Installed'}
            {release.currentBuild ? ` (Build ${release.currentBuild})` : ''}
            {'  →  '}
            {`v${release.version}`}
            {release.build ? ` (Build ${release.build})` : ''}
          </p>
        )}

        <ul className="mb-5 flex flex-col gap-2 text-xs text-slate-200">
          {release.highlights.map((h, i) => (
            <li
              key={i}
              className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 leading-snug"
            >
              • {h}
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-end gap-2.5">
          <SlantedPill
            variant="secondary"
            data-focusable="true"
            onClick={onLater}
            className="px-4 py-2 text-xs"
          >
            <span>{laterLabel}</span>
          </SlantedPill>
          <SlantedPill
            ref={updateBtnRef}
            variant="primary"
            data-focusable="true"
            onClick={onUpdateNow}
            className="px-5 py-2 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{primaryLabel}</span>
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
