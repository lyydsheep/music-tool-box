# Design System — Urtext × Swiss Editorial

Anti-AI-slop visual grammar for `music-tool-box`, inspired by G. Henle Verlag sheet-music editions, Tenuto's Swiss restraint, and Dieter Rams / Braun tactile instruments.

## Strict Anti-Slop Rules
1. **No AI Blue (`#2563EB`) or indigo/purple gradients.** One signature accent only: Editorial Vermilion (`#C23B22`), used sparingly for active focus, playhead needle, and primary beat marks.
2. **No Bento card grids and no cards-inside-cards.** Separate content with whitespace, 1px hairline rules (`--rule`), and subtle tonal shifts (`--bg-paper` vs `--bg-tint`) instead of borders and drop shadows.
3. **No puffy rounded pill badges on every list item.** Use crisp uppercase monospace indices (`00`, `L1`, `C4`) and hairline list rows (`.editorial-row`).
4. **No candy pastel alert boxes.** Use left-ruled `.feedback-strip` with subtle ink colors.
5. **No decorative Unicode symbols (`✓`, `▶`, `■`, `✨`) or cheerleader copy (`太棒了！`, `小贴士：`).** Use plain, respectful musical language and minimal SVG strokes.
6. **Editorial typography.** Serif (`--font-serif`) for mastheads and big musical symbols; clean sans (`--font-sans`) for UI; tabular numerals (`tabular-nums`) for BPM, timers, scores, and ms deltas; monospace (`--font-mono`) for indices and pitch/meter tags.

## Tokens (`src/web/theme.css`)
- `--bg-paper: #FAF8F4` (archival page canvas)
- `--bg-surface: #FFFFFF` (pure sheet / active key / modal)
- `--bg-tint: #F1EDE5` (subtle recessed strip or active hover)
- `--rule: #E4DFD4` (1px hairline divider)
- `--ink: #161513` (engraving black)
- `--ink-2: #5C5953` (warm graphite)
- `--ink-3: #969188` (muted metadata)
- `--accent: #C23B22` (editorial vermilion)
- `--accent-tint: rgba(194, 59, 34, 0.08)`
- `--ok: #1E6B45` (deep forest ink)
- `--err: #B83227` (crimson ink)
- `--brass: #A6651B` (middle-C / anchor guide ochre)
