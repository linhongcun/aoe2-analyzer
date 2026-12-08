/**
 * 沙盘竞技场 1v1 次层 Tab 3（中场 5 圣物与围圣物）与 Tab 4（帝王切树突袭）（issue 1989）。
 */
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { BackForestCutTier } from '../../../domain/mapArenaTacticsTypes';
import type { DistanceMetric } from '../../../domain/mapModelTypes';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { SandboxStrategyAge } from '../../../domain/sandboxArabiaStrategy';
import { ARENA_RELIC_COUNT_OPTIONS, ARENA_RELIC_MINUTES_OPTIONS, type SandboxArenaStrategyModel } from '../../../domain/sandboxArenaStrategyTypes';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

const fmt = (val: number | null | undefined, maxDecimals = 1) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals }));
const fmtInt = (val: number | null | undefined) => (val == null ? '—' : Math.round(val).toLocaleString('en-US'));
const fmtOptCost = (c: { food: number; wood: number; gold: number; stone: number }): string => {
  const parts: string[] = [];
  if (c.food) parts.push(`${Math.round(c.food)} 食`);
  if (c.wood) parts.push(`${Math.round(c.wood)} 木`);
  if (c.gold) parts.push(`${Math.round(c.gold)} 金`);
  if (c.stone) parts.push(`${Math.round(c.stone)} 石`);
  return parts.length ? parts.join(' + ') : '—';
};

const CUT_TIERS: readonly { readonly id: BackForestCutTier; readonly title: string }[] = [
  { id: 'range_aoe', title: '高效范围切树' },
  { id: 'castle_early_elephant', title: '重弩战象切树' },
  { id: 'point_fallback', title: '点状保底切树' },
];

function relicBasisLabel(metric: DistanceMetric | undefined): string {
  if (metric?.status !== 'known') return '情景估算';
  if (metric.measurementBasis === 'walkable_path_bfs') return '可通行路径';
  if (metric.measurementBasis === 'straight_line_lower_bound') return '直线下界';
  return '情景估算';
}

export function SandboxArenaRelicTab({
  strategy,
  core,
  relics,
  relicMinutes,
  suppressAlert,
  onRelicsChange,
  onRelicMinutesChange,
  onRetryRelic,
}: {
  readonly strategy: SandboxArenaStrategyModel;
  readonly core: Core;
  readonly relics: 1 | 2 | 3 | 4 | 5;
  readonly relicMinutes: 10 | 20;
  readonly suppressAlert: boolean;
  readonly onRelicsChange: (n: 1 | 2 | 3 | 4 | 5) => void;
  readonly onRelicMinutesChange: (m: 10 | 20) => void;
  readonly onRetryRelic: () => void;
}) {
  const { relicControl: card } = strategy.tactics;
  const { tier, isGeneric } = strategy;
  const tierLabel = BUILD_MAP_TIER_LABELS[tier];
  const rc = card.relicControl;
  const escortId = rc?.collection.escortUnit.unitId ?? null;
  const escortUnit = escortId !== null ? (core.unitById[escortId] ?? null) : null;
  const goldRes = rc?.status === 'valid' ? rc.income.resources.Gold : null;
  const foodRes = rc?.status === 'valid' ? rc.income.resources.Food : null;

  return (
    <div className="sbx-arena-tab-body" data-testid="arena-tab-relic">
      <div className="sbx-arena-drop-toolbar">
        <div className="sbx-arena-builder-bar">
          <span className="sbx-ms-ctl-label">控圣物</span>
          <div className="sbx-arena-chip-row" role="radiogroup" aria-label="控圣物数量" onKeyDown={radioKeyboard}>
            {ARENA_RELIC_COUNT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={relics === n}
                className={`sbx-arena-chip num nw${relics === n ? ' is-on' : ''}`}
                data-testid={`arena-relic-count-${n}`}
                onClick={() => onRelicsChange(n)}
              >
                {n} 件
              </button>
            ))}
          </div>
        </div>

        <div className="sbx-arena-builder-bar">
          <span className="sbx-ms-ctl-label">统计窗口</span>
          <div className="sbx-ms-seg" role="radiogroup" aria-label="统计窗口" onKeyDown={radioKeyboard}>
            {ARENA_RELIC_MINUTES_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={relicMinutes === m}
                className={`sbx-ms-seg-btn num nw${relicMinutes === m ? ' is-on' : ''}`}
                data-testid={`arena-relic-min-${m}`}
                onClick={() => onRelicMinutesChange(m)}
              >
                {m} 分钟
              </button>
            ))}
          </div>
        </div>
      </div>

      {card.relicStatus === 'loading' && (
        <p className="sbx-ms-status" role="status" data-testid="arena-relic-loading">
          <Icon name="clock" />
          <span>正在按需加载固定圣物数据…</span>
        </p>
      )}

      {card.relicStatus === 'error' && (
        <div className="sbx-ms-error" role={suppressAlert ? 'status' : 'alert'} data-testid="arena-relic-error">
          <Icon name="triangle-alert" />
          <span>固定圣物数据加载失败（其余 3 个攻防主题不受影响）。</span>
          <button type="button" className="sbx-ms-btn nw" onClick={onRetryRelic} data-testid="arena-relic-retry">
            <Icon name="refresh-cw" />
            <span>重试加载</span>
          </button>
        </div>
      )}

      <div className="sbx-arena-relic-grid">
        <div className="sbx-arena-stage-card">
          <h4>阶段 1 · 护送探路与僧侣往返（入库前不产金）</h4>
          {rc ? (
            <>
              <div className="sbx-ms-inline-title">
                {escortUnit && <UnitIcon u={escortUnit} />}
                <span>护送单位：{escortUnit?.zh ?? '当前不可训练'}</span>
              </div>
              {rc.collection.escortUnit.note && <p className="sbx-ms-muted">{rc.collection.escortUnit.note}</p>}
              <dl className="sbx-arena-kv">
                <div>
                  <dt>
                    最近圣物（{relicBasisLabel(card.escortNearest?.outbound.distance)} · {tierLabel}档）
                  </dt>
                  <dd className="num nw">{fmt(card.escortNearest?.gameSeconds?.[tier])} 秒</dd>
                </div>
                <div>
                  <dt>
                    中位圣物（{relicBasisLabel(rc.collection.escortTravel?.outbound.distance)} · {tierLabel}档）
                  </dt>
                  <dd className="num nw">{fmt(rc.collection.escortTravel?.gameSeconds?.[tier])} 秒</dd>
                </div>
                <div>
                  <dt>
                    最远圣物（{relicBasisLabel(card.escortFarthest?.outbound.distance)} · {tierLabel}档）
                  </dt>
                  <dd className="num nw">{fmt(card.escortFarthest?.gameSeconds?.[tier])} 秒</dd>
                </div>
                <div>
                  <dt>僧侣首件往返交存</dt>
                  <dd className="num nw">{card.feudalMonkLocked ? '封建未解锁' : `${fmt(rc.collection.firstRelicCollectionSec?.[tier])} 秒`}</dd>
                </div>
              </dl>
              {card.feudalMonkLocked && <p className="sbx-ms-muted">僧侣须城堡时代方可训练；当前仅展示护送探路与预设已存放圣物收益。</p>}
            </>
          ) : (
            <p className="sbx-ms-muted">{card.relicStatus === 'error' ? '圣物数据加载失败，请点击上方重试。' : '等待圣物数据就绪…'}</p>
          )}
        </div>

        <div className="sbx-arena-stage-card">
          <h4>
            阶段 2 · 已存放持续收益（
            <span className="num nw">
              {relics} 件 · {relicMinutes} 分钟
            </span>
            ）与围圣物
          </h4>
          {rc && goldRes ? (
            <div className="sbx-arena-income-box" data-testid="arena-relic-income">
              <div className="sbx-arena-income-row">
                <span>黄金产出</span>
                <strong className="num nw">
                  {fmtInt(goldRes.total)} 金（{fmt(goldRes.perMinute, 1)} 金/分）
                </strong>
              </div>
              {foodRes?.perMinute != null && foodRes.perMinute > 0 && (
                <span className="sbx-ms-pill is-good" data-testid="arena-relic-burgundian-food">
                  勃艮第额外产食 <span className="num nw">+{fmtInt(foodRes.total)} 食</span>（
                  <span className="num nw">{fmt(foodRes.perMinute, 1)} 食/分</span>）
                </span>
              )}
            </div>
          ) : (
            <p className="sbx-ms-muted">{card.relicStatus === 'error' ? '暂无法计算圣物收益。' : '正在计算圣物收益…'}</p>
          )}

          {card.stoneWallEnclosure.allowed ? (
            <div className="sbx-arena-wall-box" data-testid="arena-relic-wall-allowed">
              <strong>
                <span className="num nw">{card.stoneWallEnclosure.tileCount} 格</span>石墙围圣物
              </strong>
              <span>
                <span className="num nw">{fmt(card.stoneWallEnclosure.totalStone, 1)} 石</span> · 单民约{' '}
                <span className="num nw">{fmt(card.stoneWallEnclosure.singleVilBuildSec, 1)} 秒</span>
              </span>
              {card.stoneWallEnclosure.civNote && <p className="sbx-ms-muted">{card.stoneWallEnclosure.civNote}</p>}
            </div>
          ) : (
            <div className="sbx-ms-banner is-bad" data-testid="arena-relic-wall-blocked">
              <Icon name="ban" />
              <span>{card.stoneWallEnclosure.blockedReasonZh}</span>
            </div>
          )}
        </div>
      </div>

      {card.civNotes.length > 0 && (
        <ul className="sbx-arena-note-list" data-testid="arena-relic-civ-notes">
          {card.civNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <div className="sbx-arena-action-bar">
        {card.relicToolLink ? (
          <Link className="sbx-ms-btn is-primary nw" to={card.relicToolLink} data-testid="arena-relic-tool-link">
            <Icon name="church" />
            <span>在圣物收益计算器复算</span>
            <Icon name="arrow-right" />
          </Link>
        ) : isGeneric ? (
          <p className="sbx-ms-banner is-info" data-testid="arena-relic-generic-hint">
            <Icon name="info" />
            <span>当前为通用文明基线，圣物收益计算器限定 56 个具名文明；在顶部选择具体文明后可携参前往圣物收益计算器复算。</span>
          </p>
        ) : null}
      </div>

      <ul className="sbx-arena-boundaries">
        {card.boundaries.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </div>
  );
}

export function SandboxArenaTreeCutTab({
  strategy,
  core,
  onSetAge,
}: {
  readonly strategy: SandboxArenaStrategyModel;
  readonly core: Core;
  readonly onSetAge: (age: SandboxStrategyAge) => void;
}) {
  const { backForestCut } = strategy.tactics;
  const targetAge = Math.max(3, Math.min(4, backForestCut.earliestAge)) as 3 | 4;

  return (
    <div className="sbx-arena-tab-body" data-testid="arena-tab-treecut">
      {!backForestCut.unlockedNow && (
        <div className="sbx-arena-lock-card" data-testid="arena-treecut-locked">
          <div className="sbx-ms-banner is-warn">
            <Icon name="triangle-alert" />
            <span>
              当前时代尚未解锁切树单位；{strategy.civZh}最早可在{AGE_SHORT_ZH[targetAge]}时代解锁背林切树。
            </span>
          </div>
          <button type="button" className="sbx-ms-btn is-primary" onClick={() => onSetAge(targetAge)}>
            <Icon name="tree-deciduous" />
            <span>切至{AGE_SHORT_ZH[targetAge]}时代查看切树</span>
          </button>
        </div>
      )}

      {CUT_TIERS.map((group) => {
        const items = backForestCut.options.filter((o) => o.tier === group.id);
        if (items.length === 0) return null;
        return (
          <div key={group.id} className="sbx-arena-cut-group">
            <h4>{group.title}</h4>
            <div className="sbx-arena-cut-list">
              {items.map((opt) => {
                const unit = core.unitById[opt.unitId];
                return (
                  <div key={opt.unitId} className="sbx-arena-cut-row" data-unit-id={opt.unitId}>
                    <div className="sbx-ms-inline-title">
                      {unit && <UnitIcon u={unit} />}
                      <strong>{opt.unitName}</strong>
                      {opt.tier === 'castle_early_elephant' && opt.unlockAge <= 3 ? (
                        <span className="sbx-ms-pill is-good nw">高棉城堡可切</span>
                      ) : (
                        <span className={`sbx-ms-pill ${opt.unlockedAtCurrentAge ? 'is-good' : 'is-neutral'} nw`}>
                          {opt.unlockedAtCurrentAge ? '当前可用' : `${AGE_SHORT_ZH[opt.unlockAge as 1 | 2 | 3 | 4] ?? opt.unlockAge}时代解锁`}
                        </span>
                      )}
                    </div>
                    <div className="sbx-arena-cut-meta">
                      <span className="sbx-ms-muted">
                        单价 <span className="num nw">{fmtOptCost(opt.cost)}</span> · 移速{' '}
                        <span className="num nw">{fmt(opt.speed, 2)} 格/秒</span>
                      </span>
                      <Link className="sbx-ms-btn nw" to={opt.unitLink} data-testid={`arena-treecut-wiki-${opt.unitId}`}>
                        <Icon name="book-open" />
                        <span>查看百科</span>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="sbx-ms-banner is-warn">
        <Icon name="triangle-alert" />
        <span>背林厚度与开路秒数未建模，严禁以拆墙秒数代填；此处仅提供切树单位百科入口，绝不生成攻城计算器深链。</span>
      </div>

      <ul className="sbx-arena-boundaries">
        {backForestCut.boundaries.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </div>
  );
}
