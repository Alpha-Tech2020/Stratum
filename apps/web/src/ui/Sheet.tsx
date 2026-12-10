import { useRef } from "react";
import { useStratum } from "../state/store";

/**
 * Grabber for compact bottom sheets (portrait iPad, narrow windows). Tap toggles between
 * the half and full detents; a vertical drag of more than 40 px snaps in the drag's
 * direction. The globe's own gestures are untouched: the grabber is outside the canvas.
 */
export function SheetGrabber({ label }: { label: string }) {
  const detent = useStratum((s) => s.sheetDetent);
  const setDetent = useStratum((s) => s.setSheetDetent);
  const start = useRef<number | null>(null);
  const moved = useRef(false);
  // A tap on the globe can open a sheet under the finger; the click the browser then
  // synthesises must not toggle it. Only presses that began on the grabber count.
  const pressed = useRef(false);
  const toggle = () => setDetent(detent === "half" ? "full" : "half");
  return (
    <button
      className="sheet-grabber"
      aria-label={detent === "half" ? `Expand ${label}` : `Shrink ${label}`}
      aria-expanded={detent === "full"}
      data-testid="sheet-grabber"
      onPointerDown={(e) => {
        start.current = e.clientY;
        moved.current = false;
        pressed.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        const dy = e.clientY - start.current;
        if (Math.abs(dy) > 40) {
          moved.current = true;
          setDetent(dy < 0 ? "full" : "half");
          start.current = null;
        }
      }}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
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
