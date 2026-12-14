# Deploying STRATUM (static frontend on Vercel)

STRATUM's Phase 1 frontend is a static site. The catalogue, the country data, the
CesiumJS runtime and the base imagery tiles are all bundled into the build, so no
Python backend, database, API key or paid service is needed.

| What | Where it comes from |
|---|---|
| App code | `apps/web/dist/assets/*` (hashed, cached for 1 year) |
| Cesium workers, widgets, textures, Natural Earth II tiles | `apps/web/dist/cesium/*` (copied from the `cesium` package) |
| Catalogue, registers, processed country data | `apps/web/dist/data/*` (copied from `data/`; revalidated on every load) |
| Home-screen app manifest and icons | `apps/web/dist/manifest.webmanifest`, `apps/web/dist/icons/*` |
| NASA Blue Marble imagery | Fetched by the browser from NASA GIBS at runtime (optional; the app works without it) |

Build configuration is in `vercel.json` at the repository root. It sets the framework
to Vite, the build command to `pnpm --filter @stratum/web build`, the output directory
to `apps/web/dist`, and the cache headers. The build ends with
`scripts/check-production-build.mjs`, which fails the deployment if browser-test hooks
(`window.__stratum`) reach the bundle or the static data is missing. Do not set a
`--mode e2e` build on Vercel: that build exists only for browser tests. `.vercelignore` keeps the Python services,
pipelines and raw data out of the upload. Vercel picks pnpm 10 automatically from the
lockfile.

**Backend:** production builds run in *static mode* (the status bar says so) and make
no API requests. To attach a backend later, set `VITE_STRATUM_API_URL` (e.g.
`https://api.example.org`) as a Vercel environment variable and redeploy.

**Plan:** Vercel's free Hobby plan is for personal, non-commercial use, which matches
STRATUM's current status (personal research and portfolio project). A commercial
STRATUM would need a paid plan or a different host. The build is plain static files,
so any static host works.

**Repository visibility:** the repository is public (checked 2026-12-14). The owner has
said they intend to make it private. The account is a personal GitHub account, which Vercel
Hobby can deploy from privately. GitHub Actions minutes are limited for private
repositories on free plans, and minutes are counted per job: the
browser suite alone used 40 to 51 minutes in runs #32 and #33, and is now split over four
jobs. Check GitHub's current quota, and whether branch protection is still available on the plan, before switching.

### Merging to `main` (recommended policy, not enabled)
`main` deploys to production and has no branch protection or ruleset (checked 2026-12-14).
Recommended ruleset for `main`, to be enabled only by the founder (Settings → Rules →
Rulesets):

| Rule | Setting | Why |
|---|---|---|
| Require a pull request | on | no direct pushes |
| Required status check | `ci-ok`, branch up to date before merging | one check that covers every job; run #33 failed only after the merge |
| Block force pushes and deletion | on | history stays intact |
| Bypass list | empty | the rules apply to the owner and to automation too |
| Required approvals | 1, **only once pull requests come from a separate identity** | GitHub does not let an author approve their own pull request |

**Enabling it without being locked out.** Do this after PR #5 is merged and CI on `main` is
green. The same rules are in `.github/rulesets/main.json`; nothing reads that file automatically.
1. Settings → Rules → Rulesets → New ruleset → **Import a ruleset**, and choose that file. Or
   choose *New branch ruleset* and enter the settings below.
2. Target: *Include default branch*. Enforcement: *Active*. Bypass list: empty.
3. Tick *Restrict deletions*, *Block force pushes*, *Require a pull request before merging* with
   **Required approvals 0**, and *Require status checks to pass* with *Require branches to be up
   to date*. Add the check `ci-ok` with source **GitHub Actions**. Add no other check: the names
   of the browser jobs change if the number of shards does.
4. Leave everything else off. *Restrict updates*, *Require signed commits*, *Require
   deployments* or one or more approvals could block every merge.
5. Test it with a trivial pull request: merging is blocked until `ci-ok` is green, then allowed.

The rules govern the branch, not the settings page, so the owner can always return to
Rulesets and set Enforcement to *Disabled*. That is also the way out if GitHub Actions is down.

Pull requests are currently opened from the owner's own account, which is also the only
collaborator. Requiring an approval today would block every merge. Two ways forward:
1. *Now:* require the pull request and `ci-ok`, with approvals at 0. The founder's approval
   is then the act of merging, and is a convention rather than something GitHub enforces.
2. *Enforced:* open automated pull requests from a separate account or GitHub App without
   merge or administration rights, and require one approval from the founder.

---

## Step-by-step using only an iPad (Safari)

*Initial setup, already completed for the current deployment; kept for re-creating it.*

You need a free GitHub account, a free Vercel account and `stratum-phase1.zip`.

### Part 1: Save the archive to the iPad
1. In the Claude app, tap the **stratum-phase1.zip** file card.
2. Choose **Save to Files** (or download it in Safari), and save it to **On My iPad** or **iCloud Drive**.
   Don't unzip it; GitHub Codespaces will do that.

### Part 2: Create the GitHub repository
1. In Safari, go to **github.com** and sign in (or sign up).
2. Tap **+** (top right) → **New repository**.
3. Set **Repository name** to `stratum` and **Visibility** to *Private* (or Public).
4. Tick **Add a README file**. This gives the repository a `main` branch, which
   Codespaces needs. The README is replaced in Part 3.
5. Tap **Create repository**.

### Part 3: Upload the code with GitHub Codespaces (free, runs in Safari)
Codespaces is a cloud VS Code with a terminal. Personal accounts get a free monthly
allowance; this step uses a few minutes of it.

1. On the repository page, tap the green **Code** button → **Codespaces** tab →
   **Create codespace on main**. Wait for the editor to load (1–2 minutes).
2. Close any welcome tabs. In the **Explorer** sidebar (file list on the left), long-press
   empty space → **Upload…** → pick `stratum-phase1.zip` from Files.
   (If the sidebar is hidden, tap the top-left ☰ menu → **View** → **Explorer**.)
3. Open a terminal: ☰ menu → **Terminal** → **New Terminal**.
4. Paste these commands and press Return:

   ```bash
   unzip -q stratum-phase1.zip -d /tmp/s && rm stratum-phase1.zip
   cp -a /tmp/s/stratum/. .
   git add -A && git commit -m "STRATUM Phase 1 with Vercel deployment"
   git push
   ```

5. Check the result: `ls` should list `vercel.json`, `apps`, `data`, `schema`… Refresh
   the repository page in another Safari tab; the STRATUM README should appear.
6. Optional build check in the codespace:
   `corepack enable && pnpm install && pnpm --filter @stratum/web build`
7. Stop using your free allowance: go to **github.com/codespaces**, tap **…** next to
   the codespace → **Delete**.

### Part 4: Deploy on Vercel
1. In Safari, go to **vercel.com** → **Sign Up** → choose **Hobby** →
   **Continue with GitHub** → authorise.
2. Tap **Add New…** → **Project**.
3. Under **Import Git Repository**, tap **Install** (or **Adjust GitHub App Permissions**)
   → choose **Only select repositories** → `stratum` → **Install**.
4. Next to `stratum`, tap **Import**.
5. On **Configure Project**:
   - **Root Directory**: leave as `./`. *Do not* set it to `apps/web`; the build needs
     the `data/` and `schema/` folders at the root.
   - **Framework Preset**: Vite (read from `vercel.json`).
   - **Build and Output Settings**: leave the overrides off; `vercel.json` provides them.
   - **Environment Variables**: none.
6. Tap **Deploy**. The build takes about 1–2 minutes. Then tap the preview image or
   **Continue to Dashboard** → **Visit**. Your address is `https://<project>.vercel.app`.

Every later `git push` to `main` redeploys automatically.

### Part 5: Install on the Home Screen
1. Open your `https://<project>.vercel.app` address in Safari.
2. Tap the **Share** button → **Add to Home Screen** (if you see an **Open as Web App**
   option, leave it on) → **Add**.
3. Launch STRATUM from the Home Screen icon. It opens full-screen without Safari's
   address bar.

---

## Using STRATUM on iPad

- **Rotate the globe:** drag with one finger.
- **Zoom:** pinch.
- **Tilt or rotate the view:** drag with two fingers.
- **Select a country:** tap it. The inspector opens, and the status bar shows the
  tapped coordinates. Double-tap a country to fly to it, or use **Frame** in the
  inspector.
- **Search:** tap the search field, type, then tap a result.
- **Workspaces:** **Explore**, **Intelligence**, **Analysis** and **Investigate** are in
  the bar at the top. **Layers**, **Catalogue** and **Sources and licences** are tools
  in the rail on the left; the gear at the top right opens **Display**.
- **Map controls** (lower right): compass (tap to face north), zoom in and out,
  planetary view, and immersive mode (hides the interface; tap again or press Escape
  to return).
- **Indicators:** in **Analysis**, choose an indicator to colour the countries; step
  years with the legend arrows or the timeline, or press **Play**.
- **Country profile and comparison:** tap a country, switch tabs, tap **Compare** on
  two to four countries, then **Comparison**.
- **Portrait:** panels and the inspector are bottom sheets. Drag the handle to resize
  (small, half, full), drag down from the smallest size to close.
- **Landscape:** panels float beside the globe.
- **Trackpad or mouse** (Magic Keyboard): hover highlighting works as on desktop.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Build fails with a pnpm version error | Vercel → Project → Settings → Environment Variables → add `ENABLE_EXPERIMENTAL_COREPACK` = `1`, then **Redeploy**. |
| Build fails in `tsc` | Check the build log; reproduce in a codespace with `pnpm --filter @stratum/web build`. |
| Build fails with "Production build check FAILED" | A test hook or missing data reached the production bundle. Make sure no `--mode e2e` or test-only setting is used for the Vercel build; reproduce with `pnpm build`. |
| "NASA Blue Marble: Unavailable" | NASA GIBS was unreachable or the tile URL is wrong. The bundled basemap remains. See DATA_SOURCES.md. |
| "3D graphics context was lost" banner | Usually memory pressure on mobile Safari. Tap **Reload**; close other heavy tabs. |
| "3D globe could not start" | WebGL is unavailable. Check that WebGL hasn't been turned off in Safari's Advanced / Feature Flags settings, then reload. |
| The Home Screen app shows an old version | Close it fully from the app switcher and reopen. Data files revalidate on every load. |

## Verification status (be precise)

- **Confirmed by the owner (2026-12-08):**
  - The app is deployed to Vercel from this repository (GitHub also shows Vercel's
    "Deployment has completed" status on `main`).
  - The owner tested the deployed app on a **physical iPad Air M3**.
- **Device acceptance test by the owner (2026-12-08):** physical iPad Air M3, Vercel
  preview of PR #1 (Phase 1.1, commit `331ccaa`). All seven reported checks passed:

  | # | Check | Result |
  |---|---|---|
  | 1 | Globe rendering | Passed |
  | 2 | Pinch-to-zoom | Passed |
  | 3 | Country selection (tap) | Passed |
  | 4 | Coordinates remain visible after tapping | Passed |
  | 5 | Layer controls | Passed |
  | 6 | NASA Blue Marble imagery loads | Passed |
  | 7 | Portrait and landscape layouts | Passed |
- **Phase 2 device acceptance test by the owner (reported 2026-12-09):** physical iPad
  Air M3, Vercel preview of PR #2 (Phase 2). The owner reported **14 checks, all
  passed**. Checks the report named explicitly:

  | Check | Checklist item | Result |
  |---|---|---|
  | World Development Indicators layer (choropleth) | 8 | Passed |
  | Country comparison, including indexed comparison | 10 | Passed |
  | Live earthquake data (USGS feed) | 12 | Passed |
  | Portrait and landscape layouts | 6 | Passed |

  The report did not list its other checks or map them to the numbered checklist
  below, so no other item is recorded here as individually confirmed. Send the full
  list to record each one.

  *Discrepancy, recorded rather than resolved (Phase 3 correction 8):* when the report
  was made, the checklist had **12** numbered items (1–7 from Phase 1, 8–12 from Phase
  2), so "14 checks" cannot be one result per item. The two extra checks may be
  sub-steps (for example portrait and landscape counted separately) or checks outside
  the list. Until the owner sends the list, only the four named checks above and the
  seven Phase 1 checks count as device-verified; items 7, 9 and 11 stay unconfirmed.
- **Verified in the build environment:**
  - Production build, unit tests and all browser tests pass, with browser tests on
    Playwright's default headless Chromium shell (the same browser as CI): desktop, and
    an emulated iPad Air 11″ in portrait and landscape (touch events, 2× pixel ratio,
    iPad user agent).
  - Production bundles contain no test hooks.
  - Phase 2 (2026-12-08): the same suites, with Phase 2 browser tests (choropleth,
    profile, comparison, seismic snapshot, live feed available and unavailable,
    catalogue, touch flows in both iPad orientations). Device results are above.
  - Earlier (Phase 1): `vercel build` (Vercel CLI 68.9.0) succeeded on a fresh clone.
- **Not individually confirmed** (not part of the reported checks):
  - One-finger rotation and two-finger tilt, double-tap framing, search with the
    on-screen keyboard (including the 16 px no-focus-zoom input), and recovery from a
    lost graphics context. Browser tests cover these in Chromium only, not WebKit.
  - Behaviour as a Home Screen web app (safe areas, standalone mode; checklist item 7).
  - GPU performance beyond normal use, and behaviour on other devices or browsers.

  The checklist below records what to confirm; report results to update this section.

### First-launch checklist on iPad
1. The status bar shows **Static mode** and the layer count (16 layers since Phase
   3.V) with no red, or **2 unavailable** if NASA GIBS (Blue Marble, Black Marble)
   cannot be reached.
2. The globe rotates with one finger, zooms with pinch, and tilts with two fingers.
3. Tapping a country highlights it and opens the inspector.
4. Searching `japan` flies to Japan.
5. Turning off Countries removes the borders, and the opacity slider changes them.
6. Rotating the iPad switches the layout between bottom sheet (portrait) and docked
   panels (landscape).
7. After **Add to Home Screen**, the app opens full-screen and nothing is hidden under
   the clock or battery indicator.

Phase 2 additions (items 8, 10 and 12 confirmed on the owner's iPad Air M3, 2026-12-09;
items 9 and 11 may be among the owner's "14 checks, all passed" but were not named, so
they are not recorded as confirmed; see the discrepancy note above):

8. **Analysis** → *GDP per capita*: countries are coloured, the legend shows the year
   and coverage; **‹ / ›** and the timeline change the year; **Play** steps smoothly.
9. Tap a country: the profile sheet shows values with years; tabs switch; tapping a
   small chart opens **Trends**, and tapping the large chart moves the year.
10. **Compare** on two to four countries, then **Comparison**: the chart, table and
    **Indexed** mode work, and the countries are outlined in their colours on the globe.
11. **Analysis** → *Earthquakes M6+*: points appear; tapping one opens the earthquake
    inspector with a working **USGS event page** link.
12. *Earthquakes M4.5+, past 30 days*: shows **Live** with a fetch time (or
    **Unavailable** with a reason if USGS cannot be reached).

Phase 3 additions (not yet checked on a device; emulated iPad tests in Chromium pass,
which does not prove Safari behaviour):

13. **Intelligence** (rail) → tick *Organised violence events, 2026 preliminary*: the
    window shows **Oct 2026**, the feed lists records newest first, and points, rings
    and numbered clusters appear on the globe.
14. Scroll the feed quickly through a few hundred records: it stays smooth; tapping a
    record opens the event sheet and frames it on the globe.
15. **‹ / ›**, **Day / Week / Month / Year** and **Latest** change the window; **Play**
    steps through months and stops at the end of the data.
16. Tap a category chip and type in the search box: the feed count and the globe
    change together; **Clear all** restores them.
17. Tick *Reported events (GDELT)*: boxed numbers appear over countries for
    country-level records; tapping one opens the feed filtered to that country.
18. Tap a country → **Geopolitics**: the yearly chart and table, memberships, UN voting
    agreement with the session menu, and the port list are shown; tapping a port opens
    the port sheet.
19. **Investigate** (rail): add two or three countries; the counts chart and table, the
    dataset table and the context indicator chart appear, each with units and sources.
20. Rotate the iPad with the feed or an event sheet open: the layout switches without
    losing the selection or the window.

Still unconfirmed on a device from earlier phases: Home Screen (standalone) mode, two-finger
tilt, double-tap framing and recovery from a lost graphics context.

Phase 3.V additions (not yet checked on a device; Chromium emulation of an iPad Air
11″ passes, which does not prove Safari or WebKit behaviour):

21. Portrait: open **Analysis** or **Intelligence** from the top bar. It opens as a sheet
    from the bottom; the search field stays visible and usable above it. Drag the
    grabber up and down (or tap it): the sheet switches between half and full height.
22. Portrait, event sheet open: the imagery credits sit in their own row above the
    status bar and cover no part of the sheet.
23. **Display** (gear icon, top right): switch **Cinematic**, **Analytical** and **Night**.
    The globe's look changes; shown layers, the selection and the time cursors do not.
    In Night mode (or Cinematic with *Show on the night side* ticked) city lights
    appear if NASA GIBS loads.
24. **Display** → Graphics **Performance / Balanced / High**: the image sharpness
    changes; the app stays responsive. Report whether High is smooth on the iPad.
25. Search `rotterdam` with every layer off: a **Ports** group appears; tapping it
    turns on Ports and opens the port sheet with an **inferred** country tag.
26. Tap a search result, then touch the globe while the camera is moving: the
    movement stops at once and the globe follows your finger.
27. With **Reduce Motion** on in iPadOS Settings (Accessibility → Motion), panels
    appear without sliding and the camera jumps instead of flying.
28. Rotate the iPad with a sheet open: the sheet becomes a docked panel (and back),
    keeping the selection, the feed position and the workspace's filters.
29. Home Screen app: the search field, rail and status bar clear the clock, camera and
    home indicator in both orientations; the sheets' blur renders (Safari supports
    backdrop blur; the build environment could not test it).

Spatial design additions (ADR-039; not yet checked on a device; only Chromium emulation
was run, so Safari, WebKit and the real GPU cost of backdrop blur are unconfirmed):

30. The panels, rail, top bar and timeline look like frosted dark glass over the globe
    (the globe shows through, blurred). In **Display → Performance** they turn opaque.
    Report whether scrolling a panel over the globe stays smooth in **Balanced**.
31. Tap **Explore / Intelligence / Analysis / Investigate**: the gold capsule slides to
    the chosen workspace and the matching panel opens.
32. Portrait: drag a sheet's handle slowly: the sheet follows your finger; release near
    the small, half or full size and it settles there. Drag down from the small size:
    it closes. Content inside scrolls without moving the sheet.
33. Map controls: the compass turns as you twist the globe with two fingers and taps
    back to north; **+ / −** zoom; the expand button hides everything except the map
    controls and credits; the rotate button (shown only then) spins the globe slowly
    and stops as soon as you touch it.
34. Tap a country: a thin gold border with a soft halo, no name on the globe; the
    inspector shows the flag, three headline figures with years, and a gold outline of
    the country.
35. Magic Keyboard: **⌘K** focuses search; **F** toggles immersive mode; **Escape**
    leaves it.

Planetary rendering additions (Phase 3.V.2, ADR-040; checked only in headless Chromium
with SwiftShader, which says nothing about GPU cost or Safari colour):

36. Planetary view: the globe fills most of the screen, in natural colour (Blue Marble
    NG) with dark oceans showing faint depth, a thin pale rim and a few stars; no sun disc. The visible side
    is in daylight in **Cinematic**.
37. Zoom towards a region (below roughly 1,000 km): field patterns and rivers sharpen as
    the Landsat 2000 mosaic takes over on land; the sea keeps Blue Marble. Report any
    checkerboard, blank tiles or harsh seams, and whether Layers lists *Landsat mosaic*
    as *Shown*.
38. **Display → Lighting**: *Key light* keeps the near side lit wherever you look;
    *Solar time* shows the real terminator for the stated time.
39. **Display → Country names**: names appear (larger countries first) and disappear
    when turned off; nothing else changes.
40. **Night** mode: city lights look pale white, not gold, and event markers stay
    distinguishable over them.
41. With no indicator or event layer shown there is no timeline, and the map controls sit
    near the bottom; showing *GDP per capita* brings the timeline back.
42. Glass panels over green or desert terrain stay neutral grey (no colour tint).
43. Battery and heat over ten minutes of panning in **Balanced** (the suggested default
    for this iPad) compared with **High**.
44. Final refinement: open ocean shows faint depth structure (shelves, Mid-Atlantic ridge)
    rather than flat navy, with no bright blue; coastal water keeps its colour. Report
    whether Landsat's rectangular water patches on shelf seas (North Sea, Black Sea
    shelf) are distracting at continental zoom.
45. **Night**: a faint blue rim on the limb; the wordmark, subtitle and footer text stay
    legible over bright desert and ice.

