import { expect, it } from 'vitest';
import { ARABIA_ARCHIVE } from '../../src/domain/ladderQuery';
import { ALL_MAPS } from '../../src/domain/ladderStats';
import { ladderShareUrl } from '../../src/features/ladder/shareLink';

it('#633 默认切片分享保留托管路径并使用完整规范URL', () => {
  expect(ladderShareUrl('https://example.test/aoe2-analyzer/?lang=zh#/ladder?old=1', { kind: 'rolling', requestedKey: ALL_MAPS, requestedVersion: null })).toBe(
    'https://example.test/aoe2-analyzer/?lang=zh#/ladder',
  );
});

it('#633 非默认视图和可分享Elo参数按现有查询协议编码', () => {
  const href = ladderShareUrl(
    'https://example.test/aoe2-analyzer/ladder/#/ladder',
    { kind: 'archive', archive: ARABIA_ARCHIVE, elo: '1900+', requestedVersion: null },
    'meta',
  );
  const query = new URLSearchParams(new URL(href).hash.split('?')[1]);
  expect(query.get('mode')).toBe('arabia1v1');
  expect(query.get('archive')).toBe('185872');
  expect(query.get('elo')).toBe('1900+');
  expect(query.get('view')).toBe('meta');
  expect(new URL(href).pathname).toBe('/aoe2-analyzer/ladder/');
});
