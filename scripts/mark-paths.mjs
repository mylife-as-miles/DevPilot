// The mark's paths in its 100-unit box, for the scripts that draw it outside the app (scripts/make-icon.mjs,
// mobile/scripts/android-icons.mjs). The same strings src/art/mark-shape.ts builds from the geometry of
// brand/README.md; tests/mark-cells.test.ts holds them equal.

/** The head with the visor cut out: fill it with the even-odd rule. */
export const HEAD =
  'M35.7 25.8H64.3A20 20 0 0 1 84.3 45.8V67.2A20 20 0 0 1 64.3 87.2H35.7A20 20 0 0 1 15.7 67.2V45.8A20 20 0 0 1 35.7 25.8ZM38.7 37.1H61.3A16.4 16.4 0 0 1 77.7 53.5V54.4A16.4 16.4 0 0 1 61.3 70.8H38.7A16.4 16.4 0 0 1 22.3 54.4V53.5A16.4 16.4 0 0 1 38.7 37.1Z';
/** Both ear plates. */
export const EARS = 'M14.2 40.6H10.8A3.4 3.4 0 0 0 7.4 44V62.5A3.4 3.4 0 0 0 10.8 65.9H14.2ZM85.8 40.6H89.2A3.4 3.4 0 0 1 92.6 44V62.5A3.4 3.4 0 0 1 89.2 65.9H85.8Z';
/** The `</>`, stroked with round caps and joins. */
export const CODE = 'M39.9 47 32.3 53.4 39.9 59.8M53.8 46.3 47 61.4M60.1 47 67.7 53.4 60.1 59.8';
/** The antennae and the code's stroke, in the regular weight (24 px and up) and the small one. */
export const WEIGHT = {
  regular: {
    antennae: 'M25.3 16H27.7V28H25.3ZM22.1 13.6A4.4 4.4 0 1 1 30.9 13.6A4.4 4.4 0 1 1 22.1 13.6ZM72.3 16H74.7V28H72.3ZM69.1 13.6A4.4 4.4 0 1 1 77.9 13.6A4.4 4.4 0 1 1 69.1 13.6Z',
    stroke: 3.6,
  },
  small: {
    antennae: 'M24.7 16H28.3V28H24.7ZM21.3 13.6A5.2 5.2 0 1 1 31.7 13.6A5.2 5.2 0 1 1 21.3 13.6ZM71.7 16H75.3V28H71.7ZM68.3 13.6A5.2 5.2 0 1 1 78.7 13.6A5.2 5.2 0 1 1 68.3 13.6Z',
    stroke: 5,
  },
};

/** The mark as SVG markup for a `0 0 100 100` box, in `colour`. */
export function markSvgBody(small, colour) {
  const w = small ? WEIGHT.small : WEIGHT.regular;
  return (
    `<path fill="${colour}" d="${w.antennae}${EARS}"/>` +
    `<path fill="${colour}" fill-rule="evenodd" d="${HEAD}"/>` +
    `<path fill="none" stroke="${colour}" stroke-width="${w.stroke}" stroke-linecap="round" stroke-linejoin="round" d="${CODE}"/>`
  );
}
