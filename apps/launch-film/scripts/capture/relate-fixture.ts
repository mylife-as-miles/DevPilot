/**
 * The checkout sample project the RelateDB captures run on (docs/intelligence/DEMO.md's checkout fixture, grown
 * into a small TypeScript service so the codebase graph has files, symbols and calls to show). Every file the
 * controlled agents write later is here too, so a turn's edit is a real write of known text.
 */

export const PROJECT = 'checkout';

/** The project as it is first committed. */
export const BASE: Record<string, string> = {
  'package.json': `{
  "name": "checkout",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --experimental-strip-types --test test/"
  }
}
`,
  'src/money.ts': `export type Currency = 'USD' | 'EUR' | 'GBP';

/** Amounts inside the service are whole cents. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function formatMoney(cents: number, currency: Currency): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}
`,
  'src/cart.ts': `import type { Currency } from './money.ts';

export interface CartLine {
  sku: string;
  quantity: number;
  unitPrice: number;
}

export interface Cart {
  lines: CartLine[];
  currency: Currency;
}

export function subtotal(cart: Cart): number {
  return cart.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}
`,
  'src/tax.ts': `export type Region = 'us-ca' | 'us-ny' | 'eu-de';

const RATES: Record<Region, number> = { 'us-ca': 0.0725, 'us-ny': 0.04, 'eu-de': 0.19 };

export function taxFor(amount: number, region: Region): number {
  return Math.round(amount * RATES[region]);
}
`,
  'src/checkout.ts': `import { subtotal, type Cart } from './cart.ts';
import type { Currency } from './money.ts';
import { taxFor, type Region } from './tax.ts';

export interface CheckoutResult {
  subtotal: number;
  tax: number;
  total: number;
  currency: Currency;
}

export function checkout(cart: Cart, region: Region): CheckoutResult {
  const base = subtotal(cart);
  const tax = taxFor(base, region);
  return { subtotal: base, tax, total: base + tax, currency: cart.currency };
}
`,
  'src/legacy/v1.ts': `import type { CheckoutResult } from '../checkout.ts';
import { formatMoney } from '../money.ts';

/** The response the mobile app before 4.0 reads. */
export function toV1(result: CheckoutResult) {
  return { total: result.total, currency: result.currency, display: formatMoney(result.total, result.currency) };
}
`,
  'src/api/routes.ts': `import type { Cart } from '../cart.ts';
import { checkout } from '../checkout.ts';
import { toV1 } from '../legacy/v1.ts';
import type { Region } from '../tax.ts';

export interface CheckoutRequest {
  cart: Cart;
  region: Region;
  version?: number;
}

export function postCheckout(body: CheckoutRequest) {
  const result = checkout(body.cart, body.region);
  return body.version === 1 ? toV1(result) : result;
}
`,
  'test/checkout.test.ts': `import test from 'node:test';
import assert from 'node:assert/strict';
import { checkout } from '../src/checkout.ts';

const cart = { currency: 'USD' as const, lines: [{ sku: 'mug', quantity: 2, unitPrice: 1450 }, { sku: 'tee', quantity: 1, unitPrice: 2400 }] };

test('checkout keeps total and currency for older clients', () => {
  const result = checkout(cart, 'us-ny');
  assert.equal(result.total, 5512);
  assert.equal(result.currency, 'USD');
});

test('tax follows the region', () => {
  assert.equal(checkout(cart, 'eu-de').tax, 1007);
});
`,
  'test/money.test.ts': `import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, toCents } from '../src/money.ts';

test('amounts become whole cents', () => {
  assert.equal(toCents(19.99), 1999);
});

test('cents format at the edge', () => {
  assert.equal(formatMoney(1999, 'USD'), '$19.99');
});
`,
};

/** Codex's first discount turn: the discount is not rounded, so its test fails. */
export const DISCOUNT_BUGGY = `export interface DiscountCode {
  code: string;
  percent: number;
}

const CODES: Record<string, DiscountCode> = {
  WELCOME10: { code: 'WELCOME10', percent: 10 },
  SPRING15: { code: 'SPRING15', percent: 15 },
};

export function findCode(code: string | undefined): DiscountCode | undefined {
  return code ? CODES[code.toUpperCase()] : undefined;
}

export function discountFor(amount: number, code: DiscountCode): number {
  return (amount * code.percent) / 100;
}
`;

/** What fixed it: the discount is rounded to whole cents before it is applied. */
export const DISCOUNT_FIXED = DISCOUNT_BUGGY.replace(
  'return (amount * code.percent) / 100;',
  'return Math.round((amount * code.percent) / 100);',
);

/** Claude Code's change in "Update the checkout response": the two fields the old app reads, marked. */
export const CHECKOUT_STABLE = BASE['src/checkout.ts'].replace(
  '  tax: number;\n  total: number;\n',
  '  tax: number;\n  // The mobile app before 4.0 reads these two directly (src/legacy/v1.ts): keep them at the top level.\n  total: number;\n',
);

export const CHECKOUT_DISCOUNT = `import { subtotal, type Cart } from './cart.ts';
import { discountFor, findCode } from './discount.ts';
import type { Currency } from './money.ts';
import { taxFor, type Region } from './tax.ts';

export interface CheckoutResult {
  subtotal: number;
  discount: number;
  tax: number;
  // The mobile app before 4.0 reads these two directly (src/legacy/v1.ts): keep them at the top level.
  total: number;
  currency: Currency;
}

export function checkout(cart: Cart, region: Region, discountCode?: string): CheckoutResult {
  const base = subtotal(cart);
  const code = findCode(discountCode);
  const discount = code ? discountFor(base, code) : 0;
  const tax = taxFor(base - discount, region);
  return { subtotal: base, discount, tax, total: base - discount + tax, currency: cart.currency };
}
`;

export const DISCOUNT_TEST = `import test from 'node:test';
import assert from 'node:assert/strict';
import { checkout } from '../src/checkout.ts';

const lamp = { currency: 'USD' as const, lines: [{ sku: 'lamp', quantity: 1, unitPrice: 4999 }] };

test('a 15% code rounds the discount to whole cents', () => {
  const result = checkout(lamp, 'us-ny', 'SPRING15');
  assert.equal(result.discount, 750);
  assert.equal(result.total, 4419);
});

test('an unknown code changes nothing', () => {
  assert.equal(checkout(lamp, 'us-ny', 'NOPE').discount, 0);
});
`;

export const ROUTES_DISCOUNT = BASE['src/api/routes.ts']
  .replace('  version?: number;\n', '  version?: number;\n  discountCode?: string;\n')
  .replace('checkout(body.cart, body.region)', 'checkout(body.cart, body.region, body.discountCode)');

/** Claude's handover turn: the v1 response the older mobile app reads gains the discount. */
export const V1_DISCOUNT = `import type { CheckoutResult } from '../checkout.ts';
import { formatMoney } from '../money.ts';

/** The response the mobile app before 4.0 reads. */
export function toV1(result: CheckoutResult) {
  return {
    total: result.total,
    currency: result.currency,
    display: formatMoney(result.total, result.currency),
    discount: result.discount ? formatMoney(result.discount, result.currency) : undefined,
  };
}
`;

/** Codex continues the task after the handover: a test for the v1 discount. */
export const V1_TEST = `import test from 'node:test';
import assert from 'node:assert/strict';
import { postCheckout } from '../src/api/routes.ts';

const cart = { currency: 'USD' as const, lines: [{ sku: 'lamp', quantity: 1, unitPrice: 4999 }] };

test('v1 keeps total and currency and adds the discount', () => {
  const v1 = postCheckout({ cart, region: 'us-ny', version: 1, discountCode: 'SPRING15' });
  assert.equal(v1.total, 4419);
  assert.equal(v1.currency, 'USD');
  assert.equal(v1.discount, '$7.50');
});
`;
