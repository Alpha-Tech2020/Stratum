# STRATUM design language

Phase 3.V (ADR-034 to ADR-038). This document is the reference for anyone changing the
interface. The values live in `apps/web/src/styles/tokens.css`; this explains how to use them.

## Principles
1. **The planet is the subject.** Chrome is quiet graphite; the globe carries the colour.
2. **Every mark means something.** Colour, shape, size and motion are used only to carry
   information. Nothing pulses, glows or animates for effect.
3. **Say what the data is.** Data class, source, evidence status, precision and age are
   always one tap away, and caveats sit next to the values they qualify.
4. **Never imply what isn't there.** No live claim for snapshots, no point for a
   country-level record, no size or brightness that suggests severity.
5. **Touch is first-class.** Every action has a 44 pt target on coarse pointers, and
   nothing depends on hover.

## Colour
| Role | Token | Use |
|---|---|---|
| Space, base | `--space`, `--bg` | Behind the globe; application background |
| Surfaces | `--surface-1` … `--surface-4` | Docked panels → inputs → hover → selected |
| Floating | `--surface-float(-solid)` | Search, legends, timeline, sheets over the globe |
| Borders | `--border-1` … `--border-3` | Hairlines → control outlines → hover and focus |
| Text | `--text-1` … `--text-4`, `--text-body` | Titles/values → body → captions → disabled |
| Accent | `--accent` (ice blue) | Selection, focus, primary actions |
| Secondary accent | `--teal` | Time cursors (annual timeline, chart cursor) |
| Meaning only | `--ok`, `--warn`, `--err` | Success/live, estimate/partial/stale/caveat, failure |
| Data classes | `--c-observed` … `--c-simulated` | Data-class tags |

Amber, red and green never decorate. Event category colours (`intel/filter.ts`) are not
ordered by severity, and conflict hues are no brighter than others.

## Type
System UI fonts (SF Pro on Apple devices); monospace for identifiers, coordinates,
dates and numbers, always with tabular figures. Sizes: 10 (eyebrows, ticks), 11
(metadata), 12 (dense body), 13 (touch body), 15 (values), 19 (inspector titles).
Inputs are 16 px on touch screens so iPadOS does not zoom on focus.

## Space, shape and depth
A 4 px grid (`--sp-*`). Data surfaces (tables, charts, layer rows, ramps) are square.
Controls use `--r-1` (3 px), menus and floating controls `--r-2` (6 px), sheets `--r-3`
(10 px). Shadows are for floating surfaces only; backdrop blur only for small floating
surfaces (search, legends), never for large panels.

## Motion
| Token | ms | Use |
|---|---|---|
| `--dur-instant` | 90 | Press feedback |
| `--dur-1` | 140 | Hover, toggles, chevrons |
| `--dur-2` | 220 | Tabs, menus, workspace cross-fade |
| `--dur-3` | 340 | Panels and sheets entering |
| `--dur-4` | 440 | Splash exit |

Only `transform` and `opacity` animate (sheet height snapping is the one exception).
Exiting elements ignore input. Durations become 0 under the system's reduced-motion
setting or **Display → Motion → Reduced**, and camera flights become instant. Camera
flights take 0.6–2.8 s depending on distance and altitude change.

## Layers (z-index)
globe 0 · overlays (legends, timeline) 10 · docked panels and rail 20 · compact sheets 30
· search 40 (always above sheets) · tooltips 50 · banners 60 · splash 70.

## Layout
- **Wide** (landscape tablets, desktops): rail (52 px; 60 on touch) · workspace panel
  (316 px) · globe · inspector (360 px) · status bar. Panels dock, so the globe frames
  around them.
- **Compact** (portrait tablets, windows under 760 px): workspaces and the inspector are
  bottom sheets (half and full detents, a grabber to drag or tap). Search stays above
  them; imagery credits have their own row; legends stay under the search strip (sheets cover them at full height).
- Safe areas are respected in Home Screen mode.

## Components
- **Rail**: workspaces (Layers, Analysis, Intelligence, Investigate, Catalogue), then
  reference (Sources, Display) and Planetary view. Mouse tooltips; touch users see the
  panel title.
- **Search**: grouped results (countries and territories, chokepoints and routes, ports),
  arrow keys and Enter, `/` to focus, clear button, loading and empty states.
- **Inspector**: eyebrow (kind or category), title, identifier line, actions, tabs where
  needed, body sections with a source on the right of each heading, then provenance
  and limitations. Caveats use the `.caveat` block (amber rule).
- **Event markers**: see ADR-036 and the on-globe key. Shape = evidence, fill =
  precision, colour = category, size = state or record count only.
- **Status bar**: pointer position, altitude, layer status (with a spinner while
  loading), backend mode, timeline toggle, credits.
- **Display panel**: visual mode cards, sun time, night-lights status, graphics quality,
  motion, keyboard shortcuts.

## Visual modes
| Mode | For | Character |
|---|---|---|
| Cinematic | Orientation, presentation | Imagery graded for depth, sun lighting, atmosphere, stars; night lights on the night side if turned on |
| Analytical | Reading overlays | Desaturated, evenly lit, stronger borders and labels, no atmosphere |
| Night | Low-light use, settlement patterns | Dark globe, night lights everywhere, subdued borders |

Modes never change data, layers, selection or time. The sun position is computed for
the time the page was opened (shown in Display); the imagery is a composite, not live.

## Accessibility
Text colours meet WCAG AA on their surfaces (`--text-4` is decorative only). Focus is a
2 px accent ring. Every icon-only button has an accessible name. Encodings never rely on
colour alone. Reduced motion is honoured.
