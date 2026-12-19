import { describe, expect, it } from 'vitest';
import { metricLines, rate } from './product-metrics';

describe('product metrics (HP-055)', () => {
  it('states the denominator and withholds a percentage for tiny groups', () => {
    expect(rate(0, 0)).toBe('no one yet');
    expect(rate(2, 3)).toBe('2 of 3');
    expect(rate(3, 12)).toBe('25% (3 of 12)');
  });

  it('renders every metric with a definition, and copes with an empty database', () => {
    const lines = metricLines({ median_hours_to_first: null });
    expect(lines).toHaveLength(14);
    expect(lines.every((l) => l.note.length > 0)).toBe(true);
    expect(lines.find((l) => l.label === 'Time to first transaction')!.value).toBe(
      'no data yet',
    );
  });
});
