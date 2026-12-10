import {
  buildModuleUrl,
  Color,
  Credit,
  GeographicTilingScheme,
  ImageryLayer,
  type ImageryProvider,
  TileMapServiceImageryProvider,
  UrlTemplateImageryProvider,
  type Viewer,
  WebMercatorTilingScheme,
} from "cesium";
import type { LayerManifest } from "../../data/types";
import type { ImageryGrade } from "../presentation";
import type { LayerRenderer, StatusSink } from "./types";

/** Night-lights placement: only where the scene's sun lighting says it is night, or everywhere. */
export type NightPlacement = "night-side" | "full";

/**
 * ImageryLayer options from a manifest's imagery hints (ADR-040). A regional layer with
 * `min_display_level` is not drawn (and not requested) on coarser globe tiles, so the
 * planetary imagery underneath shows until the camera is close; its no-data colour (open
 * ocean in a land-only mosaic) is drawn transparent.
 */
export function rasterLayerOptions(m: LayerManifest): ImageryLayer.ConstructorOptions {
  const h = m.encoding.imagery;
  const o: ImageryLayer.ConstructorOptions = {};
  if (h?.min_display_level !== undefined) o.minimumTerrainLevel = h.min_display_level;
  if (h?.no_data_color) {
    o.colorToAlpha = Color.fromCssColorString(h.no_data_color);
    o.colorToAlphaThreshold = h.no_data_tolerance ?? 0.004;
  }
  return o;
}

/** Failed tiles tolerated before a layer with no successful tiles is reported as failed. */
const FAIL_THRESHOLD = 6;

export class RasterLayerRenderer implements LayerRenderer {
  /** Imagery is cheap to recreate; destroying it while hidden frees its tile textures. */
  readonly releaseWhenHidden = true;
  private viewer?: Viewer;
  private layer?: ImageryLayer;
  private ok = 0;
  private failed = 0;
  private onStatus: StatusSink = () => {};
  private grade: ImageryGrade = { brightness: 1, contrast: 1, saturation: 1, gamma: 1 };
  private night: NightPlacement | null = null;

  constructor(readonly manifest: LayerManifest) {}

  private resolveUrl(url: string): string {
    return url.startsWith("cesium:") ? buildModuleUrl(url.slice("cesium:".length)) : url;
  }

  private async createProvider(): Promise<ImageryProvider> {
    const { encoding } = this.manifest;
    if (!encoding.url) throw new Error("raster layer without url");
    const url = this.resolveUrl(encoding.url);
    const tiling = encoding.tiling;
    if (encoding.format === "tms") {
      return TileMapServiceImageryProvider.fromUrl(url, {
        fileExtension: tiling?.file_extension,
        maximumLevel: tiling?.max_level,
        credit: new Credit(this.manifest.attribution, true),
      });
    }
    if (encoding.format === "xyz") {
      return new UrlTemplateImageryProvider({
        url,
        tilingScheme: tiling?.scheme === "geographic" ? new GeographicTilingScheme() : new WebMercatorTilingScheme(),
        minimumLevel: tiling?.min_level ?? 0,
        maximumLevel: tiling?.max_level,
        tileWidth: tiling?.tile_size ?? 256,
        tileHeight: tiling?.tile_size ?? 256,
        credit: new Credit(this.manifest.attribution, true),
      });
    }
    throw new Error(`unsupported raster format ${encoding.format}`);
  }

  private report() {
    if (this.ok === 0 && this.failed >= FAIL_THRESHOLD) {
      this.onStatus("error", `${this.failed} tile requests failed; source unreachable`);
      // Nothing from this source is drawn, so its credit must not be listed either.
      if (this.layer) {
        this.layer.show = false;
        this.viewer?.scene.requestRender();
      }
    } else if (this.failed > 0) {
      this.onStatus("degraded", `${this.failed} of ${this.ok + this.failed} tile requests failed`);
    } else if (this.ok > 0) {
      this.onStatus("ready");
    }
  }

  async attach(viewer: Viewer, onStatus: StatusSink, signal?: AbortSignal): Promise<void> {
    this.viewer = viewer;
    this.onStatus = onStatus;
    onStatus("loading");
    const provider = await this.createProvider();
    signal?.throwIfAborted();
    // Instrument tile requests so the UI can report real availability.
    const original = provider.requestImage.bind(provider);
    provider.requestImage = ((...args: Parameters<ImageryProvider["requestImage"]>) => {
      const p = original(...args);
      p?.then(
        () => {
          this.ok += 1;
          if (this.ok === 1 || this.failed > 0) this.report();
        },
        () => {
          this.failed += 1;
          this.report();
        },
      );
      return p;
    }) as ImageryProvider["requestImage"];
    provider.errorEvent.addEventListener((err: { retry?: boolean }) => {
      err.retry = false;
    });
    this.layer = new ImageryLayer(provider, rasterLayerOptions(this.manifest));
    this.applyGrade();
    // keep z-order by z_index among imagery layers
    const layers = viewer.imageryLayers;
    let index = layers.length;
    for (let i = 0; i < layers.length; i++) {
      const other = (layers.get(i) as ImageryLayer & { stratumZ?: number }).stratumZ ?? 0;
      if (other > this.manifest.display.z_index) {
        index = i;
        break;
      }
    }
    (this.layer as ImageryLayer & { stratumZ?: number }).stratumZ = this.manifest.display.z_index;
    layers.add(this.layer, index);
    // A regional layer requests nothing at planetary zoom: it is attached and waiting, not
    // loading. Tile failures later still report degraded or error.
    if (this.manifest.encoding.imagery?.min_display_level !== undefined && this.ok + this.failed === 0) onStatus("ready");
    viewer.scene.requestRender();
  }

  /**
   * Presentation only (visual mode): colour grading, and for night-lights imagery whether it
   * shows on the night side only (needs scene lighting) or over the whole globe.
   */
  setGrade(grade: ImageryGrade, night: NightPlacement | null = null) {
    this.grade = grade;
    this.night = night;
    this.applyGrade();
    this.viewer?.scene.requestRender();
  }

  private applyGrade() {
    if (!this.layer) return;
    Object.assign(this.layer, this.grade);
    this.layer.dayAlpha = this.night === "night-side" ? 0 : 1;
    this.layer.nightAlpha = 1;
  }

  setVisible(visible: boolean) {
    if (this.layer) this.layer.show = visible;
    this.viewer?.scene.requestRender();
  }

  setOpacity(opacity: number) {
    if (this.layer) this.layer.alpha = opacity;
    this.viewer?.scene.requestRender();
  }

  destroy() {
    if (this.viewer && this.layer && !this.viewer.isDestroyed()) {
      this.viewer.imageryLayers.remove(this.layer, true);
      this.viewer.scene.requestRender();
    }
    this.layer = undefined;
    this.onStatus = () => {};
  }
}
