import { describe, expect, it } from 'vitest';
import {
  decodeMixedDuel,
  emptyMixedDuel,
  emptyMixedDuelDecode,
  encodeMixedDuel,
  isMixedDuelLink,
  isPureMixedDuelEntry,
  mixedDataVersion,
  mixedRawTeamDirty,
} from '../../src/domain/mixedDuelParams';

const sample = () => ({
  ...emptyMixedDuel('fixed-data'),
  a: {
    civ: 'Japanese',
    age: '4',
    techs: ['67', '68'],
    rows: [
      { uid: '359', qty: '20' },
      { uid: '567', qty: '15' },
    ],
  },
  b: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '283', qty: '2' }] },
});
describe('#1054 strict mixed configuration protocol', () => {
  it('all context, row order, form IDs and quantities round-trip without local state', () => {
    const input = sample(),
      query = encodeMixedDuel(input);
    expect(decodeMixedDuel(new URLSearchParams(query.toString()))).toEqual({
      input,
      errors: [],
      legacy: false,
      sharedErrors: [],
      sideErrors: { a: [], b: [] },
    });
    expect(query.get('m')).toBe('mix');
    expect(query.get('ma')).not.toContain('"team"');
    expect(query.get('mb')).not.toContain('"team"');
    expect(mixedRawTeamDirty(query)).toBe(false);
    expect(input.a.rows[0]?.uid).toBe('359');
  });
  it('silently ignores legacy team keys in ma/mb while flagging mixedRawTeamDirty for canonical cleanup', () => {
    for (const legacyTeam of [['8'], [], ['15', '15'], ['invalid']]) {
      const base = sample();
      const q = encodeMixedDuel(base);
      q.set('ma', JSON.stringify({ ...base.a, team: legacyTeam }));
      expect(mixedRawTeamDirty(q)).toBe(true);
      const decoded = decodeMixedDuel(q);
      expect(decoded).toEqual({
        input: base,
        errors: [],
        legacy: false,
        sharedErrors: [],
        sideErrors: { a: [], b: [] },
      });
      const reEncoded = encodeMixedDuel(decoded.input);
      expect(mixedRawTeamDirty(reEncoded)).toBe(false);
      expect(reEncoded.get('ma')).not.toContain('"team"');
    }
    const broken = encodeMixedDuel(sample());
    broken.set('ma', '{');
    expect(mixedRawTeamDirty(broken)).toBe(false);
  });
  it('invalid raw quantities, unknown identities and fourth row survive decode for field correction', () => {
    const input = sample();
    input.a.rows = [
      { uid: 'unknown', qty: '' },
      { uid: '93', qty: '1.2' },
      { uid: '93', qty: '-2' },
      { uid: '567', qty: 'Infinity' },
    ];
    expect(decodeMixedDuel(encodeMixedDuel(input))).toEqual({ input, errors: [], legacy: false, sharedErrors: [], sideErrors: { a: [], b: [] } });
  });
  it('valid queue-v1 input is marked for explicit upgrade without rewriting the payload', () => {
    const input = { ...sample(), rule: 'queue-v1', data: 'previous-data' };
    const params = encodeMixedDuel(input);
    expect(decodeMixedDuel(params)).toMatchObject({ input, legacy: true, errors: [] });
    params.set('ma', '{');
    expect(decodeMixedDuel(params)).toMatchObject({ legacy: false, errors: ['A 方链接 JSON 格式损坏'] });
  });
  it('distinguishes unusable shared and single-side configuration without discarding the healthy side', () => {
    const q = encodeMixedDuel(sample());
    q.set('ma', '{');
    let decoded = decodeMixedDuel(q);
    expect(decoded.input.b).toEqual(sample().b);
    expect(decoded.sideErrors.a).toEqual(['A 方链接 JSON 格式损坏']);
    expect(decoded.sideErrors.b).toEqual([]);
    expect(decoded.sharedErrors).toEqual([]);
    q.set('rule', 'unknown');
    decoded = decodeMixedDuel(q);
    expect(decoded.sharedErrors).toEqual(['规则版本不受支持：unknown']);
    expect(decoded.errors).toHaveLength(2);
  });
  it.each(['m=n&m=mix', 'm=mix&m=n', '', 'm=Mix'])('dispatches malformed mode %s to strict decoding before old fallback', (prefix) => {
    const query = new URLSearchParams(prefix + '&rule=queue-v1&data=x&ma={}&mb={}');
    expect(isMixedDuelLink(query)).toBe(true);
    expect(decodeMixedDuel(query).errors.length).toBeGreaterThan(0);
  });
  it('normal legacy links remain legacy and no input is mutated', () => {
    for (const raw of ['', 'm=n&na=20', 'm=1&a=93.Franks.4..', 'm=r&bud=5000', 'm=t&vil=10']) expect(isMixedDuelLink(new URLSearchParams(raw))).toBe(false);
    const query = encodeMixedDuel(sample()),
      before = query.toString();
    decodeMixedDuel(query);
    expect(query.toString()).toBe(before);
  });
  it.each(['rule', 'data', 'ma', 'mb'])('missing %s is an explicit protocol failure', (key) => {
    const q = encodeMixedDuel(sample());
    q.delete(key);
    expect(decodeMixedDuel(q).errors.length).toBeGreaterThan(0);
  });
  it('unknown rule, duplicate/unknown fields and broken JSON do not become a valid default duel', () => {
    for (const change of [
      (q: URLSearchParams) => q.set('rule', 'queue-v99'),
      (q: URLSearchParams) => q.append('ma', '{}'),
      (q: URLSearchParams) => q.set('extra', 'x'),
      (q: URLSearchParams) => q.set('ma', '{'),
      (q: URLSearchParams) => q.set('ma', '[]'),
      (q: URLSearchParams) => q.set('ma', JSON.stringify({ ...sample().a, rows: [null, { uid: 93, qty: 1 }, { uid: '93', qty: '1', extra: true }], other: 1 })),
    ]) {
      const q = encodeMixedDuel(sample());
      change(q);
      expect(decodeMixedDuel(q).errors.length).toBeGreaterThan(0);
    }
  });
  it('data identity uses sorted fixed source pins, not app SHA/version; changes are detectable but not auto-confirmed', () => {
    const one = { patch: { build: 188329 }, sources: { tree: { commit: 'abc' }, dat: { commit: 'def', sha256: 'hash' } } };
    expect(mixedDataVersion(one)).toBe('DE-188329|dat:hash|tree:abc');
    expect(mixedDataVersion({ ...one, sources: { dat: one.sources.dat, tree: one.sources.tree } })).toBe(mixedDataVersion(one));
    const input = sample();
    const before = encodeMixedDuel(input);
    const after = decodeMixedDuel(before);
    expect(after.input.data).toBe('fixed-data');
    expect(after.input.data).not.toBe(mixedDataVersion(one));
  });
});

describe('issue 1682 pure mode entry predicate', () => {
  it.each(['m=mix', 'm=mix&', '&m=mix', 'm=mix&&', 'm=%6dix', '%6d=mix'])('accepts pure entry %s', (raw) => {
    expect(isPureMixedDuelEntry(new URLSearchParams(raw))).toBe(true);
    expect(isMixedDuelLink(new URLSearchParams(raw))).toBe(true);
  });
  it.each([
    '',
    '&',
    'm=1',
    'm=n&na=20',
    'a=93.Franks.4..',
    'm=Mix',
    'M=mix',
    'm=MIX',
    'm=mix%20',
    'm=mix+',
    'm=mix&m=mix',
    'm=n&m=mix',
    'm=mix&m=n',
    'm=mix&ma=',
    'm=mix&mb=',
    'm=mix&data=',
    'm=mix&rule=',
    'm=mix&=',
    'm=mix&=1',
    'm=mix&x',
    'm=mix&x=',
    'm=mix&x=1',
    'm=mix&me=Franks',
    'm=mix&utm_source=x',
    'm=mix&a=569.Franks.4.f.',
    'm=mix&ma={bad',
  ])('rejects non-pure entry %s', (raw) => {
    expect(isPureMixedDuelEntry(new URLSearchParams(raw))).toBe(false);
  });
  it('keeps strict decode errors for bare m=mix while preserving baseline single-duel dispatch for bare m=Mix', () => {
    expect(decodeMixedDuel(new URLSearchParams('m=mix')).errors).toHaveLength(4);
    expect(decodeMixedDuel(new URLSearchParams('m=Mix')).errors.length).toBeGreaterThan(0);
    expect(isMixedDuelLink(new URLSearchParams('m=Mix'))).toBe(false);
    expect(isMixedDuelLink(new URLSearchParams('m=Mix&rule=x&data=x&ma={}&mb={}'))).toBe(true);
    expect(decodeMixedDuel(new URLSearchParams('m=Mix&rule=x&data=x&ma={}&mb={}')).errors.length).toBeGreaterThan(0);
    expect(isPureMixedDuelEntry(new URLSearchParams('rule=queue-v1&data=x&ma={}&mb={}'))).toBe(false);
    expect(isPureMixedDuelEntry(encodeMixedDuel(sample()))).toBe(false);
  });
  it('corrupted mb preserves the healthy a side payload', () => {
    const q = encodeMixedDuel(sample());
    q.set('mb', '{');
    const decoded = decodeMixedDuel(q);
    expect(decoded.input.a).toEqual(sample().a);
    expect(decoded.sideErrors.b).toEqual(['B 方链接 JSON 格式损坏']);
    expect(isPureMixedDuelEntry(q)).toBe(false);
  });
  it('emptyMixedDuelDecode yields a stable error-free decode shape pinned to the given data version', () => {
    const empty = emptyMixedDuelDecode('fixed-data');
    expect(empty.errors).toEqual([]);
    expect(empty.sharedErrors).toEqual([]);
    expect(empty.sideErrors).toEqual({ a: [], b: [] });
    expect(empty.legacy).toBe(false);
    expect(empty.input.data).toBe('fixed-data');
    expect(empty.input.a.rows).toEqual([]);
    expect(empty.input.b.rows).toEqual([]);
  });
});
