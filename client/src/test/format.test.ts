import { formatMoney, formatWhen, statusLabel } from '../format';

describe('formatters', () => {
  it('formats money, status, and a clinic-local time', () => {
    expect(formatMoney(12050, 'USD')).toBe('$120.50');
    expect(statusLabel('no_show')).toBe('no show');
    expect(formatWhen('2026-12-21T09:00:00.000Z', 'UTC')).toContain('9:00');
  });
});
