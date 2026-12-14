import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  DEFAULT_INITIAL_SETUP_CONFIG,
  START_CONFIG_SCHEMA_VERSION,
  type InitialSetupConfig,
} from '../../src/domain/sandboxStartConfig';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
  type CustomBuildDraft,
} from '../../src/features/builds/custom/customBuildCodec';
import {
  decodeStartQueryGroup,
  encodeStartQueryGroup,
} from '../../src/features/builds/custom/sandboxStartCodec';
import { trees } from './helpers';

const rules = rulesForCustomBuild({ core: CORE, trees });

describe('sandboxStartCodec: sv/sp/so_* URL 编解码、兼容、游牧联动与 7 类坏链 fail-closed', () => {
  it('旧版 v=1 链接无损解码并归一，显式 sv=1&sp=std 无覆盖编码时不冗余输出开局参数', () => {
    const legacy = new URLSearchParams('v=1&civ=Franks&age=3&min=25');
    const dec = decodeCustomBuildQuery(legacy, rules);
    expect(dec.draft.opening).toEqual(DEFAULT_INITIAL_SETUP_CONFIG);
    expect(dec.openingDecodeError).toBeNull();

    const explicitStd = new URLSearchParams('v=1&civ=Franks&age=3&min=25&sv=1&sp=std');
    const decStd = decodeCustomBuildQuery(explicitStd, rules);
    expect(decStd.openingDecodeError).toBeNull();
    expect(decStd.draft.opening).toEqual(DEFAULT_INITIAL_SETUP_CONFIG);

    const encoded = new URLSearchParams(encodeCustomBuildQuery(decStd.draft));
    expect(encoded.has('sv')).toBe(false);
    expect(encoded.has('sp')).toBe(false);
    expect([...encoded.keys()].filter((k) => k.startsWith('so_'))).toEqual([]);
  });

  it('五档开局与七项覆盖稳定往返，保留 tc 且不影响既有参数', () => {
    const base: CustomBuildDraft = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Chinese',
      targetAge: 3,
      horizonMin: 25,
      loom: 'none',
      buildings: [{ buildingId: 109, count: 2 }],
      opening: {
        version: START_CONFIG_SCHEMA_VERSION,
        preset: 'medium',
        overrides: {
          townCenterCount: 0,
          scouts: 2,
          villagers: 5,
          food: 0,
          wood: 350,
          gold: 120,
          stone: 100,
        },
      },
    };
    const params = new URLSearchParams(encodeCustomBuildQuery(base, { preservedFutureParams: [['tc', '2']] }));
    expect(params.get('sv')).toBe('1');
    expect(params.get('sp')).toBe('mid');
    expect(params.get('so_tc')).toBe('0');
    expect(params.get('so_sc')).toBe('2');
    expect(params.get('so_v')).toBe('5');
    expect(params.get('so_f')).toBe('0');
    expect(params.get('so_w')).toBe('350');
    expect(params.get('so_g')).toBe('120');
    expect(params.get('so_s')).toBe('100');
    expect(params.get('tc')).toBe('2');

    const round = decodeCustomBuildQuery(params, rules);
    expect(round.openingDecodeError).toBeNull();
    expect(round.draft.opening).toEqual(base.opening);
    expect(round.draft.buildings).toEqual([{ buildingId: 109, count: 2 }]);
    expect(round.preservedFutureParams).toEqual([['tc', '2']]);
    expect(round.draft.loom).toBe('none');

    // 其他预设 sp 映射
    const cases: [InitialSetupConfig['preset'], string][] = [
      ['medium', 'mid'],
      ['high', 'high'],
      ['zero', 'zero'],
      ['nomad', 'nomad'],
    ];
    for (const [preset, code] of cases) {
      const sp = new URLSearchParams();
      encodeStartQueryGroup(sp, { version: 1, preset, overrides: {} });
      expect(sp.get('sv')).toBe('1');
      expect(sp.get('sp')).toBe(code);
      const back = decodeStartQueryGroup(sp, null);
      expect(back.error).toBeNull();
      expect(back.opening.preset).toBe(preset);
    }
  });

  it('冷开 map=nomad 自动联动游牧开局，旧版 v=1&map=nomad 阻断防预支，冲突组合交由 resolve 判 map_conflict', () => {
    const onlyNomad = new URLSearchParams('civ=Franks&map=nomad');
    const dec = decodeCustomBuildQuery(onlyNomad, rules);
    expect(dec.openingDecodeError).toBeNull();
    expect(dec.mapRequestError).toBeNull();
    expect(dec.draft.opening.preset).toBe('nomad');
    expect(dec.draft.opening.overrides).toEqual({});

    // 旧版 v=1&map=nomad 缺 trial=nomad_1v1：必须按 legacy_trial_link 阻断且不预支游牧补给
    const legacyNomad = new URLSearchParams('v=1&civ=Franks&map=nomad');
    const decLegacy = decodeCustomBuildQuery(legacyNomad, rules);
    expect(decLegacy.mapRequestError?.kind).toBe('legacy_trial_link');
    expect(decLegacy.draft.opening.preset).toBe('standard');

    const withMid = new URLSearchParams('civ=Franks&map=nomad&sv=1&sp=mid');
    const decMid = decodeCustomBuildQuery(withMid, rules);
    expect(decMid.openingDecodeError?.code).toBe('map_conflict');

    const withTc1 = new URLSearchParams('civ=Franks&map=nomad&sv=1&sp=nomad&so_tc=1');
    const decTc1 = decodeCustomBuildQuery(withTc1, rules);
    expect(decTc1.openingDecodeError?.code).toBe('map_conflict');
  });

  it('全部 7 类坏链严格 fail-closed：不静默降级、返回清晰错误原因', () => {
    const badQueries: [string, string][] = [
      // 1. 前导零
      ['leading-zero-00', 'v=1&civ=Franks&sv=1&sp=std&so_w=00'],
      ['leading-zero-0275', 'v=1&civ=Franks&sv=1&sp=std&so_w=0275'],
      // 2. 重复键
      ['dup-sp', 'v=1&civ=Franks&sv=1&sp=std&sp=mid'],
      ['dup-so', 'v=1&civ=Franks&sv=1&sp=std&so_w=100&so_w=200'],
      // 3. 缺 sv 或 sp
      ['missing-sv', 'v=1&civ=Franks&sp=mid'],
      ['missing-sp', 'v=1&civ=Franks&sv=1&so_w=100'],
      ['bare-so', 'v=1&civ=Franks&so_w=100'],
      // 4. 未知 sv / sp
      ['unknown-sv', 'v=1&civ=Franks&sv=2&sp=std'],
      ['unknown-sp', 'v=1&civ=Franks&sv=1&sp=ultra'],
      // 5. 未知 so_* 键
      ['unknown-so', 'v=1&civ=Franks&sv=1&sp=std&so_pop=20'],
      // 6. 越界
      ['oob-tc', 'v=1&civ=Franks&sv=1&sp=std&so_tc=2'],
      ['oob-sc', 'v=1&civ=Franks&sv=1&sp=std&so_sc=4'],
      ['oob-v-low', 'v=1&civ=Franks&sv=1&sp=std&so_v=0'],
      ['oob-v-high', 'v=1&civ=Franks&sv=1&sp=std&so_v=11'],
      ['oob-stock', 'v=1&civ=Franks&sv=1&sp=std&so_f=3001'],
      // 7. 小数、负号、空值、科学计数法、非数字
      ['decimal', 'v=1&civ=Franks&sv=1&sp=std&so_w=100.5'],
      ['negative', 'v=1&civ=Franks&sv=1&sp=std&so_w=-50'],
      ['empty', 'v=1&civ=Franks&sv=1&sp=std&so_w='],
      ['sci', 'v=1&civ=Franks&sv=1&sp=std&so_w=1e2'],
      ['alpha', 'v=1&civ=Franks&sv=1&sp=std&so_w=abc'],
    ];
    for (const [label, qs] of badQueries) {
      const sp = new URLSearchParams(qs);
      const res = decodeStartQueryGroup(sp, null);
      expect(res.error, `${label} must fail closed`).not.toBeNull();
      expect(res.error!.messageZh.length).toBeGreaterThan(4);

      const full = decodeCustomBuildQuery(sp, rules);
      expect(full.openingDecodeError, `${label} must surface openingDecodeError`).not.toBeNull();
    }
  });
});
