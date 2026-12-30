import { useCallback, useRef } from 'react';
import {
  enterInputEditing,
  exitInputEditing,
  isInputEditing,
} from '../utils/tvInputNav';

export {
  enterInputEditing,
  exitInputEditing,
  hideNativeKeyboard,
  installTvDpadInputs,
  isInputEditing,
  isTextInputElement,
  showNativeKeyboard,
} from '../utils/tvInputNav';

/**
 * Shared React hook for TV D-pad safe text inputs.
 * - Navigated focus keeps `readOnly` enabled with `#00D4FF` focus ring (no auto-keyboard).
 * - Explicit OK / Enter removes `readOnly`, focuses + clicks, moves caret to end, and opens keyboard.
 * - Back / Escape / Done re-enables `readOnly`, hides keyboard, and keeps focus cleanly on the input.
 */
export function useTvInput<T extends HTMLInputElement | HTMLTextAreaElement>() {
  const inputRef = useRef<T | null>(null);

  const startEditing = useCallback(() => {
    if (inputRef.current) {
      enterInputEditing(inputRef.current, { openKeyboard: true, triggerClick: true });
    }
  }, []);

  const stopEditing = useCallback((blur = false) => {
    if (inputRef.current) {
      exitInputEditing(inputRef.current, { blur, hideKeyboard: true });
    }
  }, []);

  const isEditing = useCallback(() => isInputEditing(inputRef.current), []);

  return { inputRef, startEditing, stopEditing, isEditing };
}
