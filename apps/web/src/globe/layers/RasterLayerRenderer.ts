import {
  buildModuleUrl,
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
import type { LayerRenderer, StatusSink } from "./types";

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
    this.layer = new ImageryLayer(provider, {});
    // Restrained presentation: slight desaturation so analytical overlays read clearly.
    this.layer.brightness = 0.82;
    this.layer.saturation = 0.8;
    this.layer.contrast = 1.06;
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
    viewer.scene.requestRender();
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
