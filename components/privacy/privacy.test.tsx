import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Amount } from '@/components/finance/amount';
import { MoneyText } from '@/components/finance/money-text';
import { PrivacyProvider } from '@/components/privacy/privacy-provider';
import { maskMoney, money, MASKED_MONEY_LABEL } from '@/lib/money';
import { privacyFromCookie } from '@/lib/privacy';

/** HP-053: privacy mode hides the digits and the spoken figure, nothing else. */

const big = money(123456789n, 'PHP'); // ₱1,234,567.89
const small = money(500n, 'PHP'); // ₱5.00

const render = (hidden: boolean, node: React.ReactNode) =>
  renderToStaticMarkup(<PrivacyProvider initialHidden={hidden}>{node}</PrivacyProvider>);

describe('privacy mode', () => {
  it('masks every figure to the same length, keeping only the currency', () => {
    expect(maskMoney(big)).toBe(maskMoney(small));
    expect(maskMoney(big)).toBe('₱•••••');
    expect(maskMoney(money(100n, 'USD'))).toBe('$•••••');
  });

  it('reads only the exact cookie value 1 as on', () => {
    expect(privacyFromCookie('1')).toBe(true);
    for (const v of [undefined, '', '0', 'true', '1 '])
      expect(privacyFromCookie(v)).toBe(false);
  });

  it('shows the figure and its label when off', () => {
    const html = render(false, <Amount value={big} tone="expense" showSign />);
    expect(html).toContain('1,234,567.89');
    expect(html).toContain('aria-label="-₱1,234,567.89"');
  });

  it('hides the digits, the sign, the colour and the spoken label when on', () => {
    const html = render(true, <Amount value={big} tone="expense" showSign />);
    expect(html).not.toMatch(/\d/);
    expect(html).toContain(`aria-label="${MASKED_MONEY_LABEL}"`);
    expect(html).not.toContain('text-danger-text');
    expect(html).toContain('₱•••••');
  });

  it('masks figures inside running text too', () => {
    expect(
      render(
        true,
        <p>
          Short by <MoneyText value={big} />
        </p>,
      ),
    ).not.toMatch(/\d/);
    expect(
      render(
        false,
        <p>
          Short by <MoneyText value={big} />
        </p>,
      ),
    ).toContain('1,234,567.89');
  });

  it('defaults to showing figures outside a provider (public pages)', () => {
    expect(renderToStaticMarkup(<Amount value={small} />)).toContain('5.00');
  });
});
