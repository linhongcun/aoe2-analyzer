import { describe, expect, it } from 'vitest';
import { decideSimCanonical, routeWithQueryCiv, unitHashLocation, unitPath, type SimRoute } from '../../src/domain/simRoute';

const axeman: SimRoute = { id: 281, civ: 'Franks', age: 4, ids: [] };
const axemanOpen: SimRoute = { id: 281, ids: [] };
const archerChinese: SimRoute = { id: 4, civ: 'Chinese', age: 3, ids: [199] };

describe('#549 simulator path versus query civ', () => {
  it('keeps an explicit path civ and does not let an unavailable query civ become the route', () => {
    expect(routeWithQueryCiv(archerChinese, 'Mongols', ['Chinese', 'Mongols', 'Franks'])).toEqual(archerChinese);
    expect(routeWithQueryCiv(axemanOpen, 'Britons', ['Franks'])).toEqual(axemanOpen);
    expect(routeWithQueryCiv(axemanOpen, 'Mongols', ['Mongols', 'Franks']).civ).toBe('Mongols');
  });

  it('treats the router-collapsed empty segment as the same simulator route', () => {
    const canonical = unitPath(281, 'Franks', 4, []);
    expect(canonical).toBe('/unit/281/Franks/4/');
    const resolved = { civ: 'Franks', age: 4, ids: [] };
    expect(decideSimCanonical('/unit/281/Franks/4/', axeman, resolved)).toEqual({ kind: 'keep' });
    expect(decideSimCanonical('/unit/281/Franks/4', axeman, resolved)).toEqual({ kind: 'keep' });
    expect(decideSimCanonical('/unit/281', axemanOpen, resolved)).toEqual({ kind: 'replace', path: canonical });
  });

  it('replaces legacy 5-segment paths once and keeps normalized 4-segment paths idempotently', () => {
    const romans = { id: 542, civ: 'Romans', age: 4, ids: [47, 377, 883] };
    const romansRes = { civ: 'Romans', age: 4, ids: [47, 377, 883] };
    expect(decideSimCanonical('/unit/542/Romans/4/47,377,883/8', romans, romansRes)).toEqual({
      kind: 'replace',
      path: '/unit/542/Romans/4/47,377,883',
    });
    expect(decideSimCanonical('/unit/542/Romans/4/47,377,883', romans, romansRes)).toEqual({ kind: 'keep' });

    const axRes = { civ: 'Franks', age: 4, ids: [] };
    expect(decideSimCanonical('/unit/281/Franks/4//8', axeman, axRes)).toEqual({ kind: 'replace', path: '/unit/281/Franks/4/' });
    expect(decideSimCanonical('/unit/281/Franks/4//', axeman, axRes)).toEqual({ kind: 'replace', path: '/unit/281/Franks/4/' });
    expect(decideSimCanonical('/unit/281/Franks/4/', axeman, axRes)).toEqual({ kind: 'keep' });

    const archRes = { civ: 'Chinese', age: 3, ids: [199] };
    expect(decideSimCanonical('/unit/4/Chinese/3/199/', archerChinese, archRes)).toEqual({ kind: 'replace', path: '/unit/4/Chinese/3/199' });
    expect(decideSimCanonical('/unit/4/Chinese/3/199', archerChinese, archRes)).toEqual({ kind: 'keep' });
  });

  it('does not write the previous fallback over an explicit simulator path', () => {
    const live = unitHashLocation('#/unit/4/Chinese/3/199?civ=Mongols&tab=sim&x=1&x=2');
    expect(live).toEqual({ pathname: '/unit/4/Chinese/3/199', search: '?civ=Mongols&tab=sim&x=1&x=2' });
    expect(decideSimCanonical(live.pathname, axeman, { civ: 'Franks', age: 4, ids: [] })).toEqual({ kind: 'ignore' });
    expect(decideSimCanonical(live.pathname, { id: 4, ids: [] }, { civ: 'Franks', age: 4, ids: [] })).toEqual({ kind: 'ignore' });
    expect(decideSimCanonical(live.pathname, archerChinese, { civ: 'Chinese', age: 3, ids: [199] })).toEqual({ kind: 'keep' });
  });

  it('still replaces a path civ the unit cannot use with the simulator fallback', () => {
    expect(decideSimCanonical('/unit/281/Britons', { id: 281, civ: 'Britons', ids: [] }, { civ: 'Franks', age: 4, ids: [] })).toEqual({
      kind: 'replace',
      path: '/unit/281/Franks/4/',
    });
  });
});
