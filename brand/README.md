# Devpilot's mark

A robot's head: antennae, ear plates, and a visor holding `</>`. It is drawn flat in one colour, with the visor cut out so the ground shows through. The author's original was a blue app icon; this is its black-and-white redraw for the app's monochrome look (ivory on ink, ink on paper).

| File | Use |
| --- | --- |
| `devpilot-mark.svg` | Ivory mark for dark grounds, 24 px and up. |
| `devpilot-mark-ink.svg` | Ink mark for light grounds (paper), 24 px and up. |
| `devpilot-mark-small.svg`, `-small-ink.svg` | The same mark for smaller sizes: heavier antennae and a bolder `</>`, so it stays legible at 16 to 22 px. |
| `devpilot-icon.svg`, `devpilot-icon-small.svg` | App icon: the ivory mark on a rounded ink plate (small: for 32 px and below). |

All of them share one geometry in a 100-unit viewBox:

| Part | Geometry |
| --- | --- |
| Head | `15.7 25.8 68.6 61.4`, radius 20 |
| Visor | `22.3 37.1 55.4 33.7`, radius 16.4, cut out |
| Ear plates | 7.4–14.2 and 85.8–92.6, from 40.6 to 65.9 |
| Antennae | Balls at (26.5, 13.6) and (73.5, 13.6) |
| `</>` | Strokes of 3.6, or 5 in the small mark |

Code that draws the mark (the app's `src/art/Logo.tsx`, the website's `src/icons.ts`, the icon script) uses these numbers.

`source/devpilot-robot-original.png` is the author's original blue robot (1254x1254 PNG) that these SVGs were drawn from.
