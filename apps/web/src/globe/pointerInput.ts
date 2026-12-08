/**
 * DOM input plumbing for the globe canvas, kept free of Cesium so it can be unit-tested.
 *
 * Touch screens have no hover. Browsers still emit boundary events after a touch ends:
 * Chromium's headless shell (and possibly Safari's compatibility mouse events) fires
 * `mouseleave`/`pointerleave` once the finger lifts. Treating those as "the pointer left
 * the globe" erased the coordinates of the tap that had just happened, so only
 * `pointerleave` from hover-capable pointers (mouse, pen) clears hover state.
 */

/** Registers DOM listeners and removes all of them in one call. */
export class ListenerSet {
  private readonly entries: [EventTarget, string, EventListener, AddEventListenerOptions | undefined][] = [];

  add<E extends Event>(target: EventTarget, type: string, fn: (e: E) => void, options?: AddEventListenerOptions) {
    const listener = fn as EventListener;
    target.addEventListener(type, listener, options);
    this.entries.push([target, type, listener, options]);
  }

  get size() {
    return this.entries.length;
  }

  removeAll() {
    for (const [target, type, fn, options] of this.entries.splice(0)) target.removeEventListener(type, fn, options);
  }
}

export interface CanvasInputCallbacks {
  /** A hover-capable pointer (mouse, pen) left the canvas: clear hover and cursor state. */
  onHoverLeave(): void;
  /** The WebGL context was lost. */
  onContextLost(): void;
}

/** Pointer types that can hover. Touch cannot. */
export const isHoverPointer = (pointerType: string) => pointerType !== "touch";

export class CanvasInput {
  /** Last pointer type seen on the canvas ("mouse" until any pointer event arrives). */
  pointerType = "mouse";
  private readonly listeners = new ListenerSet();

  constructor(canvas: HTMLElement, callbacks: CanvasInputCallbacks) {
    const track = (e: PointerEvent) => (this.pointerType = e.pointerType || "mouse");
    this.listeners.add(canvas, "pointerdown", track, { passive: true });
    this.listeners.add(canvas, "pointermove", track, { passive: true });
    this.listeners.add(
      canvas,
      "pointerleave",
      (e: PointerEvent) => {
        if (isHoverPointer(e.pointerType || "mouse")) callbacks.onHoverLeave();
      },
      { passive: true },
    );
    // Not passive: preventDefault() allows the context to be restored.
    this.listeners.add(canvas, "webglcontextlost", (e: Event) => {
      e.preventDefault();
      callbacks.onContextLost();
    });
  }

  get isTouch() {
    return this.pointerType === "touch";
  }

  get listenerCount() {
    return this.listeners.size;
  }

  dispose() {
    this.listeners.removeAll();
  }
}
