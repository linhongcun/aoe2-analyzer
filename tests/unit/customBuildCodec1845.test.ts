import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  cloneCustomBuildDraft,
  customBuildConfigKey,
  customBuildShareUrl,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  hasCustomOverrides,
} from '../../src/features/builds/custom/customBuildCodec';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { trees } from './helpers';

const rules = rulesForCustomBuild({ core: CORE, trees });
const decode = (query: string) => decodeCustomBuildQuery(new URLSearchParams(query), rules);
const draft = () => cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT);

describe('issue 1845 自定义开局 URL 编解码', () => {
  it('默认值省略且键序固定，孟加拉拍堡战车链接紧凑且幂等', () => {
    const d = draft();
    d.civ = 'Bengalis';
    d.buildings = [{ buildingId: 82, count: 1 }];
    d.militaryProduction = [{ unitId: 1759, buildingId: 82, count: 1 }];
    const q = encodeCustomBuildQuery(d, { generated: true });
    expect(q).toBe('mode=custom&v=1&civ=Bengalis&bld=82%3A1&prod=83%3A109%3A1%2C1759%3A82%3A1');
    expect(`#/builds?${q}`.length).toBeLessThan(120);
    const back = decode(q);
    expect(back.hasPlanKeys).toBe(true);
    expect(back.versionFallback).toBe(false);
    expect(back.draft.civ).toBe('Bengalis');
    expect(back.draft.buildings).toEqual(d.buildings);
    expect(back.draft.militaryProduction).toEqual(d.militaryProduction);
    expect(back.draft.tcVillagers).toBe(1);
    expect(back.notices).toEqual([]);
    expect(encodeCustomBuildQuery(back.draft, { generated: true })).toBe(q);
    expect(customBuildShareUrl(q, 'https://example.com/aoe2-analyzer/')).toBe(`https://example.com/aoe2-analyzer/#/sandbox?${q}`);
  });

  it('loom=0 编解码不开且不弹告警，同时兼容旧值 none', () => {
    const d = draft();
    d.loom = 'none';
    const q = encodeCustomBuildQuery(d, { generated: true });
    expect(q).toContain('loom=0');
    const back = decode(q);
    expect(back.draft.loom).toBe('none');
    expect(back.notices).toEqual([]);
    const compat = decode('mode=custom&v=1&loom=none');
    expect(compat.draft.loom).toBe('none');
    expect(compat.notices).toEqual([]);
  });

  it('显式空科技、全量微调（含多段 sp）与未知参数无损保留', () => {
    const d = draft();
    d.ecoTechs = [];
    d.maintenance = false;
    d.deer = 3;
    d.dist = 7;
    d.house = false;
    d.step = 4;
    d.overrides = {
      feudalClickVils: 23,
      feudalAddedVils: 4,
      stoneStartVil: 17,
      goldStartVil: 21,
      heavyBuilders: 5,
      phaseSplits: {
        dark: { food: 15, wood: 6, gold: 1, stone: 1 },
        castle: { food: 12, wood: 12, gold: 9, stone: 0 },
      },
    };
    const q = encodeCustomBuildQuery(d, {
      generated: true,
      unknown: [
        ['ref', 'x y'],
        ['marketTrade', 'keep'],
      ],
    });
    expect(q).toContain('tech=');
    expect(q).toContain('fv%3A23%2Cfev%3A4');
    expect(q).toContain('sp%3Adark.15-6-1-1%2Csp%3Acastle.12-12-9-0');
    expect(`#/builds?${q}`.length).toBeLessThan(350);
    const back = decode(q);
    expect(back.draft.ecoTechs).toEqual([]);
    expect(back.draft.maintenance).toBe(false);
    expect(back.draft.deer).toBe(3);
    expect(back.draft.dist).toBe(7);
    expect(back.draft.house).toBe(false);
    expect(back.draft.step).toBe(4);
    expect(back.draft.overrides).toEqual(d.overrides);
    expect(hasCustomOverrides(back.draft.overrides)).toBe(true);
    expect(back.unknown).toEqual([
      ['ref', 'x y'],
      ['marketTrade', 'keep'],
    ]);
    const cleanKey = customBuildConfigKey(back.draft);
    back.draft.overrides = {};
    back.draft.step = null;
    expect(customBuildConfigKey(back.draft)).toBe(cleanKey);
  });

  it('非法兵种、TC 上限、城堡与营垒数量上限、age=5 与损坏微调逐项容错', () => {
    const r = decode(
      'mode=custom&v=99&civ=Bengalis&age=5&bld=82:3&tech=999,203&loom=bad&prod=38:101:2,1759:82:3,83:109:3&maint=x&deer=9&dist=99&step=x&ov=fv:99,bad,st:17,sp:dark.1-2-3',
    );
    expect(r.versionFallback).toBe(true);
    expect(r.draft.targetAge).toBe(3);
    expect(r.draft.buildings).toEqual([{ buildingId: 82, count: 2 }]);
    expect(r.draft.ecoTechs).toEqual([202, 203]);
    expect(r.draft.loom).toBe('dark');
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([{ unitId: 1759, buildingId: 82, count: 2 }]);
    expect(r.draft.overrides).toEqual({ stoneStartVil: 17 });
    expect(r.notices.join(' ')).toContain('分享链接版本');
    expect(r.notices.join(' ')).toContain('当前版本支持封建、城堡与帝王时代');
    expect(r.notices.join(' ')).toContain('城镇中心产民数量超过当前额外城镇中心上限');
    expect(r.notices.join(' ')).toContain('产兵');
    expect(r.notices.join(' ')).toContain('微调项');

    const bulg = decode('mode=custom&v=1&civ=Bulgarians&bld=1251:3&prod=1254:1251:3');
    expect(bulg.draft.buildings).toEqual([{ buildingId: 1251, count: 2 }]);
    expect(bulg.draft.militaryProduction).toEqual([{ unitId: 1254, buildingId: 1251, count: 2 }]);
  });

  it('落地建筑总和超过 6 座截断，重复 ID 合并并受单类上限约束', () => {
    const r = decode('mode=custom&v=1&bld=82:2,87:3,101:3');
    const sum = r.draft.buildings.reduce((s, x) => s + x.count, 0);
    expect(sum).toBe(6);
    expect(r.notices.join(' ')).toContain('落地建筑总数超过 6 座');

    const dup = decode('mode=custom&v=1&bld=82:2,82:2');
    expect(dup.draft.buildings).toEqual([{ buildingId: 82, count: 2 }]);
    expect(dup.notices.join(' ')).toContain('超出单类上限');

    // P2-1 防回归：6 座截断移除 109 后，tcCap 必须按截断后的 buildingRows 计算为 1
    const truncTc = decode('mode=custom&v=1&civ=Generic&bld=12:2,49:2,82:2,109:2&prod=83:109:3');
    expect(truncTc.draft.buildings.some((x) => x.buildingId === 109)).toBe(false);
    expect(truncTc.draft.tcVillagers).toBe(1);
    expect(truncTc.notices.join(' ')).toContain('城镇中心产民数量超过当前额外城镇中心上限');
  });

  it('亚美尼亚修道院兼容规范化为 1806，全部产兵非法时回落 TC', () => {
    const r = decode('civ=Armenians&bld=104:1&prod=1759:82:1,999999:82:1');
    expect(r.draft.buildings).toEqual([{ buildingId: 1806, count: 1 }]);
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([]);
    expect(r.notices.join(' ')).toContain('持续生产项全部无效');
  });

  it('无额外军事行时停农非法组合自动回落；仅切 custom 不含计划键不自动求解', () => {
    const r = decode('prod=83:109:0');
    expect(r.draft.tcVillagers).toBe(1);
    expect(r.draft.militaryProduction).toEqual([]);

    const emptyCustom = decode('mode=custom&civ=Bengalis');
    expect(emptyCustom.hasPlanKeys).toBe(false);
    expect(emptyCustom.draft.civ).toBe('Bengalis');
    expect(emptyCustom.notices).toEqual([]);
  });
});
