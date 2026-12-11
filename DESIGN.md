# STRATUM design language

Spatial design language (ADR-039, building on Phase 3.V: ADR-034 to ADR-038). This is
the reference for anyone changing the interface. Values live in
`apps/web/src/styles/tokens.css` (mirrored for TypeScript in `src/design/tokens.ts`);
this document explains how to use them.

## Principles
1. **The planet is the subject.** The globe fills the viewport and is never boxed.
   Interface surfaces float over it as smoked glass and step back when not needed.
2. **Spatial, not dashboard.** Few, well-placed surfaces: top navigation, a tool rail,
   one contextual panel, the inspector, map controls and one timeline. No grids of cards.
3. **Gold means "you".** The champagne accent marks only selection, focus and the
   primary action. It is never a data, severity or classification colour.
4. **Every mark means something.** Colour, shape, size and motion carry information or
   respond to input. Nothing shimmers, pulses or animates for effect.
5. **Say what the data is.** Data class, source, evidence status, precision and date sit
   next to every value. No figure appears without its year and class.
6. **Never imply what isn't there.** "Latest" names the newest bundled date (never
   "Now"); controls exist only for what the data supports.
7. **Touch is first-class.** 44 pt targets on coarse pointers; nothing depends on hover.

## Composition
```
 ┌ STRATUM | Planetary Intelligence ── [Explore|Intelligence|Analysis|Investigate] ── [Search /] (⚙) ┐
 │ ┌──┐ ┌──────────────┐                                                   ┌──────────────────┐      │
 │ │▤ │ │ Layers   ×   │               globe (full bleed)                  │ flag Ukraine   × │      │
 │ │⛁ │ │ …            │                                                   │ figures, facts…  │      │
 │ │▯ │ └──────────────┘                                                   └──────────────────┘      │
 │ └──┘  legends                                                    (⌖) (+ −) (◎) (⤢)               │
 │       ( ▶ ) [Day|Week|Month|Year]  ──────●───── Oct 2026 ─────  [↺ Latest 2026-10-31]             │
 └ cursor · altitude · layers · backend ··························· imagery credits ┘
```
- **Top navigation** (`ui/TopBar.tsx`): wordmark and mark; the workspace switcher with a
  sliding champagne capsule; search with its shortcut hint; Display settings.
- **Tool rail** (`ui/NavRail.tsx`): contextual tools only (Layers, Catalogue, Sources
  and licences); workspaces are never repeated here.
- **Contextual panel** (`.left`): opens beside the rail; its top aligns with the rail
  and the inspector.
- **Inspector** (`.insp-host`): right edge, same top.
- **Map controls** (`ui/MapControls.tsx`): lower right, above the timeline.
- **Timeline** (`ui/Timeline.tsx`): one glass surface along the bottom.
- **Footer** (`ui/StatusBar.tsx`): coordinates, altitude and attribution, always visible; loading, partial and failed layers always shown; the layer count and backend mode behind an info toggle.

Positions derive from layout tokens: `--edge` (16, 24 on wide screens), `--gap` (12),
`--top-h`, `--rail-w`, `--left-w`, `--right-w`, `--timeline-h`, `--footer-h`, `--ctl`.
Spacing follows 4 · 8 · 12 · 16 · 24 · 32 (`--sp-*`). Surfaces covering the globe are
measured (`useGlobeInsets`) so flights frame selections in the visible area.

## Material
| Token | Value | Use |
|---|---|---|
| `--surface-glass` | rgba(22,24,28,.72), neutral graphite | Panels, rail, timeline, top controls |
| `--surface-glass-elevated` | rgba(30,32,37,.86) | Menus, search results |
| `--surface-glass-solid` | rgba(18,20,24,.97) | Tooltips, opaque fallback |
| `--glass-blur` / `--glass-saturation` | 22 px / 55% | Backdrop filter (desaturated so terrain never tints a panel) |
| `--border-glass`, `--glass-highlight` | hairline + inner top light | Edge definition |

Rules: never fully transparent; never a backdrop filter inside another (nested glass
drops its blur); no shimmer. Opaque fallback when the browser lacks `backdrop-filter`,
under `prefers-reduced-transparency`, and in **Performance** graphics quality (blur is
the most expensive part of the chrome on tablets).

## Colour
| Role | Token | Value |
|---|---|---|
| Space | `--space`, `--bg` | #05080D |
| Graphite | `--graphite`, `--graphite-2` | #10151D, #1B222C |
| Text | `--text-1`, `--text-body`, `--text-2`, `--text-3` | #F5F5F7, #E2E5EA, #A1A8B3, #8A929E |
| Accent (champagne) | `--accent`, `--accent-strong` | #D9B875, #F0D396 |
| Meaning only | `--ok`, `--warn`, `--err` | live/success, estimate/partial/caveat, failure |
| Data classes | `--c-observed` … `--c-simulated` | data-class tags |

Gold is reserved: selected workspace, active tool, layer switch on, selected country
border, timeline play button and handle, focus ring. Event category colours
(`intel/filter.ts`) and the GED violence colours avoid gold and ochre so they can't be
read as "selected". Estimates use orange (`--warn`), not gold.

## Type
`-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif`; monospace with
tabular figures for identifiers and dates. Wordmark 21 (tracked .24em) · entity title
26 · panel title 19 · key figures 20–28 (fitted to the inspector width; currency and
unit set smaller) · body 13–15 · metadata 12–13. Sentence case everywhere except small
section eyebrows.

## Shape
Controls `--r-control` (14), panels `--r-panel` (24), capsules `--r-pill`. Data surfaces
(tables, charts, ramps) stay square.

## Motion
| Token | ms | Use |
|---|---|---|
| `--dur-instant` | 120 | Press feedback (buttons 100–150) |
| `--dur-1` | 200 | Hover, switches (180–220) |
| `--dur-2` | 260 | Segmented capsules, tabs, cross-fades (220–300) |
| `--dur-3` | 340 | Panels entering, immersive fade (280–400) |
| `--dur-4` | 420 | Sheets (300–450) |

Easing: `--ease-standard` (0.2,0.8,0.2,1), `--ease-enter` (0.16,1,0.3,1), `--ease-exit`
(0.4,0,1,1). Only transform and opacity animate (sheet height is the exception).
Exiting surfaces ignore input. Everything is instant under reduced motion (system or
Display → Motion), including camera flights; auto-rotation is then unavailable.

## Globe (Phase 3.V.2, ADR-040)
- **Imagery** is a progressive stack of real sources: Blue Marble Next Generation at
  planetary scale, Landsat WELD (2000) taking over on land at regional zoom, the bundled
  Natural Earth II beneath both so the globe is never blank. No imagery is generated,
  upscaled or sharpened; past a source's native resolution the image is simply soft.
- **Ocean**: observed coastal colour from Blue Marble NG; where it has only a flat
  deep-ocean fill, NASA's shaded bathymetry shows instead, darkened and slightly
  desaturated so depth reads as quiet structure, never bright blue.
- **Lighting** (Cinematic): a key light from behind the viewer, up and to the left, so
  the side you look at is in daylight and a soft terminator falls past the right limb.
  Display says it is presentation lighting, "not where the Sun is". **Solar time**
  restores the real Sun position at a stated instant. Analytical is evenly lit. No sun
  disc is drawn.
- **Space** is near-black (#020306) with a sparse field of real stars (the brightest
  Tycho-2 stars only). No nebulae, no glow.
- **Atmosphere**: a thin, near-neutral rim; ground haze follows the same grading. Night
  keeps a very faint blue rim.
- **Night lights** are pale and near-neutral, never gold, and load only when shown.
- **Country names** are optional (Display → Country names), off by default; when on,
  large countries are named from far away and smaller ones only as you descend.
- **Borders** are thin neutral lines whose opacity falls with camera distance; stronger
  in Analytical.
- **Selection**: champagne border, a subtle tint and a narrow soft halo (a wider
  translucent line under the border).
- **Modes**: *Cinematic* (natural colour, key light, stars), *Analytical* (grey, evenly
  lit, stronger borders, no stars: data colour carries the meaning), *Night* (darkened
  surface with full night lights). Switching never touches layers, selection, filters
  or time.
- **Camera**: the planetary view fills most of the screen height. Flights frame the
  visible area between surfaces; drag, pinch, wheel or a new selection interrupts them.
  The compass shows heading and resets north; zoom buttons fly along the view; recentre
  returns to the planetary view.

## Data colour
- Sequential indicators: one blue-green family with rising lightness (dark slate-teal to
  pale green). Diverging: blue below the centre, neutral grey at it, red-orange above,
  matched steps. Neither uses gold (selection) nor the ocean's navy.
- No data: neutral grey #939495 at alpha 0.42 (data is drawn at 0.85), so the imagery
  shows through, with its own legend swatch ("No observation for <year>"). Translucency
  is the cue that survives red-green colour-vision deficiency; `palette.test.ts`
  measures the ramps and the grey in CIELAB under simulated CVD.
- Text over imagery (wordmark, subtitle) uses `--text-on-imagery` with
  `--shadow-on-imagery`, a tight dark outline rather than a glow; the footer sits on
  `--footer-scrim`.
- Indicator charts use the ramp's upper-middle step for their line.

## Immersive mode
`F` or the expand button hides the top bar, rail, panels, legends and timeline. Map
controls (including exit), attribution, selection and layers remain; Escape exits.
Optional slow rotation is offered only in immersive mode, stops on any input, and is
never on by default or in normal workflows.

## Timeline
One glass surface: champagne play button, a resolution control (Day/Week/Month/Year for
event datasets; a static "Year" label for annual indicators, which have one resolution),
an axis with ticks and labels thinned to fit, a handle with a date capsule, previous and
next steps, playback speed, and **Latest** with the newest bundled date ("not a live
feed"). A range input underneath gives keyboard (arrows, Home/End) and touch scrubbing.
Values snap to observations; nothing is interpolated. When both an indicator and an event
dataset are shown, a small switch chooses which the timeline drives. With no dated layer
on screen there is no timeline at all (no placeholder), and the map controls and legends
drop to the bottom edge; it fades in when an indicator or event dataset is shown.

## Compact layout (portrait iPad, narrow windows)
Two-row top bar (brand and search; then workspaces). Panels and the inspector become
bottom sheets with peek, half and full detents: drag the handle to resize interactively,
release to snap (a long drag skips a detent), drag down from peek to dismiss, tap to
toggle half/full. Content scrolls inside the sheet. The top bar always stays above
sheets; credits have their own row; timeline and map controls give way while a sheet is
open. Safe areas are respected in Home Screen mode.

## Layers panel
Sections (Conflict and events, Infrastructure, Boundaries and indicators, Imagery) with
an outline icon, friendly name and subtitle per layer, and a native switch (gold when
on). Opacity, status, data class, source and licence live behind the row's disclosure;
loading, partial and failed states are shown on the row itself. Evidence distinctions
(documented / preliminary / reported) are kept in names and subtitles.

## Inspector (country)
Flag (regional-indicator emoji, rendered by the system's emoji font), name, "Country ·
subregion", formal name, actions (Frame, Full extent, Compare), compact tabs for the
sections STRATUM has data for. Overview leads with Population, GDP and GDP per capita
(each with year, "latest" marker and data class), a silhouette drawn from the bundled
boundary geometry with a champagne outline, facts (region, continent, sovereign, ISO,
income group), and recent events when an event dataset is shown. Nothing is filled in:
missing values show "—".

## Accessibility
Focus is a 2 px champagne ring. Every icon-only control has an accessible name;
tooltips repeat it for mouse users. Encodings never rely on colour alone. Text on glass
keeps contrast because glass is at least 70% opaque graphite; the opaque fallback is
used when transparency is reduced.
