import { useRef } from "react";
import { useSeries } from "../data/runtime";
import { eventTime } from "../events/usgsFeed";
import { formatValue } from "../format";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { DataClassTag } from "./DataClassTag";

/**
 * Hover tooltip (mouse and pen only; touch selects instead). Shows the actual
 * observation for the cursor year, or says plainly that there is none.
 */
export function Tooltip() {
  const pointer = useStratum((s) => s.pointer);
  const hovered = useStratum((s) => (s.hoveredId ? s.entities.get(s.hoveredId) : undefined));
  const hoveredEvent = useStratum((s) => s.hoveredEvent);
  const indicator = useStratum((s) => (s.layers[INDICATOR_LAYER]?.visible ? s.indicator : null));
  const year = useStratum((s) => s.time.year);
  const variable = useStratum((s) => s.catalog?.variables.find((v) => v.id === indicator));
  const sourceName = useStratum((s) => s.catalog?.sources.find((x) => x.id === variable?.source_id)?.name);
  const { series } = useSeries(indicator);
  const ref = useRef<HTMLDivElement>(null);
  if (!pointer || (!hovered && !hoveredEvent)) return null;
  const parent = ref.current?.parentElement;
  const flipX = parent ? pointer.x > parent.clientWidth - 280 : false;
  const flipY = parent ? pointer.y > parent.clientHeight - 140 : false;
  const style = {
    left: pointer.x + (flipX ? -14 : 14),
    top: pointer.y + (flipY ? -14 : 14),
    transform: `translate(${flipX ? "-100%" : "0"}, ${flipY ? "-100%" : "0"})`,
  };

  if (hoveredEvent) {
    const a = hoveredEvent.event.attributes ?? {};
    return (
      <div className="tooltip" ref={ref} style={style} role="status" data-testid="tooltip">
        <div className="tt-title">M{typeof a.magnitude === "number" ? a.magnitude.toFixed(1) : "?"} · {String(a.place ?? "Earthquake")}</div>
        <div className="tt-row mono">{eventTime(hoveredEvent.event).replace("T", " ").slice(0, 19)} UTC</div>
        <div className="tt-row">Depth {typeof a.depth_km === "number" ? `${a.depth_km.toFixed(1)} km` : "unknown"} · {String(a.review_status ?? "")}</div>
      </div>
    );
  }
  let value: React.ReactNode = null;
  if (variable && year !== null) {
    if (!series) value = <div className="tt-row tt-muted">Loading…</div>;
    else {
      const v = series.value(hovered!.id, year);
      const latest = v === null ? series.latestAtOrBefore(hovered!.id, year) : null;
      value = (
        <>
          <div className="tt-row tt-var">{variable.short_label}, {year}</div>
          {v !== null ? (
            <div className="tt-row tt-value"><span className="mono">{formatValue(v, variable.format)}</span><DataClassTag value={variable.data_class} /></div>
          ) : (
            <div className="tt-row tt-muted">No observation for {year}{latest ? ` (latest: ${latest.year}, ${formatValue(latest.value, variable.format, { compact: true })})` : ""}</div>
          )}
          <div className="tt-row tt-muted">{variable.unit} · {sourceName ?? variable.source_id}</div>
        </>
      );
    }
  }
  return (
    <div className="tooltip" ref={ref} style={style} role="status" data-testid="tooltip">
      <div className="tt-title">{hovered!.name}</div>
      {value}
    </div>
  );
}
