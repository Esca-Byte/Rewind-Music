# Design System — Rewind v1.3 (Operate Mode)

## Aesthetic Direction

- **Mode:** Refined Operate-mode desktop workstation. Clarity, scannability, high signal-to-noise ratio, and earned familiarity lead; chrome recedes behind artwork and tracklists.
- **Typography:** Single unified sans family (`Manrope` / `--font-ui`) for all headings, controls, cards, labels, and lists. `IBM Plex Mono` (`--font-code`) is reserved strictly for tabular numeric data: timestamps, durations, bitrates, shortcuts (`Ctrl+K`), and play counts. Zero italic serif headings (`Fraunces` removed from app chrome) and zero decorative uppercase `.overline` eyebrow kickers above titles.
- **Spacing & Scale:** Fixed desktop rem/px hierarchy with tight `1.15–1.2` scale steps, `tabular-nums` on all time/counter readouts, clear breathing room above headings, and compact 3-column **Quick Picks** on Home so listeners start playback in one click.

## Palette & Surfaces

- Uses semantic custom properties across all 6 themes (`--era-paper`, `--surface`, `--surface-card`, `--surface-card-hover`, `--ink`, `--muted`, `--line`, `--hover-bg`, `--active-bg`, `--era-accent`, `--dynamic-album-accent`).
- All neutral borders, empty states, date pickers, and loading skeletons consume theme semantic variables instead of hardcoded light-mode colors so contrast stays >= 4.5:1 across light and dark themes.
- **Dynamic Album-Art Accent:** Optional mode extracts a luminance-clamped vibrant hue from the current track cover into `--era-accent` / `--dynamic-album-accent`.

## Interaction & Component States

- Every button, nav item, track row, and slider implements default, hover, focus-visible (`2px solid var(--era-accent)`), active, disabled, and loading skeleton states with fast `150ms–200ms` transitions.
- Uniform `8px` control/button radius, `12px` surface card radius, and soft offset depth shadows (`--card-shadow`).
