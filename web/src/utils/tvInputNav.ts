import { useCallback, useRef } from 'react';

const EDITABLE_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'password',
  'url',
  'tel',
  'number',
  '',
]);

type NativeKeyboardBridge = {
  showSoftKeyboard?: () => void;
  hideSoftKeyboard?: () => void;
  showKeyboard?: () => void;
  hideKeyboard?: () => void;
};

type BridgeWindow = Window & {
  AndroidBridge?: NativeKeyboardBridge;
  FluxHubBridge?: NativeKeyboardBridge;
  FluxHubAndroid?: NativeKeyboardBridge;
};

export function showNativeKeyboard(): void {
  const win = window as BridgeWindow;
  const called =
    win.AndroidBridge?.showKeyboard?.() ??
    win.FluxHubBridge?.showSoftKeyboard?.() ??
    win.FluxHubAndroid?.showSoftKeyboard?.();
  if (called === undefined) {
    win.FluxHubBridge?.showKeyboard?.();
    win.FluxHubAndroid?.showKeyboard?.();
  }
}

export function hideNativeKeyboard(): void {
  const win = window as BridgeWindow;
  win.AndroidBridge?.hideKeyboard?.();
  win.FluxHubBridge?.hideSoftKeyboard?.();
  win.FluxHubAndroid?.hideSoftKeyboard?.();
  win.FluxHubBridge?.hideKeyboard?.();
  win.FluxHubAndroid?.hideKeyboard?.();
}

export function isTextInputElement(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === 'TEXTAREA') {
    return !(el as HTMLTextAreaElement).disabled;
  }
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.disabled) return false;
    const t = (input.type || 'text').toLowerCase();
    return EDITABLE_INPUT_TYPES.has(t);
  }
  return false;
}

export function isInputEditing(el: HTMLElement | null): boolean {
  return Boolean(el && isTextInputElement(el) && el.dataset.tvEditing === 'true');
}

function lockInputForDpadNav(el: HTMLInputElement | HTMLTextAreaElement): void {
  if (el.dataset.tvOrigReadonly === undefined) {
    el.dataset.tvOrigReadonly = el.readOnly ? '1' : '0';
  }
  if (el.dataset.tvOrigInputmode === undefined) {
    el.dataset.tvOrigInputmode = el.getAttribute('inputmode') ?? '__none__';
  }
  el.readOnly = true;
  el.setAttribute('inputmode', 'none');
  el.dataset.tvEditing = 'false';
}

const syntheticClickGuard = new WeakSet<HTMLElement>();

export function enterInputEditing(
  el: HTMLInputElement | HTMLTextAreaElement,
  options?: { openKeyboard?: boolean; triggerClick?: boolean }
): void {
  if (el.dataset.tvOrigReadonly === '1') {
    return;
  }
  if (el.dataset.tvOrigReadonly === undefined) {
    el.dataset.tvOrigReadonly = el.readOnly ? '1' : '0';
  }
  if (el.dataset.tvOrigInputmode === undefined) {
    el.dataset.tvOrigInputmode = el.getAttribute('inputmode') ?? '__none__';
  }

  el.readOnly = false;
  const origMode = el.dataset.tvOrigInputmode;
  if (origMode && origMode !== '__none__') {
    el.setAttribute('inputmode', origMode);
  } else {
    el.removeAttribute('inputmode');
  }
  el.dataset.tvEditing = 'true';
  el.focus({ preventScroll: true });

  if (options?.triggerClick !== false) {
    syntheticClickGuard.add(el);
    try {
      el.click();
    } finally {
      window.setTimeout(() => syntheticClickGuard.delete(el), 0);
    }
  }

  // Place caret at end for convenient editing (ignore input types that disallow selectionRange)
  try {
    const len = el.value.length;
    el.setSelectionRange(len, len);
  } catch {
    // e.g. email / number inputs on some WebViews
  }

  if (options?.openKeyboard !== false) {
    showNativeKeyboard();
  }
}

export function exitInputEditing(
  el: HTMLInputElement | HTMLTextAreaElement,
  options?: { blur?: boolean; hideKeyboard?: boolean }
): void {
  lockInputForDpadNav(el);
  if (options?.hideKeyboard !== false) {
    hideNativeKeyboard();
  }
  if (options?.blur) {
    el.blur();
  }
}

export interface TvDpadInputControllerOptions {
  onMoveNext?: (el: HTMLInputElement | HTMLTextAreaElement, direction: 'up' | 'down') => void;
}

/**
 * Installs a global delegated TV D-pad input controller so ALL <input> and <textarea>
 * fields stay non-editing (`readOnly` + `inputmode="none"`) when focused via D-pad arrows,
 * preventing accidental Fire TV soft keyboard popups and arrow-key trapping.
 *
 * - Focus via D-pad -> highlighted with #00D4FF focus ring, non-editing, arrows escape freely.
 * - OK / Enter while non-editing -> enters editing mode & triggers soft keyboard.
 * - Back / Escape while editing -> exits editing mode, hides keyboard, keeps focus on input.
 * - Enter / Done while editing (single-line <input>) -> exits editing, hides keyboard, advances focus.
 * - ArrowUp / ArrowDown while editing -> exits editing, hides keyboard, moves focus up/down.
 * - Mouse / touch click -> enters editing mode & opens keyboard normally.
 */
export function installTvDpadInputs(options: TvDpadInputControllerOptions = {}): () => void {
  // Track pointer interactions so clicking/tapping directly on an input still edits immediately
  let lastPointerTarget: EventTarget | null = null;
  let lastPointerTs = 0;

  const onPointerDown = (e: Event) => {
    if (isTextInputElement(e.target)) {
      lastPointerTarget = e.target;
      lastPointerTs = Date.now();
    } else {
      lastPointerTarget = null;
    }
  };

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target;
    if (!isTextInputElement(target)) return;

    const fromPointer =
      lastPointerTarget === target && Date.now() - lastPointerTs < 600;
    lastPointerTarget = null;

    if (fromPointer) {
      enterInputEditing(target, { openKeyboard: true });
      return;
    }

    if (target.dataset.tvEditing !== 'true') {
      lockInputForDpadNav(target);
      hideNativeKeyboard();
    }
  };

  const onFocusOut = (e: FocusEvent) => {
    const target = e.target;
    if (!isTextInputElement(target)) return;
    const wasEditing = target.dataset.tvEditing === 'true';
    lockInputForDpadNav(target);
    if (wasEditing) {
      hideNativeKeyboard();
    }
  };

  const onClick = (e: MouseEvent) => {
    const target = e.target;
    if (!isTextInputElement(target)) return;
    if (syntheticClickGuard.has(target)) return;
    if (target.dataset.tvEditing !== 'true') {
      enterInputEditing(target, { openKeyboard: true, triggerClick: false });
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target;
    if (!isTextInputElement(target)) return;

    const editing = target.dataset.tvEditing === 'true';
    const key = e.key;
    const code = e.keyCode || e.which;
    const isEnter = key === 'Enter' || key === 'NumpadEnter' || code === 13 || code === 23;
    const isEscape = key === 'Escape' || code === 27 || code === 4;

    if (!editing) {
      if (isEnter) {
        e.preventDefault();
        e.stopPropagation();
        enterInputEditing(target, { openKeyboard: true });
      }
      return;
    }

    // While actively editing:
    if (isEscape) {
      e.preventDefault();
      e.stopPropagation();
      exitInputEditing(target, { hideKeyboard: true });
      return;
    }

    if (key === 'ArrowUp' || key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      exitInputEditing(target, { hideKeyboard: true });
      options.onMoveNext?.(target, key === 'ArrowUp' ? 'up' : 'down');
      return;
    }

    if (isEnter && target.tagName === 'INPUT') {
      e.preventDefault();
      e.stopPropagation();
      exitInputEditing(target, { hideKeyboard: true });
      if (target.dataset.tvEnterAction !== 'stay') {
        options.onMoveNext?.(target, 'down');
      }
    }
  };

  // Lock any already-present non-active inputs on startup
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea').forEach((el) => {
    if (isTextInputElement(el) && el !== document.activeElement) {
      lockInputForDpadNav(el);
    }
  });

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('mousedown', onPointerDown, true);
  document.addEventListener('touchstart', onPointerDown, { capture: true, passive: true });
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);

  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('mousedown', onPointerDown, true);
    document.removeEventListener('touchstart', onPointerDown, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };
}

/**
 * Optional React hook for explicit per-field TV D-pad focus & editing control.
 */
export function useTvDpadInput<T extends HTMLInputElement | HTMLTextAreaElement>() {
  const inputRef = useRef<T | null>(null);

  const startEditing = useCallback(() => {
    if (inputRef.current) enterInputEditing(inputRef.current, { openKeyboard: true });
  }, []);

  const stopEditing = useCallback((blur = false) => {
    if (inputRef.current) exitInputEditing(inputRef.current, { blur, hideKeyboard: true });
  }, []);

  return { inputRef, startEditing, stopEditing };
}
