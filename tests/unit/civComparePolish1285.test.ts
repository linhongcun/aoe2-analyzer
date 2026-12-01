import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { swapCompareCivilizations } from '../../src/domain/compare';
import { parseCompareFact } from '../../src/domain/compareFactFormat';

describe('parseCompareFact (issue 1285)', () => {
  it('parses all 56x4 = 224 civs.json fact cells cleanly without dangling parentheses', () => {
    expect(civs.length).toBe(56);
    for (const civ of civs) {
      for (const key of ['uu', 'ct', 'it', 'tb'] as const) {
        const raw = civ[key];
        const parsed = parseCompareFact(raw);
        expect(parsed.main.length, `${civ.en}.${key}`).toBeGreaterThan(0);
        if (key === 'ct' || key === 'it') {
          expect(parsed.en, `${civ.en}.${key} en`).toBeTruthy();
          expect(parsed.desc, `${civ.en}.${key} desc`).toBeTruthy();
        }
        if (key === 'uu') {
          expect(parsed.en, `${civ.en}.uu en`).toBeTruthy();
          expect(parsed.main.endsWith('）')).toBe(false);
        }
        if (key === 'tb') {
          expect(parsed.en).toBeUndefined();
          expect(parsed.desc).toBeUndefined();
          expect(parsed.main).toBe(raw.trim());
        }
      }
    }
  });

  it('handles nested parentheses, half-width pipes, and multi-unit english names', () => {
    const sicilians = civs.find((c) => c.en === 'Sicilians')!;
    const ct = parseCompareFact(sicilians.ct);
    expect(ct.main).toBe('第一次十字军东征');
    expect(ct.en).toBe('First Crusade');
    expect(ct.desc).toContain('最多生效 5 座');

    const franks = civs.find((c) => c.en === 'Franks')!;
    const uu = parseCompareFact(franks.uu);
    expect(uu.main).toBe('掷斧兵 (步兵)');
    expect(uu.en).toBe('Throwing Axeman (Infantry)');

    const halfPipe = parseCompareFact('示例科技 (测试效果 -20%)|Sample Tech');
    expect(halfPipe).toEqual({ main: '示例科技', en: 'Sample Tech', desc: '测试效果 -20%' });
  });
});

describe('swapCompareCivilizations (issue 1285)', () => {
  it('swaps a and b while preserving unknown params', () => {
    expect(swapCompareCivilizations('?a=Franks&b=Britons&x=1&flag=&x=2')).toBe('?a=Britons&b=Franks&x=1&flag=&x=2');
  });

  it('returns null when both civilizations are identical', () => {
    expect(swapCompareCivilizations('?a=Franks&b=Franks')).toBeNull();
  });

  it('normalizes single-side or invalid queries before swapping', () => {
    const swappedSingle = swapCompareCivilizations('?a=Jurchens');
    expect(swappedSingle).toContain('b=Jurchens');
    expect(swappedSingle).not.toContain('a=Jurchens');

    expect(swapCompareCivilizations('?a=InvalidCiv&b=Britons')).toBe('?a=Britons&b=Franks');
  });
});
