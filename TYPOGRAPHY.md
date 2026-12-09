# Typography — A2A Job Team

Three families, three voices. The contrast is the identity: a heavy display
grotesk for the headline, a clean grotesk for reading, and a mono for the
protocol/technical layer. This mirrors the Arc design direction (heavy
display + geometric body + mono labels) with legal free families instead of
the source's paid fonts.

## Families

| Role | Family | Weights used | Why |
|---|---|---|---|
| Display | Clash Display | 600, 700 | Tight, heavy, poster-like. Carries the hero headline, card titles, stats and scores. |
| Body / UI | General Sans | 400, 500, 600, 700 | Neutral grotesk that stays readable at small sizes; draft text lives here, never in display or mono. |
| Labels / technical | JetBrains Mono | 400, 500, 700 | Eyebrow, field labels, timestamps, pills, model line — the "protocol" voice. Uppercase + tracked. |

Source: [Fontshare](https://www.fontshare.com) (free for personal and
commercial use). Self-hosted woff2, fetched at build time by
`ui/scripts/fetch-fonts.mjs` — font binaries are not committed, the repo
stays text-only, and the deployed site makes no font requests to third
parties. Only the weights above are downloaded; unused weights were removed
from the fetch list.

## Scale (tokens in `ui/src/App.css`)

| Token | Size | Family / weight | Leading | Tracking | Use |
|---|---|---|---|---|---|
| `--text-display` | `clamp(2.75rem, 5.6vw, 4.5rem)` | Clash Display 700 | 1.02 | -0.025em | Hero headline |
| `--text-h2` | `clamp(1.3rem, 2vw, 1.5rem)` | Clash Display 700 | 1.15 | -0.015em | Card titles, settings title |
| `--text-h3` | `clamp(1.25rem, 2.2vw, 1.7rem)` | Clash Display 700 | 1.12 | -0.02em | Top job title |
| `--text-body` | `1rem` | General Sans 400–700 | 1.55 | 0 | Body, draft bullets, cover note |
| `--text-small` | `0.875rem` | General Sans 400–700 | 1.5 | 0 | Meta, notes, buttons |
| `--text-label` | `0.6875rem` | JetBrains Mono 500–700 | 1.3 | 0.16–0.32em, uppercase | Eyebrow, labels, pills |

Stats and the match score use Clash Display 700 with tabular numbers so
count-ups do not jitter. Timestamps use JetBrains Mono tabular numbers.

## Responsive rules

- Display sizes scale with `clamp()` — no breakpoint jumps, no layout shift
  from font-size changes.
- Below 900px the hero stacks; the headline keeps its clamp floor (2.75rem)
  so hierarchy survives on mobile.
- Draft bullets and cover note cap at `62ch` measure, 1.65 line-height —
  readability of the actual output is protected on the white card.
- `font-display: swap` on every face; fallbacks are system sans / ui-monospace
  with similar metrics, so swap shift is minimal.

## Rules

- Yellow text only on the blue field (headline accent word, stats, eyebrow);
  never yellow body text on white.
- Mono is for labels and data, never for paragraphs.
- Sentence case everywhere except tracked mono labels.
