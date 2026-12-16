import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/ci-scope.mjs is a native Node ESM module without declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';

const CSS_PATH = 'src/features/duel/battle-replay-stable.css';

describe('duel replay stable stylesheet', () => {
  it('stays scoped to the duel pane and avoids descendant combinators', () => {
    const css = readFileSync(CSS_PATH, 'utf8');
    expect(duelCssOnly(null, css)).toBe(true);
    expect(css).toContain('#duel.pane .battle-replay:not(.br-fallback)');
    expect(css).toContain('.br-side-dismount-row');
    expect(css).toContain('.br-marker-list.has-building-collapsed');
    expect(css).toContain('.br-current-node.has-event-reserve');
  });

  it('does not introduce explicit font sizes below the 12px floor', () => {
    const css = readFileSync(CSS_PATH, 'utf8');
    const offenders = [...css.matchAll(/font-size\s*:\s*([0-9.]+)px/gi)].filter((match) => Number(match[1]) < 12).map((match) => match[0]);
    expect(offenders).toEqual([]);
  });
});
