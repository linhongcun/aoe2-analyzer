/** 沙盘 A/B 实验台第 2 层左卡：基线 A 锁定摘要、经典→自由推演一键升维、缺兵警示与来源切换（issue 1953）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { missingCoreUnits } from '../../../domain/buildFeasibility';
import { summarizeHarassmentEvents } from '../../../domain/buildHarassment';
import { buildPureMapModelHref, formatMapEnvLabel } from '../../../domain/buildMapEnv';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { Icon } from '../../../shared/ui/Icon';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { calcBasisOfSide, isClassicPresetConvertible, WATER_PRESET_CONVERSION_MESSAGE } from './sandboxAbPresets';
import type { SandboxSideConfig } from './sandboxAbTypes';
import { formatHorizonLabel } from './sandboxHorizonCodec';
import type { SavedCustomBuild } from './savedBuildsStore';

const LOOM_ZH = { none: '不开', dark: '黑暗末期', feudal: '封建' } as const;
const MARKET_ZH = {
  none: '不使用市场',
  'buy-stone-castle': '用金买石拍堡',
  'sell-stone-fast-castle': '卖初始石抢升城',
  custom: '自定义买卖',
} as const;

const civZh = (en: string) => (en === 'Generic' ? '通用文明' : (civByEn(en)?.zh ?? en));

export function SandboxAbBaselineCard({
  sideA,
  core,
  savedItems,
  onConvertToCustom,
  onDeepEditA,
  onPickPresetA,
  onPickSavedA,
}: {
  sideA: SandboxSideConfig;
  core: Core;
  savedItems: readonly SavedCustomBuild[];
  onConvertToCustom: () => void;
  onDeepEditA: () => void;
  onPickPresetA: (boId: string) => void;
  onPickSavedA: (saved: SavedCustomBuild) => void;
}) {
  const basis = calcBasisOfSide(sideA);
  const presetOrder = sideA.kind === 'preset' ? buildOrders.find((b) => b.id === sideA.boId) : null;
  const convertible = sideA.kind === 'preset' ? isClassicPresetConvertible(sideA.boId) : false;
  const missingUnits = sideA.kind === 'preset' && presetOrder && sideA.civ !== 'Generic' ? missingCoreUnits(presetOrder, sideA.civ, core.unitById) : [];

  const evA = sideA.kind === 'preset' ? (sideA.harassmentEvents ?? []) : sideA.draft.harassmentEvents;
  const harassText = evA.length > 0 ? summarizeHarassmentEvents(evA) : '无骚扰（顺风基线）';

  const rows: { label: string; value: string; action?: ReactNode; isWide?: boolean }[] =
    sideA.kind === 'preset'
      ? [
          { label: '预置场景', value: presetOrder?.name.zh ?? sideA.boId },
          { label: '文明', value: civZh(sideA.civ) },
          {
            label: '地图环境',
            value: formatMapEnvLabel(sideA.mapId, sideA.tier),
            action: sideA.mapId ? (
              <Link className="sbx-ab-map-link nw" data-testid="sbx-a-map-model-link" to={buildPureMapModelHref(sideA.mapId, sideA.tier)}>
                <span>查看物理模型</span>
                <Icon name="arrow-right" />
              </Link>
            ) : undefined,
          },
          { label: '走路距离', value: `${sideA.dist} 格` },
          { label: '自动造房', value: sideA.civ === 'Huns' ? '匈奴不需要' : sideA.house ? '开' : '关' },
          { label: '外部骚扰情景', value: harassText, isWide: true },
        ]
      : [
          { label: '文明', value: civZh(sideA.draft.civ) },
          {
            label: '地图环境',
            value:
              sideA.draft.mapId && supportsMapHerdChoice(sideA.draft.mapId)
                ? `${formatMapEnvLabel(sideA.draft.mapId, sideA.draft.tier)} · ${sideA.draft.herd === 'cow' ? '7 牛' : '8 羊'}`
                : formatMapEnvLabel(sideA.draft.mapId, sideA.draft.tier),
            action: sideA.draft.mapId ? (
              <Link
                className="sbx-ab-map-link nw"
                data-testid="sbx-a-map-model-link"
                to={buildPureMapModelHref(sideA.draft.mapId, sideA.draft.tier, sideA.draft.herd)}
              >
                <span>查看物理模型</span>
                <Icon name="arrow-right" />
              </Link>
            ) : undefined,
          },
          {
            label: '目标时代与观察终点',
            value: `${AGE_SHORT_ZH[sideA.draft.targetAge]!}时代 · ${formatHorizonLabel(sideA.draft.horizonMin)}`,
          },
          {
            label: '城镇中心与持续产线',
            value: (() => {
              const totalTc = 1 + (sideA.draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0);
              const mil = sideA.draft.militaryProduction
                .map((r) => `${r.count} ${core.buildingById[r.buildingId]?.zh ?? `建筑 ${r.buildingId}`} ${core.unitById[r.unitId]?.zh ?? `单位 ${r.unitId}`}`)
                .join('、');
              return `${totalTc} TC（${sideA.draft.tcVillagers} 座产民）${mil ? ` · ${mil}` : ''}`;
            })(),
            isWide: true,
          },
          { label: '织布机', value: LOOM_ZH[sideA.draft.loom] },
          {
            label: '经济科技',
            value: sideA.draft.ecoTechs.length ? sideA.draft.ecoTechs.map((id) => core.techById[id]?.zh ?? `科技 ${id}`).join('、') : '无',
          },
          { label: '市场策略', value: MARKET_ZH[sideA.draft.market.strategy] },
          { label: '走距 / 推鹿', value: `${sideA.draft.dist} 格 · ${sideA.draft.deer} 鹿` },
          {
            label: '自动造房',
            value: sideA.draft.civ === 'Huns' ? '匈奴不需要' : sideA.draft.house ? '开' : '关',
          },
          { label: '外部骚扰情景', value: harassText, isWide: true },
        ];

  return (
    <section className="sbx-panel is-side-a ds-card ds-grid" aria-labelledby="sbx-side-a-title" data-testid="sbx-side-a">
      <header className="sbx-panel-head ds-row-wrap-between">
        <span className="sbx-side-tag is-a" id="sbx-side-a-title">
          基线 A · 已锁定
        </span>
        <span className="sbx-basis-pill ds-field-label" data-testid="sbx-basis-a">
          {basis.labelZh}
        </span>
      </header>

      <dl className="sbx-summary-grid ds-grid-2">
        {rows.map((row) => (
          <div key={row.label} className={`sbx-summary-item${row.isWide ? ' is-wide' : ''}`}>
            <dt>{row.label}</dt>
            <dd>
              <span>{row.value}</span>
              {row.action}
            </dd>
          </div>
        ))}
      </dl>

      {missingUnits.length > 0 && (
        <div className="sbx-missing-warn ds-row ds-tone-bad" role="status" data-testid="sbx-missing-unit-warn">
          <Icon name="triangle-alert" />
          <span>
            {civZh(sideA.kind === 'preset' ? sideA.civ : sideA.draft.civ)}缺少核心兵种「
            {missingUnits.map((u) => u.zh).join('、')}」：经典步骤时间线仅作经济参考，未静默更改您的文明选择。
          </span>
        </div>
      )}

      {sideA.kind === 'preset' ? (
        <div className="sbx-upgrade-box ds-grid-sm">
          {convertible ? (
            <>
              <button
                type="button"
                className="sbx-btn is-primary sbx-full-btn ds-surface ds-row-sm"
                onClick={onConvertToCustom}
                data-testid="sbx-convert-custom"
              >
                <Icon name="filter" />
                <span>转为自由推演基线（按目标重算）</span>
              </button>
              <p className="note">需要对照经济科技、织布机、羊牛、市场或点时代村民数时，点此将 A 与 B 同步切至目标求解。</p>
            </>
          ) : (
            <>
              <button type="button" className="sbx-btn sbx-full-btn ds-surface ds-row-sm" disabled data-testid="sbx-convert-custom-disabled">
                <Icon name="filter" />
                <span>转为自由推演基线（水图暂不支持）</span>
              </button>
              <p className="note" data-testid="sbx-water-convert-note">
                {WATER_PRESET_CONVERSION_MESSAGE}
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="sbx-upgrade-box ds-grid-sm">
          {sideA.conversionCaveats && sideA.conversionCaveats.length > 0 && (
            <div className="sbx-caveat-box ds-row" role="status" data-testid="sbx-conversion-caveats">
              <Icon name="info" />
              <div>
                <strong>口径已切换为自由推演 · 引擎求解</strong>
                {sideA.conversionCaveats.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </div>
          )}
          <button type="button" className="sbx-btn sbx-full-btn ds-surface ds-row-sm" onClick={onDeepEditA} data-testid="sbx-deep-edit-a">
            <Icon name="filter" />
            <span>去自由推演深度编辑 A</span>
          </button>
        </div>
      )}

      <details className="sbx-source-fold ds-surface-2">
        <summary>
          <span>更换基线 A 方案来源（8 套预置 / 本地收藏）</span>
          <Icon name="chevron-down" />
        </summary>
        <div className="sbx-source-body ds-grid">
          <p className="sbx-source-label ds-field-label">社区预置经典场景（8 套）</p>
          <div className="sbx-source-grid ds-wrap">
            {buildOrders.map((bo) => (
              <button
                key={bo.id}
                type="button"
                className={`ds-surface sbx-source-chip${sideA.kind === 'preset' && sideA.boId === bo.id ? ' is-on' : ''}`}
                onClick={() => onPickPresetA(bo.id)}
              >
                {bo.name.zh}
              </button>
            ))}
          </div>
          {savedItems.length > 0 && (
            <>
              <p className="sbx-source-label ds-field-label">
                本地收藏方案（<span className="num nw">{savedItems.length} 套</span>）
              </p>
              <div className="sbx-source-grid ds-wrap">
                {savedItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`ds-surface sbx-source-chip${sideA.kind === 'custom' && sideA.savedId === item.id ? ' is-on' : ''}`}
                    onClick={() => onPickSavedA(item)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </details>
    </section>
  );
}
