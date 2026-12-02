import { expect, it } from 'vitest';
import { fmtSide, parseSide, parseUpgradeSide } from '../../src/domain/duelState';

it('完整比较配置可往返（4 段），兼容合法 5 段旧链并静默忽略第 5 段，基准拒绝会随时代变化的预设', () => {
  const raw4 = '38.Byzantines.3.39-67-68';
  expect(fmtSide(parseUpgradeSide(raw4)!)).toBe(raw4);
  expect(fmtSide(parseUpgradeSide('38.Byzantines.3.')!)).toBe('38.Byzantines.3.');
  expect(fmtSide(parseUpgradeSide('38.Byzantines.3.39-67-68.0-1')!)).toBe(raw4);
  expect(fmtSide(parseUpgradeSide('38.Byzantines.3..')!)).toBe('38.Byzantines.3.');
  expect(parseUpgradeSide('38.Byzantines.3.f')?.techs).toBe('f');
  expect(parseUpgradeSide('38.Byzantines.3.f.')?.techs).toBe('f');
  expect(parseUpgradeSide('38.Byzantines.3.f', false)).toBeNull();
  expect(parseUpgradeSide('38.Byzantines.3.f.', false)).toBeNull();
});

it.each([
  null,
  '',
  '38.Byzantines.3',
  '38.Byzantines.5.',
  '38.Byzantines.5..',
  '38.Byzantines.3.67-bad',
  '38.Byzantines.3.67-bad.',
  '38.Byzantines.3.67.abc',
  '38.Byzantines.3.67..extra',
  '38.Byzantines.3.67.0.1',
  '38.Byzantines.3..-1',
  '9007199254740992.Byzantines.3.',
  '9007199254740992.Byzantines.3..',
])('比较拒绝损坏链接 %s，不沿用普通 PK 的容错回退', (raw) => {
  expect(parseUpgradeSide(raw)).toBeNull();
});

it('旧 PK 省略时代、使用预设的链接解析不受严格比较解析影响', () => {
  const fallback = { uid: 569, civ: 'Franks', age: 4, techs: 'f' as const };
  expect(parseSide('38.Byzantines..f.', fallback)).toMatchObject({ uid: 38, age: 4, ageSet: false, techs: 'f' });
  expect(parseSide('38.Byzantines..f', fallback)).toMatchObject({ uid: 38, age: 4, ageSet: false, techs: 'f' });
});

it('溢出科技或旧第 5 段团队 ID 必须拒绝，不能被旧数字列表过滤为空方案', () => {
  const overflow = '9'.repeat(400);
  expect(parseUpgradeSide(`38.Byzantines.3.${overflow}`)).toBeNull();
  expect(parseUpgradeSide(`38.Byzantines.3.${overflow}.`)).toBeNull();
  expect(parseUpgradeSide(`38.Byzantines.3..${overflow}`)).toBeNull();
});
