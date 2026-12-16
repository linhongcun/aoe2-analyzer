import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error CI policy is a native Node module without a declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';

describe('duel 2312 stylesheet scope', () => {
  it('keeps duel-d2.css and duel-sticky.css scoped to the duel root without sibling combinators', () => {
    for (const file of ['src/features/duel/duel-d2.css', 'src/features/duel/duel-sticky.css']) {
      expect(duelCssOnly(null, readFileSync(file, 'utf8')), file).toBe(true);
    }
  });
});
