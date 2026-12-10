import { GLOBE_COLORS } from "../../design/tokens";
import { clusterSize, markerSize, SHAPE_PATH, type MarkerSpec } from "../../intel/markers";

/**
 * Canvas images for Cesium billboards, drawn at 2× and cached by appearance. Counts are
 * drawn inside the image itself, so a cluster and its number are one billboard and can
 * never drift apart or overlap a neighbour's label (defect D4).
 */
const SCALE = 2;
const MAX_IMAGES = 800;
const cache = new Map<string, HTMLCanvasElement>();
const DARK = "#05070b";
const LIGHT = "#e9eef3";
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function canvas(px: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = Math.ceil(px * SCALE);
  const ctx = c.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  return [c, ctx];
}

function cached(key: string, draw: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    // Cluster counts and compositions vary with the window, so the cache is bounded:
    // past the limit the oldest images are dropped (Map keeps insertion order).
    if (cache.size >= MAX_IMAGES) for (const k of [...cache.keys()].slice(0, MAX_IMAGES / 4)) cache.delete(k);
    c = draw();
    cache.set(key, c);
  }
  return c;
}

/** An event marker; `size` is the CSS px the billboard is drawn at. */
export function markerImage(spec: MarkerSpec): { image: HTMLCanvasElement; size: number } {
  const size = markerSize(spec);
  const pad = 4; // room for the selection halo
  const box = size + pad * 2;
  const image = cached(`m|${spec.shape}|${spec.color}|${spec.hollow}|${spec.state}`, () => {
    const [c, ctx] = canvas(box);
    ctx.translate(pad, pad);
    ctx.scale(size / 24, size / 24);
    const path = new Path2D(SHAPE_PATH[spec.shape]);
    if (spec.state === "selected") {
      ctx.save();
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = GLOBE_COLORS.accent; // champagne: the selection colour (ADR-039)
      ctx.stroke(path);
      ctx.restore();
    }
    if (spec.hollow) {
      ctx.fillStyle = withAlpha(spec.color, 0.14);
      ctx.fill(path);
      // dark keyline under the coloured outline: hollow (imprecise) markers stay legible
      // over bright desert, snow and Landsat imagery (3.V.2)
      ctx.lineWidth = 4.4;
      ctx.strokeStyle = withAlpha(DARK, 0.7);
      ctx.stroke(path);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = spec.color;
      ctx.stroke(path);
    } else {
      ctx.fillStyle = spec.color;
      ctx.fill(path);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = DARK;
      ctx.stroke(path);
    }
    return c;
  });
  return { image, size: box };
}

/**
 * A cluster: neutral disc, an outer ring split by category share (composition, not
 * severity), and the record count.
 */
export function clusterImage(count: number, parts: { color: string; fraction: number }[], highlighted: boolean): { image: HTMLCanvasElement; size: number } {
  const size = clusterSize(count);
  const key = `c|${count}|${highlighted}|${parts.map((p) => `${p.color}:${p.fraction.toFixed(3)}`).join(",")}`;
  const image = cached(key, () => {
    const [c, ctx] = canvas(size);
    const r = size / 2;
    ctx.beginPath();
    ctx.arc(r, r, r - 3.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(8,12,18,0.86)";
    ctx.fill();
    let a = -Math.PI / 2;
    for (const p of parts) {
      const b = a + p.fraction * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(r, r, r - 2, a, b);
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.color;
      ctx.stroke();
      a = b;
    }
    if (highlighted) {
      ctx.beginPath();
      ctx.arc(r, r, r - 0.75, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = LIGHT;
      ctx.stroke();
    }
    ctx.fillStyle = LIGHT;
    ctx.font = `600 ${count >= 1000 ? 10 : 11}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(count >= 10_000 ? `${Math.round(count / 1000)}k` : String(count), r, r + 0.5);
    return c;
  });
  return { image, size };
}

/** Country-level records: a dashed box with the count (location known only to the country). */
export function countryBoxImage(count: number): { image: HTMLCanvasElement; width: number; height: number } {
  const text = String(count);
  const width = 14 + text.length * 7;
  const height = 18;
  const image = cached(`n|${text}`, () => {
    const c = document.createElement("canvas");
    c.width = width * SCALE;
    c.height = height * SCALE;
    const ctx = c.getContext("2d")!;
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "rgba(8,12,18,0.88)";
    ctx.fillRect(0.5, 0.5, width - 1, height - 1);
    ctx.setLineDash([3, 2]);
    ctx.strokeStyle = "rgba(205,214,222,0.85)";
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
    ctx.fillStyle = LIGHT;
    ctx.font = `600 11px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, width / 2, height / 2 + 0.5);
    return c;
  });
  return { image, width, height };
}

function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
