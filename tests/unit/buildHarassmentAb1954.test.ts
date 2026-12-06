import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import trees from '../../data/game/trees.json';
import {
  decodeHarassmentAbOverride,
  decodeHarassmentParam,
  encodeHarassmentAbDiff,
  encodeHarassmentParam,
  eventToDraftRow,
  validateHarassmentEventDrafts,
} from '../../src/domain/buildHarassment';
import type { HarassmentEvent } from '../../src/domain/buildHarassmentTypes';
import { captureBuildLedgerAtSec, simulateBuild, type UpgradeData } from '../../src/domain/buildSim';
import type { Trees } from '../../src/domain/types';
import { compareBuilds } from '../../src/features/builds/custom/buildCompare';
import {
  buildHarassmentCompareGroup,
  resolveSymmetricCompareRefSec,
  symmetricRound,
} from '../../src/features/builds/custom/buildCompareHarassment';
import { resolveCompareSlot, snapshotFromTemplate } from '../../src/features/builds/custom/buildCompareSlots';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
} from '../../src/features/builds/custom/customBuildCodec';
import { planDraft } from '../../src/features/builds/custom/plannerAdapter';
import {
  decodeSandboxAbQuery,
  diffSandboxInputs,
  encodeSandboxAbQuery,
  keepOnlyLastChangedVar,
  SANDBOX_FUTURE_EXTENSION_KEYS,
  snapshotFromSandboxSide,
  type SandboxAbState,
  type SandboxSideConfig,
} from '../../src/features/builds/custom/sandboxAb';

const CTX = { core: CORE, trees: trees as unknown as Trees };
const PLANNER_CTX = { core: CORE, trees: trees as unknown as Trees, eco: ECO };
const RULES_FOR = rulesForCustomBuild(CTX);
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const FC_BOOM = buildOrders.find((b) => b.id === 'fast-castle-boom')!;

describe('buildHarassmentAb1954: 全 56 文明转次金 + P1-4 钩子单次触发与自定义同刻补采', () => {
  it('全 56 文明 + Generic 执行 gold_relocate 均有限终止、无抛错且四资源非负', () => {
    const events: HarassmentEvent[] = [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }];
    const allCivs = ['Generic', ...civs.map((c) => c.en)];
    expect(allCivs.length).toBeGreaterThanOrEqual(57);
    for (const civ of allCivs) {
      const tl = simulateBuild(FC_BOOM, civ, ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: events });
      expect(tl.harassmentReport, `${civ} report`).toBeDefined();
      for (const r of ['food', 'wood', 'gold', 'stone'] as const) {
        expect(tl.harassmentReport!.minStockObserved[r], `${civ} minStock.${r}`).toBeGreaterThanOrEqual(-1e-6);
      }
    }
  }, 25000);

  it('P1-4：simulateBuild（含默认误差带）中 onSecondaryCampSpend 严格调用 1 次，captureBuildLedgerAtSec 调用 0 次', () => {
    const events: HarassmentEvent[] = [{ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' }];
    let spendCalls = 0;
    const hooks = {
      onSecondaryCampSpend: () => {
        spendCalls += 1;
      },
    };
    simulateBuild(FC_BOOM, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true, harassmentEvents: events }, { multiTcHooks: hooks });
    expect(spendCalls).toBe(1);

    let captureCalls = 0;
    captureBuildLedgerAtSec(
      FC_BOOM,
      'Generic',
      ECO,
      UPS,
      { walkTiles: 4, autoHouses: true, harassmentEvents: events },
      840,
      {
        multiTcHooks: {
          onSecondaryCampSpend: () => {
            captureCalls += 1;
          },
        },
      },
    );
    expect(captureCalls).toBe(0);
  });

  it('D7 两段式自由推演求解：锁无骚扰基线 order + 透出 simOptions + 自由推演同刻补采逐位一致 + 农夫 83 不算首兵', () => {
    const baseDraft = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Generic',
      targetAge: 3 as const,
      buildings: [{ buildingId: 101, count: 2 }],
      tcVillagers: 1,
      militaryProduction: [],
      harassmentEvents: [] as HarassmentEvent[],
    };
    const raidDraft = {
      ...cloneCustomBuildDraft(baseDraft),
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 } satisfies HarassmentEvent],
    };

    const baseRes = planDraft(PLANNER_CTX, baseDraft);
    const raidRes = planDraft(PLANNER_CTX, raidDraft);
    expect(baseRes.status).toBe('feasible');
    expect(raidRes.status).toBe('feasible');
    expect(raidRes.replayedLockedBaseline).toBe(true);
    expect(raidRes.order).toEqual(baseRes.order);
    expect(baseRes.simOptions).toBeDefined();
    expect(raidRes.simOptions).toBeDefined();

    // P1-4：snapshotFromCustom 透传 replayContext.custom（含 simOptions），同刻补采与直接重放逐位一致
    const snapA = resolveCompareSlot({
      ctx: PLANNER_CTX,
      source: { kind: 'sandbox_custom', draft: baseDraft },
      currentResult: null,
      savedItems: [],
    })!;
    expect(snapA.replayContext?.custom).toBeDefined();
    // 只有 TC 产村民 83、无军事产兵 -> firstUnitDone 为 not_applicable（绝不把村民 83 误当首兵）
    expect(snapA.milestoneStates?.firstUnitDone.state).toBe('not_applicable');
    expect(snapA.milestoneStates?.buildingDone.state).toBe('reached');

    const refSec = 780;
    const viaReplay = captureBuildLedgerAtSec(
      snapA.replayContext!.order,
      snapA.replayContext!.simCiv,
      ECO,
      UPS,
      snapA.replayContext!.simParams,
      refSec,
      snapA.replayContext!.custom,
    );
    const direct = captureBuildLedgerAtSec(
      baseRes.order!,
      baseRes.civSupport?.simulatedEcoCiv ?? 'Generic',
      ECO,
      UPS,
      baseRes.goal.simParams ?? {},
      refSec,
      baseRes.simOptions,
    );
    expect(viaReplay).toEqual(direct);
  }, 20000);

  it('市场卖石在已建市场方案实扣石加金，无市场流程显式披露无市场门控', () => {
    const withMarket = {
      ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
      civ: 'Generic',
      targetAge: 3 as const,
      market: { strategy: 'sell-stone-fast-castle' as const, sellStoneLots: 2, buyFoodLots: 0 },
      harassmentEvents: [{ type: 'gold_relocate', atSec: 720, campStrategy: 'walk_tc' } satisfies HarassmentEvent],
    };
    const solved = planDraft(PLANNER_CTX, withMarket);
    expect(solved.milestones?.marketSummary?.executedLots ?? 0).toBeGreaterThan(0);
    expect(solved.milestones?.marketSummary?.netDelta.stone ?? 0).toBeLessThan(0);
    expect(solved.milestones?.marketSummary?.netDelta.gold ?? 0).toBeGreaterThan(0);

    // 直接用无市场的经典步骤注入 marketTrade 动作验证 missing_market 门控
    const noMktOrder = {
      ...FC_BOOM,
      steps: [
        { vils: 3, actions: [{ type: 'gather' as const, task: 'sheep' as const, count: 3 }] },
        { vils: 4, actions: [{ type: 'marketTrade' as const, resource: 'Stone' as const, direction: 'sell' as const, lots: 1 }] },
      ],
    };
    const tlNoMkt = simulateBuild(noMktOrder, 'Generic', ECO, UPS, { walkTiles: 4, autoHouses: true });
    expect(tlNoMkt.marketFailures?.some((f) => f.reason === 'missing_market')).toBe(true);
  }, 15000);
});

describe('buildHarassmentAb1954: Group 8 对称同刻账本与交换 A/B 严格反号', () => {
  it('symmetricRound 消除半整数非对称；A/B 交换后 refSec 恒等、12 行数值差严格反号且色调对调', () => {
    expect(symmetricRound(12.5, 0)).toBe(13);
    expect(symmetricRound(-12.5, 0)).toBe(-13);
    expect(symmetricRound(0.5, 0)).toBe(1);
    expect(symmetricRound(-0.5, 0)).toBe(-1);
    expect(symmetricRound(-0.0001, 1)).toBe(0);

    const sideA: SandboxSideConfig = {
      kind: 'preset',
      boId: 'fast-castle-boom',
      civ: 'Generic',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    };
    const sideB: SandboxSideConfig = {
      ...sideA,
      harassmentEvents: [
        { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
        { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
      ],
    };
    const snapA = snapshotFromSandboxSide(PLANNER_CTX, sideA)!;
    const snapB = snapshotFromSandboxSide(PLANNER_CTX, sideB)!;
    const refAB = resolveSymmetricCompareRefSec(snapA.ages.castle, snapB.ages.castle, snapA.observationEndAt ?? 0, snapB.observationEndAt ?? 0);
    const refBA = resolveSymmetricCompareRefSec(snapB.ages.castle, snapA.ages.castle, snapB.observationEndAt ?? 0, snapA.observationEndAt ?? 0);
    expect(refAB).toEqual(refBA);

    const ledgerA = captureBuildLedgerAtSec(
      snapA.replayContext!.order,
      snapA.replayContext!.simCiv,
      ECO,
      UPS,
      snapA.replayContext!.simParams,
      refAB.refSec,
      snapA.replayContext!.custom,
    );
    const ledgerB = captureBuildLedgerAtSec(
      snapB.replayContext!.order,
      snapB.replayContext!.simCiv,
      ECO,
      UPS,
      snapB.replayContext!.simParams,
      refAB.refSec,
      snapB.replayContext!.custom,
    );

    const grpAB = buildHarassmentCompareGroup(snapA, snapB, ledgerA, ledgerB, refAB);
    const grpBA = buildHarassmentCompareGroup(snapB, snapA, ledgerB, ledgerA, refBA);
    expect(grpAB.rows).toHaveLength(12);
    expect(grpBA.rows).toHaveLength(12);
    // 经典模板两项里程碑均为 not_applicable（模板无此节点）且不硬减
    const bldRow = grpAB.rows.find((r) => r.id === 'harass-bld-done')!;
    expect(bldRow.badgeA).toBe('not_applicable');
    expect(bldRow.valueA).toBe('模板无此节点');
    expect(bldRow.diff).toBe('—');

    // prependGroups 置顶挂载在 compareBuilds 最顶部
    const cmp = compareBuilds(snapA, snapB, { prependGroups: [grpAB] });
    expect(cmp.groups[0]!.id).toBe('harassment');

    // 严格交换变号核验：全部 12 行方向与数值精确反转、good <-> warn 对调
    const invertDiff = (s: string) => {
      if (s === '—' || s === '持平') return s;
      return s
        .replace(/B 早 /g, '__EARLIER__')
        .replace(/B 晚 /g, 'B 早 ')
        .replace(/__EARLIER__/g, 'B 晚 ')
        .replace(/B 多 /g, '__MORE__')
        .replace(/B 少 /g, 'B 多 ')
        .replace(/__MORE__/g, 'B 少 ')
        .replace(/[+-](?=\d)/g, (m) => (m === '+' ? '-' : '+'));
    };
    const invertTone = (t: 'good' | 'warn' | 'neutral') => (t === 'good' ? 'warn' : t === 'warn' ? 'good' : 'neutral');

    for (let i = 0; i < grpAB.rows.length; i++) {
      const rAB = grpAB.rows[i]!;
      const rBA = grpBA.rows[i]!;
      expect(rBA.id).toBe(rAB.id);
      expect(rBA.valueA).toBe(rAB.valueB);
      expect(rBA.valueB).toBe(rAB.valueA);
      expect(rBA.diff, `swap diff row ${rAB.id}`).toBe(invertDiff(rAB.diff));
      expect(rBA.tone, `swap tone row ${rAB.id}`).toBe(invertTone(rAB.tone));
    }
    expect(grpBA.summaryDiff).toBe(invertDiff(grpAB.summaryDiff));
    expect(grpBA.summaryTone).toBe(invertTone(grpAB.summaryTone));
  });

  it('diffSandboxInputs 与 keepOnlyLastChangedVar 在 preset/custom/跨口径均精确识别 harassment 差异', () => {
    const ev: HarassmentEvent[] = [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }];
    const pA: SandboxSideConfig = {
      kind: 'preset',
      boId: 'fast-castle-boom',
      civ: 'Generic',
      mapId: null,
      tier: 'typical',
      dist: 4,
      house: true,
    };
    const pB: SandboxSideConfig = { ...pA, civ: 'Franks', harassmentEvents: ev };
    const diff = diffSandboxInputs(CTX, pA, pB, 'harassment');
    expect(diff.status).toBe('multi');
    expect(diff.items.map((x) => x.key)).toEqual(['civ', 'harassment']);

    const kept = keepOnlyLastChangedVar(CTX, {
      sideA: pA,
      sideB: pB,
      lastChangedKey: 'harassment',
      preservedFutureParams: [],
      unknownParams: [],
    });
    const afterDiff = diffSandboxInputs(CTX, kept.state.sideA, kept.state.sideB);
    expect(afterDiff.status).toBe('single');
    expect(afterDiff.singleChangedItem?.key).toBe('harassment');
  });
});

describe('buildHarassmentAb1954: Group 9 ev/b_ev URL 编解码、坏参容错与 tc/b_tc/hz/b_hz 透传', () => {
  it('空事件省略 ev、4 条混合往返无损、b_ev= 与 b_ev=none 清空、坏参单项剔除与未来键原序透传', () => {
    expect(encodeHarassmentParam([])).toBe('');
    const four: HarassmentEvent[] = [
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
      { type: 'raid_shelter', atSec: 750, task: 'berries', count: 2, durationSec: 20 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'third', secondaryGoldToTcTiles: 26.5, relocateWalkTiles: 28.5 },
      { type: 'raid_shelter', atSec: 840, task: 'stone', count: 3, durationSec: 45 },
    ];
    const enc = encodeHarassmentParam(four);
    expect(decodeHarassmentParam(enc, { supportsThirdGold: true })).toEqual({ events: four, notices: [] });

    // b_ev diff：A 有事件 B 空 -> b_ev=；解码兼容 '' 与 'none'
    expect(encodeHarassmentAbDiff(four, four)).toBeNull();
    expect(encodeHarassmentAbDiff(four, [])).toBe('');
    expect(decodeHarassmentAbOverride('', four).events).toEqual([]);
    expect(decodeHarassmentAbOverride('none', four).events).toEqual([]);
    expect(decodeHarassmentAbOverride(null, four).events).toEqual(four);

    // 坏 token、越界、第 2 条 gr、超 4 条、通用图 site=3 回落
    const dirty = decodeHarassmentParam(
      'badtok,rs:9999:w:4:30,rs:630:w:4:30,gr:720:c:3,gr:750:t:2,rs:660:g:2:20,rs:680:f:2:20,rs:700:s:2:20',
      { supportsThirdGold: false },
    );
    expect(dirty.events).toHaveLength(4);
    expect(dirty.events[1]).toEqual({ type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' });
    expect(dirty.notices.length).toBeGreaterThanOrEqual(4);

    // A/B URL 完整往返（含 b_ev= 清空与 tc/b_tc/hz/b_hz 原序透传）
    const state: SandboxAbState = {
      sideA: {
        kind: 'preset',
        boId: 'fast-castle-boom',
        civ: 'Generic',
        mapId: 'arena',
        tier: 'typical',
        dist: 4,
        house: true,
        harassmentEvents: [four[0]!, four[2]!],
      },
      sideB: {
        kind: 'preset',
        boId: 'fast-castle-boom',
        civ: 'Generic',
        mapId: 'arena',
        tier: 'typical',
        dist: 4,
        house: true,
      },
      lastChangedKey: null,
      preservedFutureParams: [
        ['tc', '3'],
        ['b_tc', '1'],
        ['hz', '25'],
        ['b_hz', '30'],
      ],
      unknownParams: [['utm', 'ab']],
    };
    const query = encodeSandboxAbQuery(state);
    const sp = new URLSearchParams(query);
    expect(sp.get('ev')).toBe(encodeHarassmentParam([four[0]!, four[2]!]));
    expect(sp.get('b_ev')).toBe('');
    for (const k of SANDBOX_FUTURE_EXTENSION_KEYS) expect(sp.has(k)).toBe(true);

    const dec = decodeSandboxAbQuery(sp, RULES_FOR, CTX);
    expect(dec.notices).toEqual([]);
    expect(dec.state.preservedFutureParams).toEqual(state.preservedFutureParams);
    expect(dec.state.sideA.kind === 'preset' && dec.state.sideA.harassmentEvents).toEqual([four[0]!, four[2]!]);
    expect(dec.state.sideB.kind === 'preset' && (dec.state.sideB.harassmentEvents ?? [])).toEqual([]);

    // customBuildCodec 往返 ev
    const customDraft = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), harassmentEvents: [four[0]!] };
    const cq = encodeCustomBuildQuery(customDraft, { generated: true });
    const cdec = decodeCustomBuildQuery(new URLSearchParams(cq), RULES_FOR);
    expect(cdec.notices).toEqual([]);
    expect(cdec.draft.harassmentEvents).toEqual([four[0]!]);

    // 草稿行校验：非法时刻 99:99 报错保留草稿，合法时通过
    const badDraft = eventToDraftRow(four[0]!, 'd1');
    const vBad = validateHarassmentEventDrafts([{ ...badDraft, atText: '99:99' }]);
    expect(vBad.valid).toBe(false);
    expect(vBad.rowErrors[0]?.atText).toBeTruthy();
    const vOk = validateHarassmentEventDrafts([badDraft]);
    expect(vOk.valid).toBe(true);
    expect(vOk.events).toEqual([four[0]!]);

    // snapshotFromTemplate 透传 harassmentEvents
    const tSnap = snapshotFromTemplate(PLANNER_CTX, 'fast-castle-boom', 'Generic', { harassmentEvents: [four[0]!] })!;
    expect(tSnap.harassmentReport?.workerSeconds.total).toBeCloseTo(230.4, 1);
  });
});
