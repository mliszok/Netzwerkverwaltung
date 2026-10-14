import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

/** Keep the native input non-editable while a touch user browses options.
 * The next tap on the search input explicitly enables editing and focuses it
 * within that gesture (required for the software keyboard on iOS).
 * Only the input is readonly; MUI's whole-control readOnly disables selection.
 */
export function useTouchSelection() {
  const [open, setOpen] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const browsingRef = useRef(false);
  const consumeClick = useRef(false);
  const inputOf = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[role="combobox"]');
  const mode = (input: HTMLInputElement | null, browse: boolean) => {
    browsingRef.current = browse;
    setBrowsing(browse);
    // Change the actual DOM before focus/default pointer handling, rather than
    // relying on a later render after the OS has already opened its keyboard.
    if (input) { input.readOnly = browse; input.inputMode = browse ? 'none' : 'search'; }
  };
  const close = () => { setOpen(false); browsingRef.current = false; setBrowsing(false); };
  return {
    selectionProps: {
      open,
      onOpen: () => setOpen(true),
      onClose: close,
      blurOnSelect: 'touch' as const,
      onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
        consumeClick.current = false;
        const target = event.target as HTMLElement, root = event.currentTarget;
        if (!root.contains(target)) return; // options can live in a portal
        const input = inputOf(root);
        if (!input || input.disabled) return;
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') { mode(input, false); return; }
        const button = target.closest('button');
        if (button && !button.classList.contains('MuiAutocomplete-popupIndicator')) {
          // Clearing must still work, without MUI's subsequent refocus opening
          // the software keyboard. It does not count as a tap to search.
          if (button.classList.contains('MuiAutocomplete-clearIndicator')) mode(input, true);
          return;
        }
        const onLabel = target.closest('label')?.htmlFor === input.id;
        if (target !== input && !button && !target.closest('.MuiInputBase-root') && !onLabel) return;
        // Once searching, normal touch caret/selection gestures must work.
        if (open && !browsingRef.current && target === input) return;
        event.preventDefault();
        consumeClick.current = true;
        if (button && open) { input.blur(); close(); return; }
        if (open && browsingRef.current && target === input) {
          mode(input, false);
          // A readonly input may already have focus; restart it synchronously
          // in this user gesture so Safari can display the keyboard.
          input.blur(); input.focus(); setOpen(true);
          return;
        }
        // Blur may call onClose. Do it before setting browse mode so that an
        // already focused input cannot clear the readonly flag during opening.
        input.blur(); mode(input, true); input.focus(); setOpen(true);
      },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        if (consumeClick.current && event.currentTarget.contains(event.target as Node)) {
          consumeClick.current = false;
          event.preventDefault(); event.stopPropagation();
        }
      },
      onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
        if (browsingRef.current && (event.key.length === 1 || ['Backspace', 'Delete'].includes(event.key)) && !event.ctrlKey && !event.metaKey && !event.altKey) {
          mode(inputOf(event.currentTarget), false);
        }
      },
    },
    inputProps: { readOnly: browsing, inputMode: browsing ? 'none' as const : 'search' as const },
  };
}
