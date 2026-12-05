# Design: "Solid Glass"

The shapes, spacing, and hierarchy of Apple's 2025–26 design language (floating capsule controls, large continuous corner radii, layered depth, big titles), but **fully opaque**. Nothing is translucent, blurred, or refractive. Depth comes from solid layered fills, a hairline top highlight, and soft shadows.

## Rules
1. **No `backdrop-filter`, no `filter: blur` on surfaces, and no alpha in surface backgrounds.** Alpha is allowed only in shadows, highlights, and scrims.
2. Every surface is one of the solid tokens below.
3. Controls float: the tab bar and primary actions sit **above** content with a margin and a shadow, not docked edge to edge.
4. Corners are generous and consistent: cards 22px, sheets 28px (top), controls are capsules.

## Tokens (`src/styles/tokens.css`)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F3F0EB` | `#121110` | Page background (warm paper / roasted black) |
| `--surface-1` | `#FFFFFF` | `#1E1C1A` | Cards, list groups |
| `--surface-2` | `#FAF8F5` | `#282522` | Raised controls: tab bar, sheets, inputs |
| `--surface-3` | `#ECE7E0` | `#34302C` | Pressed or selected fill, segmented track |
| `--text-1` | `#1C1A18` | `#F4F1EC` | Primary text |
| `--text-2` | `#6E6862` | `#A39C94` | Secondary text |
| `--hairline` | `#E2DCD4` | `#3A3632` | Dividers, 1px borders |
| `--highlight` | `rgba(255,255,255,0.9)` | `rgba(255,255,255,0.08)` | 1px inset top edge on raised surfaces |
| `--accent` | `#8A5A36` | `#D29B6C` | Coffee brown: primary buttons, selected tab |
| `--on-accent` | `#FFFFFF` | `#1C1A18` | Text on accent |
| `--frozen` | `#3D8FD1` | `#7BB8EA` | Freezer counters and badges (always with a label) |
| `--positive` / `--negative` | `#2F8F5B` / `#C2453D` | `#5CC48A` / `#F07A70` | Owed to me / I owe |

Roast-age chips (always text plus color, e.g. "Peak · 20d"):
| Token | Light | Dark | Window |
|---|---|---|---|
| `--age-rest` | `#B7791F` | `#E3B341` | Resting, 0–7 days |
| `--age-peak` | `#2F8F5B` | `#5CC48A` | Peak, 8–45 days |
| `--age-past` | `#8C857E` | `#8F8880` | Past peak, 46+ days |

Chips are capsules with a `--surface-3` fill, a 8px dot in the age color, and `--text-1` label text. The color is never the only signal.

Elevation (shadows only, no blur on the surface itself):
- `--elev-1`: `0 1px 2px rgba(0,0,0,.06), 0 2px 8px rgba(0,0,0,.05)` for cards.
- `--elev-2`: `0 2px 6px rgba(0,0,0,.08), 0 10px 30px rgba(0,0,0,.12)` for the floating tab bar, sheets, and FAB.
- In dark mode, the same shadows at 2× opacity, plus `--highlight`.

Radii: `--r-card: 22px`, `--r-sheet: 28px`, `--r-control: 999px`, `--r-input: 14px`.
Type: `-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`. Large title 34/41 bold, title 22/28 semibold, body 17/22, footnote 13/18. Numbers use `font-variant-numeric: tabular-nums`.

## Components
- **Floating tab bar:** a capsule inset 12px from the sides and from the bottom safe area, `--surface-2` with `--elev-2` and `--highlight`. Tabs: **Shelf, Freezer, Orders, Stats, Settings**. The selected tab sits in a filled `--accent` inner capsule with `--on-accent` icon and label; the pill animates between tabs (200ms ease-out, none with reduced motion).
- **Large-title header:** a 34px title that collapses into a 17px centered title on scroll (sticky, `--bg` solid).
- **Card / inset grouped list:** `--surface-1`, `--r-card`, `--elev-1`, rows separated by inset `--hairline`.
- **Capsule button:** primary is `--accent` fill; secondary is `--surface-3` fill with `--text-1`. Minimum height 44px.
- **Floating action button:** a 56px accent circle above the tab bar on the right, used for "Log brew".
- **Bottom sheet:** `--surface-2`, `--r-sheet` top corners, a grabber, `--elev-2`, over a scrim of `rgba(0,0,0,.35)`.
- **Segmented control:** a `--surface-3` capsule track with a `--surface-1` raised thumb.

Light and dark both follow `prefers-color-scheme`. A theme setting (system/light/dark) arrives with Settings.
