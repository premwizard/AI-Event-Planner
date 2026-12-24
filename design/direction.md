# Visual direction

## The idea

A planner works in two hands: pencil for what might change, ink for what is agreed. The interface does the same. Every estimate is drawn in pencil, every agreed number in ink, and every event is a line running toward one solid block: the day itself. Nothing is decorated. The dates, the sums and the gaps are the look.

Four marks carry all meaning:

| Mark | Means | Works without colour because |
|---|---|---|
| Ink | Agreed: a chosen quote, a typed number, a booked event | Solid line, heavier figure |
| Pencil | Estimate, or not booked yet | Dotted line or dotted underline |
| Highlighter | Look here: low confidence, missing, unusual term | Always sits behind words, or a dashed empty field |
| Plum | Where you are heading: the event day, the next action, this event on a scale | Filled block, bar or button |

A total is only as firm as its softest line. If one cost is pencil, the total is pencil.

## Colour

Tokens are in `tokens.css`. Ratios were calculated with the WCAG formula.

| Token | Value | On page | On wash | On mark |
|---|---|---|---|---|
| ink | #24121f | 17.37 | 15.51 | 13.89 |
| pencil | #665c69 | 6.22 | 5.55 | 4.97 |
| late | #a8200f | 7.13 | 6.37 | 5.70 |
| plum | #7a1b4e | 9.80 | 8.75 | 7.84 |
| edge (control outline, 3:1 needed) | #85787f | 4.11 | 3.67 | 3.29 |

White on plum is 10.03, and 13.41 on plum-deep. Backgrounds: page #fdfcfd, wash #f3eef2, paper #ffffff, mark #ffe27a. `rule` #ddd4da is 1.41 on page: use it only for separators, never for a control outline. Light theme only in this version.

## Type

Sofia Sans and Sofia Sans Condensed, both SIL Open Font License, self-hosted later. The mockups fall back to Avenir Next and Avenir Next Condensed on a Mac. After adding the real files, check line breaks and that tabular figures are on.

| Token | Size | Use |
|---|---|---|
| small | 13 | Scale ends, secondary facts. Nothing smaller |
| body | 15 | Everything by default |
| lead | 18 | Group names, main button |
| title | 24 | Section headings, condensed |
| date | 40, 32 narrow | Page heading, vendor totals, condensed |
| price | 64, 48 narrow | Client price only, condensed |

Condensed is for names, dates and totals. Regular width is for sentences and fields. Figures are always tabular and lining. Amounts align right; decimals appear only when they are not zero, except in a rate column, where every row shows two. No currency symbol inside the app because a workspace has one currency; the client quote needs the currency from settings.

## Space and structure

- Steps: 4, 8, 12, 16, 24, 40, 64. Page gutter 48, or 16 on narrow screens.
- Structure comes from rules: 2px ink opens a table or a sum, 1px separates rows. No boxes around groups.
- Corners are 2px. No shadows.
- Controls are 40 high, 44 on narrow screens.
- Main breakpoints: 1100 (assistant leaves the side), 900 (review stacks), 760 (narrow type and gutter).

## Components

**Finding things.** Every page of an event starts with the same menu: Overview, Price, Vendor quotes, Documents, with the way back to all events above it. A finished event lists only the parts it has. Lists have a find field. Columns and marks are named once, above the list.

**Run-up line.** All events share one axis, from 14 days back to six months ahead, so clashing dates show. Tasks are open circles; late tasks are red diamonds left of today. The line is dotted until the event is booked.

**Day block.** Plum, condensed. Outlined instead once the date has passed.

**Stage track.** Solid behind the current stage, dotted ahead. Moving a stage with open tasks asks once, in place, and never blocks. Narrow screens name only passed, current and next stages.

**Ledger.** Vendors and budget are one table: category, who, amount. Do not split them into two panels.

**Evidence scale.** Past events are dots, their ends are labelled, this event is a plum bar that moves as the amount changes. An amount outside the scale becomes an arrow. "4 past events" opens the rows behind the dots.

**Amount field.** One column for every amount, adding down to the price. The words beside it always say where it came from: chosen quote, past events, your number, or nothing to go on. A typed number offers the way back.

**Vendor comparison.** The vendor heading is a checkbox label. A selected column is shaded and gets a plum top edge. Missing items are hatched and say "Not included". Choosing two vendors with the same item warns "Paid twice" but allows it.

**Document pair.** Focusing a field lights its source in the quote; clicking the quote focuses its field. On narrow screens the document stays above and scrolls to the match.

**Assistant.** A margin beside the work, not chat bubbles. Answers show the passage, then file and page. An approval always shows the exact content, with approve, edit and reject. On narrow screens it is a full-screen sheet opened from a bottom bar that names what is waiting.

**Buttons.** One filled button per screen. Others are outlined or underlined text.

## States

Open any mockup with `?state=` to see these.

| Screen | States |
|---|---|
| events | empty, loading, error |
| event-workspace | thinking, limit (assistant only) |
| price-builder | new (no history), loading, error |
| quote-comparison | empty, loading, error |
| quote-review | upload, loading, error (scanned PDF) |

Low confidence and missing prices are on the normal price builder. Extra links: `quote-comparison.html?pick=0,2`, `quote-review.html?focus=deposit`, `event-workspace.html#assistant`.

Loading keeps the real layout and headings. Errors say what happened, what is safe, and what to do. A missing price is never shown as zero: the total says what it leaves out, and the main button goes to the gap.

## Interaction and motion

- Totals update on every keystroke. Screen readers hear the new price once, after typing pauses.
- Unreadable amounts are marked and left out, never guessed.
- Focus is a 3px ink outline, 2px away. It moves to the replacement when a pressed button disappears.
- Escape closes the assistant sheet, and focus returns to its opener.
- Only two movements: 140ms for hover, 240ms for the bar on the evidence scale. Loading lines fade slowly. All stop under reduced motion.

## Words

- Plain verbs on buttons: "Save client quote", "Add music cost". The button names the next real step.
- Sentence case. No emoji, no exclamation marks, no taglines.
- "Middle of 4 past events", not "median". "A guest", not "per capita".
- Remove a label if the value explains itself. Every field still has an accessible name.
- Never say a message was sent: the planner copies approved drafts.

## Client quote

Business, client, event, services, visible fee, tax if any, total. Never vendor costs, markup, per-service prices or notes. The backend must leave those fields out of the response, not rely on the page to hide them.

## Do not

- Stat cards, gradients, shadows, pill badges, decorative icons, avatars or charts for show
- Large rounded corners, or a card around every group
- Yellow or plum used for decoration
- Colour without a word, shape or line style beside it
- Estimates in ink, or agreed numbers in pencil
- A second filled button
- Default component-kit looks: restyle unstyled primitives with these rules
