import { scaleForSeries, legendTicks, NO_DATA, rampFor } from "../analysis/scale";
import { seriesStore } from "../data/runtime";
import { fileSlug, download } from "../files";
import { formatValue } from "../format";
import { getEngine } from "../globe/GlobeEngine";
import { INDICATOR_LAYER, useStratum } from "../state/store";
import { classLabels } from "./classLabels";

const INK = "#f5f5f7";
const INK_2 = "#a1a8b3";
const GROUND = "#05080d";
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/**
 * Compose the current choropleth as a PNG: title, note, the globe as it is on screen, the
 * legend, the observation year, and the source, licence and attribution of every visible
 * layer. The header and footer are added outside the picture, so nothing covers the map.
 */
export async function exportMap({ title, note }: { title: string; note?: string }): Promise<void> {
  const st = useStratum.getState();
  const engine = getEngine();
  const series = st.indicator ? seriesStore.get(st.indicator) : undefined;
  const year = st.time.year;
  if (!engine || !series || year === null || !st.layers[INDICATOR_LAYER]?.visible) throw new Error("Show an indicator on the globe first.");
  const v = series.variable;
  const map = engine.capture();
  const u = Math.max(0.7, Math.min(map.width / 1200, 2.4)); // type scale follows the picture
  const W = map.width;
  const M = 28 * u;
  const probe = document.createElement("canvas").getContext("2d")!;
  const font = (size: number, weight = 400) => `${weight} ${Math.round(size * u)}px ${FONT}`;

  const catalog = st.catalog!;
  const manifests = catalog.manifests.filter((m) => ["ready", "degraded"].includes(st.layers[m.id]?.visible ? st.layers[m.id]!.status : "")); // credit what is drawn, not what failed
  const release = catalog.manifests.find((m) => m.id === INDICATOR_LAYER)?.provenance?.source_version;
  const source = catalog.sources.find((s) => s.id === v.source_id);
  const licence = catalog.licenses.find((l) => l.id === v.license_id);
  probe.font = font(13);
  const credits = [
    `${v.label} (${v.source_code}). Unit: ${v.unit}. Data class: ${v.data_class}. Observation year ${year}.`,
    `Source: ${source?.name ?? v.source_id}${release ? `, ${release}` : ""}. Licence: ${licence?.name ?? v.license_id}.`,
    `${series.coverage(year)} of ${series.entityIds.length} covered countries have an observation for ${year}; the others are shown as no observation. ${st.studyArea ? `Study area: ${st.studyArea.length} countries. ` : ""}Present-day boundaries (Natural Earth) are used for every year.`,
    `Layers: ${manifests.map((m) => m.attribution).join("; ")}.`,
  ].flatMap((s) => wrap(probe, s, W - 2 * M));
  probe.font = font(15);
  const notes = note?.trim() ? wrap(probe, note.trim(), W - 2 * M) : [];

  const headH = (54 + notes.length * 20 + 22) * u;
  const footH = (74 + credits.length * 18 + 12) * u;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = Math.round(headH + map.height + footH);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(map, 0, headH);

  ctx.textBaseline = "top";
  ctx.fillStyle = INK;
  ctx.font = font(24, 600);
  ctx.fillText(title || v.short_label, M, 14 * u, W - 2 * M);
  ctx.fillStyle = INK_2;
  ctx.font = font(15);
  ctx.fillText(`${v.short_label}, ${year} · ${v.unit}`, M, 46 * u, W - 2 * M);
  notes.forEach((l, i) => ctx.fillText(l, M, (68 + i * 20) * u));

  // legend: the same scale object as the globe
  const scale = scaleForSeries(series, st.scale, st.classification);
  const top = headH + map.height + 14 * u;
  const boxW = Math.min(W - 2 * M, 760 * u);
  const barW = boxW - 170 * u;
  ctx.font = font(12);
  if (scale.classes) {
    const labels = classLabels(scale.classes.breaks, v);
    const w = barW / labels.length;
    labels.forEach((l, i) => {
      ctx.fillStyle = scale.classes!.colors[i]!;
      ctx.fillRect(M + i * w, top, w - 2 * u, 14 * u);
      ctx.fillStyle = INK_2;
      ctx.fillText(l, M + i * w, top + 20 * u, w - 6 * u);
    });
  } else {
    const g = ctx.createLinearGradient(M, 0, M + barW, 0);
    rampFor(scale).forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(M, top, barW, 14 * u);
    ctx.fillStyle = INK_2;
    legendTicks(scale, 5).forEach((t, i, a) => {
      ctx.textAlign = i === 0 ? "left" : i === a.length - 1 ? "right" : "center";
      const mark = i === 0 && scale.clampedLow ? "≤" : i === a.length - 1 && scale.clampedHigh ? "≥" : "";
      ctx.fillText(mark + formatValue(t.value, v.format, { compact: true }), M + t.t * barW, top + 20 * u);
    });
    ctx.textAlign = "left";
  }
  ctx.fillStyle = NO_DATA;
  ctx.fillRect(M + barW + 20 * u, top, 20 * u, 14 * u);
  ctx.fillStyle = INK_2;
  ctx.fillText("No observation", M + barW + 46 * u, top + 1 * u);
  ctx.fillText(`${scale.kind === "log" ? "Logarithmic" : "Linear"} scale, ${CLASS_TEXT[st.classification.method]}; limits fixed across ${series.years[0]}–${series.years.at(-1)}`, M, top + 40 * u, W - 2 * M);
  ctx.font = font(13);
  credits.forEach((l, i) => ctx.fillText(l, M, top + (66 + i * 18) * u));

  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
  if (!blob) throw new Error("The browser could not encode the image.");
  download(`stratum-${fileSlug(title || v.short_label)}-${year}.png`, blob);
}

export const CLASS_TEXT = { continuous: "unclassed", quantile: "quantile classes", equal: "equal intervals", custom: "custom limits" } as const;
