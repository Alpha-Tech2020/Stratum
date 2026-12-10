import { useRef } from "react";
import { useStratum, type SheetDetent } from "../state/store";

const ORDER: SheetDetent[] = ["peek", "half", "full"];
/** Distance (px) a drag must travel before it changes detent; shorter drags spring back. */
const SNAP = 48;

/**
 * Grabber for compact bottom sheets (portrait iPad, narrow windows), with three detents:
 * peek (header only), half and full. The sheet follows the finger while dragging, then
 * settles on the nearest detent in the drag's direction; dragging down from peek
 * dismisses it. A tap toggles half and full; Enter/Space do the same from the keyboard.
 * The globe's own gestures are untouched: the grabber is outside the canvas.
 */
export function SheetGrabber({ label, onDismiss }: { label: string; onDismiss?: () => void }) {
  const detent = useStratum((s) => s.sheetDetent);
  const setDetent = useStratum((s) => s.setSheetDetent);
  const drag = useRef<{ y: number; h: number; el: HTMLElement } | null>(null);
  const moved = useRef(false);
  // A tap on the globe can open a sheet under the finger; the click the browser then
  // synthesises must not toggle it. Only presses that began on the grabber count.
  const pressed = useRef(false);
  const toggle = () => setDetent(detent === "full" ? "half" : "full");
  const end = (dy: number) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    d.el.style.height = "";
    d.el.classList.remove("dragging");
    if (Math.abs(dy) < SNAP) return;
    moved.current = true;
    const i = ORDER.indexOf(detent);
    if (dy > 0 && i === 0) onDismiss?.();
    else setDetent(ORDER[Math.max(0, Math.min(ORDER.length - 1, i + (dy < 0 ? 1 : -1) * (Math.abs(dy) > 220 ? 2 : 1)))]!);
  };
  return (
    <button
      className="sheet-grabber"
      aria-label={detent === "full" ? `Shrink ${label}` : `Expand ${label}`}
      aria-expanded={detent === "full"}
      data-testid="sheet-grabber"
      onPointerDown={(e) => {
        const el = (e.currentTarget as HTMLElement).closest<HTMLElement>(".left, .insp-host");
        if (!el) return;
        drag.current = { y: e.clientY, h: el.getBoundingClientRect().height, el };
        moved.current = false;
        pressed.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (Math.abs(dy) < 6) return;
        // follow the finger (layout height, not a transform, so content reflows and scrolls)
        d.el.classList.add("dragging");
        d.el.style.height = `${Math.max(64, d.h - dy)}px`;
      }}
      onPointerUp={(e) => end(drag.current ? e.clientY - drag.current.y : 0)}
      onPointerCancel={() => end(0)}
      onClick={() => {
        if (pressed.current && !moved.current) toggle();
        pressed.current = false;
        moved.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <span aria-hidden />
    </button>
  );
}
