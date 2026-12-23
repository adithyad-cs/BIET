# 05 — UI/UX Design System: Swiss Architectural Wayfinding

**Status:** v3.0.0 (dataset 3.0.0) · **Date:** 2026-12-23
**Depends on:** `01`, `03` · **Implements:** NFR-02, NFR-04, FR-L-*, FR-M-*, FR-P-*

---

## 1. Design intent

The product should look like **civic infrastructure**, the way a well-signed hospital, airport or metro station does. It should not look like a startup dashboard. The references are architectural floor plans (poché, line weights, door swings), Swiss signage typography, and the restraint of Apple Maps Indoor, MazeMap and Mappedin.

| # | Principle | In practice |
|---|---|---|
| D1 | **The plan is the hero** | The map fills the viewport. Controls float above it on white surfaces with hairline borders. Nothing decorative competes with it |
| D2 | **One meaning per colour** | Each semantic colour (§3.2) means exactly one thing everywhere: map, buttons, chips, plaques. The pale plan zone tints (§3.5) only group room types and never signal a state; refuge rooms keep the refuge hue, so a refuge is never mistaken for an exit |
| D3 | **Never colour alone** | Every state also has a shape, pattern, icon or text label (WCAG 1.4.1) |
| D4 | **Legibility over density** | 17 px body text, 20 px current-step text, 48 px targets, generous line height. Designed for a 67-year-old reading in a corridor |
| D5 | **Architectural honesty** | Real line-weight hierarchy (outer 3 px, partitions 1.5 px, details 0.75 px), door openings and swings, hatched service spaces, a north arrow and a scale bar |
| D6 | **Calm in an emergency** | Emergency mode removes everything non-essential: one green route, large steps, one SOS button, phone numbers |

## 2. Anti-"vibe-coded" bans (enforced)

Each ban is checked by `tests/data.test.js → design lint` with simple source scans of `public/**/*.css|html|js`. A match fails the build unless the line carries the comment `/* design-lint: allow <reason> */`.

| Ban | Why it is banned | Lint pattern (case-insensitive) |
|---|---|---|
| Dark mode / dark UI themes | The brief bans it. One fixed two-tone theme (§3.6) is the only theme: no system or user dark scheme, no theme switch, and the map, cards and forms stay daylight. Deep slate-navy structural bands (top bars, the landing hero, footers) belong to that one theme and are not a dark mode | `prefers-color-scheme:\s*dark`, `[data-theme="dark"]` |
| Purple/violet/cyan/neon gradients | The generic AI-product look | A `linear-gradient` or `radial-gradient` with a colour stop (hex, `rgb()` or `rgba()`) whose hue is 180–320° **and** whose chroma (max − min of the 0–1 RGB channels) is ≥ 0.12 **and** whose value (the largest channel) is ≥ 0.45, or any of `#(7c3aed\|8b5cf6\|a855f7\|06b6d4\|22d3ee)`. Daylight washes pass (`#EFF6FF` has chroma 0.06, white sheens have 0), and so do deep architectural navies (`#172554` has value 0.33); a bright cobalt-to-violet or cyan sweep does not |
| Glassmorphism | Frosted blur hurts legibility over a map | `backdrop-filter`, `-webkit-backdrop-filter` (the hero scrim is a flat RGBA fill, not a blur) |
| Floating particles, blobs, animated mesh backgrounds | Decorative motion, no information | `@keyframes` names containing `particle\|blob\|float\|mesh\|aurora` |
| Generic SaaS illustrations, 3D emoji, stock "AI" imagery | Not architectural, not institutional | No `<img>` from illustration CDNs. Bitmap assets limited to `icons/` and `media/` |
| Emoji and symbol glyphs as icons | Rendering varies by platform and reads as unprofessional | Code points U+1F300–1FAFF and U+2600–27BF in HTML/JS/CSS UI strings. Marks such as ✕, ✓ and ☐ are drawn as SVG paths or CSS boxes, never typed as characters. Arrows (U+2190–21FF) and `·` are allowed in text |
| Huge rounded "bubble" cards | Generic look | `border-radius` > 16px except `999px` pills and `50%` circles (FABs, map buttons) |
| Neon glows | Distracting, low contrast | `box-shadow` with a spread > 0, or any colour other than the two ink tones `rgba(15, 23, 42, …)` and `rgba(2, 6, 23, …)`. The tokens `var(--e-1)` … `var(--e-4)` and `var(--shadow-card)` are allowed as whole values |
| Cramped developer dashboards | Unusable on a phone | Visual review gate: no more than 5 controls visible in the bottom-sheet peek state |
| Inline styles / `!important` sprawl | Breaks the CSP and maintainability | `style="` in HTML, more than 5 `!important` per stylesheet |

## 3. Colour tokens

### 3.1 Neutrals (architectural base)

| Token | Hex | Use |
|---|---|---|
| `--c-canvas` | `#F8FAFC` | Page and map background (warm architectural alabaster) |
| `--c-surface` | `#FFFFFF` | Cards, sheets, sidebar, room fills |
| `--c-border` | `#E2E8F0` | Card and sheet borders (`1px solid`), dividers |
| `--c-control-border` | `#64748B` | Boundaries of inputs, selects, toggles, outline buttons. 4.76:1 on white, which meets WCAG 1.4.11 |
| `--c-wall` | `#1E293B` | Plan walls: outer 2.5 px, partitions 1.5 px |
| `--c-corridor` | `#F1F5F9` | Corridor and circulation fill |
| `--c-guide` | `#CBD5E1` | Corridor centreline (dashed), hatch strokes, decorative only |
| `--c-detail` | `#94A3B8` | Door swing arcs, stair treads (decorative, 0.75 px) |
| `--c-ink` | `#0F172A` | Primary text, active floor pill fill, icons |
| `--c-muted` | `#475569` | Secondary text and metadata |
| `--shadow-card` | `0 1px 2px rgba(15, 23, 42, 0.05), 0 12px 28px -6px rgba(15, 23, 42, 0.09)` | Standard elevation (cards, sheet, floating card); the same value as `--e-2` |
| `--c-hairline` | `rgba(15, 23, 42, 0.08)` | Hairline borders of floating cards, map controls, the floor switcher, pills and bento cards. Decorative: form controls whose boundary identifies them (inputs, selects, segmented controls, switches) keep `--c-control-border` (WCAG 1.4.11) |

### 3.2 Semantic navigation colours (daylight high-contrast)

| Token | Hex | Meaning, and nothing else | Tint (fills, ≤ 10% area) |
|---|---|---|---|
| `--c-route` | `#1D4ED8` | Standard shortest route; primary action buttons; links | `--c-route-50` `#EFF6FF` |
| `--c-access` | `#0F766E` | Wheelchair-accessible (step-free) route; ramp symbol; Accessible-mode toggle | `--c-access-50` `#F0FDFA` |
| `--c-amber` | `#D97706` | Moderate crowd (ρ 0.40–0.69), graphics only | `--c-amber-50` `#FFFBEB` |
| `--c-amber-ink` | `#92400E` | Text and outlines for moderate-crowd states | — |
| `--c-crimson` | `#DC2626` | Active hazard, blocked corridor, heavy crowd (ρ ≥ 0.70), EMERGENCY button, SOS | `--c-crimson-50` `#FEF2F2` |
| `--c-crimson-ink` | `#B91C1C` | Text and outlines on crimson tints; danger-button hover | — |
| `--c-refuge` | `#B45309` | Safe refuge / shelter-in-place | `--c-refuge-50` `#FFF7ED` |
| `--c-exit` | `#15803D` | Verified emergency exit and evacuation route | `--c-exit-50` `#F0FDF4` |

Disambiguation rules:

- Crimson is shared by "hazard" and "heavy crowd". A hazard is **dashed with a ✕-in-circle marker and a FIRE/SMOKE/BLOCKED label**. Heavy crowd is a **solid translucent band with a diagonal hatch and a camera chip** ("CAM-02 · 80%").
- The two ambers stay apart because refuge applies to **room fills with a shield icon** and moderate crowd applies to **corridor bands**.

### 3.3 Focus

`outline: 3px solid var(--c-route); outline-offset: 2px;` on every focusable element (`:focus-visible`). On crimson or cobalt filled buttons the ring is `--c-ink`. The focused element must never be hidden under the sheet or floating card (WCAG 2.4.11), so the sheet scrolls focused content into view.

### 3.4 Contrast table (computed with the WCAG 2.x relative-luminance formula)

| Foreground | on `#FFFFFF` | on `#F8FAFC` | on `#F1F5F9` | on slate canvas `#DCE4EE` (§3.6) |
|---|---|---|---|---|
| Ink `#0F172A` | 17.85 | 17.06 | 16.30 | 13.92 |
| Muted `#475569` | 7.58 | 7.24 | 6.92 | 5.91 |
| Cobalt `#1D4ED8` | 6.70 | 6.41 | 6.12 | 5.23 |
| Teal `#0F766E` | 5.47 | 5.23 | 5.00 | 4.27 |
| Amber `#D97706` | **3.19** | **3.04** | **2.91** | 2.48 |
| Amber-ink `#92400E` | 7.09 | 6.78 | 6.47 | 5.53 |
| Crimson `#DC2626` | 4.83 | 4.62 | 4.41 | 3.77 |
| Crimson-ink `#B91C1C` | 6.47 | — | — | — |
| Refuge `#B45309` | 5.02 | 4.80 | 4.58 | 3.92 |
| Exit `#15803D` | 5.02 | 4.79 | 4.58 | 3.91 |
| Wall `#1E293B` | 14.63 | 13.98 | 13.35 | 11.41 |
| Control border `#64748B` (non-text) | 4.76 | 4.55 | 4.34 | 3.71 |
| White text on colour | cobalt 6.70 · teal 5.47 · crimson 4.83 · crimson-ink 6.47 · exit 5.02 · refuge 5.02 · **amber 3.19** · ink 17.85 | | | |
| Status-chip text on its own tint | cobalt/`#EFF6FF` 6.16 · teal/`#F0FDFA` 5.25 · amber-ink/`#FFFBEB` 6.84 · crimson-ink/`#FEF2F2` 5.91 · refuge/`#FFF7ED` 4.73 · exit/`#F0FDF4` 4.79 · (crimson/`#FEF2F2` would be 4.41, so it is not used) | | | |

Rules that follow from the table:

1. **Amber `#D97706` is never used for text, and never under white text.** Moderate-crowd text uses `--c-amber-ink`. Amber badges use ink text (5.60:1).
2. An amber band on the corridor fill measures 2.91:1, below the 3:1 non-text minimum. Moderate-crowd bands therefore carry a 1.5 px `--c-amber-ink` dashed edge, which is the element that has to meet the contrast requirement.
3. Crimson `#DC2626` text appears only on white surfaces (4.83), or at ≥ 18.66 px bold. On crimson tints, text uses `--c-crimson-ink` (5.91).
4. On the navy hero (§3.6) text is `--c-on-dark` (`#F8FAFC`) or `--c-on-dark-muted` (`#CBD5E1`), and links are `--c-on-dark-link` (`#93C5FD`). The worst case is the scrim's lightest stop over a white video frame (`#1E293B` at 0.92 over white gives `#303A4B`): 10.95, 7.72 and 6.35. `#94A3B8` (4.47 there) is never used for text on navy. Teal and cobalt text are not used inside the hero.

### 3.5 Plan zone tints (map, landing plates, mini-plans)

Pale fills that group room types on every screen plan, in the manner of indoor maps. They carry no state and no safety meaning on their own: walls (`--c-wall`, 1.5 px) give every room its 3:1 boundary, labels are ink on a white halo, and status stays with the semantic colours of §3.2. Print plans (`detail="print"`) stay unfilled for ink economy (§7.4).

| Token | Fill | Inner edge | Applies to |
|---|---|---|---|
| `--zone-canvas` | `#CBD5E1` | — | Blueprint-slate drafting canvas around the building, under the coordinate grid (minor lines `#B6C2D1`, major `#94A3B8`; §8.1 layer 0) |
| `--zone-corridor` | `#F8FAFC` | — | Corridors and the lift lobby: a clean limestone path under the route ribbon (`--c-corridor` stays the UI hover fill) |
| `--zone-lab` | `#DBEAFE` | `#60A5FA` | LAB |
| `--zone-learn` | `#FEF3C7` | `#F59E0B` | CLASSROOM, HALL. Classroom gold is a solid room fill with a solid inner edge; moderate crowd is a translucent corridor band with a dashed amber-ink edge (§8.8), so the two never share a shape |
| `--zone-office` | `#CCFBF1` | `#2DD4BF` | OFFICE, LIBRARY |
| `--zone-exit` | `#D1FAE5` | `#10B981` | FOYER (main entrance) and the exit thresholds outside each exit door ("safety emerald") |
| `--zone-refuge` | `#FFEDD5` | `#F97316` | REFUGE. A refuge keeps the refuge hue, never exit green: it is where people wait for rescue, not a way out (D2) |
| `--zone-service` | `#F1F5F9` | — | SERVICE, under the 45° hatch |
| `--zone-stair` | `#E2E8F0` | — | STAIR spaces; embossed treads are drawn over it (§8.4) |
| `--zone-lift` | `#E0E7FF` | — | Lift shaft (§8.4) |
| `--zone-amenity` | `#FFFFFF` | — | AMENITY (washrooms) |
| `--zone-slab` | `#94A3B8` | — | South-east slab extrusion of the building outline, darker than the canvas so the block reads as a raised scale model (0.75 px `#64748B` edge); its stepped drop shadow adds up to `rgba(15, 23, 42, 0.14)` |
| `--zone-selected` | `#BFDBFE` | `--c-route`, 2 px | Selected destination (§8.10), one step deeper than the lab fill |

The inner edge is decorative: a 1.5 px line inset 3 units inside the room in the zone's vivid 400–500 tone, which reads as a coloured skin inside the wall. `tests/data.test.js` computes the contrast of every room fill: ink text ≥ 12.5:1, muted text ≥ 5.3:1 and the wall ≥ 10.2:1, so labels meet 4.5:1 and walls meet 3:1 even without the halo. Against every room fill and the canvas the route casings of §8.7 measure ≥ 6.1:1 and the route cores ≥ 3.3:1.

### 3.6 Two-Tone Architectural Theme (surfaces)

One fixed theme in two tones: deep slate-navy structural bands frame cool slate workspaces, and white cards carry every interaction, so cards stand off the page instead of melting into a white wall. It is not a dark mode (§2): nothing switches, and the map, cards and forms stay daylight.

| Token | Value | Use |
|---|---|---|
| `--c-navy-900` | `#0F172A` | Top bars and the footer; first stop of the hero |
| `--c-navy-800` | `#1E293B` | Second hero stop; raised controls on navy (pills, segmented controls, secondary buttons) |
| `--c-navy-blue` | `#172554` | Last hero stop, a deep blue of value 0.33 that passes the §2 gradient rule |
| `--c-slate-canvas` | `#DCE4EE` | Landing sections below the hero (explorer, features), framed by a 32 px grid of `rgba(15, 23, 42, 0.04)` lines |
| `--c-panel` | `#E2E8F0` | Navigator sidebar and bottom sheet; every panel section sits on its own white card |
| `--c-on-dark` | `#F8FAFC` | Headlines and primary text on navy |
| `--c-on-dark-muted` | `#CBD5E1` | Secondary text on navy |
| `--c-on-dark-link` | `#93C5FD` | Links and the focus ring on navy |
| `--c-on-dark-border` | `#64748B` | Control boundaries on navy (3.75:1 on `#0F172A`, 3.07:1 on `#1E293B`) |
| `--e-4` | `0 20px 45px -12px rgba(2, 6, 23, 0.45)` | Deep ambient shadow of the white cards that float on navy |

Rules (checked by `tests/data.test.js`):

1. Text on navy is `--c-on-dark` or `--c-on-dark-muted`: ≥ 7.7:1 even in the hero's worst case (§3.4 rule 4).
2. On the slate surfaces only ink, muted and cobalt text appear directly (on `#DCE4EE` ink 13.92, muted 5.91, cobalt 5.23). Teal, exit-green, refuge and crimson text measure 3.8–4.4:1 there, so they always sit on a white card.
3. The focus ring on navy is `--c-on-dark-link` (9.90:1); filled buttons on navy take a white ring.
4. On navy, status dots and crimson accents take their luminous variants: online `#4ADE80`, degraded `#FBBF24`, offline and crimson icons `#F87171`, checking `#94A3B8` (graphics, all ≥ 4.1:1 on every hero stop).
5. Emergency colours never change: the EMERGENCY button, banners and SOS stay crimson on every surface.

## 4. Typography

### 4.1 Families (self-hosted WOFF2, SIL OFL 1.1, `font-display: swap`)

| Role | Family | Why |
|---|---|---|
| Latin UI and text | **Public Sans** (variable, 400–700) | A neutral grotesk designed for civic and government interfaces (USWDS). Swiss in spirit without being one of the default fonts of AI-generated sites |
| Kannada | **Noto Sans Kannada** (variable, 400–700) | Full Kannada coverage with metrics that harmonise with Noto/Public Sans |
| Fallback stack | `"Public Sans", "Noto Sans Kannada", system-ui, -apple-system, "Segoe UI", Roboto, "Nirmala UI", "Kannada Sangam MN", sans-serif` | `Nirmala UI` (Windows) and `Kannada Sangam MN` (Apple) render Kannada if the web fonts fail |
| Codes and URLs | `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace` | Node codes on plaques and in the admin queue only |

Numerals: `font-variant-numeric: tabular-nums` on distances, ETAs, room numbers, node codes, percentages, densities, counts and timers, in the UI and in map chips.

### 4.2 Type scale (base 16 px)

| Token | Size / line-height | Weight | Tracking | Use |
|---|---|---|---|---|
| `--fs-display` | `clamp(2.25rem, 1.5rem + 3vw, 4rem)` / 1.04 | 700 | −0.025em | Landing hero headline only |
| `--fs-h1` | 2rem / 1.15 | 700 | −0.02em | Page titles, plaque location name (print: 30 pt) |
| `--fs-h2` | 1.5rem / 1.2 | 700 | −0.01em | Section titles |
| `--fs-h3` | 1.25rem / 1.3 | 600 | 0 | Card titles |
| `--fs-step` | 1.25rem (20 px) / 1.35 | 600 | 0 | Current turn-by-turn instruction (emergency: 1.375rem = 22 px) |
| `--fs-instr` | 1.125rem (18 px) / 1.45 | 500 | 0 | Turn-by-turn list items (emergency: 1.25rem = 20 px, `04` §7.8) |
| `--fs-body-l` | 1.125rem / 1.55 | 400 | 0 | Landing paragraphs, protocol steps |
| `--fs-body` | 1.0625rem (17 px) / 1.5 | 400 | 0 | App default |
| `--fs-small` | 0.9375rem / 1.45 | 400 | 0 | Secondary lines |
| `--fs-caption` | 0.875rem / 1.4 | 500 | 0 | Metadata. The minimum size for informative UI text outside the map (map labels and chips follow §8.5, never below 11 px) |
| `--fs-label` | 0.8125rem / 1.2 | 700 | 0.08em, uppercase | Signage-style overlines ("YOU ARE HERE", "FLOOR") |

Kannada: `:lang(kn)` adds 0.15 to line-height and scales size by 1.04, to make room for stacked vowel signs and conjuncts. Measure: 45–75 characters for paragraphs (`max-width: 68ch`).

## 5. Spacing, shape, elevation, layering, motion

| Group | Tokens |
|---|---|
| Spacing (4 px grid) | `--s-1` 4 · `--s-2` 8 · `--s-3` 12 · `--s-4` 16 · `--s-5` 20 · `--s-6` 24 · `--s-8` 32 · `--s-10` 40 · `--s-12` 48 · `--s-16` 64 · `--s-20` 80 · `--s-24` 96 px |
| Radius | `--r-sm` 6 px (inputs, chips) · `--r-md` 10 px (cards) · `--r-lg` 16 px (sheet top corners, drawer) · `--r-pill` 999 px (floor pills, FABs) |
| Borders | `1px solid var(--c-border)` on static surfaces. `1px solid var(--c-hairline)` on floating cards, map controls, the floor switcher, pills and bento cards. `1px solid var(--c-control-border)` on form controls (inputs, selects, segmented controls, switches, secondary buttons) |
| Elevation | `--e-1: 0 1px 2px rgba(15,23,42,.06)` (chips, pressed buttons) · `--e-2: 0 1px 2px rgba(15,23,42,.05), 0 12px 28px -6px rgba(15,23,42,.09)` (cards, sheet, floating cards, buttons, map controls, the floor switcher) · `--e-3: 0 12px 32px rgba(15,23,42,.12)` (modals) · `--e-4: 0 20px 45px -12px rgba(2,6,23,.45)` (white cards floating on navy, §3.6). Shadows are layered, ink-tinted and never spread outwards (§2) |
| Z-index | map 0 · map overlays 10 · floating controls 20 · bottom sheet 30 · drawer 40 · banners 50 · modals 60 · toasts 70 · emergency overlay 80 |
| Motion | `--t-fast` 160 ms · `--t-base` 200 ms · `--t-slow` 320 ms · `--ease-out: cubic-bezier(.2,.8,.2,1)` · `--ease-press: cubic-bezier(.2,0,0,1)` · `--ease-sheet: cubic-bezier(.32,.72,0,1)`. Tactile states: hover and press use `--t-fast` with `--ease-press`; a pressed button moves down 1 px and its shadow drops to `--e-1`; segmented controls slide a thumb under the checked option (§7.0) |
| Reduced motion | `@media (prefers-reduced-motion: reduce)`: transitions ≤ 1 ms except opacity fades ≤ 120 ms. The radar pulse, route chevron flow, plate-lift animation and hero video are all disabled |

## 6. Layout and responsive behaviour

### 6.1 Breakpoints

| Range | Layout |
|---|---|
| < 600 px | Phone: full-screen map + bottom sheet. Portrait plan rotation (§8.6) |
| 600–899 px | Large phone / small tablet: same mobile layout, sheet max-width 640 px, centred |
| ≥ 900 px | Desktop split view: top bar + 390 px sidebar + canvas |
| ≥ 1280 px | Same; the canvas grows. Floating card max-width 420 px |

### 6.2 Navigator — mobile (< 900 px)

```text
┌───────────────────────────────────────────┐  ← env(safe-area-inset-top) + 8px
│ [🔍 Where to? ……………………]  [EMERGENCY EXIT] │  48px row: search pill (flex) + crimson button (≥144×48)
│                                     ┌──┐  │
│                                     │2F│  │  floor pills: vertical stack, 48×48, gap 8,
│          FULL-VIEWPORT SVG PLAN     │1F│  │  right 12px, top 72px (+ safe area)
│          (100dvh, pinch/pan/zoom)   │ G│  │
│                                     └──┘  │
│                                     (⌖)   │  recentre 48×48, above the mic
│                                    (🎤)   │  voice FAB 56×56, bottom: sheet peek + 16px
│ ╭─────────────── ═══ ───────────────╮     │  sheet handle: 36×4 bar in a 48px-tall touch zone
│ │  Peek (136px): start → destination │     │
│ │  summary · distance · ETA · [Go]   │     │
╰─┴────────────────────────────────────┴─────╯  ← env(safe-area-inset-bottom)
```

(The glyphs in this sketch only mark positions. Real icons are SVG symbols, §9.)

- **Bottom sheet** snap points: *peek* 136 px · *half* 50dvh · *full* `calc(100dvh − 72px)`, or 8 px below the lowest banner while banners show, so the EMERGENCY button and the emergency banner stay visible. Drag with pointer events. Fling velocity > 0.5 px/ms moves to the next snap. The header is a `<button>` that cycles the snap points (keyboard and screen-reader alternative to dragging, WCAG 2.5.7). Content scrolls inside the sheet only in the full state.
- **EMERGENCY EXIT**: crimson fill, white 13 px bold uppercase text "EMERGENCY EXIT" with an exit-run icon. Never hidden, never covered (z 80 group).
- **Peek content** when idle reads "Where to?" plus 3 quick chips (Washroom · Lift · Department Office). When routing it shows a one-line summary, ETA and **Start**.
- **CCTV & hazard drawer** opens as a full-height sheet with a "SIMULATION — only you see this" ribbon.

### 6.3 Navigator — desktop (≥ 900 px)

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ BIET · CSE Wayfinding │ Ground floor │       EN|ಕನ್ನಡ  Scan QR  CCTV & Hazards  [EMERGENCY EXIT] │ 56px
├───────────────────────┬──────────────────────────────────────────────────────────┤
│ SIDEBAR 390px         │                                                   ┌──┐   │
│ • Search / destination│                SVG CANVAS                         │2F│   │
│ • Start (QR verified) │                                                   │1F│   │
│ • Standard|Accessible │                                                   │ G│   │
│ • Avoid crowds ⟂      │                                                   └──┘   │
│ • Route summary       │   ┌──────────────────────────────┐                (+)    │
│ • Turn-by-turn list   │   │ TURN-BY-TURN & AUDIO (≤420px) │                (−)    │
│   (scrolls)           │   │ Step 2 of 5 · 26 m            │                (⤢)    │
│                       │   │ Turn left toward West Stair…  │                       │
│   version             │   │ [◀] [▶] [Speak ●]             │   N↑  ▭ 5 m           │
└───────────────────────┴───┴──────────────────────────────┴───────────────────────┘
```

- Top bar: deep slate-navy `--c-navy-900` with `--c-on-dark` text, height 56 px: brand, floor name, the language toggle, an icon-only "CCTV & Hazards" staff button (`sliders` icon, `aria-label` "CCTV & Hazards (staff)") and the crimson EMERGENCY EXIT. Scan QR lives in the "Where are you?" step, not the bar. "CCTV & Hazards" opens a 420 px right-side drawer over the canvas. The panel shows visitors no live-data or map-version line; offline and stale states still appear as banners (§7.3.11).
- Sidebar and mobile bottom sheet: `--c-panel` (`#E2E8F0`), with every section on its own white card (hairline border, `--r-md`, `--e-1`, 16 px padding) 12 px apart, so route and step cards stand out (§3.6 rule 2).
- Floating Turn-by-Turn & Audio card: anchored bottom-left of the canvas (24 px inset), `--e-2`, white. Shows the current step at `--fs-step`, a next-step preview, prev/next and Speak controls, plus "Step n of N · distance". Steps are also announced in an `aria-live="polite"` region.
- North arrow and scale bar are HTML overlays (bottom-right). They follow the plan rotation and zoom but never scale their own line weights.

### 6.4 Touch and pointer ergonomics

- Every interactive element is at least **48 × 48 px** (icons 24 px centred in a 48 px hit box), with 8 px minimum gap between adjacent targets.
- Primary actions sit in the bottom 40% of the screen on mobile (thumb zone). EMERGENCY is the deliberate exception, placed top-right so it cannot be pressed by accident and is always findable.
- Map taps resolve to spaces through dedicated hit rectangles (§8.1, layer 11). A tap on a room makes it the destination: with a start set, the route is computed at once; with no start yet, the place card opens with "Route here" and "Start here". A tap waits 300 ms so that a double-tap can zoom instead. A tap on the start room opens its place card, and while picking a start or editing hazards taps keep those meanings. A long-press (500 ms) offers "Start here". On fine pointers rooms take a hover tint and a pointer cursor (§8.10).
- Hover-only affordances are forbidden. Every hover state has a focus or tap equivalent.

## 7. Pages and components

Shared components (buttons, chips, segmented controls, toasts, banners, dialogs) live in `public/tokens.css` (§12). Page files only compose them.

### 7.0 Core components

| Component | Spec |
|---|---|
| **Primary button** | Height 48 px (hero and quick-start: 56 px). Padding 0 20 px. A 1 px top-edge highlight (`rgba(255,255,255,0.35)`, drawn by `::after`) over a `--c-route` fill under a white sheen (`linear-gradient(180deg, rgba(255,255,255,.12), rgba(255,255,255,0))`, white text ≥ 5.2:1 at its lightest), white 600 text, `--r-sm`, `--e-2`. Hover: `#1E40AF`. Active: `#1E3A8A`, 1 px down, shadow `--e-1`. Disabled: `#CBD5E1` fill with `--c-muted` text, no sheen or shadow, `aria-disabled="true"` |
| **Secondary button** | White fill, `1px solid var(--c-control-border)`, ink text, `--e-1`. Hover: `#F1F5F9` fill. Active: 1 px down. All buttons ease their hover and press over `--t-fast` with `--ease-press` |
| **On navy** | Inside `.surface-dark` (§3.6): secondary buttons, chips and segmented controls take `--c-navy-800` fills, `--c-on-dark-border` edges and `--c-on-dark` text; hover lightens the fill to `#334155` and lights the edge `--c-on-dark-link`; the segmented thumb is `#F8FAFC` under ink text; links and focus rings use `--c-on-dark-link` |
| **Danger button** | `--c-crimson` fill, white 700 text. Hover: `--c-crimson-ink`. Used only for EMERGENCY EXIT, SOS and destructive admin actions |
| **Exit button** | `--c-exit` fill, white 700 text. Used only for "Evacuate now" and evacuation Start |
| **Text link** | `--c-route`, underline offset 3 px, thickness 1 px (2 px on hover) |
| **Chip / pill** | Height 48 px for interactive chips and 28 px for status chips (status chips are not interactive). `--r-pill`, 1 px border, `--fs-caption` 600. The status-chip palette follows §3.2 with 50-tint fill, coloured border and text in the same hue (amber text uses `--c-amber-ink`, crimson text uses `--c-crimson-ink`; ratios in §3.4) |
| **Segmented control** | `role="radiogroup"` built from native radio inputs. 48 px tall, 1 px `--c-control-border` outline. An ink thumb (`--r-sm` minus 1 px, `--e-1`) slides under the checked option over 200 ms with `--ease-press` (CSS `:has()`; browsers without it fill the checked segment directly), and the checked text turns white. In the accessible profile the thumb is `--c-access` |
| **Switch** | Native `<input type="checkbox" role="switch">` with a 52 × 32 visual track inside a 48 px row. On: `--c-route` track. Label text is always visible |
| **Card** | `--c-surface`, `1px solid var(--c-border)`, `--r-md`, `--e-2`, padding 16 px (mobile) or 20 px (desktop) |
| **Toast** | Max one visible at a time; others queue. White card, 4 px left bar in the severity colour (info cobalt, success exit-green, warning `--c-amber-ink`, danger crimson), icon plus text, optional single action. Mobile: placed 12 px above the sheet; on the navigator it stops 76 px from the right edge so the floor pills, map controls and mic stay tappable (it may pass over the plan and the non-interactive compass and scale). Desktop: bottom-right of the page; on the navigator, at the foot of the side panel so it never covers the map controls or the CCTV drawer. A notice that supersedes itself (a smoke wave) replaces the one on screen instead of queueing, and a reroute notice is withdrawn (on screen or queued) as soon as the route or evacuation becomes `NO_ROUTE` / `NO_SAFE_ROUTE`, so it never contradicts "No route right now". Auto-dismiss after 5 s (info and success) or 8 s (warning). Danger toasts persist until dismissed. `role="status"`, or `role="alert"` for danger |
| **Banner** | Full-width strip under the top bar, 48 px minimum height, icon plus text plus optional action, never auto-dismissed. Types are listed in §7.3.11 |
| **Dialog** | Native `<dialog>` opened with `showModal()`. Focus moves to the first control and returns to the opener on close. Esc closes, except for the emergency-exit confirmation, where Esc means "stay in emergency mode". Scrim `rgba(15,23,42,0.40)`, a flat fill with no blur |

### 7.1 Landing page — `index.html`

One job: get a visitor to a room, or to the nearest exit, in as few taps as possible. Anything a visitor does not need (QR counts, demo shortcuts, plaque printing, system and version data) is kept off the page; staff tools are one small footer link.

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ▮ BIET · CSE Wayfinding                        EN|ಕನ್ನಡ   [Open map →]           │ 64px, sticky, navy
├──────────────────────────────────────────────────────────────────────────────────┤
│ HERO on navy (poster + optional video + navy scrim + grid)                        │
│ ┌ copy column, 1.05fr ─────────────────────┐ ┌ live route preview, 0.95fr ──────┐ │
│ │ Find any room on the CSE floor. (display)│ │ ┌───────────────────────────────┐ │ │
│ │ Lead, one sentence                       │ │ │ 2.5D stack + computed route   │ │ │
│ │ ┌ 🔍 Search a room, office or hall ───┐  │ │ └───────────────────────────────┘ │ │
│ │ └─────────────────────────────────────┘  │ │ 91 m · about 1 min · via Central …│ │
│ │ (Classrooms & halls) (Offices…) (WC)     │ │ (A245) (H.O.D A239) (Aryabhata) … │ │
│ │ [Emergency? Find the nearest exit]       │ └───────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────────────────────┤
│ FLOORS on slate — 2.5D floor stack (7 cols) │ floor panel (5 cols)               │
├──────────────────────────────────────────────────────────────────────────────────┤
│ MADE FOR EVERY VISITOR on slate — three cards                                     │
├──────────────────────────────────────────────────────────────────────────────────┤
│ FOOTER on navy — institution · emergency numbers · links · staff link             │
└──────────────────────────────────────────────────────────────────────────────────┘
```

**Grid.** Content max-width 1200 px, 12 columns, 24 px gutters (16 px below 600 px), side padding `clamp(16px, 4vw, 48px)`. Section rhythm: 96 px vertical padding on desktop, 64 px below 900 px.

**Top bar.** Deep slate-navy `--c-navy-900`, sticky, 64 px, with a 1 px `rgba(255,255,255,0.08)` bottom edge (`.surface-dark`, §3.6). Left: a 4 × 24 px `#60A5FA` bar, "BIET · CSE" (700, `--c-on-dark`) and "Wayfinding" (500, `--c-on-dark-muted`). Right: the language segmented control (EN | ಕನ್ನಡ) and the primary "Open map →" (`navigator.html`). Nothing else. Below 360 px the brand words are hidden (the page is already home) so both controls keep 48 px targets.

**Hero.** Two columns, `1.05fr 0.95fr` with a 48 px gap at ≥ 1024 px; one column below, the preview after the copy. Media and scrim as §7.2, under a 48 px grid of `rgba(255,255,255,0.05)` lines.

| Element | EN | KN (pending native review, Gate A7) |
|---|---|---|
| Headline (`clamp(2.5rem, 1.4rem + 3vw, 3.75rem)`, 700, −0.035em, `--c-on-dark`) | Find any room on the CSE floor. | ಸಿಎಸ್‌ಇ ಮಹಡಿಯಲ್ಲಿ ಯಾವುದೇ ಕೊಠಡಿಯನ್ನು ಹುಡುಕಿ. |
| Lead (`--fs-body-l`, `--c-on-dark-muted`) | Search a classroom, staff room or hall on the second floor of the Administrative Block and get step-by-step directions — or the safest way out. | ಆಡಳಿತ ಕಟ್ಟಡದ ಎರಡನೇ ಮಹಡಿಯ ತರಗತಿ, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ ಅಥವಾ ಸಭಾಂಗಣವನ್ನು ಹುಡುಕಿ, ಹಂತ ಹಂತದ ದಿಕ್ಕುಗಳನ್ನು ಪಡೆಯಿರಿ — ಅಥವಾ ಸುರಕ್ಷಿತ ನಿರ್ಗಮನ ಮಾರ್ಗವನ್ನು. |

**Search (the hero's centre).** A white 60 px field (`--r-md`, `--e-4`, magnifier inside, `role="combobox"`) with the placeholder "Try “A245”, “HoD” or “Aryabhata”". It matches rooms (LAB, CLASSROOM, OFFICE, HALL, LIBRARY, AMENITY, REFUGE) whose name in either language, room number or aliases contain the typed text, case-insensitively, and lists at most 6 in a white listbox under the field: name, then "A245 · Second floor". ↑/↓ move, Enter opens, Esc closes. Choosing a room goes to `navigator.html?to=<code>`; the navigator then asks where the visitor is and never assumes a start (§7.3.2). With no match the list shows "No room matches that. Try a room number." Under the field, category chips (48 px, on-navy chips): Classrooms & halls · Offices & library · Washrooms; each fills the list with that kind. (The drawing has no laboratories, so there is no Labs chip.) Then a crimson-outlined button "Emergency? Find the nearest exit" → `navigator.html?emergency=1`.

**Live route preview** (white card, `--r-lg`, `--e-4`, padding 20 px): the three floor plates (§7.1.1 projection, compact) with the route from `G_ENTRANCE` (the accessible ground entrance at the lift lobby) to the chosen 2F destination computed on the device (`/lib/router.js`, standard profile, empty live state), drawn in the §8.7 ribbon style with a dashed riser between floors, the start dot and the destination pin; `role="img"` with a spoken summary. Below: "{d} m · about {min} min · via {connector}" and four destination chips (Class Room · A245, H.O.D · A239, Aryabhata Seminar Hall · Semr-Adm, Drawing Hall) linking to `navigator.html?from=G_ENTRANCE&to=<code>`; hover or focus previews that route. The start is a manual `from`, never `qr`. If the graph cannot be loaded the picture is replaced by "Live preview unavailable. The navigator still works offline once opened."

#### 7.1.1 Floor-stack explorer (2.5D)

Section title "Explore the Administrative Block", lead "The second floor is drawn from the official CAD plan (Adm-2Flr). The ground and first floors show only the staircases and the lift until their CAD arrives.", on `--c-slate-canvas` with its faint grid.

- **Projection.** Each plate is the floor's `plan_json` under `matrix(0.9781 -0.1081 0.2079 0.5086 tx ty)` scaled by 0.62 (the Adm-2Flr frame is 1029 × 886 units), stacked at a 170 px pitch (G lowest), with a 12 px slab on its south and west faces. viewBox `-40 -20 1060 760`. A floor badge floats at each plate's west end: "2F · Adm-2Flr" on the second floor, "1F · CAD pending" and "G · CAD pending" on the placeholder floors; ink when selected. Where the full badge would not fit beside its plate (narrow screens), it shows the floor code alone ("2F", "1F", "G") and the floor panel names the CAD status.
- **Plate content.** 2F: the CAD wall mass, rooms in their §3.5 zone tints, the Wait Point with a `--c-refuge` stroke and an upright shield, stair treads, the lift shaft with an X. Placeholder floors: the 2F footprint as a dashed ghost and the stacked stair and lift cores; G adds its exit bars in `--c-exit`. 2F is the selected plate when the page opens.
- **Selection.** A real `role="tablist"` (Ground floor · First floor · Second floor, roving tabindex, ←/→/Home/End) drives the plates, which are `aria-hidden` but clickable. The selected plate rises 16 px (220 ms, `--ease-press`) with a 2 px cobalt edge; others drop to 0.45 opacity, and plates above move up a further 40 px. Fine-pointer hover previews the lift. Reduced motion: instant.
- **Floor panel** (`role="tabpanel"`, white card): the floor name (h3) and, on a placeholder floor, its caption ("First Floor — Stair/Lift Pass-Through (Full CAD Pending)"); the mini-plan (§8, `detail="mini"`); "Rooms on this floor": one row per LAB/CLASSROOM/OFFICE/HALL/LIBRARY/REFUGE node (room-number badge, name, walking distance from the Ground Entrance computed with the shared router, chevron), each linking to `navigator.html?from=G_ENTRANCE&to=<code>`; on a placeholder floor the list reads "No rooms are mapped on this floor yet — only the staircases and the lift."; then the full-width primary "Open this floor →" (`navigator.html?floor=<code>`).
- Below 900 px: tabs, then the stack (max 320 px tall), then the panel.

#### 7.1.2 Made for every visitor

Three white cards on the slate canvas (3 columns at ≥ 900 px, stacked below): hairline border, `--r-lg`, `--e-2`, a 3 px top accent bar, a 44 px icon tile, an h3 and one sentence. Title "Made for every visitor".

| Title (EN) | Body (EN) | Icon | Accent |
|---|---|---|---|
| Step-free when you need it | Switch to step-free and the route uses the lift, never a stair or a step — and it tells you which rooms sit behind steps. | `wheelchair` | `--c-access` |
| Ask in English or ಕನ್ನಡ | Say "Where is A245?" or "Staff room ellide?" and hear the way spoken back. | `mic` | `--c-route` |
| The safest way out | In an emergency the map leads you down and out, around smoke and blocked corridors — even offline. | `exit-run` | `--c-exit` |

#### 7.1.3 Footer

Deep slate-navy (`.surface-dark`), 48 px padding, three columns (stacked on mobile):

1. **Institution.** "Bapuji Institute of Engineering & Technology (BIET), Davangere · Dept. of Computer Science & Engineering" and "Smart Indoor Wayfinding and Safe Emergency Route Planning".
2. **In an emergency.** `tel:` links 112 · 101 · 108 (icons `#F87171`), plus campus security when `/api/config` provides it.
3. **Links.** Open map · Emergency exit, then a small muted "Staff: print location plaques" (`qr-plaques.html`).

A bottom line in `--fs-caption`: "Second floor from the CAD drawing Adm-2Flr.pdf; ground and first floor CAD, east-wing room numbers and safety sign-offs pending verification." (only while `reference_model` is `true`), "In a real emergency, follow staff instructions and posted signage." and the app version, "v2.0.1" (`app_version` from `/api/config`, so installed copies can be checked against the release). No system status or data mode: those are for operators (`/api/health`, §8 of `08`).

### 7.2 Hero background video

```text
HERO_VIDEO_SOURCES = (await api('/api/config')).hero_video_sources   // ordered, may be []
```

| Rule | Behaviour |
|---|---|
| Markup | `<video class="hero-media" muted autoplay loop playsinline preload="none" poster="/media/hero-poster.svg" aria-hidden="true" tabindex="-1" disablepictureinpicture>`. It has no `src` and no `<source>` in the HTML. A sibling `<img class="hero-poster" src="/media/hero-poster.svg" alt="">` always renders underneath, so the hero is complete even if the video element never loads |
| Skip conditions (checked before any source is attached) | `matchMedia('(prefers-reduced-motion: reduce)').matches` · `navigator.connection?.saveData === true` · `navigator.connection?.effectiveType` ∈ {`slow-2g`, `2g`, `3g`} · `HERO_VIDEO_SOURCES.length === 0` · `document.visibilityState === 'hidden'` (retried on `visibilitychange`) |
| Attach | One `<source src type>` is appended per entry, in order. The browser falls through sources it cannot play. Then `video.load()` and `video.play()` are called. A rejected `play()` promise (autoplay policy) leaves the poster showing |
| Failure | The `error` event on the last `<source>` removes the `<video>` element. The poster remains. Nothing is logged to the user |
| Reveal | Video opacity goes 0 → 1 over 600 ms on `playing`, so there is no flash of black first frame. Reduced motion never reaches this point |
| Pause control | A 48 × 48 button at the bottom-right of the hero (secondary style, icon plus `aria-label` "Pause background video" / "Play background video"). It is visible whenever the video is playing (WCAG 2.2.2). The choice persists in `localStorage['bw.heroVideo'] = 'paused'` |
| Off-screen | An `IntersectionObserver` pauses the video when less than 10% of the hero is visible and resumes it (unless the user paused) when the hero comes back |
| Scrim | `.hero::after` is the navy wash at a flat alpha of 0.92 over both media layers, `linear-gradient(145deg, rgba(15,23,42,.92) 0%, rgba(30,41,59,.92) 60%, rgba(23,37,84,.92) 100%)`, with the 48 px grid of `rgba(255,255,255,0.05)` lines on top. Its stops pass the §2 gradient rule (value ≤ 0.33). Text and the cards sit above it. No blur |
| Framing | `object-fit: cover; object-position: 50% 40%`. The poster uses the same framing so the swap is seamless |
| Content brief (for `08` §8) | Slow, steady architectural motion: a dolly along a bright corridor or a campus facade in daylight. No identifiable faces in close-up, no text or logos, no audio track. 10–15 s seamless loop, 1280 × 720, H.264 MP4 ≤ 3.5 MB (CRF 28) and an optional VP9 WebM ≤ 2.5 MB. Licence CC0 or equivalent, recorded under Gate A8 |
| Poster | `hero-poster.svg` (≤ 180 KB), generated from the Adm-2Flr outline: a Swiss line drawing of the three-storey block (the 2F footprint at 0, 3.60, 7.20 and 10.80 m, corner verticals, and the second floor's CAD room outlines on the top plane) in the same plan-oblique projection as §7.1.1, with `--c-wall` lines at 1 px on a `#E2E8F0` ground plane, no colour fills and no text. It reads as a faint architectural texture under the 92 % navy scrim |

### 7.3 Navigator — `navigator.html`

The layouts are in §6.2 (mobile) and §6.3 (desktop). Components:

#### 7.3.1 Search and destination (combobox)

- The field keeps its placeholder "Where to?" whole on every phone from 320 px up. The magnifier sits 10 px in and the input pads 6 px and 4 px. Below 460 px the EMERGENCY EXIT label stacks on two lines inside its 144 × 48 button, which leaves the search pill room. Below 360 px the magnifier is hidden and the input drops to 16 px, the smallest size that keeps iOS from zooming on focus. The clear and mic buttons stay 48 px wide.

- Implements the ARIA 1.2 combobox pattern: `<input role="combobox" aria-autocomplete="list" aria-expanded aria-controls="search-results" aria-activedescendant>` plus `<ul role="listbox" id="search-results">`. Option ids are generated (`opt-0`…`opt-7`); codes are kept in `data-code`.
- Searching is local and instant, using the graph in memory and the same ranking as `GET /api/nodes` (`06` §4.5). Transit-only corridor and stair nodes are excluded unless the query names them. At most 8 results.
- Option layout (min 56 px tall): type icon (24 px) · name in the active language (600) · secondary line "A245 · Second floor · 31 m away" in muted `--fs-small`. Distance is the straight walking distance from the current start when a start exists.
- Keyboard: ↓/↑ moves through options, Enter selects, Esc closes and then clears, Tab leaves. Typing "245" finds Class Room A245; "247" and "248" both find Class Room A247 & A248. Kannada script and Latin "Kanglish" are both matched.
- **Quick chips** (peek state and empty results): **Washroom** (`to_any` = the codes of every `AMENITY` node in the building), **Lift** (`to_any` = every `LIFT` node), **Department Office** (`to: 2F_HOD_A239`, H.O.D A239), and **Nearest exit** (calls `POST /api/evacuate` as a preview and draws the route in exit-green; it does not enter emergency mode). Desktop sidebar (≥ 900 px): the chips wrap (`flex-wrap: wrap`, 8 px gap) and show their full labels. Mobile (< 900 px): one row of concise labels, "Washroom" · "Lift" · "H.O.D." · "Exit" (KN "ಶೌಚಾಲಯ" · "ಲಿಫ್ಟ್" · "ಮುಖ್ಯಸ್ಥರು" · "ನಿರ್ಗಮನ"), each button keeping its full name as `aria-label` and a 48 px touch target; the row scrolls sideways inside the 136 px peek with a soft right-edge fade (`mask-image`, ink to transparent) and never grows taller.
- Empty state: "No match for "{q}". Try a room number like A245, or a name like Aryabhata."

#### 7.3.2 Start location

- **Start row** at the top of the sheet or sidebar. Verified: a cobalt location icon, "You Are Here (QR Verified)", the node name, and a muted line "Scanned just now". After 10 minutes this ages to "Scanned 12 min ago · Scan again to update" and the map marker switches to a dashed ring (`04` §8.2). The row is a flex row (`align-items: flex-start; justify-content: space-between; gap: 12px`); **Change start** never wraps or shrinks (`flex-shrink: 0; white-space: nowrap`) and keeps a 48 px target, so only the text column wraps.
- Manual: a muted location icon, "Start: {name}", and the chip "Manually selected".
- No start: "Where are you?" with three 48 px actions: **Scan QR** (§7.3.6), **Choose on map** (the next map tap on a space or node sets the start; banner "Tap your location on the map" with Cancel), and **Pick from list** (QR anchors grouped by floor).
- **Refuge arrival.** When a QR-verified start node has `type = REFUGE`, the sheet opens at *half* with the Refuge card first. It shows the shield icon and "You are at the Designated Wait Point", the text "If you cannot use the stairs, stay here. Send SOS so the rescue team knows where you are.", a full-width **Send SOS** danger button (§7.3.10, `source: "REFUGE"`), and then the normal "Where to?" field. This is the in-app half of the SOS-first plaque variant (§7.4.3).

#### 7.3.3 Route summary and turn-by-turn

- **Summary card.** Title "To {destination name}". Meta line in tabular numerals: "{distance} m · {minutes} min · via {via}". `minutes = max(1, round(eta_s / 60))`. Distance is shown as an integer, `Math.round(distance_m)`. `via` names the first vertical connector, e.g. "Central Staircase" or "Lift". Status chips: "Step-free" (teal) in the accessible profile; "Avoiding crowd at {zone}" (`--c-amber-ink`) when `warnings` include a crowd detour; "Crowded on route" (amber-ink) when the route passes a MODERATE or HEAVY zone with no alternative; "Computed on device" (muted) when `routeSource = local` (offline, timeout, `429` or `5xx`; `02` §6).
- Actions: **Start** (primary; begins step mode at step 1 and follows the steps), **Steps** (opens the list) and an **Audio** switch.
- **Step list** `<ol class="steps">`. Each item has a 24 px icon chosen by the instruction `type`, the instruction text at `--fs-instr` and a distance at the right in tabular numerals. The current step has a 4 px left bar in the route colour, `aria-current="step"` and weight 600. Completed steps are muted. Tapping or pressing Enter on a step pans the map to that step's segment, switching floor if needed.
- **Floating Turn-by-Turn & Audio card** (desktop; on mobile, the sheet's *peek* header). It shows "Step {n} of {N} · {distance}", the current instruction at `--fs-step`, the next step preview in muted text ("Then: {text}"), and controls: Previous, Next, Speak (replay TTS), and an Audio on/off switch. The card is `aria-live="polite"`. Step changes are also mirrored to a visually hidden live region so screen readers announce them once.
- **Floor changes.** When the active step's segment is on another floor, the map switches floor with a 200 ms crossfade (instant with reduced motion) and shows the toast "Now on First floor". Each floor-change point on the map carries a route-coloured chip "↑ 1F" or "↓ G" (§8.7) that can be tapped to switch floor.
- **Reroute.** When a recomputation adopts a new path under the hysteresis rule (`06` §7.3), the toast reads "Rerouted: {reason}. Via {via}, {±Δd} m" (FR-R-08), e.g. "Rerouted: crowd at 2F — 10'0" Wide Corridor Corr-Ad2. Via Staircase A2d, +15 m". The previous path fades out (160 ms) as the new one draws in. When audio is on, the toast text is spoken.

#### 7.3.4 Hazard edit mode (CCTV & Hazards drawer)

- Entered with the drawer's **"Edit hazards on map"** switch. The drawer shrinks to a 120 px strip on mobile (or stays open on desktop), and the map gains a 2 px inset crimson frame and a banner: "EDIT HAZARDS — tap a corridor, staircase, lift or exit to block or unblock it". The scope ribbon stays visible next to it ("SIMULATION — only you see this" or "LIVE CONTROL").
- **Hit targets** (layer `hit`, §8.1):

  | Target | Element | Hit geometry |
  |---|---|---|
  | Corridor, doorway, steps or ramp edge | `<path data-kind="edge" data-code="E03">` along the edge polyline | 22-unit transparent stroke (`pointer-events: stroke`) |
  | STAIRS edge | The stair core rectangle on both connected floors | Rect fill. A tap opens a 2-option chooser ("G ↔ 1F", "1F ↔ 2F") when the core serves two flights on this floor |
  | LIFT edges | Lift shaft rect | Rect. A tap toggles both `LIFT` edges touching this floor |
  | EXIT / ENTRANCE node | `<circle data-kind="node" data-code="G_EXIT_STAIRS_E">` | r = 18 units |

- A tap toggles the target's blocked state. A blocked target renders immediately in the hazard style (§8.8). An Undo toast stays for 5 s: "Blocked {target name} · Undo".
- **Hazard type** for new blocks comes from a segmented control in the strip: Smoke · Fire · Blocked (default Blocked). Lift targets always use `OUT_OF_SERVICE`.
- **Simulation scope.** Changes apply at once to this browser's `sim` state.
- **Live scope.** Changes are *staged*. A bar shows "{n} unpublished changes", **Discard** and **Publish to everyone** (danger). Publishing opens a confirmation dialog: "Publish {n} hazard changes? Every user of the navigator will be rerouted, and smoke or fire hazards will show an evacuation banner." On confirm it sends `PUT /api/hazards` with the full resulting set. Success toast: "Published · state version {v}". If the server answers `503 DB_UNAVAILABLE`, a danger toast reads "Not saved — database unavailable. Hazards were NOT published." and the changes stay staged.
- **Keyboard and screen-reader alternative.** The drawer's "Blocked elements" list groups every blockable target by floor as checkboxes, with a filter field. It is equivalent to map tapping.
- Leaving edit mode (switch off, Esc, or closing the drawer) never discards staged live changes silently. With unpublished changes, the dialog offers "Publish", "Discard" or "Keep editing".

#### 7.3.5 Floor pills and map controls

- Floor pills form a floating floor switcher: one white card (hairline border, `--e-2`, `--r-md`, 4 px padding) holding a vertical stack ordered by level, highest on top, "2F / 1F / G", like a lift panel. Each floor button is 48 × 48 with a `--c-control-border` outline. The active floor is ink-filled with white text. Indicators, which do not replace text: a 6 px cobalt dot at the top-right when the route uses that floor, a cobalt ring when the start is on that floor, and a crimson corner triangle when an active hazard is on that floor. Each pill's accessible name spells the indicators out, e.g. "First floor, route continues here, hazard active".
- Map controls (desktop: zoom in, zoom out, fit floor; all sizes: recentre on You Are Here) are 48 px white circular buttons with a hairline border and `--e-2`.
- Fit (first load, floor switch, `0` and the fit button) frames the building outline plus 44 units inside the unobstructed canvas. Desktop insets are 24 px at the top, bottom and left and 96 px at the right, so the floor switcher and map controls never cover a room. On desktop the top inset also clears the building pill and the ribbons, and while the step card shows, the bottom inset clears the card (the fit is recomputed when the card appears or goes, keeping any zoom the visitor chose). A new route that would need less than 1.25× fit to frame shows the whole floor instead of a view centred on the route, so no room at the edge slides under an overlay. Mobile insets clear the search bar and any banners at the top, 72 px at the right and the peek sheet plus 76 px at the bottom, so the compass and scale bar never touch a room.
- Gestures: one-finger drag pans, pinch zooms, double-tap zooms 2× about the tap point, and the mouse wheel zooms about the cursor. Zoom is clamped to [fit, 6× fit]. Pan is clamped so at least 25% of the building stays in view.
- Keyboard, when the map region has focus (`tabindex="0"`, `role="region"`, `aria-label="Floor plan, {floor name}"`): arrows pan 10% of the view, `+`/`−` zoom, `0` fits. The SVG itself is `role="img"` with an `aria-labelledby` summary that is kept current, e.g. "Second floor plan. You are at Corridor Corr-Ad1 – Lift lobby. Route to H.O.D A239, 13 metres." Every map interaction also has a list-based equivalent (search, location picker, step list, hazard list), so nothing depends on pointing.

#### 7.3.6 QR scanner

- A full-screen dialog on mobile and a 480 px dialog on desktop. It loads `html5-qrcode` on demand (`02` §4.1) and uses the rear camera (`facingMode: "environment"`), 10 fps, `qrbox` 240 × 240.
- Viewfinder: the camera feed fills the dialog with a dark scrim, `rgba(15,23,42,0.55)`, outside a 240 × 240 window marked by four white 3 px corner brackets. The instruction "Point your camera at the QR plaque" sits above the window. Below are a torch switch (only when the track reports torch capability), **Enter code instead**, and **Cancel**.
- Success: `navigator.vibrate(30)` where supported, a 300 ms exit-green check animation (or an instant check with reduced motion), then the dialog closes and the verified start is applied in place (`04` §8.3).
- Rejected payload: an inline error under the window, "Not a BIET wayfinding QR code", and scanning continues.
- Camera denied or unavailable: the panel reads "Camera access is off. You can type the code printed under the QR (for example G_ENTRANCE) or pick your location from the list." It offers the manual code field (combobox over QR-anchor codes and names) and Pick from list.

#### 7.3.7 Voice panel

- Openers: the mic FAB (mobile, 56 × 56, cobalt fill, white icon) and the mic button inside the search field (desktop and mobile). The panel is a sheet on mobile and a 400 px popover anchored to the search field on desktop.
- States, defined fully in `06` §3: **idle** (examples plus language toggle), **listening** (a pulsing ring around the mic and the live interim transcript in muted italic-free text; reduced motion shows a static ring and the word "Listening…"), **thinking** (≤ 300 ms, spinner text "Understanding…"), **answer** (an answer card with text in the active language plus action buttons such as "Show route" and "Speak again"), **error** (a message plus "Type instead").
- **Type instead** is a text input that always works and feeds the same intent engine.
- Example chips (tap to run): "Where is classroom A241?" · "Staff room ellide?" · "HoD room ge route torsi" · "Wheelchair way beku" · "Emergency exit yavdu?" · "What is the placement of this college?"
- Knowledge answers (for example placements) render as a compact fact table with a provenance line in `--fs-caption` muted, e.g. "Source: BIET Training & Placement cell, 2026 batch (figures pending T&P sign-off)" (`06` §5).
- The first time the mic is used, a one-line disclosure appears: "Your browser's speech service may process audio online. Nothing is stored by this app." (`06` §3.4).

#### 7.3.8 Emergency mode

| Aspect | Specification |
|---|---|
| Entry | The **EMERGENCY EXIT** button (one tap, no confirmation), `?emergency=1`, the voice intent "emergency exit", or "Evacuate now" on the incident banner |
| Banner | A persistent crimson banner with white 700 text: "EMERGENCY — Do not use lifts · Follow the green route". It cannot be dismissed |
| Map | Labels for ordinary rooms are hidden. Exits, refuges, stairs, You Are Here and hazards stay visible. The evacuation route is exit-green 7 px over a white 11 px casing with chevrons. Blocked elements are crimson. The lift is drawn with a crimson ✕ |
| Sheet/sidebar | Opens at *half* (mobile). Shows the target ("To Central Staircase (ground exit) · 55 m · about 1 min"), the step list at 20 px, and an action block: **SOS** (danger, full width, 56 px), then `tel:` buttons "Call 112", "Fire 101", "Ambulance 108" (secondary, 3 columns, each a 56 px tile with the phone icon above its label so the longest label fits a third of the card), plus "Campus Security" when configured |
| Speech and progress | With audio on, the current step is spoken on entry and again whenever the step changes. There is no indoor GPS, so progress is user-driven: a 56 px **Next** button sits in the thumb zone, and scanning any plaque on the way jumps to the matching step (or recomputes from there). "Auto-advance" (FR-E-07) means the next instruction is spoken automatically as soon as the step advances, without pressing Speak |
| `NO_SAFE_ROUTE` | A full-screen shelter card (§7.3.9) replaces the route summary |
| After arrival | The sheet header shows one short status title, "At Safe Exit · Assembly Point A" (KN "ಸುರಕ್ಷಿತ ನಿರ್ಗಮನದಲ್ಲಿ · ಒಟ್ಟುಗೂಡುವ ಸ್ಥಳ A"); the full instruction ("You are out. Go to {assembly_point}.") appears once, inside the card, never again in the header. One full-width exit-green button, "✓ I am safe — exit emergency mode" (check drawn as an SVG icon), replaces the separate **I am safe** and exit buttons of v1; its label uses `text-wrap: balance` so no word is left alone on a line. While the sheet is open, an EXIT chip is drawn only when it lies wholly inside the unobstructed map (below the search bar and the emergency banner, above the sheet, measured from their rendered heights); otherwise it is left out, never cut by the banner. The You Are Here start stays at least 64 px below the banner |
| Exit | That single button opens a dialog: "Leave emergency mode? Only do this when you are safe." Buttons: **Stay in emergency mode** (default focus) and **I am safe, exit** (`04` §7.8) |

#### 7.3.9 Shelter card (`NO_SAFE_ROUTE`)

- **REFUGE variant.** A white card with an 8 px `--c-refuge` top bar. Title "Go to Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)" with the shield icon. A reason line: "No step-free exit is reachable from here" (`NO_ACCESSIBLE_EXIT`) or "All exits are blocked" (`ALL_EXITS_BLOCKED`). The route to the refuge is drawn in `--c-refuge` on the map. Protocol steps come from `04` §7.6 (numbered, `--fs-body-l`). The SOS block (§7.3.10) is prefilled with `source: "NO_SAFE_ROUTE"`.
- **IN_PLACE variant.** An 8 px crimson top bar. Title "Shelter in place". The protocol is a checklist (close the door, seal gaps, signal from the window, stay low, call 112), and the SOS block comes first.
- Both variants read their content aloud when audio is on and keep the emergency call buttons visible.

#### 7.3.10 SOS

- **One tap sends.** Pressing **Send SOS** immediately sends `POST /api/rescue-alerts` with: a new `client_ref`; the current start node (or the refuge node on a REFUGE route); `source`; `people_count` 1; `needs` = `["WHEELCHAIR"]` in the accessible profile, otherwise `[]`; and an empty message. Nothing gates the first send.
- **Inline details** (optional, shown on the shelter card and after the first send): needs chips (Wheelchair · Injury · Smoke exposure · Medical · Other), a people stepper (1–500, 48 px buttons) and a message field (≤ 280 characters with a counter). If the user edits these *before* the first send, they travel with that send. *After* a send, **Send update** posts a follow-up alert (new `client_ref`) whose message starts with "Update to {reference}: ". The admin queue labels such alerts "Follow-up to {reference}".
- **Result states.** Sent: an exit-green check, "Rescue team alerted", and the reference in 28 px monospace (`SOS-261212-K7QX`), followed by the server's `message_en` or `message_kn`. Queued: a clock icon, "Saved — will send automatically when you are back online", and the pending reference "will appear here". Rate-limited (`429`): "Too many SOS requests from this network. Call 112 now." with call buttons. The alert stays queued and is sent again after the server's `Retry-After` time. Error: "Could not send. Call 112 now." The request also stays queued.
- The SOS button never shows a spinner without text. While sending it reads "Sending SOS…".

#### 7.3.11 Banners and ribbons (priority order; at most two banners visible, ribbons always)

| Priority | Kind | Style | Text (EN) |
|---|---|---|---|
| 1 | Emergency mode | Crimson fill, white text | EMERGENCY — Do not use lifts · Follow the green route |
| 2 | Live incident (`incident.active`) | Crimson-50 fill, crimson 2 px left bar, ink text, **Evacuate now** exit button | Fire alert: Smoke — Central Staircase (by the Lift). Evacuate now. |
| 3 | Offline | Amber-50 fill, amber-ink border and text | Offline — showing last known hazards |
| 4 | Stale server state (`stale: true`) | Amber-50, amber-ink | Live updates delayed — showing last known conditions |
| 5 | QR age (> 10 min) | White, cobalt left bar | Your position was scanned {n} min ago. Scan a nearby plaque to update. |
| — | Ribbon: Simulation | Cobalt-50 fill, cobalt text, 32 px tall, in the drawer header and at the top edge of the map | SIMULATION — only you see this |
| — | Ribbon: Live control | Crimson fill, white text | LIVE CONTROL — changes affect everyone |
| — | Badge: Demo | Ink outline chip at the top-left of the map | DEMO |

#### 7.3.12 CCTV & Hazards drawer

The drawer is 420 px on the right on desktop and on mobile a sheet from 72 px below the top of the screen (like the full bottom sheet), so the EMERGENCY EXIT button above it never covers the drawer's close button; there it layers just above the banners and strips (z 51) and below dialogs and toasts. Sections are collapsible `<details>` elements, open by default in this order:

1. **Webcam AI people counter.** A **Start webcam AI** button (secondary). A 16:9 preview with person boxes (2 px cobalt rectangles plus a "person 87%" label chip). Count readout ("People in view: 4 · smoothed 3.6 · 72% (HEAVY)", `06` §6.4). A target zone `<select>` (default `CAM-02`). A saturation count slider (2–20, default 5, "Count that means 100% crowded"). The privacy note "Video is analysed on this device only. Nothing is uploaded." (`06` §6). **Stop** releases the camera and restores the zone's earlier value (`06` §6.7). Closing the drawer does not stop the counter: a chip stays at the top-left of the map, below the DEMO badge, reading "Webcam AI on · CAM-02 · 60%" with a **Stop** button (48 px target), so the camera is never left running unseen.
2. **Camera zones** `CAM-01…CAM-04`. One row per feed: name, `<input type="range" min="0" max="100" step="5">` with visible value "80%", a level chip (CLEAR / MODERATE / HEAVY, as text) and a source chip (Simulated / Webcam AI / Manual). `aria-valuetext="80 percent, heavy crowd"`.
3. **Hazards.** Preset chips (12, `03` §9) as toggle buttons with `aria-pressed`. The "Edit hazards on map" switch (§7.3.4). The list of active blocked elements with remove buttons. **Clear all** (live scope opens a confirmation).
4. **Live control (safety officers).** An admin key field (`type="password"`, show/hide toggle, `autocomplete="off"`) with **Verify**, and a scope segmented control: Simulation | Live. Live is enabled only after a successful verify. The rescue alert queue lists OPEN and ACKNOWLEDGED alerts, newest first. Each card shows the reference, location, needs chips, people, message and age, plus **Acknowledge**, **Resolve** and **Cancel** (Cancel and Resolve each ask for confirmation).
5. Footer: **Reset simulation**, which clears all `sim` overrides.

### 7.4 QR plaques — `qr-plaques.html`

#### 7.4.1 Screen UI (not printed)

- A toolbar card with:
  - a building filter (a select built from `/api/buildings`; the default building first, demo buildings listed separately under "Synthetic demo buildings" and never mixed into the default set);
  - floor checkboxes built from the selected building's floors (no hard-coded list) and Select all / none;
  - an **unchecked** toggle "Include Refuge / Wait Point SOS plaque (2F_WAIT_POINT)" — the label names the selected building's refuge codes; when on, every refuge of the selected floors adds the SOS-first variant (§7.4.3);
  - a "Base URL" field (defaults to `window.location.origin`, FR-P-04), validated as an `https:` origin (or `http:` for localhost with the warning below);
  - an "Include installer index" switch;
  - a count ("5 plaques selected" for `CSE_BLOCK` with all floors; "6 plaques selected" with the SOS toggle on);
  - **Print plaques** (primary).
- **Local-origin warning** (FR-P-03): when the base URL host is `localhost`, `127.0.0.1`, ends in `.local`, or is a private IPv4 range (`10/8`, `172.16/12`, `192.168/16`), a crimson-50 banner shows "These QR codes point to {host}, which phones on campus cannot reach. Set the Base URL to the public site before printing." The Print button then opens a confirmation dialog first.
- Preview: plaques rendered at 40% scale in a responsive grid. Each preview is labelled with its code.

#### 7.4.2 Standard plaque (A4 portrait, 210 × 297 mm)

`@page { size: A4 portrait; margin: 0 }`. Each plaque is one `<section class="plaque">` that is exactly 210 × 297 mm, with `break-after: page` and a 12 mm safe margin. Units are millimetres and points so the print is exact.

```text
┌──────────────────────────────────────────────┐ ← 0
│██ BIET DAVANGERE · DEPT. OF CSE       ┌────┐ │ header band 24 mm, ink #0F172A, white 11 pt 700 tracking .08em
│██ Smart Indoor Wayfinding             │ 2F │ │ floor badge 20 × 20 mm, white fill, ink 26 pt 700
├──────────────────────────────────────────────┤
│ YOU ARE HERE                                 │ 10 pt 700 uppercase, cobalt
│ Corridor Corr-Ad1 – Lift lobby               │ 30 pt 700 ink (max 2 lines; 26 pt if longer)
│ ಕಾರಿಡಾರ್ Corr-Ad1 – ಲಿಫ್ಟ್ ಲಾಬಿ                    │ 18 pt 600 ink (Noto Sans Kannada)
│                                              │
│               ┌──────────────┐               │
│               │   QR 80 mm   │               │ ECL H, quiet zone 4 modules (white)
│               │              │               │ modules ink #0F172A on white
│               └──────────────┘               │
│   Scan with your phone camera to see where   │ 13 pt 500
│   you are and get directions.                │
│   ಫೋನ್ ಕ್ಯಾಮೆರಾದಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ — ನೀವು ಎಲ್ಲಿದ್ದೀರಿ   │ 12 pt (KN)
│   ಎಂದು ನೋಡಿ, ದಾರಿ ಪಡೆಯಿರಿ.                       │
│ ┌──────────────────────────────────────────┐ │
│ │ mini plan window, 182 × 51 mm at 1:385    │ │ walls 0.5 pt, YAH marker + label,
│ │ ● YOU ARE HERE      N↑  0──5 m           │ │ exits, refuge, stairs, lift
│ └──────────────────────────────────────────┘ │
│ ▌IN AN EMERGENCY                              │ crimson 3 mm left bar
│ ▌Nearest exit: Central Staircase (ground exit)│ 12 pt, exit icon in --c-exit
│ ▌via Central Staircase · about 7 m + 2 floors │
│ ▌Do not use the lift · Call 112 · Fire 101    │
│ ▌· Ambulance 108 [· Campus Security …]        │
│ 2F_CORR_AD1_LIFT · wayfinding.bietdvg.edu ·   │ 6.5 pt muted monospace, −0.02em tracking: one line on paper (the sketch wraps); "Install: centre 1.30 m above floor" never breaks
│ Install: centre 1.30 m above floor            │
└──────────────────────────────────────────────┘ ← 297 mm
```

- **QR.** `QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'H', margin: 4, color: { dark: '#0F172AFF', light: '#FFFFFFFF' } })`. The payload is `${baseUrl}/navigator.html?qr=${encodeURIComponent(code)}`. The SVG is injected as markup created by the library, sized to 80 mm plus the quiet zone. Below the QR, `--fs-caption` text prints the short URL without the scheme, so the plaque still works without a camera.
- **Emergency strip.** Computed at print time with the router (`evacuate`, standard profile, no hazards) from the plaque's node. It names the target exit, the first vertical connector and the rounded distance. On floors with a refuge it adds "Refuge: Designated Wait Point (for those who cannot use stairs)".
- **Mini plan.** A 182 × 51 mm window of the plaque's floor at 1:385 (2.6 mm per metre, so 5 m = 13 mm), centred on the plaque's anchor and kept inside the floor outline (the Adm-2Flr floor is too deep to show whole at a readable scale; the emergency strip names the exit). Rendered with the §8 renderer at `detail="print"`: walls 0.5 pt and 0.35 pt, no fills except refuge tint and exits, room numbers at 7 pt, a YAH marker (5 mm cobalt dot with white ring and "YOU ARE HERE" label, placed beside the dot where it touches no door swing, fixture or room number: right, above, left, then below), and a north arrow plus 5 m scale bar. An exit at the plaque's own position gets no EXIT chip under the YAH marker (its strip line reads "This is an exit"). Orientation is plan-north-up. The installation walk (`08` §6.4) checks that it reads correctly from the mounting position.
- Colour: apart from the white header text on its band, all text and every QR module are ink on white, so the plaque prints correctly in greyscale. Cobalt, exit-green, refuge-brown and crimson are accents only.
- Print colour: `.plaque { print-color-adjust: exact; -webkit-print-color-adjust: exact }`. Without it, a browser with "Background graphics" switched off drops the header band and floor badge fills, and the white header text disappears. The print procedure still switches that option on (`08` §6.2).

#### 7.4.3 SOS-first refuge variant (`2F_WAIT_POINT`)

Same grid and the same QR payload (`?qr=2F_WAIT_POINT`; the app then opens the Refuge card, §7.3.2). Every node with `is_refuge = 1` gets this variant. The changes:

- The header band is `--c-refuge` (white text 5.02:1) and reads "DESIGNATED WAIT POINT · AREA OF RESCUE ASSISTANCE".
- The title block is replaced by: "If you cannot use the stairs during an emergency, **stay here**." (26 pt), then "Scan to send an SOS with your exact location." (18 pt) and the Kannada equivalents.
- The QR is 90 mm and sits directly under the title, above everything else.
- A protocol box (12 pt, numbered): 1 Wait inside the marked zone, clear of the walkway. 2 Scan the code and press **Send SOS**. 3 Call 112 and say "Administrative Block, second floor, Wait Point by the Central Staircase". 4 Stay where rescuers can see you and signal to them.
- The mini plan is omitted. The emergency strip lists 112 · 101 · 108 and campus security if configured.

#### 7.4.4 Installer index page (optional, first printed page)

Title "QR Plaque Installation Checklist — {building short name}", the print date and the base URL, then a table: done box (an empty 5 mm square drawn with a CSS border) · # · Code · Plaque title · Floor · Mounting position (`03` §5.7) · Height (1.30 m, or 1.20 m for lift plaques) · Installed by / date (blank lines). Printed in 10 pt, repeating the header row on each page (`thead { display: table-header-group }`).

## 8. SVG architectural floor-plan rules

One renderer (`common.js → BW.buildFloorSVG`, loaded by all three pages, `02` §4.1) draws every plan: the navigator map, the landing explorer's detail mini-plan, and the plaque mini-plan. It takes `detail ∈ {"full", "mini", "print"}`. Geometry comes only from `floors.plan_json` (`03` §6) and node coordinates. Nothing is hand-drawn per floor.

### 8.1 Layer stack (bottom → top)

```html
<svg class="plan" viewBox="0 0 1000 520" role="img" aria-labelledby="plan-desc">
  <defs> hatch-45, chevron marker, symbols </defs>
  <g id="plan-root" transform="…portrait rotation (§8.6)…">
    <g data-layer="ground">      … </g>   <!-- 0 static -->
    <g data-layer="spaces">      … </g>   <!-- 1 static -->
    <g data-layer="circulation"> … </g>   <!-- 2 static -->
    <g data-layer="crowd">       … </g>   <!-- 3 dynamic -->
    <g data-layer="walls">       … </g>   <!-- 4 static -->
    <g data-layer="openings">    … </g>   <!-- 5 static -->
    <g data-layer="fixtures">    … </g>   <!-- 6 static -->
    <g data-layer="hazards">     … </g>   <!-- 7 dynamic -->
    <g data-layer="route">       … </g>   <!-- 8 dynamic -->
    <g data-layer="markers">     … </g>   <!-- 9 dynamic -->
    <g data-layer="labels">      … </g>   <!-- 10 dynamic: counter-scaled -->
    <g data-layer="hit">         … </g>   <!-- 11 interaction targets, transparent -->
  </g>
</svg>
```

| # | Layer | Content | Style |
|---|---|---|---|
| 0 | `ground` | Drafting grid, exit thresholds, slab extrusion and its shadow | Grid (`detail="full"` only): minor lines every 50 units in `#B6C2D1`, major every 250 units in `#94A3B8`, 1 px non-scaling, over a 3000 × 2520-unit field around the plan, on the blueprint-slate `--zone-canvas`. Exit thresholds (`full`, `mini`): a `--zone-exit` pad outside each exit door, twice the door width by 14 units, with a 1 px `#10B981` edge. Slab (`full`, `mini`): the outline's side faces offset (8, 8) units (`mini`: (10, 10)) towards the screen's south-east, filled `--zone-slab` with a 0.75 px `#64748B` edge, the east face darkened by 8 % ink; beneath it a three-step drop shadow (ink at 6 %, 5 % and 3 %, offsets growing to (17, 20) units). In portrait the offsets turn with the plan so the extrusion still falls to the screen's south-east. Nothing in print |
| 1 | `spaces` | Building outline fill, then one `<rect>` per space, then the inner edges | Screen: outline `#FFFFFF`, each space its zone tint (§3.5), SERVICE adds `url(#hatch-45)`, and each tinted room gets its 1.5 px inner edge inset 3 units. Print: rooms `#FFFFFF`, FOYER `#F8FAFC`, REFUGE `--c-refuge-50`, SERVICE hatch. The selected destination space gets `--zone-selected` (§8.10) |
| 2 | `circulation` | `bw-plan/1`: corridor rect and centreline ticks. `bw-plan/2`: nothing is filled here (the slab under every room is already the corridor tint, §8.3.1); the layer only carries the corridor-id labels' anchors | Fill `--zone-corridor` (print `--c-corridor`). Ticks `--c-guide`, 1.25 px, `stroke-dasharray: 3 9`, round caps, non-scaling. Hidden at `detail="print"` |
| 3 | `crowd` | Density bands per feed (§8.8) | — |
| 4 | `walls` | `bw-plan/1`: outline polygon and every space rect as strokes. `bw-plan/2`: the CAD wall mass `walls_d` as one filled path, the structural columns on top, the window glazing over the walls | `bw-plan/1`: `--c-wall`, outline **3 px**, partitions **1.5 px**, non-scaling. `bw-plan/2`: §8.3.1 |
| 5 | `openings` | Door cuts, door leaves, swing arcs, exit bars | §8.3 |
| 6 | `fixtures` | Stair treads and arrows, lift shaft, ramp, foyer steps, WC symbol (geometry only; their text labels live in layer 10) | §8.4 |
| 7 | `hazards` | Blocked edges and nodes, incident markers | §8.8 |
| 8 | `route` | Casing, route line, chevrons, floor-change chips, completed-part overlay | §8.7 |
| 9 | `markers` | Exit chips, refuge shields, camera chips, destination marker, You Are Here | §8.9 |
| 10 | `labels` | Room numbers and names, stair and lift names, fixture labels (UP, RAMP 1:12, 3 STEPS), service labels | §8.5 |
| 11 | `hit` | Transparent targets: spaces (always), nodes (start-picking mode), edges (hazard edit mode only) | `fill: transparent` or `stroke: transparent`, `pointer-events: all` on the active set, `none` on the rest |

Static layers (0, 1, 2, 4, 5, 6) are built once per floor and cached as a `DocumentFragment` (`02` §4.3). Dynamic layers are cleared and rebuilt only when their slice of state changes.

`<defs>`:

- `hatch-45`: a `patternUnits="userSpaceOnUse"` pattern 6 × 6 with a single diagonal line, `--c-guide`, 0.75 px.
- `hatch-crowd`: the same at 45° with 8 × 8 spacing, crimson at 0.5 opacity.
- `chev`: a route chevron path, 8 × 8 units.

All `<defs>` ids are prefixed `bw-` (`bw-hatch-45`) so two plans on one page (landing mini-plan, plaque previews) do not collide. Each instance appends its own suffix, e.g. `bw-hatch-45-mini`.

### 8.2 Element identity: `data-code`, never `id`

- Every element that represents a graph entity carries `data-code` and `data-kind`. Node codes appear on markers and hit circles. Edge codes appear on hazard and hit paths and on route segments. Space ids appear as `data-space`, and as `data-code` too when the space links to a node.
- Node codes can begin with a digit (`2F_CLASSROOM_A241`), which is invalid as a CSS `#id` selector without escaping and risks collisions across floors and building prefixes. Selection therefore always uses `plan.querySelector('[data-code="' + CSS.escape(code) + '"]')`.
- Floors are `<g data-floor="1F">`. Building prefixes stay inside the code (`ME_G_ENTRANCE`), so selectors never need a building qualifier.
- HTML `id`s are used only for fixed page furniture (`#plan-root`, `#search-results`, `#plan-desc`) and generated ARIA option ids.

### 8.3 Walls, line weights and door openings

| Line | Weight (screen px) | Colour | Notes |
|---|---|---|---|
| Outer walls (outline) | 3 | `--c-wall` | `vector-effect: non-scaling-stroke`. Weight stays constant at every zoom. The slab extrusion of §8.1 sits under it |
| Partitions (space rects) | 1.5 | `--c-wall` | Same |
| Door leaves | 1.0 | `--c-wall` | — |
| Swing arcs, treads, hatch, guides | 0.75 | `--c-detail` / `--c-guide` | Decorative. Contrast below 3:1 is acceptable because they carry no information on their own |
| Print (`detail="print"`) | 0.5 pt / 0.35 pt / 0.25 pt | Same colours | Converted to `mm` by `qr-plaques.css` |

**Door cut algorithm** (for each `doors[]` entry, after walls are drawn):

1. Opening segment: centred on (`x`, `y`) along the wall direction (`orient` h → horizontal, v → vertical), length `w`.
2. Draw the cut: a `<line>` over that segment with `stroke = --zone-corridor` and `stroke-width` 5 px (non-scaling; print 1.6). The stroke is wider than the 3 px wall, so the wall is fully erased with no anti-aliasing seams. Doors on the outline are all exits or the entrance, so they are cut in `--zone-exit`, which matches the emerald threshold outside and the foyer inside.
3. Door leaf (`swing` ≠ `none`): a 1 px line from the hinge end, perpendicular to the wall, length `w`, pointing into the room (`in`) or into the corridor or outside (`out`). The hinge is at the west end for `orient` h and the north end for `orient` v. Double doors (`w ≥ 30`) get two half-leaves hinged at both ends.
4. Swing arc: a quarter circle with radius equal to the leaf length, from the leaf tip to the far end of the opening. 0.75 px `--c-detail`, `fill: none`.
5. Exits (`exits[]`): a 4 px `--c-exit` bar along the opening on the outside face, plus an exit chip in `markers` (§8.9). The foyer opening (`swing` none, `w` 120) has no leaf and no arc.

#### 8.3.1 CAD plans (`bw-plan/2`)

A `bw-plan/2` floor is drawn from the geometry extracted from the CAD drawing (`03` §6.1), so nothing is stroked from room rectangles:

| Element | Drawing |
|---|---|
| Slab | The concave `outline` filled `--zone-corridor`: every interior area that is not a room reads as circulation. The courtyard is outside the outline and shows the canvas |
| Rooms | Each space as its polygon (`pts`) or rect in its §3.5 zone tint, then the same shape stroked 1.5 px (non-scaling) in the zone's edge colour, so a coloured rim shows inside the wall. `SERVICE` spaces (UPS, Electrical Room) add `bw-hatch-45`. The UPS bay open to the library keeps a 1 px dashed `--c-detail` line on its open side. The Wait Point zone (`zone: 1`) is `--zone-refuge` with a 1.5 px dashed `--c-refuge` rim and no walls |
| Walls | `walls_d` filled `--c-wall` with `fill-rule: evenodd`; door openings are the gaps the CAD leaves. Print: ink |
| Columns | Every `columns[]` rect filled `--c-ink` (print ink), so the structural grid reads like the red columns of the CAD, including the free-standing grid in the library |
| Windows | Each `windows[]` run: a 1.6 px white line along the wall centre with a 0.6 px `--c-detail` glazing line over it (non-scaling) |
| Doors | Leaf (1 px `--c-wall`) and quarter swing arc (0.75 px `--c-detail`) drawn into the room on the `into` side, hinged at the opening's start (west end for `h`, north end for `v`); openings of 1.8 m (18 u) and more get two half-leaves. The CAD gives no swing direction, so this is a drawing convention |
| Stairs | The core rect and, for curved landings, the area inside `landing_d` filled `--zone-stair`; the CAD treads at 0.75 px `--c-detail`; the flight divider filled `--c-wall`. Staircase A2d adds its printed "UP" label at `up_at` and the caption "staircase A2d · 18.98 m²" |
| Steps | The drawn lines at 1 px ink over a `--zone-stair` band, with the fixture label "STEPS" (level change unverified, Gate A1) |
| Lift | Shaft filled `--zone-lift` (indigo-50), 1.5 px ink outline, both diagonals at 0.75 px |
| Fixtures | `fixtures.lines` (duct rungs, WC cross marks) at 0.75 px `--c-detail`; the 16 px `wc` icon in a toilet space when it fits |
| Title | The CAD title "Computer Science Department · Second Floor" at its CAD position in `--c-muted`, 12 px screen size, `detail="full"` only |

**Placeholder floors** (`is_placeholder: true`): the 2F `outline` drawn as a ghost (fill `--zone-canvas` at 60 %, 1.5 px dashed `--c-detail` edge, no slab shadow), the stacked `cores` filled `--zone-stair` / `--zone-lift` with 1 px ink edges, and on G the `exits[]` markers. A caption chip at the top of the map, inside the unobstructed canvas, shows visitor-facing copy from `I18N` (not the dataset's `caption`, which keeps the `Adm-2Flr.pdf` citation as metadata for the landing panel and the footer): `map.caption.cad` "Administrative Block · Second Floor — CSE" on a CAD floor; `map.caption.exits` "Administrative Block · Ground Floor — Stair/Lift Exits (CAD Pending)" on a placeholder level with exits; `map.caption.pass` "Administrative Block · First Floor — Stair/Lift Pass-Through (CAD Pending)" on the other placeholder levels. `{floor}` is `floors.name`. A trailing parenthetical never breaks inside. Kannada strings are pending Gate A7.

### 8.4 Fixture symbols

| Fixture | Drawing |
|---|---|
| Stairs (`stairs[]`) | The stair space is filled `--zone-stair`. Treads are embossed: every 6 units across the run (the run runs north–south inside the stair rect, below an 18-unit landing) a 0.75 px `--c-detail` riser line with a 0.75 px white highlight 1.5 units above it, and tread bands that darken by up to 6 % ink towards the foot of the flight. A 1.25 px ink travel line along the run with an arrowhead pointing UP; "UP" is a fixture label at the arrow's tail (§8.5). A diagonal 1 px break line across the middle (the conventional cut-plane mark on intermediate floors). In the accessible profile, stairs dim to 50% opacity and take a "Not step-free" tooltip label for screen readers via `<title>` |
| Lift (`lifts[]`) | The lift space is lobby (`--zone-corridor`). Shaft rect filled `--zone-lift`, 1.5 px ink outline, both diagonals (X) at 0.75 px. A 2 px door line on the lobby side. When out of service, a crimson ✕ marker (§8.8) sits over the shaft |
| Ramp (`ramps[]`) | 1.5 px `--c-access` outline. Chevrons every 16 units pointing up-slope (`dir`). The fixture label "RAMP 1:12" (teal) runs beside it, rotated along the run |
| Steps (`steps[]`) | `risers` lines across the rect (1 px ink), with the fixture label "3 STEPS" beside it |
| WC (`AMENITY` washroom spaces) | The 16 px `wc` icon centred in the space when it fits. No toilet in `Adm-2Flr.pdf` is marked accessible, so no accessible-WC badge is drawn |
| North arrow | HTML overlay outside the SVG (§6.3): a 48 px white compass rose (hairline border, `--e-2`) with four cardinal ticks, an "N" and a two-tone needle (north half ink, south half `--c-detail`) rotated by `north_deg` plus the portrait rotation. `Adm-2Flr.pdf` has no north arrow, so "N" is sheet-up; its title reads "Plan north (sheet up) — site orientation pending" (Gate A1) |
| Scale bar | HTML overlay: an architectural bar of four alternating ink and white segments with end ticks and the labels "0" and "5 m" (tabular), on a white plate with a hairline border; recomputed on zoom: `width_px = 5 / m_per_unit × px_per_unit`, so 5 m = 50 plan units at `m_per_unit = 0.1`. It switches to 10 m when 5 m would be narrower than 48 px |

### 8.5 Labels and counter-scaling

| Label | Screen size | Weight | Colour | Shown when |
|---|---|---|---|---|
| Room number | 12 px (min 11) | 700, tabular | Ink | Always, if it fits (at 11 px when 12 px does not) |
| Room name | 13 px (min 11) | 600 | Ink | If it fits, on up to three lines (below); otherwise only the number shows |
| Service label | 11 px uppercase, 0.06em | 600 | Muted | Zoom ≥ 1.6× fit |
| Stair / lift name | 11 px | 700 | Ink | CAD plans: from zoom ≥ 1.6× fit, the short name ("Central Staircase"), or the printed caption where the drawing has one ("staircase A2d · 18.98 m²") |
| Fixture label (UP, RAMP 1:12, 3 STEPS) | 11 px uppercase | 700 | Ink (ramp: teal) | If it collides with nothing (below) |
| Marker chips (§8.9) | 12–13 px | 700 | Per chip | Always |

- Labels are rendered in their own layer as `<text>` with `paint-order: stroke` and a 3 px white halo (`stroke: #FFFFFF; stroke-linejoin: round`), so they stay legible over hatches and routes.
- **Counter-scaling.** On every zoom change (inside `requestAnimationFrame`): `fontSizeUnits = targetPx / pxPerUnit`, where `pxPerUnit = svg.getScreenCTM().a` (in portrait, `hypot(a, b)`). The rendered size therefore stays at the target and never drops below 11 px.
- **Fit and cull.** A label is drawn only if its measured width (cached per string and size) plus 8 px padding fits inside its space's visible on-screen width. Names wrap onto up to three lines, set as `<tspan>`s of one `<text>` with the room number as its own first line: first the whole name; then two lines, preferring a break right after "&", "and" or a comma; then the most balanced two-line break; then, in English, the same with the abbreviations Department → Dept., Laboratory → Lab and Machine Learning → ML; then three balanced lines. Example: A247 & A248 reads "A247 & A248 / Class Room" at the fit view and adds "118.78 m²" when zoomed in.
- **Placement and collisions.** Each label is placed inside the visible part of its space: the space rect clipped to the unobstructed viewport (§7.3.5). It tries the centre, then the top and bottom bands, and, for spaces wider than tall on screen, the left and right halves. A position is rejected if it overlaps a marker or its chip (§8.9), a floor-change chip (§8.7), a fixture symbol (stair flight, lift shaft, ramp, steps, WC icon) or a label already placed; when every position is rejected the label is dropped. Order: chips first, then room labels (route rooms before others), stair and lift names, fixture labels, service labels. Labels and chips follow every pan and zoom (one `requestAnimationFrame` per change).
- **CAD plans: level of detail.** On `bw-plan/2` the label anchor is the CAD label centre (`label_at`), and the fit box is `label_rect` (non-rectangular rooms) or the space rect. Lines in order: room number, name, printed area ("37.17 m²"); a name that already contains the room number drops it on the name line ("Class Room A241" → "A241 / Class Room"). A room number without digits is a code, not a number, so it follows the name as a subtitle: "Aryabhata / Seminar Hall / Semr-Adm / 191.07 m²", shortening to the name alone. CAD labels use a 1.18 line height. On a map narrower than 600 px at zoom < 1.6× fit, a room whose full label does not fit gets a concise orientation label (11 px, 700) if one fits with 6 px of slack beyond its box: the room number ("A241"; "A247–48" for a double room, stacked "A247 / –48" where one line is too wide), "Lib" for the library (KN "ಗ್ರಂಥಾಲಯ") and the first word of a hall name ("Aryabhata", "Drawing"); the collision rules below still apply. The area line is added only when the three lines fit, which on a phone usually means zooming in; at the fit view a room shows number and name, or the number only. Minor labels — corridor ids with their printed areas ("Corr-Ad1 · 102.20 m²"), service names, door and window types, the A2d stair caption and "STEPS" — appear from zoom ≥ 1.6× fit, like service labels. Everything still passes the fit, cull and collision rules above, so no label overlaps another or is clipped at any zoom.
- **Language.** `lang = kn` uses `label_kn` and `font-family: "Noto Sans Kannada", …`, and sets `xml:lang="kn"` on the `<text>`. Room numbers stay in Western digits in both languages.
- Labels never rotate with the plan (§8.6).

### 8.6 Portrait rotation

- **Trigger.** Below 900 px width, when `matchMedia('(orientation: portrait)')` matches **and** the rotated plan would fit at least 10 % larger than the upright one in the unobstructed canvas (§7.3.5). It is re-evaluated on `resize` and `orientationchange`, debounced 150 ms. For the Adm-2Flr frame (1029 × 886 u) on a 390 × 844 phone the rotated fit is about 16 % larger, so the plan turns.
- **Transform.** A clockwise 90° rotation about the frame: `#plan-root` gets `transform="translate(H 0) rotate(90)"` and the SVG viewBox becomes `0 0 H W`, where `[0, 0, W, H]` is `buildings.viewbox` (Adm-2Flr: `translate(886 0)`, viewBox `0 0 886 1029`). A plan point (x, y) maps to screen (H − y, x): plan west is at the top, east at the bottom, and plan north is on the right.
- **Upright labels.** In portrait, every label and marker chip is wrapped as `<g transform="translate(cx cy) rotate(-90)">` around its anchor, so text reads horizontally. Hit targets are not counter-rotated, because they are geometry.
- **North arrow.** The needle angle is `north_deg + 90°`, so plan north points right on screen.
- **Instructions.** Spoken and written directions do not change, because they are relative to the walker ("turn left"), not to the screen.
- **Interaction.** Taps resolve through native SVG hit testing on `data-code` elements, so the rotation needs no inverse coordinate math (`02` §4.3). Pan and zoom operate on the rotated viewBox.
- **Plaques and the landing explorer** are never rotated.

### 8.7 Route rendering

| Element | Spec |
|---|---|
| Casing | The route polyline (per floor, from `route.segments[].polyline`), 10 px, in the mode's deep shade: standard `#1E3A8A`, accessible `#134E4A`, evacuation `#14532D`, refuge `#7C2D12`; round caps and joins, non-scaling. It gives the ribbon ≥ 7.3:1 against every zone tint |
| Core | 5.5 px over the casing in the mode colour: standard `--c-route`, accessible `--c-access`, evacuation `--c-exit`, refuge `--c-refuge` |
| Chevrons | White chevrons (1.75 px stroke, 5 px tall, inside the ribbon) every 48 screen px along the line, placed on a resampled copy of the route and pointing in the direction of travel. With motion allowed, they drift along the line: the resampling phase advances 48 px every 1.6 s (linear, infinite, about 30 frames per second), paused when the tab is hidden. With reduced motion they are static |
| Completed portion | In step mode, the casing and core of the part before the current step are drawn at 35 % opacity |
| Floor-change chips | At each STAIRS or LIFT node where the route leaves the floor: a route-coloured pill with a 1.5 px white outline, a drawn arrow (↗ up, ↘ down; an SVG path, not a glyph) and white text "2F via Central Staircase" (the connector's short name, §8.3.1 captions such as "staircase A2d · 18.98 m²" are never used here). It is a button (in the `hit` layer) that switches to the target floor; its accessible name is "Up to 2F via Stair A" or "Down to G via Stair A". It is clamped into the unobstructed viewport like the marker chips (§8.9) |
| Inactive floors | When the route continues on another floor, its entry point on this floor carries the chip "Continues on 1F" |
| Draw-in | On a new route, the line animates from start to end with `stroke-dashoffset` over 400 ms. Instant with reduced motion |
| Crowded section | Route parts inside a MODERATE or HEAVY zone get an outer dashed edge (2 px, amber-ink or crimson, `stroke-dasharray: 4 3`) over the casing. A colour-plus-pattern cue |

### 8.8 Crowd and hazard rendering

| State | Map treatment | Text / chip |
|---|---|---|
| CLEAR (ρ < 0.40) | Nothing drawn | Camera chip "CAM-03 · 10%" muted (only with the drawer open) |
| MODERATE (0.40 ≤ ρ < 0.70) | A band along every covered corridor edge, 26 units wide, `--c-amber` at 0.30 opacity, edged with a 1.5 px `--c-amber-ink` dashed line (`5 3`), as required by §3.4 rule 2. Covered STAIRS edges tint the stair core rect on both floors the same way | Camera chip "CAM-02 · 55% · Moderate", amber-ink text on `--c-amber-50` |
| HEAVY (ρ ≥ 0.70) | The same band in `--c-crimson` at 0.22 opacity, plus `url(#bw-hatch-crowd)` and a solid 1.5 px crimson edge | Chip "CAM-02 · 80% · Heavy", `--c-crimson-ink` text on `--c-crimson-50` |
| Blocked edge (hazard) | Crimson 6 px dashed line (`10 6`) along the edge over the corridor. On STAIRS edges, the stair rect gets a 2 px crimson dashed border plus a `--c-crimson-50` fill | An ✕-in-circle marker (20 px crimson circle with a white ✕ drawn as two 2 px SVG lines) at the midpoint, with the label chip "SMOKE", "FIRE" or "BLOCKED" (white on crimson, 11 px 700) |
| Blocked node (exit) | The exit bar turns crimson and the exit chip changes to "EXIT BLOCKED" (white on crimson) with a ✕ | — |
| Lift out of service | Crimson ✕ marker on the shaft | "LIFT OUT OF SERVICE" |

Hazard markers carry `<title>` text for assistive technology, e.g. "Smoke: Central Staircase, second to first floor".

### 8.9 Markers

| Marker | Spec |
|---|---|
| **You Are Here (QR Verified)** | A 14 px cobalt dot with a 3 px white ring, a 1 px cobalt outer ring at 24 px, and a radar pulse: a ring expanding r 7 → 28 px with opacity 0.35 → 0 over 2 s, `infinite`. With reduced motion the static double ring is shown instead. Chip above: "You Are Here (QR Verified)", white text on cobalt, 12 px 700. Manual start: the same dot with no pulse and the chip "Start", ink on white with a 1 px border. Aged verification (> 10 min): dashed outer ring and the chip "Scanned 12 min ago". The chip stays inside the unobstructed viewport: it slides sideways (its tail stays on the dot) and flips below the dot near the top edge. When a hazard marker sits right under the chip, the chip moves 6 px further from the dot |
| Destination | An elevated pin: an ink teardrop (head 20 px across, 2 px white outline, 7 px white centre dot) whose tip stands 3 px above a ground-shadow ellipse (14 × 5 px, ink at 18 %). Chip above the head: name plus room number, ink text on white, 1 px border, pointer tail; clamped like the You Are Here chip |
| Exit | Exit-green chip with the white running-figure icon and "EXIT" (12 px 700), placed outside the outline at each exit; on a placeholder ground level, whose exits are points, just above the point. An exit where the You Are Here marker stands gets no separate chip (the You Are Here chip covers it), and an EXIT chip that would overlap the You Are Here marker, its chip or another EXIT chip is left out; the exit bar still shows |
| Refuge | `--c-refuge` shield in a white disc (20 px). **Full chip** "WAIT POINT" (KN "ಕಾಯುವ ಸ್ಥಳ"; white on `--c-refuge`) only while the Wait Point is the start, the destination, the selection or the emergency shelter target. Otherwise compact: from zoom ≥ 1.6× fit a short chip "WAIT" (KN "ಕಾಯಿರಿ"); below that, the shield alone, so at the fit view it never covers A246, A247 & A248, the Staff cubicles or a corridor junction. The marker carries the `<title>` "Designated Wait Point — Area of Rescue Assistance (pending Gate A4 sign-off)" in every render mode (full, mini, print); tapping its space opens its card as before |
| Camera | Visible only with the drawer open: a 20 px camera glyph plus the level chip (§8.8) |
| Floor-change | §8.7 |

Marker stacking order: hazards < exits/refuges < destination < You Are Here.

### 8.10 Interaction states on the plan

| State | Treatment |
|---|---|
| Hover over a selectable space (fine pointer) | An ink overlay at 5 % over the zone tint and a 1.5 px `--c-control-border` outline, cursor pointer |
| Keyboard focus on a space via the list | The space outline is drawn 3 px cobalt (a focus proxy). The map pans to keep it in view |
| Selected destination | Fill `--zone-selected` (`#BFDBFE`) with a 2 px cobalt inner outline |
| Start-picking mode | All node hit circles visible as 10 px outlined dots. Hovering or focusing one fills it cobalt |
| Hazard edit mode | §7.3.4. Hover or focus previews the target in crimson dashed outline before the tap |

## 9. Iconography

- One inline SVG sprite per page (`<svg hidden><symbol id="i-…">`), so there are no icon fonts, no emoji and no external icon CDN. Icons use a 24 × 24 grid, 1.75 px stroke, round caps and joins, `fill: none`, `stroke: currentColor`. The few solid glyphs (running figure, shield) use `fill: currentColor`.
- Icons are decorative (`aria-hidden="true"`) unless they stand alone, in which case the button has an `aria-label`. Icon-only buttons are limited to map controls, the mic FAB, the close buttons and the hero pause button.
- Set: `search, mic, mic-off, speaker, speaker-off, qr, camera, torch, locate, layers, plus, minus, fit, close, chevron-left, chevron-right, chevron-up, chevron-down, arrow-right, check, info, warning, print, globe, sliders, cctv, play, pause, clock, phone, sos, exit-run, refuge-shield, wheelchair, lift, lift-off, stairs-up, stairs-down, ramp, steps, wc, fire, smoke, blocked, flag-arrive, turn-left, turn-right, straight, u-turn`.
- Step icons map from `instruction.type` (`04` §6.11): DEPART `locate` · CONTINUE `straight` · TURN_LEFT `turn-left` · TURN_RIGHT `turn-right` · U_TURN `u-turn` · STAIRS_UP `stairs-up` · STAIRS_DOWN `stairs-down` · LIFT_UP and LIFT_DOWN `lift` · ARRIVE `flag-arrive` · EXIT_BUILDING `exit-run` · ENTER_REFUGE `refuge-shield`. A CONTINUE step whose phrase is STEPS or RAMP uses `steps` or `ramp`.
- The exit running figure and the refuge shield are original drawings in the spirit of ISO 7010 E001 and accessible-refuge signage. They are not copies of standard artwork.

## 10. Accessibility checklist (WCAG 2.2 AA)

| SC | Requirement as implemented | Verified by |
|---|---|---|
| 1.1.1 | All icons decorative or labelled. The plan SVG has a live text summary. The hero video is `aria-hidden` | TC-AX-01 |
| 1.3.1 / 1.3.2 | Landmarks: `header`, `nav`, `main`, `aside` (sidebar), `footer`. Heading order h1 → h2 → h3. The step list is `<ol>`. The drawer sections are `<details>` | TC-AX-01 |
| 1.4.1 | No colour-only signals: crowd levels have text plus pattern, hazards have ✕ markers plus labels, routes have chips plus text summaries | TC-AX-03 |
| 1.4.3 / 1.4.11 | Contrast per §3.4. Control boundaries use `#64748B` (4.76:1). Amber is used for graphics only and always with an amber-ink edge | TC-AX-02 |
| 1.4.4 / 1.4.10 / 1.4.12 | `rem` sizing. Works at 200% zoom and at 320 CSS px width without horizontal scrolling (except the map itself). No fixed-height text containers. Survives text-spacing overrides | TC-AX-04 |
| 2.1.1 / 2.1.2 | Every function is keyboard-operable (§7.3.4, §7.3.5). Dialogs trap focus while open and Esc releases it. No keyboard traps elsewhere | TC-AX-05 |
| 2.2.2 | Hero video pause control. Route chevrons stop with reduced motion and when the tab is hidden | TC-UX-02 |
| 2.3.3 | `prefers-reduced-motion` disables the pulse, draw-in, plate lift, chevron drift and video | TC-AX-04 |
| 2.4.3 / 2.4.7 / 2.4.11 | Logical focus order (top bar → sheet or sidebar → map → floating card). A 3 px visible focus ring. The sheet scrolls focused elements into view so they are not obscured | TC-AX-05 |
| 2.5.7 | Every drag has a single-pointer alternative: sheet header button, zoom buttons, list-based selection | TC-AX-05 |
| 2.5.8 | Targets ≥ 48 × 48 px (exceeds the 24 px minimum) | TC-AX-05 |
| 3.1.1 / 3.1.2 | `<html lang="en">` or `lang="kn"` follows the UI language. Mixed-language fragments carry their own `lang` | TC-V-12 |
| 3.2.1 / 3.2.2 | No automatic context changes. The live-incident banner *offers* evacuation and never forces it (`04` §4.9). Selecting a destination computes a route but does not start step mode | TC-E-09 |
| 3.3.1 / 3.3.3 | SOS, admin key and base-URL fields show inline errors in text with a suggested fix | TC-S-02 |
| 4.1.2 | Combobox, tabs, radiogroup, switch, dialog and slider follow ARIA APG patterns. `aria-pressed` on preset chips | TC-AX-01 |
| 4.1.3 | Live regions: route summary (polite), step changes (polite), reroutes (polite; assertive in emergency), SOS result (assertive), toasts (`role="status"`, or `role="alert"` for danger) | TC-AX-01 |

Screen-reader route announcement template: "Route to {name}: {d} metres, about {t} minutes, via {via}. {N} steps. First: {instruction 1}."

## 11. Content style and bilingual UI strings

**Voice and tone.** Plain, calm, imperative. Sentences ≤ 15 words. No jargon ("node", "edge", "graph" never appear in visitor UI). No exclamation marks. Emergency text uses short commands ("Do not use lifts").

| Item | Rule |
|---|---|
| Distances | Integer metres "26 m" / "26 ಮೀ". Spoken: "26 metres" / "26 ಮೀಟರ್" |
| Time | "1 min" minimum, `max(1, round(eta_s / 60))` |
| Floors | Long: Ground floor · First floor · Second floor / ನೆಲ ಮಹಡಿ · ಮೊದಲ ಮಹಡಿ · ಎರಡನೇ ಮಹಡಿ. Short: G · 1F · 2F in both languages |
| Institution | English UI copy spells the city "Davangere", the institution's own spelling ("BIET Davangere", "Bapuji Institute of Engineering & Technology (BIET), Davangere"); Kannada copy uses ದಾವಣಗೆರೆ. Stored data values such as `building.campus` keep their recorded form |
| Rooms | "Room 123" / "ಕೊಠಡಿ 123". Western digits in UI and signage. Voice also accepts Kannada numerals (`06` §4.6) |
| Directions | Relative to the walker: left, right, straight on, up, down. Never compass words in visitor UI |
| Names | `name_en` / `name_kn` from the dataset. Codes appear only on plaques, the drawer and the admin UI |
| Capitalisation | Sentence case everywhere, except overlines, ribbons, the EMERGENCY EXIT button and marker chips, which are uppercase |

**Core UI dictionary** (excerpt; the full dictionary lives in `common.js` `I18N`, keys identical across `en` and `kn`. All Kannada strings pass native review before go-live, Gate A7):

| Key | EN | KN |
|---|---|---|
| `search.placeholder` | Where to? | ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು? |
| `start.qr` | You Are Here (QR Verified) | ನೀವು ಇಲ್ಲಿದ್ದೀರಿ (QR ದೃಢೀಕೃತ) |
| `start.manual` | Manually selected | ಕೈಯಾರೆ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ |
| `start.aged` | Scanned {n} min ago | {n} ನಿಮಿಷಗಳ ಹಿಂದೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಲಾಗಿದೆ |
| `profile.standard` | Standard | ಸಾಮಾನ್ಯ |
| `profile.accessible` | Step-free | ಮೆಟ್ಟಿಲು-ರಹಿತ |
| `crowd.avoid` | Avoid crowds | ಜನದಟ್ಟಣೆ ತಪ್ಪಿಸಿ |
| `route.start` | Start | ಪ್ರಾರಂಭಿಸಿ |
| `route.meta` | {d} m · {t} min · via {via} | {d} ಮೀ · {t} ನಿಮಿಷ · {via} ಮೂಲಕ |
| `route.rerouted` | Rerouted: {reason}. Via {via}, +{d} m | ಮಾರ್ಗ ಬದಲಾಗಿದೆ: {reason}. {via} ಮೂಲಕ, +{d} ಮೀ |
| `route.local` | Computed on device | ಸಾಧನದಲ್ಲೇ ಲೆಕ್ಕಹಾಕಲಾಗಿದೆ |
| `floor.now` | Now on {floor} | ಈಗ {floor} |
| `emergency.button` | EMERGENCY EXIT | ತುರ್ತು ನಿರ್ಗಮನ |
| `emergency.banner` | EMERGENCY — Do not use lifts · Follow the green route | ತುರ್ತು — ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ · ಹಸಿರು ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ |
| `emergency.safe` | I am safe — exit emergency mode | ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ — ತುರ್ತು ಮೋಡ್‌ನಿಂದ ಹೊರಬನ್ನಿ |
| `emergency.stay` | Stay in emergency mode | ತುರ್ತು ಮೋಡ್‌ನಲ್ಲೇ ಇರಿ |
| `incident.evacuate` | Evacuate now | ಈಗಲೇ ಕಟ್ಟಡದಿಂದ ಹೊರಬನ್ನಿ |
| `shelter.refuge` | Go to {refuge} | {refuge} ಕಡೆಗೆ ಹೋಗಿ |
| `shelter.in_place` | Shelter in place | ಇರುವ ಸ್ಥಳದಲ್ಲೇ ಸುರಕ್ಷಿತವಾಗಿರಿ |
| `sos.send` | Send SOS | SOS ಕಳುಹಿಸಿ |
| `sos.sending` | Sending SOS… | SOS ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ… |
| `sos.sent` | Rescue team alerted | ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ |
| `sos.queued` | Saved — will send automatically when you are back online | ಉಳಿಸಲಾಗಿದೆ — ಸಂಪರ್ಕ ಮರಳಿದಾಗ ತಾನಾಗಿಯೇ ಕಳುಹಿಸಲಾಗುತ್ತದೆ |
| `sos.rate_limited` | Too many SOS requests from this network. Call 112 now. | ಈ ನೆಟ್‌ವರ್ಕ್‌ನಿಂದ ತುಂಬಾ SOS ವಿನಂತಿಗಳು ಬಂದಿವೆ. ಈಗಲೇ 112 ಗೆ ಕರೆ ಮಾಡಿ. |
| `sos.update` | Send update | ಹೊಸ ಮಾಹಿತಿ ಕಳುಹಿಸಿ |
| `call.112` | Call 112 | 112 ಗೆ ಕರೆ ಮಾಡಿ |
| `offline.banner` | Offline — showing last known hazards | ಆಫ್‌ಲೈನ್ — ಕೊನೆಯದಾಗಿ ತಿಳಿದ ಅಪಾಯಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ |
| `sim.ribbon` | SIMULATION — only you see this | ಅನುಕರಣೆ — ಇದು ನಿಮಗೆ ಮಾತ್ರ ಕಾಣುತ್ತದೆ |
| `live.ribbon` | LIVE CONTROL — changes affect everyone | ನೇರ ನಿಯಂತ್ರಣ — ಬದಲಾವಣೆಗಳು ಎಲ್ಲರಿಗೂ ಅನ್ವಯಿಸುತ್ತವೆ |
| `scan.title` | Scan a location QR | ಸ್ಥಳದ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ |
| `scan.hint` | Point your camera at the QR plaque | ಕ್ಯಾಮೆರಾವನ್ನು QR ಫಲಕದ ಕಡೆಗೆ ಹಿಡಿಯಿರಿ |
| `scan.manual` | Enter code instead | ಬದಲಿಗೆ ಕೋಡ್ ನಮೂದಿಸಿ |
| `scan.reject` | Not a BIET wayfinding QR code | ಇದು BIET ದಾರಿ ತೋರಿಸುವ QR ಕೋಡ್ ಅಲ್ಲ |
| `voice.listening` | Listening… | ಕೇಳುತ್ತಿದೆ… |
| `voice.type` | Type instead | ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಿ |
| `lang.toggle` | EN / ಕನ್ನಡ | EN / ಕನ್ನಡ |

## 12. CSS architecture

| File | Contents |
|---|---|
| `tokens.css` | `@font-face` (Public Sans, Noto Sans Kannada; `font-display: swap`; `unicode-range` for Kannada U+0C80–0CFF, U+200C–200D, U+25CC). `:root` custom properties for every token in §3–§5. A modern reset (`box-sizing`, margin reset, `img, svg { display: block }`, `button { font: inherit }`). Base typography. `:focus-visible` ring. Components from §7.0. Utilities: `.visually-hidden`, `.tabular`, `.stack-*`. `@media (prefers-reduced-motion: reduce)` rules |
| `landing.css` | Top bar, two-column hero (+ video, poster, scrim), quick-start command card, live preview card, explorer and floor inspector, feature bento, footer |
| `navigator.css` | App shell grid, sheet, sidebar, floating card, map controls, plan layer classes, drawer, scanner, voice panel, emergency styles (`body[data-mode="emergency"]`) |
| `qr-plaques.css` | Screen toolbar and preview grid. `@media print` plaque geometry in `mm`/`pt`, `@page`, the installer index |
| `dashboard.css` | Dashboard header, KPI tiles, per-floor table, live strip, `@media print` A4 report |
| `admin.css` | Admin sign-in, tab bar, forms, tables, CSV preview, live command map, SOS pins, Map Studio editor |

- Naming: flat BEM-like classes (`.sheet`, `.sheet__handle`, `.sheet--full`). State lives in `data-*` attributes (`data-state="listening"`, `data-mode="emergency"`, `data-scope="live"`), not in extra modifier classes. ARIA state is never duplicated into classes. CSS selects on `[aria-expanded="true"]` and similar.
- No `!important` except inside the reduced-motion block. Lint cap: 5 per file (§2).
- Mobile-first media queries: `@media (min-width: 600px)`, `(min-width: 900px)`, `(min-width: 1280px)`. Plus `(hover: hover) and (pointer: fine)` for hover styles.
- Logical properties (`margin-inline`, `padding-block`) for direction safety.
- `color-scheme: light` on `:root`. No dark-scheme styles (§2). `<meta name="theme-color">` is `#0F172A` on the landing page (its navy top bar), the dashboard and the admin console (both open on a navy bar), and `#F8FAFC` on the navigator and the plaques page, with emergency mode switching the navigator's to `#DC2626` at runtime.
- Print: `navigator.css` hides chrome under `@media print` and prints the plan plus the step list on one A4 page. That is a bonus; the plaques are the primary print product.

## 13. Design review gates (before Step 2 sign-off and before go-live)

| Gate | Check | Evidence |
|---|---|---|
| UX-G1 | All §2 lint patterns pass | `npm test` (design lint in `tests/data.test.js`) |
| UX-G2 | Contrast pairs in §3.4 recomputed from the CSS tokens | Contrast unit test (computes WCAG ratios from `tokens.css`) |
| UX-G3 | Mobile 360 × 800 and desktop 1440 × 900 screenshots of landing, navigator (idle, routing, emergency, NO_SAFE_ROUTE), plaque preview, and the v3 screens of §14.13 reviewed against §6–§8 and §14; the collision audit reports 0 overlaps, 0 clipped labels, 0 console and 0 CSP errors | Screenshot set attached to the release |
| UX-G4 | Keyboard-only walkthrough of journeys J1, J2 and J5 (`01` §5) | TC-AX-05 log |
| UX-G5 | Kannada strings reviewed by a native-speaking faculty member | Gate A7 sign-off |
| UX-G6 | Printed test plaque scanned at 1.30 m mount height from 0.5–1.5 m distance with 3 phone models (Android low-end, Android mid, iPhone) | `08` §6.4 log |

## 14. v3.0.0 pages and components

Everything in this section follows §2–§13: the two-tone theme (navy bars `#0F172A`/`#1E293B`/`#172554`, slate canvases `#CBD5E1`/`#DCE4EE`/`#E2E8F0`, white cards), no dark mode, no purple/violet/cyan neon gradients, no `backdrop-filter`, radii ≤ 16 px (999 px and 50 % allowed), ≤ 5 `!important` per stylesheet, no inline `style`, every icon an inline SVG path from the shared sprite (no emoji or pictograph characters), text contrast ≥ 4.5:1 and touch targets ≥ 48 × 48 px.

### 14.1 Unified top navigation (all five pages)

`<nav class="topnav" aria-label="Site">` with four links — **Map** (`/navigator.html`), **Dashboard** (`/dashboard.html`), **Admin** (`/admin.html`), **QR Plaques** (`/qr-plaques.html`) — and the **EN | ಕನ್ನಡ** segmented control. The current page's link has `aria-current="page"` and a 3 px cobalt underline. Links are relative (TC-Q-06).

- ≥ 600 px: links shown inline in the page's bar, each a 48 px tall target with an 18 px icon and its label.
- < 600 px (320–599 px): the links collapse behind a 48 × 48 px **Menu** button (`aria-expanded`, `aria-controls`) that opens a white card under the bar (one 48 px row per link); the language control stays visible. Nothing in the bar may overflow at 320, 360, 390 or 412 px: the brand text truncates with an ellipsis before any control shrinks below 48 px.
- On the navigator the nav sits in the existing `nbar` between the brand and the tools; the emergency button keeps its place and size.

### 14.2 Dashboard — `dashboard.html`

Navy header bar with the top navigation, then on a slate canvas:

1. **Building selector** (select): the real buildings; demo buildings in a separate option group "Synthetic demo" and, when one is selected, the amber/teal "SYNTHETIC DEMO" banner (§14.5) above the tiles.
2. **KPI tiles** (nine white cards: 2 columns below 900 px, where the last tile spans both columns so no card stands alone; a balanced 3 × 3 grid ≥ 900 px and in print): floors mapped vs pending ("1 of 3" · "2 floors pending CAD"), rooms, exits (step-free of total), staircases with lifts, validated ramps, refuges, QR anchors, staff rooms with assigned faculty, safety assets by type with the pending-survey count. Every value comes from `GET /api/dashboard` (`04` §11.1); none is written in the page. Counted nouns agree with their number in both languages ("1 lift", "3 lifts"; "1 hose reel", "2 first-aid boxes"), through `BW.trn(key, n)` (pure form `BW.tn(key, n, lang)`), which picks the `_one` or `_other` string.
3. **Per-floor table**: floor, mapped/placeholder pill, rooms by type, exits, refuges, anchors, stairs, lifts, safety assets.
4. **Live strip**: active hazards, incident yes/no, SOS open and acknowledged (**counts only**), CCTV level per camera (CLEAR/MODERATE/HEAVY pills), classes in session vs free rooms, data source (MySQL/JSON), `graph_version`, updated time. Refreshes every 10 s while visible.
5. **Print report** button → `@media print`: one A4 portrait page with the building name, date, tiles in the same 3 × 3 grid, the per-floor table and the live counts; chrome hidden.

### 14.3 Admin console — `admin.html`

- **Sign-in card**: admin key field (`type=password`, `autocomplete=off`), optional "Your name (shown in logs)" → `X-Admin-Actor`. The key is checked with `GET /api/admin/verify` and kept in `sessionStorage` only; "Sign out" clears it. `503 ADMIN_DISABLED` shows "Admin is not configured on this server (ADMIN_API_KEY is not set)." `401` shows "That key is not correct." `429` shows the wait time.
- **Tabs** (`role="tablist"`, arrow-key navigation, horizontally scrollable on mobile with a fade mask, each tab 48 px high; from 1280 px wide all eight sit on one row in both languages, and between 1100 and 1279 px they wrap to a second row): 1 Overview · 2 Staff seating · 3 Room details · 4 Timetable · 5 Safety assets · 6 Knowledge base · 7 Live command · 8 Map Studio. A building selector in the toolbar scopes every tab.
- **Overview**: the dashboard tiles in compact form plus the announcement list (severity pill, window, EN/KN title) and a form (severity INFO | NOTICE, EN and KN title and body, optional start/end). The navigator shows active announcements in a **notice strip below the emergency and incident banners** (NOTICE amber-50 with an amber-700 left bar, INFO slate-50 with a cobalt left bar), at most one line each with "More" to expand; emergency mode hides it.
- **Staff seating**: a table (name, designation, department, room, seat) with Edit/Delete per row, an add form whose room field is a searchable select of the building's rooms, **Download CSV template**, **Export CSV**, and **Import CSV** (file input → server preview table with per-row errors → "Import n rows" / "Replace all with n rows"). Changes reach the navigator on its next poll (search results, the room sheet's "Staff in this room" list, and voice "Where is <name>?", `06` §9.1).
- **Room details**: pick a room on a mini map or from a list; edit display name EN/KN, aliases (chips), description EN/KN. The original dataset name stays visible as "Dataset name". Save/Reset.
- **Timetable**: weekly grid per room (Mon–Sun columns, sessions as blocks) and a list view; add/edit form (room, day, start, end, title EN/KN, course code, faculty, batch); CSV template/import/export like staff. Sample rows carry a "Sample" pill and a note "Seeded demo schedule — edit or delete".
- **Safety assets**: floor map with draggable pins (keyboard: arrow keys move 5 units, Shift+arrow 25) and a list; type, labels, survey status (Pending survey / Verified), note.
- **Knowledge base**: the entries of `data/knowledge-base.json` with their source badge (e.g. "TP2026 · pending T&P sign-off"); editing changes titles, answers, speech and facts; the source cannot be changed; "Revert to file" per entry.
- **Live command**: floor map with hazard toggles (each change confirmed in a dialog that names the edges and the building), CCTV sliders, and the **visual SOS map**: open alerts as pulsing crimson pins (acknowledged: steady amber), each with its age timer ("4 min"), people count and needs; a list beside the map with **Ack**, **Resolve**, **Cancel** (status changes confirmed). Polls every 5 s. The pulse is a `transform: scale` animation disabled under reduced motion.
- **Map Studio**: §14.7.

### 14.4 Share actions (navigator)

On the start chip ("I am here") and the destination card ("Meet me here"), a **Share** button opens a small sheet with four 48 px actions, each an inline SVG icon plus label: **WhatsApp** (`https://wa.me/?text=…`), **SMS** (`sms:?body=…`), **Copy link** (clipboard; toast "Link copied"), **More…** (`navigator.share`, shown only where supported). The links are those of `04` §8.5, built from `location.origin`.

A step whose node is a junction (a CORRIDOR or LOBBY node with three or more neighbours, or any QR anchor) shows an **I'm Here** button in step mode: it re-anchors the route at that node (unverified start), recomputes and keeps the destination.

### 14.5 Building switcher and synthetic-demo banner

When `/api/buildings` lists more than one building, a pill (48 px tall) — in the map's top-left corner on desktop, and on phones in the strip under the search bar, above the demo banner, so it never floats over the plan's overlays — reads the current building ("BIET Admin Block — CSE" | "Ramp Demo Block (Synthetic)") and opens a list of the buildings (demo ones marked with a "Synthetic" tag). Choosing one loads its graph and floors (all lists come from the payload; nothing is hard-coded) and writes `?building=` with `history.replaceState`. While a demo building is shown, a full-width banner under the search bar reads **"SYNTHETIC DEMO — Illustrates 1:12 Universal Design ramps (not BIET's real Admin Block)"** (Kannada with the KN UI): amber-50 background, a 4 px teal-700 left bar, ink text (contrast ≥ 7:1), a building icon.

### 14.6 "Compare Standard vs. Step-Free" card

Shown in the route panel when the route has a step-free alternative that differs (any building; always demonstrable on `DEMO_ACCESS_BLOCK`). A compact comparison table (`<table>` with column headers **Standard** and **Step-free**, the step-free column tinted access-50, and row headers): **Distance** ("78 m · 1 min"; ETA at walk 1.2 m/s, step-free 0.8 m/s), **Steps** (risers on STEPS segments, rise ÷ 0.15 m, plus stair flights: "3 steps · 2 flights", or "None"), **Ramps** (gradients used, "1:13.3, 1:12", or "None") and **Lift** (Yes / No). The title sits on one line (16 px). Below it, a summary line ("Step-free avoids 3 steps and 2 stair flights and adds 52 m") and a toggle "Show the other route on the map" (the alternative is drawn as a dashed cobalt-300 line under the active route). If one profile has no route, its Distance cell says so and its other cells show "–". The desktop panel is kept tight so that, at 1440 × 900, the whole card is visible without scrolling. Cards have 12 px padding and 8 px gaps, and the start card and the profile card join into one card. The start card's Share button ("Share", accessible name "Share: I am here") sits under Change start. While the desktop step card shows, the route card omits its Audio switch (the step card carries the same switch) and Clear route becomes a 48 px icon button with that label as its name and tooltip.

### 14.7 Floor Map Studio (admin tab)

Honest calibrate-and-trace; nothing is recognised automatically.

1. **Import**: PDF (pdf.js, first page or a chosen page, rendered to ≤ 2400 px on the long side), DXF (ASCII; LINE, LWPOLYLINE, POLYLINE/VERTEX, TEXT, MTEXT; drawn as vector lines, text as labels; units from `$INSUNITS` when present), SVG, PNG, JPEG. Raster images are re-encoded in the browser (WebP, or PNG for line art) and uploaded in ≤ 256 KB chunks with a progress bar; SVG is uploaded as is and displayed only as an `<image>`.
2. **Calibrate**: click two points, type the real distance and unit (m or ft) → `m_per_unit`. The scale is shown as "1 unit = 0.050 m" and a scale bar.
3. **Trace**: tools Select · Node · Edge · Room rectangle · Safety pin · Pan. Node types are the 14 of `03`; flags (exit, accessible, refuge, QR anchor) and EN/KN names, room number and aliases in the side form. Edges compute `distance_m` from the polyline and the calibration; **orthogonal snap** (Shift toggles) keeps segments axis-aligned (V07). STEPS and RAMP edges take `rise_m`; a ramp shows a live gradient indicator "1:13.3 · within 1:12" with an SVG tick (green) or "1:9.6 · steeper than 1:12" with an SVG warning icon (crimson). Vertical STAIRS/LIFT links connect a node to one on the floor above or below.
4. **Option A — overlay a floor** of an existing building (replaces a placeholder floor; codes prefixed with the floor code), or **Option B — new building** (id, names, floors list).
5. **Pre-flight**: "Check" runs `POST /api/admin/studio/validate`; the result lists V01–V20 messages, and the nodes/edges they name are outlined in crimson on the canvas.
6. **Draft / Publish / Revert / Delete / Export**: Save draft (revision-checked), Publish (blocked while errors remain), Revert to dataset, Delete, Export `campus-graph.json`. In JSON mode a banner says "JSON mode: Studio drafts and published maps live in memory and data/runtime-state.json and are lost when the server's disk is reset (Render free tier). Configure MySQL/TiDB to keep them."

### 14.8 Safety gear layer and pins

`GET /api/safety-assets` pins (extinguisher, hose reel, first-aid box icons in a white 28 px disc with a crimson or green ring) on a dedicated SVG layer between `markers` and `labels`. A **Safety Gear** chip toggles the layer (off by default in normal mode); in emergency mode the layer is always on. Pins are drawn after the room labels: a pin that would cover a label, a chip or another pin is left out until the map is zoomed in far enough to place it cleanly. Tapping a pin opens a tooltip card (desktop: under the building pill; phones: above the sheet, left of the map controls): type, label, floor, and for `PENDING_SURVEY` "Demo location — pending survey" in amber. The layer is never part of `/api/graph`.

### 14.9 Staff, timetable and room details in the navigator

- Search results include staff ("Dr. … — Staff Room A238") and room override names/aliases; a staff result routes to the room.
- The room sheet lists "Staff in this room" and, when the building has a timetable, an **In Session** pill (crimson-50 / crimson-700 text) with the session and its end time, or an **Available Now** pill (green-50 / green-800 text) with the next session. Sample sessions show a "Sample" tag.
- A room with an override shows the override name as the title and "Dataset name: …" beneath.

### 14.10 Smoke-spread simulation (CCTV drawer, simulation scope)

The drawer's simulation scope gains **Simulate Smoke Spread**: the operator picks a seed (the selected camera's segment, else the active route's next segment). Every 5 s one wave blocks the segments adjacent to the previous wave, outward, as simulated SMOKE (never written to the server). Each wave shows "Wave 2 of 4", redraws hazards, reroutes the active route (toast) and speaks a short alert in the UI language. Controls: Pause/Resume, Stop (keeps the blocked set), Reset (clears it). Leaving simulation scope, closing the drawer or switching building cleans it up.

### 14.11 Mobile fit (320–412 px)

The search field keeps its text clear of the mic and clear buttons (inline-end padding = button widths + 8 px) at 320, 360, 390 and 412 px; the `G_ENTRANCE` start badge keeps ≥ 8 px from the floor pills and the map controls; nothing in the top bar overflows (§14.1). On the navigator below 900 px the four links and the language control open from a round **Menu** button in the map-controls column (the top row is too narrow for a fifth control at 320 px). An EXIT chip that would sit under any overlay (search bar, strips, ribbons, floor pills, map controls, sheet) is left out in every mode — the exit bar and threshold stay drawn — a hazard chip that would overlap another chip, the You Are Here marker or an overlay keeps only its cross marker, and a cross marker that an overlay would cover is left out (the red dashed segment stays drawn). With the sheet fully open on a phone the plan is hidden behind it rather than showing a sliver around the strips. With the CCTV drawer open on desktop, the ribbons move under the building pill and the floor pills and map controls move left of the drawer.

### 14.12 Room fill contrast

Room labels sit on zone tints; every label/tint pair keeps ≥ 4.5:1 (checked in `tests/data.test.js` against the tint tokens of §3.5).

### 14.13 Screens covered by UX-G3 in v3

Dashboard (CSE and demo), admin sign-in, each admin tab, Map Studio with an underlay and a validation result, navigator with: building switcher and demo banner, compare card, share sheet, safety gear layer and tooltip, announcement strip, room sheet with staff and timetable pills, smoke-spread wave; plaques page with 5 plaques and with the SOS toggle; each at 360 × 800 and 1440 × 900, plus the navigator and nav bar at 320, 390 and 412 px wide.
