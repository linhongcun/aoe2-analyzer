import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { decodeCustomBuildQuery, encodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, cloneCustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { trees } from './helpers';

const rules = rulesForCustomBuild({ core: CORE, trees });
const decode = (query: string) => decodeCustomBuildQuery(new URLSearchParams(query), rules);
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);

describe('issue 1845 自定义开局 URL 编解码', () => {
  it('默认值省略且键序固定，孟加拉拍堡战车链接紧凑', () => {
    const d = draft();
    d.civ = 'Bengalis';
    d.buildings = [{ buildingId: 82, count: 1 }];
    d.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 1 }];
    const q = encodeCustomBuildQuery(d, { generated: true });
    expect(q).toBe('mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1');
    expect(`#/builds?${q}`.length).toBeLessThan(120);
    const back = decode(q);
    expect(back.draft.civ).toBe('Bengalis');
    expect(back.draft.buildings).toEqual(d.buildings);
    expect(back.draft.militaryProduction).toEqual(d.militaryProduction);
    expect(back.draft.tcVillagers).toBe(1);
    expect(back.notices).toEqual([]);
  });

  it('显式空科技、全量微调与未知参数无损保留', () => {
    const d = draft();
    d.ecoTechs = [];
    d.maintenance = false;
    d.deer = 3;
    d.dist = 7;
    d.house = false;
    d.step = 4;
    d.overrides = { feudalClickVils: 23, feudalAddedVils: 4, stoneStartVil: 17, goldStartVil: 21, heavyBuilders: 5, phaseSplits: { dark: { food: 15, wood: 6, gold: 1, stone: 1 }, castle: { food: 12, wood: 12, gold: 9, stone: 0 } } };
    const q = encodeCustomBuildQuery(d, { generated: true, unknown: [['ref', 'x y'], ['marketTrade', 'keep']] });
    expect(q).toContain('tech=');
    expect(q).toContain('fv%3A23%2Cfev%3A4');
    expect(q).toContain('sp%3Adark.15-6-1-1%2Csp%3Acastle.12-12-9-0');
    const back = decode(q);
    expect(back.draft.ecoTechs).toEqual([]);
    expect(back.draft.overrides).toEqual(d.overrides);
    expect(back.unknown).toEqual([
      ['ref', 'x y'],
      ['marketTrade', 'keep'],
    ]);
  });

  it('非法兵种、TC 上限、城堡数量与损坏微调逐项容错', () => {
    const r = decode('mode=custom&v=99&civ=Bengalis&age=4&bld=82:3&tech=999,203&loom=bad&prod=38:101:2,1759:82:3,83:109:3&maint=x&deer=9&dist=99&step=x&ov=fv:99,bad,st:17,sp:dark.1-2-3');
    expect(r.versionFallback).toBe(true);
    expect(r.draft.targetAge).toBe(3);
    expect(r.draft.buildings).toEqual([{ buildingId: 82, count: 2 }]);
    expect(r.draft.ecoTechs).toEqual([202, 203]);
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([{ unitId: 1759, buildingId: 82, count: 2 }]);
    expect(r.draft.overrides).toEqual({ stoneStartVil: 17 });
    expect(r.notices.join(' ')).toContain('分享链接版本');
    expect(r.notices.join(' ')).toContain('产兵');
    expect(r.notices.join(' ')).toContain('微调项');
  });

  it('亚美尼亚修道院兼容规范化，全部产兵非法时回落 TC', () => {
    const r = decode('civ=Armenians&bld=104:1&prod=1759:82:1,999999:82:1');
    expect(r.draft.buildings).toEqual([{ buildingId: 1806, count: 1 }]);
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([]);
    expect(r.notices.join(' ')).toContain('持续生产项全部无效');
  });

  it('无额外军事行时停农非法组合自动回落', () => {
    const r = decode('prod=83:109:0');
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([]);
  });
});
