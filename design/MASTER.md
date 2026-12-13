# Studio design system

Studio is AJ's own production tracker for one weekly long video and the shorts cut from it.
It is read on iPhone between takes and on iPad at the desk, in light and dark.

## Starting point

`ui-ux-pro-max --design-system` suggested a flat style, Inter, and a blue SaaS palette.
We kept its rules (flat, no heavy shadows, 4.5:1 contrast, 44px touch targets, reduced motion,
SVG icons, no emoji) and replaced the palette and type, because blue-on-white Inter reads as
a template and AJ asked for something that does not.

## The one memorable thing

Shape carries the meaning. A long video is a 16:9 frame; its shorts hang under it as 9:16
portrait tiles, the shape they have on a phone. You can see at a glance which video a short
came from and how many there are.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| paper | #ECEEF1 | #14171C | page |
| card | #FFFFFF | #1D2229 | video card |
| ink | #1B2430 | #E9EDF2 | text |
| quiet | #5A6472 | #9AA4B1 | secondary text (4.6:1 on card) |
| tally | #F2B705 | #F2B705 | the next step (ink text on it) |
| live | #D3261A | #FF6B5E | published, on air |
| queued | #2C64D6 | #7FA6FF | scheduled in Buffer |
| line | #DCE0E6 | #2C333C | hairlines |

Yellow is the tally light on a camera: it means "this is the one to look at". It appears once
per card, only on the next step.

## Type

- Titles and numbers: Bricolage Grotesque (600–700), tight tracking.
- Everything else: the system font (SF Pro on iPhone and iPad), 15–17px, line-height 1.45.
- Sentence case everywhere. No all-caps labels.

## Layout

- Phone: one column, cards 16px from the edges, shorts in a horizontal scroll row.
- iPad: card splits into frame left (5/12) and details right; shorts row under both.
- Order: what needs AJ soonest first, finished videos last, standalone reels collapsed at the end.

## Rules

- One next step per card, always the first line of the card.
- Every link says where it goes (Script in Notion, Drive folder, Watch on YouTube).
- Anything that can fail says why in plain words, and keeps the last good data on screen.
