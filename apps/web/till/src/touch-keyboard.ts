/**
 * The till puts the cursor in its quick entry box after every tap, ready for
 * a keyboard or barcode scanner. On a tablet that would slide the on-screen
 * keyboard over the menu each time. So a box the till focuses by itself keeps
 * the on-screen keyboard down (a real keyboard or scanner still types into
 * it), and it comes up once someone taps the box.
 */
export function keepKeyboardAway(): void {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const original = new WeakMap<HTMLInputElement, string | null>();
  const focus = HTMLElement.prototype.focus;
  HTMLInputElement.prototype.focus = function (this: HTMLInputElement, options?: FocusOptions) {
    if (document.activeElement !== this && !original.has(this)) {
      original.set(this, this.getAttribute('inputmode'));
      this.setAttribute('inputmode', 'none');
    }
    focus.call(this, options);
  };
  window.addEventListener(
    'pointerdown',
    (e) => {
      const box = e.target;
      if (!(box instanceof HTMLInputElement) || !original.has(box)) return;
      const mode = original.get(box);
      original.delete(box);
      if (mode === null || mode === undefined) box.removeAttribute('inputmode');
      else box.setAttribute('inputmode', mode);
      // Focused already: leave and come back, or the keyboard stays down.
      if (document.activeElement === box) box.blur();
    },
    true,
  );
}
