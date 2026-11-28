import { describe, expect, it } from 'vitest';
import { SIM_NOTE_LIST, SIM_NOTES } from '../../src/domain/mechanismNotes';

describe('#800 备注注册表 SimNote', () => {
  it('所有导出的备注常量都有唯一 id、scope、status 和原文', () => {
    expect(SIM_NOTE_LIST.length).toBeGreaterThan(60);
    expect(Object.keys(SIM_NOTES)).toHaveLength(SIM_NOTE_LIST.length);
    const ids = new Set<string>();
    const scopes = new Set<string>();
    for (const note of SIM_NOTE_LIST) {
      expect(note.id).toMatch(/^[a-z0-9-]+$/);
      expect(ids.has(note.id), note.id).toBe(false);
      ids.add(note.id);
      expect(note.scope).toMatch(/^(build-sim|ui)$/);
      scopes.add(note.scope);
      expect(['verified', 'unverified', 'assumption']).toContain(note.status);
      expect(note.text.trim().length).toBeGreaterThan(0);
      if (note.civ !== undefined) expect(note.civ.trim().length).toBeGreaterThan(0);
      expect(SIM_NOTES[note.id]).toBe(note);
    }
    expect(scopes).toEqual(new Set(['build-sim', 'ui']));
  });

  it('包含核心基线条目与后续新增的 no-normal-attack-reason', () => {
    // 移除一次性迁移的 76 条脆性深度相等快照，保留核心条目与新增常量注册校验（Issue 1605）。
    for (const [id, expected] of [
      ['armenian-cart-note', { civ: 'Armenians', scope: 'build-sim', status: 'assumption' }],
      ['bengali-spawn-note', { civ: 'Bengalis', scope: 'build-sim', status: 'assumption' }],
      ['chinese-opening-note', { civ: 'Chinese', scope: 'build-sim', status: 'assumption' }],
      ['wei-spawn-note', { civ: 'Wei', scope: 'build-sim', status: 'assumption' }],
      ['forager-wood-note', { scope: 'build-sim', status: 'assumption' }],
      ['dps-unavailable-reason', { scope: 'ui', status: 'unverified' }],
      ['siege-mangonel-reason', { scope: 'ui', status: 'unverified' }],
      ['siege-stone-defense-reason', { scope: 'ui', status: 'unverified' }],
    ] as const) {
      expect(SIM_NOTES[id], id).toMatchObject({ id, ...expected });
      expect(SIM_NOTES[id]!.text.trim().length, id).toBeGreaterThan(0);
    }
    expect(SIM_NOTES['no-normal-attack-reason']).toEqual({
      id: 'no-normal-attack-reason',
      scope: 'ui',
      status: 'unverified',
      text: '无普通攻击',
    });
  });
});
