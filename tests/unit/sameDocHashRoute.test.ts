/** Unit tests for same-document <base>-safe hash route extraction (issue 2643). */
import { describe, expect, it } from 'vitest';
import { extractSameDocHashRoute } from '../../src/domain/portalNavigation';

describe('extractSameDocHashRoute (issue 2643)', () => {
  it('extracts relative and same-document absolute hash routes preserving query and anchor', () => {
    const cases: readonly [string | null, string, string | null][] = [
      ['#/market', 'https://host/aoe2-analyzer/', '/market'],
      ['#/dashboards/gold-and-cost#dash-econ-trade', 'https://host/aoe2-analyzer/', '/dashboards/gold-and-cost#dash-econ-trade'],
      [
        'https://host/aoe2-analyzer/dashboards/gathering/#/market',
        'https://host/aoe2-analyzer/dashboards/gathering/#/dashboards/gathering?farms=24',
        '/market',
      ],
      [
        'https://host/aoe2-analyzer/dashboards/gathering/#/dashboards/gold-and-cost?sub=resources#dash-econ-a2',
        'https://host/aoe2-analyzer/dashboards/gathering/#/dashboards/gathering',
        '/dashboards/gold-and-cost?sub=resources#dash-econ-a2',
      ],
      [
        'https://host/aoe2-analyzer/dashboard/?tab=economy#/duel?a=4',
        'https://host/aoe2-analyzer/dashboard/?tab=economy#/dashboard?tab=economy',
        '/duel?a=4',
      ],
      ['https://github.com/linhongcun/aoe2-analyzer', 'https://host/aoe2-analyzer/', null],
      ['https://other.example/aoe2-analyzer/#/market', 'https://host/aoe2-analyzer/', null],
      ['https://host/aoe2-analyzer/other/#/market', 'https://host/aoe2-analyzer/market/', null],
      ['#dash-econ-farm', 'https://host/aoe2-analyzer/dashboards/gathering/', null],
      ['', 'https://host/aoe2-analyzer/', null],
      [null, 'https://host/aoe2-analyzer/', null],
    ];
    for (const [raw, cur, expected] of cases) {
      expect(extractSameDocHashRoute(raw, cur), `${raw} @ ${cur}`).toBe(expected);
    }
  });
});
