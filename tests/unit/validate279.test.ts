import { describe, expect, it } from 'vitest';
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
