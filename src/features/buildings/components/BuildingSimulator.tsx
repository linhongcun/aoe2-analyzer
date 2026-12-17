import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../../data';
import { GARRISON_HOST_IDS as garrisonHosts } from '../../../data/garrisonHosts';
import { useCore, useTrees } from '../../../data/hooks';
import {
  buildBuildingConditionPatch,
  resolveBuildingCondition,
  resolveBuildingConstructionPlan,
  summarizeBuildingResearch,
} from '../../../domain/buildingConditionState';
import { buildingHasAttack, patchBuildingSearch } from '../../../domain/buildingDetailView';
import { buildingBase, buildingCivNotes, buildingSimTechs, simulateBuilding } from '../../../domain/buildingSim';
import { TEAM_BUILDING_BONUSES } from '../../../domain/effects';
import { getGarrisonTechs, writeGeneralGarrison } from '../../../domain/garrisonGeneral';
import { healingLink } from '../../../domain/garrisonHealing';
import { AGE_ZH } from '../../../domain/ratings';
import { costTechBadgeMap, presetCostTechIds } from '../../../domain/simEffectiveCost';
import { formatBaseCostText } from '../../../domain/simResearchCost';
import { allNumeric, makeSimContext } from '../../../domain/simulator';
import type { Building } from '../../../domain/types';
import { CivPicker } from '../../../shared/ui/CivPicker';
import SimPanel, { type StatRow } from '../../../shared/ui/sim/SimPanel';
import { Loading } from '../../../shared/ui/widgets';

/** 建筑科技模拟器；与建筑详情概览共享统一条件状态机：#/building/:id?tab=sim&civ=X&age=4&profile=...&techs=...&cmp=Y */
export default function BuildingSimulator({
  b,
  focusUnlock,
  onClearFocusUnlock,
  onNotifyStatus,
}: {
  b: Building;
  focusUnlock?: boolean;
  onClearFocusUnlock?: () => void;
  onNotifyStatus?: (message: string) => void;
}) {
  const core = useCore(),
    trees = useTrees(),
    loc = useLocation(),
    nav = useNavigate();
  const [cascadeNotice, setCascadeNotice] = useState<string | null>(null);
  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const q = new URLSearchParams(loc.search);
  const uniqueCivs = useMemo(() => [...new Set(b.civs)], [b.civs]);
  const requested = q.get('civ');
  const civ = requested && uniqueCivs.includes(requested) ? requested : null;
  const unavailable = !civ && Boolean(requested && civByEn(requested));
  const hasLegacyTeam = q.has('team');

  useEffect(() => {
    if (!civ || !hasLegacyTeam) return;
    const next = new URLSearchParams(loc.search);
    next.delete('team');
    const search = next.toString();
    nav({ pathname: `/building/${b.id}`, search: search ? `?${search}` : '', hash: loc.hash }, { replace: true });
  }, [b.id, civ, hasLegacyTeam, loc.search, loc.hash, nav]);

  if (!civ) {
    return (
      <div className="bd-sim-needs-civ" data-t="sim-needs-civ-box">
        <p data-t="sim-needs-civ">请先选择拥有这座建筑的文明，再查看当前设置下的近似模拟值。</p>
        <div className="bd-sim-inline-picker">
          <CivPicker
            id="sim-inline-civ"
            label="选择模拟文明"
            value=""
            allowed={uniqueCivs}
            scope={{ kind: 'building', name: b.zh }}
            none="未指定文明"
            emptyText={unavailable ? '改选文明' : undefined}
            onChange={(en) => {
              if (!en) return;
              const search = patchBuildingSearch(loc.search, { tab: 'sim', civ: en });
              nav({ pathname: `/building/${b.id}`, search }, { replace: true });
            }}
          />
        </div>
      </div>
    );
  }

  if (!ctx || !core || !trees) {
    return (
      <div id="sim" className="posbox">
        <Loading />
      </div>
    );
  }

  const resolved = resolveBuildingCondition({
    core,
    trees,
    building: b,
    search: loc.search,
    surface: 'sim',
  });
  const age = resolved.age;
  const minAge = resolved.minAge;
  const avail = resolved.simAvail;
  const costTechs = resolved.costTechs;
  const costTechIds = new Set(costTechs.map((item) => item.tech.id));
  const sel = new Set(resolved.selectedTechIds);
  const effectiveCost = resolved.effectiveCost!;
  const cmp = uniqueCivs.includes(q.get('cmp') ?? '') ? q.get('cmp')! : '';

  const constructionPlan = resolveBuildingConstructionPlan({
    core,
    trees,
    treesPending: false,
    treesError: false,
    building: b,
    civ,
    age,
    selectedTechIds: resolved.selectedTechIds,
  });

  const researchSummary = summarizeBuildingResearch({
    core,
    simAvail: avail,
    selectedTechIds: resolved.selectedTechIds,
    shapeUnlockSelectedIds: resolved.shapeUnlockSelectedIds,
    civ,
    age,
  });

  const write = (nextCiv: string, nextAge: number, nextSimSel: Iterable<number>, nextCmp: string, extraUnlockIds?: readonly number[]) => {
    const switchingCiv = nextCiv !== civ;
    const rawCandidateIds = switchingCiv ? [...nextSimSel] : [...new Set([...nextSimSel, ...(extraUnlockIds ?? resolved.shapeUnlockSelectedIds)])];

    const probeProfile =
      switchingCiv && resolved.profile === 'full'
        ? 'full'
        : rawCandidateIds.length > 0
          ? 'custom'
          : nextAge === 4 && resolved.profile === 'full' && !switchingCiv && [...nextSimSel].length === resolved.fullTechIds.length
            ? 'full'
            : 'base';

    const probeSearch = patchBuildingSearch(loc.search, {
      tab: 'sim',
      ...buildBuildingConditionPatch({
        civ: nextCiv,
        age: nextAge,
        profile: probeProfile,
        techs: rawCandidateIds,
      }),
      team: null,
      cmp: nextCmp || null,
    });

    const normalized = resolveBuildingCondition({
      core,
      trees,
      building: b,
      search: probeSearch,
      surface: 'sim',
    });

    const finalProfile = normalized.profile === 'full' ? 'full' : normalized.selectedTechIds.length > 0 ? 'custom' : 'base';

    const finalSearch = patchBuildingSearch(loc.search, {
      tab: 'sim',
      ...buildBuildingConditionPatch({
        civ: nextCiv,
        age: normalized.age,
        profile: finalProfile,
        techs: normalized.selectedTechIds,
      }),
      team: null,
      cmp: nextCmp || null,
    });

    if (normalized.removedTechs.length > 0) {
      const names = normalized.removedTechs.map((item) => item.zh).join('、');
      const msg = `已移除不适用的科技：${names}。`;
      setCascadeNotice(msg);
      onNotifyStatus?.(msg);
    } else {
      setCascadeNotice(null);
    }

    nav(`/building/${b.id}${finalSearch}`, { replace: true });
  };

  const rows: StatRow[] = [
    ['hp', '生命值', 'hp'],
    ['ma', '近战护甲', 'marm'],
    ['pa', '穿刺护甲', 'parm'],
    ['barm', '建筑护甲', ''],
    ...((buildingHasAttack(b)
      ? [
          ['atk', '攻击力', 'patk'],
          ['rng', '射程', 'range'],
          ['minr', '最小射程', ''],
          ['rof', '攻击间隔', 'rof'],
        ]
      : []) as StatRow[]),
    ['los', '视野', ''],
    ...((b.gar ? [['gar', '驻扎容量', '']] : []) as StatRow[]),
    ['bt', '建造时间', 'time'],
  ];

  const C = cmp ? simulateBuilding(ctx, b, cmp, 4, allNumeric(buildingSimTechs(ctx, b, cmp))) : null;
  const garrisonTechIds = garrisonHosts.includes(b.id)
    ? new Set(getGarrisonTechs({ core, trees }, b, { civ, age, techs: [], rows: [] }).map((t) => t.id))
    : new Set<number>();

  const garrisonSearch = () => {
    const next = writeGeneralGarrison({
      civ,
      age,
      techs: [...sel].filter((techId) => garrisonTechIds.has(techId)),
      rows: [109, 79, 234, 235].includes(b.id) ? [{ unitId: 83, count: '0', entry: 'enter' }] : [],
    });
    const profileParam = q.get('profile');
    if (profileParam) next.set('profile', profileParam);
    const selected = q.get('techs');
    if (selected) next.set('techs', selected);
    if (cmp) next.set('cmp', cmp);
    return next.toString();
  };

  const healingHref = garrisonHosts.includes(b.id) ? healingLink({ core, trees }, { buildingId: b.id, civ, age, techs: sel }) : null;
  const civZh = civByEn(civ)?.zh ?? civ;

  const handleConfirmUnlock = () => {
    const toAdd = constructionPlan.missingUnlockTechs.filter((item) => !item.free).map((item) => item.id);
    const merged = [...new Set([...resolved.selectedTechIds, ...toAdd])];
    onClearFocusUnlock?.();
    write(civ, age, merged, cmp, toAdd);
    onNotifyStatus?.(`已确认解锁条件，现在可从本页进入${civZh}施工计算。`);
  };

  return (
    <>
      <div className="bar">
        {constructionPlan.status === 'ready' && constructionPlan.href && (
          <Link className="btn community-tool-entry" to={constructionPlan.href} data-t="sim-construction-entry">
            按当前文明与科技比较施工
          </Link>
        )}
        {healingHref && (
          <Link className="btn community-tool-entry" to={healingHref} data-t="sim-healing-entry">
            查看单目标驻军回血
          </Link>
        )}
      </div>

      {constructionPlan.status === 'tc-feudal-blocked' && (
        <p className="bd-inline-notice is-warn" data-t="sim-tc-blocked">
          {constructionPlan.reason}
        </p>
      )}

      {constructionPlan.status === 'unsupported-building' && constructionPlan.reason && (
        <p className="bd-inline-notice" data-t="sim-construction-unsupported">
          {constructionPlan.reason}
        </p>
      )}

      {constructionPlan.status === 'needs-shape-unlock' && (
        <div
          id="building-shape-unlock-panel"
          className={`bd-unlock-panel${focusUnlock ? ' is-highlighted' : ''}`}
          role="region"
          aria-label="施工形态解锁条件"
          tabIndex={-1}
          data-t="sim-shape-unlock-panel"
        >
          <h3>施工形态解锁条件</h3>
          <p>{constructionPlan.reason}</p>
          <ul className="bd-unlock-list">
            {constructionPlan.missingUnlockTechs.map((item) => (
              <li key={item.id}>
                <span>
                  {item.isPrereq ? '前置科技' : '目标形态'}：<strong>{item.zh}</strong>
                </span>
                {item.free ? (
                  <span className="bd-kicker">（{civZh}免费自动获得）</span>
                ) : item.requiresAge !== null ? (
                  <span className="bd-kicker">
                    （需{AGE_ZH[item.requiresAge] ?? `第 ${item.requiresAge} 时代`}，当前为{AGE_ZH[age]}）
                  </span>
                ) : item.quote ? (
                  <span className="bd-kicker">
                    （研究费：{item.quote.state === 'free' ? '免费' : item.quote.cost ? formatBaseCostText(item.quote.cost) : '待核'}）
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="bd-tools ds-row-wrap">
            {constructionPlan.canConfirmUnlock && (
              <button type="button" className="bd-btn ds-cta-primary" data-t="confirm-shape-unlock" onClick={handleConfirmUnlock}>
                确认已研究
                {constructionPlan.missingUnlockTechs
                  .filter((item) => !item.free)
                  .map((item) => item.zh)
                  .join('、')}
              </button>
            )}
            <button type="button" className="bd-btn" data-t="cancel-shape-unlock" onClick={() => onClearFocusUnlock?.()}>
              取消
            </button>
          </div>
        </div>
      )}

      {researchSummary.extraUnlockQuotes.length > 0 && (
        <div className="bd-inline-notice" data-t="sim-extra-unlock-quotes">
          {researchSummary.extraUnlockQuotes.map((item) => (
            <p key={item.id}>
              形态解锁研究：{item.zh}（{item.quote.state === 'free' ? '免费' : item.quote.cost ? formatBaseCostText(item.quote.cost) : '研究费用待核'}
              ，另计，不计入单座建造价）
            </p>
          ))}
        </div>
      )}

      {cascadeNotice && (
        <p className="bd-inline-notice" role="status" aria-live="polite" data-t="sim-cascade-notice">
          {cascadeNotice}
        </p>
      )}

      {garrisonHosts.includes(b.id) && (
        <p>
          <Link to={`/building/${b.id}?${garrisonSearch()}`}>查看驻军配置与弹丸预览</Link>
        </p>
      )}
      <p className="note" data-t="sim-headings">
        目录基础 / 当前设置下的近似模拟值 / 对照
      </p>
      <SimPanel
        panelTitle="建筑科技模拟"
        civs={uniqueCivs}
        minAge={minAge}
        civ={civ}
        age={age}
        sel={sel}
        cmp={cmp}
        avail={[...avail]}
        selectableWithoutEffect={costTechIds}
        presetExtra={(scope) => presetCostTechIds(costTechs, scope)}
        costTechBadges={costTechBadgeMap(costTechs)}
        effectiveCost={effectiveCost}
        researchCostNote="一次性研究投入，不计入单座建造价"
        entityScope={{ kind: 'building', name: b.zh }}
        techById={core.techById}
        rows={rows}
        statHeadings={{ base: '目录基础', current: '当前设置下的近似模拟值', full: () => '对照' }}
        base={buildingBase(b)}
        cur={resolved.currentStats ?? simulateBuilding(ctx, b, civ, age, sel)}
        cmpStats={C}
        civNotes={buildingCivNotes(b, civ)}
        teamBonuses={TEAM_BUILDING_BONUSES.map(([teamCiv, label, f]) => ({ civ: teamCiv, label, ok: f(b) }))}
        go={(c, a, s) => write(c, a, s, cmp)}
        setCmp={(cm) => write(civ, age, sel, cm)}
      />
    </>
  );
}
