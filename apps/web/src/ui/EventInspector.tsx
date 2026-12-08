import { getEngine } from "../globe/GlobeEngine";
import { formatDateTime } from "../format";
import { depthClass, depthOf, DEPTH_COLORS, magnitudeOf } from "../events/filter";
import { eventTime } from "../events/usgsFeed";
import { useStratum, type SelectedEvent } from "../state/store";
import { DataClassTag } from "./DataClassTag";
import { IconClose } from "./icons";

const DEPTH_LABEL = { shallow: "shallow (< 70 km)", intermediate: "intermediate (70–300 km)", deep: "deep (> 300 km)", unknown: "unknown" };

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Inspector for one seismic event, with its source record and the layer's live/cached state. */
export function EventInspector({ selected }: { selected: SelectedEvent }) {
  const { event, layerId } = selected;
  const setSelectedEvent = useStratum((s) => s.setSelectedEvent);
  const info = useStratum((s) => s.eventInfo[layerId]);
  const catalog = useStratum((s) => s.catalog);
  const entities = useStratum((s) => s.entities);
  const manifest = catalog?.manifests.find((m) => m.id === layerId);
  const source = catalog?.sources.find((s) => s.id === event.source_id);
  const license = catalog?.licenses.find((l) => l.id === source?.license_id);
  const a = event.attributes ?? {};
  const mag = magnitudeOf(event);
  const depth = depthOf(event);
  const dc = depthClass(depth);
  const url = str(a.url);
  const place = str(a.place);
  const updated = num(a.updated);
  return (
    <aside className="inspector" aria-label="Inspector">
      <header>
        <div>
          <div className="eyebrow">Earthquake</div>
          <h2>{mag !== null ? `M ${mag.toFixed(1)}` : "Magnitude unknown"}{place ? ` — ${place}` : ""}</h2>
          <div className="sub mono">{formatDateTime(eventTime(event))}</div>
        </div>
        <button className="icon-btn" onClick={() => setSelectedEvent(null)} aria-label="Close inspector" title="Close (Esc)">
          <IconClose />
        </button>
      </header>
      <div className="insp-actions">
        {event.location && <button onClick={() => getEngine()?.flyToLocation(event.location![0], event.location![1])}>Frame</button>}
        {url && <a className="btn-link" href={url} target="_blank" rel="noreferrer">USGS event page</a>}
      </div>
      <div className="insp-body">
        <section>
          <h3>Event <span className="h-src">USGS ComCat</span></h3>
          <table className="kv">
            <tbody>
              <tr><th>Event ID</th><td className="mono">{event.id}</td></tr>
              <tr><th>Magnitude</th><td className="mono">{mag !== null ? mag.toFixed(1) : "—"} {str(a.magnitude_type) ?? ""}</td></tr>
              <tr>
                <th>Depth</th>
                <td>
                  <span className="mono">{depth !== null ? `${depth.toFixed(1)} km` : "—"}</span>{" "}
                  <i className="swatch" style={{ background: DEPTH_COLORS[dc] }} /> {DEPTH_LABEL[dc]}
                </td>
              </tr>
              <tr><th>Origin time (UTC)</th><td className="mono">{eventTime(event)}</td></tr>
              {event.location && (
                <tr><th>Epicentre</th><td className="mono">{event.location[1].toFixed(3)}°, {event.location[0].toFixed(3)}°</td></tr>
              )}
              {place && <tr><th>Place</th><td>{place}</td></tr>}
              {(event.entity_ids ?? []).length > 0 && (
                <tr>
                  <th>Within</th>
                  <td>{event.entity_ids!.map((id) => entities.get(id)?.name ?? id).join(", ")}</td>
                </tr>
              )}
              {str(a.review_status) && <tr><th>Review status</th><td>{str(a.review_status)}</td></tr>}
              {str(a.network) && <tr><th>Network</th><td className="mono">{str(a.network)}</td></tr>}
              {num(a.tsunami_flag) !== null && <tr><th>Tsunami flag</th><td>{a.tsunami_flag ? "set (1)" : "not set (0)"}</td></tr>}
              {str(a.pager_alert) && <tr><th>PAGER alert</th><td>{str(a.pager_alert)}</td></tr>}
              {num(a.significance) !== null && <tr><th>Significance</th><td className="mono">{num(a.significance)}</td></tr>}
              {updated !== null && <tr><th>Record updated</th><td className="mono">{formatDateTime(new Date(updated).toISOString())}</td></tr>}
              <tr><th>Data class</th><td><DataClassTag value={event.data_class} /></td></tr>
            </tbody>
          </table>
          <p className="note">
            The tsunami flag marks events in USGS's tsunami-relevant region and magnitude range; it does not indicate that a
            tsunami occurred. Magnitudes and locations can be revised after review.
          </p>
        </section>
        <section>
          <h3>Provenance</h3>
          <table className="kv">
            <tbody>
              <tr>
                <th>Delivery</th>
                <td>
                  {info?.mode === "live" ? <span className="st st-live">Live feed</span> : <span className="st st-cached">Cached snapshot</span>}
                </td>
              </tr>
              {info?.mode === "live" && info.fetchedAt && <tr><th>Fetched</th><td className="mono">{formatDateTime(info.fetchedAt)}</td></tr>}
              {info?.generated && <tr><th>Feed generated</th><td className="mono">{formatDateTime(info.generated)}</td></tr>}
              {info?.mode !== "live" && manifest?.provenance?.retrieved_at && (
                <tr><th>Snapshot retrieved</th><td className="mono">{formatDateTime(manifest.provenance.retrieved_at)}</td></tr>
              )}
              <tr><th>Source</th><td>{source ? <a href={source.homepage} target="_blank" rel="noreferrer">{source.name}</a> : event.source_id}</td></tr>
              <tr>
                <th>Licence</th>
                <td>
                  {license ? <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a> : "—"}
                  {license?.verification?.status === "unverified" && <span className="unverified"> (unverified)</span>}
                </td>
              </tr>
              {manifest && <tr><th>Layer</th><td className="mono">{manifest.id}</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </aside>
  );
}
