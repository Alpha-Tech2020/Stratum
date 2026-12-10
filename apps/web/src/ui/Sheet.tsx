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
  return (
    <button
      className="sheet-grabber"
      aria-label={detent === "half" ? `Expand ${label}` : `Shrink ${label}`}
      aria-expanded={detent === "full"}
      data-testid="sheet-grabber"
      onPointerDown={(e) => {
        start.current = e.clientY;
        moved.current = false;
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
        if (!moved.current) setDetent(detent === "half" ? "full" : "half");
        moved.current = false;
      }}
    >
      <span aria-hidden />
    </button>
  );
}
