import {
  enterInputEditing,
  exitInputEditing,
  installTvDpadInputs,
  isInputEditing,
  isTextInputElement,
} from './tvInputNav';

export type DpadDirection = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled)',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[role="button"]',
  '[data-focusable="true"]',
  '[tabindex="0"]',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  if (el.closest('.pointer-events-none')) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function getTopmostOverlay(): HTMLElement | null {
  const overlays = Array.from(
    document.querySelectorAll<HTMLElement>('.fixed.inset-0, [data-modal-root="true"]')
  ).filter((el) => isElementVisible(el));
  if (overlays.length === 0) return null;
  return overlays[overlays.length - 1];
}

function getCandidates(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementVisible);
}

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

function pickBestCandidate(
  activeRect: DOMRect,
  candidates: HTMLElement[],
  direction: DpadDirection
): HTMLElement | null {
  const aCx = activeRect.left + activeRect.width / 2;
  const aCy = activeRect.top + activeRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const r = cand.getBoundingClientRect();
    const cCx = r.left + r.width / 2;
    const cCy = r.top + r.height / 2;

    let primaryDist = 0;
    let perpDist = 0;
    let overlapsPerp = false;

    if (direction === 'right') {
      if (cCx <= aCx + 4) continue;
      primaryDist = cCx - aCx;
      perpDist = Math.abs(cCy - aCy);
      overlapsPerp = !(r.bottom < activeRect.top || r.top > activeRect.bottom);
    } else if (direction === 'left') {
      if (cCx >= aCx - 4) continue;
      primaryDist = aCx - cCx;
      perpDist = Math.abs(cCy - aCy);
      overlapsPerp = !(r.bottom < activeRect.top || r.top > activeRect.bottom);
    } else if (direction === 'down') {
      if (cCy <= aCy + 4) continue;
      primaryDist = cCy - aCy;
      perpDist = Math.abs(cCx - aCx);
      overlapsPerp = !(r.right < activeRect.left || r.left > activeRect.right);
    } else {
      if (cCy >= aCy - 4) continue;
      primaryDist = aCy - cCy;
      perpDist = Math.abs(cCx - aCx);
      overlapsPerp = !(r.right < activeRect.left || r.left > activeRect.right);
    }

    const perpWeight = overlapsPerp ? 1.2 : 2.8;
    const score = primaryDist + perpDist * perpWeight;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

export interface SpatialNavOptions {
  onExpandRail: () => void;
  onCollapseRail: () => void;
  onBackAtRoot: () => 'went_home' | 'at_home';
}

export function installSpatialNavigation(options: SpatialNavOptions): () => void {
  let lastNonOverlayFocus: HTMLElement | null = null;
  let hadOverlayOpen = false;
  let recoveryScheduled = false;

  const restoreLostFocus = () => {
    recoveryScheduled = false;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && document.contains(active) && isElementVisible(active)) {
      return;
    }

    const overlay = getTopmostOverlay();
    if (overlay) {
      const firstInModal = getCandidates(overlay)[0];
      if (firstInModal) focusElement(firstInModal);
      return;
    }

    if (lastNonOverlayFocus && document.contains(lastNonOverlayFocus) && isElementVisible(lastNonOverlayFocus)) {
      focusElement(lastNonOverlayFocus);
      return;
    }

    const main = document.querySelector<HTMLElement>('[data-main-content="true"]');
    const rail = document.querySelector<HTMLElement>('[data-nav-rail="true"]');
    const target =
      main?.querySelector<HTMLElement>('[data-initial-focus="true"]') ||
      (main ? getCandidates(main)[0] : null) ||
      rail?.querySelector<HTMLElement>('[data-rail-active="true"]') ||
      (rail ? getCandidates(rail)[0] : null);
    if (target) {
      focusElement(target);
    }
  };

  const scheduleFocusRecovery = () => {
    if (recoveryScheduled) return;
    recoveryScheduled = true;
    window.requestAnimationFrame(restoreLostFocus);
  };

  const moveFocus = (direction: DpadDirection, fromNative = false): boolean => {
    const playerOverlay = document.querySelector<HTMLElement>('[data-player-overlay="true"]');
    if (playerOverlay && playerOverlay.dataset.hudVisible === 'false') {
      const keyMap: Record<DpadDirection, string> = {
        up: 'ArrowUp',
        down: 'ArrowDown',
        left: 'ArrowLeft',
        right: 'ArrowRight',
      };
      window.dispatchEvent(new KeyboardEvent('keydown', { key: keyMap[direction], bubbles: true }));
      return true;
    }

    const active = document.activeElement as HTMLElement | null;

    if (active && isTextInputElement(active)) {
      if (isInputEditing(active)) {
        if (direction === 'left' || direction === 'right') {
          if (fromNative) {
            try {
              const len = active.value.length;
              const pos = active.selectionStart ?? len;
              const nextPos = direction === 'left' ? Math.max(0, pos - 1) : Math.min(len, pos + 1);
              active.setSelectionRange(nextPos, nextPos);
            } catch {
              // email / number inputs may throw on setSelectionRange
            }
          }
          return false;
        }
        // Up/Down exits editing and dismisses keyboard before moving focus
        exitInputEditing(active, { hideKeyboard: true });
      }
      // When NOT editing, allow all 4 D-pad arrows to move focus smoothly past the input
    }

    const overlay = getTopmostOverlay();
    if (overlay) {
      const modalCandidates = getCandidates(overlay).filter((el) => el !== active);
      if (modalCandidates.length === 0) return false;
      if (!active || !overlay.contains(active)) {
        focusElement(modalCandidates[0]);
        return true;
      }
      const next = pickBestCandidate(active.getBoundingClientRect(), modalCandidates, direction);
      if (next) {
        focusElement(next);
        return true;
      }
      return false;
    }

    const rail = document.querySelector<HTMLElement>('[data-nav-rail="true"]');
    const main = document.querySelector<HTMLElement>('[data-main-content="true"]');
    const allCandidates = getCandidates(document).filter((el) => el !== active);

    if (!active || active === document.body || !document.contains(active)) {
      const initial =
        main?.querySelector<HTMLElement>('[data-initial-focus="true"]') ||
        (main ? getCandidates(main)[0] : null) ||
        allCandidates[0];
      if (initial) {
        focusElement(initial);
        return true;
      }
      return false;
    }

    // Rail -> Main Content bridge on ArrowRight
    if (rail && rail.contains(active) && direction === 'right' && main) {
      const mainCandidates = getCandidates(main);
      const target =
        mainCandidates.find((el) => el.dataset.initialFocus === 'true') ||
        [...mainCandidates].sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return ra.top * 0.5 + ra.left - (rb.top * 0.5 + rb.left);
        })[0];
      if (target) {
        options.onCollapseRail();
        focusElement(target);
        return true;
      }
    }

    // Main Content -> Rail bridge on ArrowLeft when leftmost or no main element is to the left
    if (main && main.contains(active) && direction === 'left' && rail) {
      const mainRect = main.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const isAtLeftEdge = activeRect.left - mainRect.left <= 40;
      const mainCandidates = getCandidates(main).filter((el) => el !== active);
      const leftInMain = isAtLeftEdge
        ? null
        : pickBestCandidate(activeRect, mainCandidates, 'left');
      if (leftInMain) {
        focusElement(leftInMain);
        return true;
      }
      const railTarget =
        rail.querySelector<HTMLElement>('[data-rail-active="true"]') || getCandidates(rail)[0];
      if (railTarget) {
        options.onExpandRail();
        focusElement(railTarget);
        return true;
      }
    }

    // Inside Rail: restrict Up/Down cleanly within rail
    if (rail && rail.contains(active) && (direction === 'up' || direction === 'down')) {
      const railCandidates = getCandidates(rail).filter((el) => el !== active);
      const nextInRail = pickBestCandidate(active.getBoundingClientRect(), railCandidates, direction);
      if (nextInRail) {
        focusElement(nextInRail);
        return true;
      }
      return true;
    }

    const scopedCandidates =
      main && main.contains(active)
        ? getCandidates(main).filter((el) => el !== active)
        : allCandidates;
    const next = pickBestCandidate(active.getBoundingClientRect(), scopedCandidates, direction);
    if (next) {
      focusElement(next);
      return true;
    }
    return false;
  };

  const triggerSelect = (): 'entered_input' | 'exited_input' | 'clicked' | 'noop' => {
    const playerOverlay = document.querySelector<HTMLElement>('[data-player-overlay="true"]');
    if (playerOverlay && playerOverlay.dataset.hudVisible === 'false') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return 'clicked';
    }
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body) {
      moveFocus('down');
      return 'clicked';
    }
    if (isTextInputElement(active)) {
      if (isInputEditing(active)) {
        if (active.tagName === 'INPUT') {
          exitInputEditing(active, { hideKeyboard: true });
          if (active.dataset.tvEnterAction !== 'stay') {
            moveFocus('down');
          }
          return 'exited_input';
        }
        return 'noop';
      }
      enterInputEditing(active, { openKeyboard: true });
      return 'entered_input';
    }
    if (active.tagName === 'SELECT') {
      return 'noop';
    }
    active.click();
    return 'clicked';
  };

  const handleBackAction = (): 'exited_input_edit' | 'closed_modal' | 'went_home' | 'at_home' => {
    const active = document.activeElement as HTMLElement | null;
    if (active && isTextInputElement(active) && isInputEditing(active)) {
      exitInputEditing(active, { hideKeyboard: true });
      return 'exited_input_edit';
    }
    const overlay = getTopmostOverlay();
    if (overlay) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      scheduleFocusRecovery();
      return 'closed_modal';
    }
    return options.onBackAtRoot();
  };

  const w = window as unknown as {
    __fluxhubDpadMove?: (d: DpadDirection) => boolean;
    __fluxhubDpadSelect?: () => 'entered_input' | 'exited_input' | 'clicked' | 'noop';
    __fluxhubBackAction?: () => 'exited_input_edit' | 'closed_modal' | 'went_home' | 'at_home';
  };
  w.__fluxhubDpadMove = (d: DpadDirection) => moveFocus(d, true);
  w.__fluxhubDpadSelect = triggerSelect;
  w.__fluxhubBackAction = handleBackAction;

  const cleanupTvInputs = installTvDpadInputs({
    onMoveNext: (_el, dir) => {
      moveFocus(dir);
    },
  });

  const onKeyDown = (e: KeyboardEvent) => {
    const dirMap: Record<string, DpadDirection> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const dir = dirMap[e.key];
    if (dir) {
      const playerOverlay = document.querySelector<HTMLElement>('[data-player-overlay="true"]');
      if (playerOverlay && playerOverlay.dataset.hudVisible === 'false') {
        return;
      }
      if (moveFocus(dir)) {
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === ' ') {
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        active.tagName !== 'INPUT' &&
        active.tagName !== 'TEXTAREA' &&
        active.tagName !== 'SELECT' &&
        active.tagName !== 'BUTTON' &&
        active.tagName !== 'A' &&
        (active.dataset.focusable === 'true' || active.getAttribute('role') === 'button')
      ) {
        e.preventDefault();
        active.click();
      }
    }
  };

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target || target === document.body) return;
    const overlay = getTopmostOverlay();
    if (!overlay || !overlay.contains(target)) {
      lastNonOverlayFocus = target;
    }
  };

  const onFocusOut = () => {
    scheduleFocusRecovery();
  };

  const observer = new MutationObserver(() => {
    const overlay = getTopmostOverlay();
    if (overlay) {
      hadOverlayOpen = true;
    } else if (hadOverlayOpen) {
      hadOverlayOpen = false;
      scheduleFocusRecovery();
    } else {
      const active = document.activeElement;
      if (!active || active === document.body) {
        scheduleFocusRecovery();
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);

  return () => {
    cleanupTvInputs();
    observer.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    delete w.__fluxhubDpadMove;
    delete w.__fluxhubDpadSelect;
    delete w.__fluxhubBackAction;
  };
}
