import { describe, expect, it } from 'vitest';
import { decodeScouting, defaultScoutingConfig, encodeScouting, isScoutingTimeText, scoutingTimeError } from '../../src/domain/scouting';
import { hasExactKeys, isClockText, isRecord, textCharacterProblem, textLength } from '../../src/domain/validate';

describe('#279 共用校验原语', () => {
  it('对象与字段检查仍按原有自有键规则，不擅自收紧对象种类', () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord(new Date())).toBe(true);
    expect(hasExactKeys({ a: 1 }, ['a'])).toBe(true);
    expect(hasExactKeys({ a: 1, b: 2 }, ['a'])).toBe(false);
    expect(hasExactKeys(Object.create({ a: 1 }) as Record<string, unknown>, ['a'])).toBe(false);
  });
  it('长度单位可选，字符检查不归一化合法文本', () => {
    expect(textLength('😀e\u0301')).toBe(4);
    expect(textLength('😀e\u0301', 'code-points')).toBe(3);
    expect(textCharacterProblem('Ｃtrl + 😀')).toBeNull();
    expect(textCharacterProblem('\ud800')).toBeNull();
    expect(textCharacterProblem('\ud800', { rejectUnpairedSurrogates: true })).toBe('unicode');
  });
  it('只在指定策略中拒绝方向标记或允许多行，并返回首个非法字符类别', () => {
    expect(textCharacterProblem('\u200f')).toBeNull();
    expect(textCharacterProblem('\u200f', { rejectDirectionalMarks: true })).toBe('control');
    expect(textCharacterProblem('\t\n\r', { multiline: true })).toBeNull();
    expect(textCharacterProblem('\u0000', { multiline: true })).toBe('control');
    expect(textCharacterProblem('\n\ud800', { rejectUnpairedSurrogates: true })).toBe('control');
    expect(textCharacterProblem('\ud800\n', { rejectUnpairedSurrogates: true })).toBe('unicode');
  });
  it('只判断调用方给定的时间位数，不替调用方决定可选空值', () => {
    expect(isClockText('', { minuteDigits: 4, hourDigits: 3 })).toBe(false);
    expect(isClockText('9999:59', { minuteDigits: 4, hourDigits: 3 })).toBe(true);
    expect(isClockText('9999:59', { minuteDigits: 3, hourDigits: 2 })).toBe(false);
    expect(isClockText('9:60', { minuteDigits: 4, hourDigits: 3 })).toBe(false);
  });
});

describe('#279 保留侦察模块已有的输入边界', () => {
  it('侦察按UTF-16计数', () => {
    expect(isScoutingTimeText('😀'.repeat(16))).toBe(true);
    expect(isScoutingTimeText('😀'.repeat(17))).toBe(false);
  });

  it.each(['\u061c', '\u200e', '\u200f'])('方向标记%j在侦察时间文本中允许', (value) => {
    expect(isScoutingTimeText(value)).toBe(true);
  });

  it.each(['\ud800', '\udfff'])('不完整surrogate%j在侦察中被拒绝', (value) => {
    expect(isScoutingTimeText(value)).toBe(false);
  });

  it.each(['\u0000', '\u001f', '\u007f', '\u0085', '\u009f', '\u202a', '\u202e', '\u2066', '\u2069'])('隐藏字符%j在侦察中拒绝', (value) => {
    expect(isScoutingTimeText(value)).toBe(false);
  });

  it('侦察单行文本拒绝换行', () => {
    expect(isScoutingTimeText('\n')).toBe(false);
  });

  it.each([
    ['', true],
    ['0:00', true],
    ['999:59', true],
    ['99:59:59', true],
    ['9999:59', false],
    ['999:59:59', false],
    ['10000:00', false],
    ['1000:00:00', false],
    ['1:60', false],
    ['1:00:60', false],
    ['1:2', false],
    [' 1:00', false],
  ] as const)('时间%j的侦察位数限制保持独立', (value, scouting) => {
    expect(scoutingTimeError(value) === null).toBe(scouting);
  });

  it('语义上错误的时间仍可完整恢复，格式问题不升级为结构损坏', () => {
    const scouting = defaultScoutingConfig();
    scouting.observations['military-building'].at = '稍后';
    expect(isScoutingTimeText('稍后')).toBe(true);
    expect(decodeScouting('?' + encodeScouting(scouting))).toEqual({ config: scouting, locked: false, errors: [] });
    expect(scoutingTimeError('稍后')).not.toBeNull();
  });
});
