/**
 * issue 2586：二期机制贡献账本组件（下沉至完整 BattleReplay 之后）。
 * 承载 [data-t="pk-modeled-card"]、[data-t="pk-modeled-item"] 与 [data-t="pk-hero-limit-note"]，
 * 默认按侧显示紧凑摘要芯片，展开 .ds-disclosure 展示四列分侧明细表。
 */
import { useState } from 'react';
import type { DuelUnmodeledInput } from '../../../domain/duelUnmodeled';
import type { Sim2dSpecialMechId, Sim2dSpecialTelemetry, Sim2dSummary } from '../../../domain/sim2d/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { buildDuelMechLedgerModel, type LedgerGarrisonEntry } from '../logic/duelMechLedgerView';
import type { DuelEngineKind } from '../logic/sim2dAdapter';
import '../duel-mech-ledger.css';

export interface DuelMechLedgerProps {
  readonly entries: readonly DuelUnmodeledInput[];
  readonly garrisonEntries?: readonly LedgerGarrisonEntry[];
  readonly group?: boolean;
  readonly mixed?: boolean;
  readonly engineKind?: DuelEngineKind;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly simSummary?: Sim2dSummary;
}

export function DuelMechLedger(props: DuelMechLedgerProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const model = buildDuelMechLedgerModel(props);
  if (!model.hasContent) return null;

  const hasChips = model.chipsA.length > 0 || model.chipsB.length > 0;
  const hasTrueFallbackNoData = model.tableRows.some((row) => row.status === 'fallback-no-data');
  const hasStaticModeled = model.tableRows.some((row) => row.status === 'static-modeled');
  const staticEngineLabel = props.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照';
  const fallbackBadge = hasTrueFallbackNoData || !hasStaticModeled ? '回落无数据' : `${staticEngineLabel}已计入`;

  return (
    <aside className="duel-ledger pk-modeled" data-t="pk-modeled-card" role="region" aria-label="本局机制贡献账本">
      <div className="duel-ledger-head">
        <Icon name="sparkles" className="ic" />
        <div className="ds-flex-1">
          <div className="duel-ledger-title-row">
            <h3 className="duel-ledger-title">本局机制贡献账本</h3>
            <span className="ds-pill">{model.isFallback ? fallbackBadge : '2D 引擎实算'}</span>
          </div>
          <p className="duel-ledger-sub">
            {model.isFallback
              ? hasTrueFallbackNoData || !hasStaticModeled
                ? '当前非 2D 逐单位仿真，未计入以下二期特色机制（回落无数据）。'
                : `当前${staticEngineLabel}已计入独立副弹丸对单目标伤害；不记录逐发命中和实际贡献。`
              : model.hasAnyInactive
                ? '以下机制已接入 2D 仿真；未触发或缺失行级遥测的项已在明细中标注原因：'
                : '按 A / B 分侧汇总本局终局的二期特色机制贡献（拖动回放不改变累计值）。'}
          </p>
        </div>
      </div>

      {hasChips && (
        <div className="duel-ledger-chips-group">
          {model.chipsA.length > 0 && (
            <div className="duel-ledger-side-row">
              <span className="duel-ledger-side-tag is-a">A</span>
              <div className="duel-ledger-chip-list">
                {model.chipsA.map((chip) => (
                  <span
                    key={chip.key}
                    className={`duel-ledger-chip is-${chip.tone}`}
                    data-t="pk-modeled-item"
                    data-side={chip.side}
                    {...(chip.unitId !== undefined ? { 'data-unit': chip.unitId } : {})}
                    {...(chip.mechId ? { 'data-mech': chip.mechId } : {})}
                    data-state={chip.active ? 'active' : 'inactive'}
                  >
                    <Icon name={chip.neutralInfo ? 'info' : chip.active ? 'check' : 'ban'} className="ic" />
                    <span><NumWrappedText text={chip.label} /></span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {model.chipsB.length > 0 && (
            <div className="duel-ledger-side-row">
              <span className="duel-ledger-side-tag is-b">B</span>
              <div className="duel-ledger-chip-list">
                {model.chipsB.map((chip) => (
                  <span
                    key={chip.key}
                    className={`duel-ledger-chip is-${chip.tone}`}
                    data-t="pk-modeled-item"
                    data-side={chip.side}
                    {...(chip.unitId !== undefined ? { 'data-unit': chip.unitId } : {})}
                    {...(chip.mechId ? { 'data-mech': chip.mechId } : {})}
                    data-state={chip.active ? 'active' : 'inactive'}
                  >
                    <Icon name={chip.neutralInfo ? 'info' : chip.active ? 'check' : 'ban'} className="ic" />
                    <span><NumWrappedText text={chip.label} /></span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <details
        className="ds-disclosure"
        data-t="duel-ledger-disclosure"
        open={detailsOpen}
        onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
      >
        <summary>{detailsOpen ? '收起明细' : '查看分侧明细'}</summary>
        <div
          className="duel-ledger-table-wrap"
          role="region"
          aria-label="分侧机制明细表"
          tabIndex={0}
        >
          <table className="duel-ledger-table" data-t="duel-ledger-table">
            <thead>
              <tr>
                <th>阵营</th>
                <th>单位 / 机制</th>
                <th className="is-num">实算贡献</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {model.tableRows.map((row) => (
                <tr key={row.key} data-kind={row.kind} data-side={row.side} data-status={row.status}>
                  <td>
                    <span className={`duel-ledger-side-tag is-${row.side}`}>{row.sideBadge}</span>
                  </td>
                  <td>
                    <span className="duel-ledger-unit-name">
                      {row.unit && <UnitIcon u={row.unit} />}
                      <span>{row.unitTitle} · {row.mechLabel}</span>
                    </span>
                    <span className="duel-ledger-row-note">{row.rowNote}</span>
                    {row.detail && (
                      <p className="duel-ledger-detail"><NumWrappedText text={row.detail} /></p>
                    )}
                  </td>
                  <td className="is-num">
                    <NumWrappedText text={row.contribution} />
                  </td>
                  <td>
                    <span
                      className={`duel-ledger-status${row.status === 'triggered' ? ' is-triggered' : row.status === 'triggered-zero' ? ' is-zero' : row.status === 'no-data' || row.status === 'fallback-no-data' ? ' is-no-data' : ' is-idle'}`}
                    >
                      {row.statusLabel}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {model.heroNotices.map((notice) => (
        <p key={notice.key} className="duel-ledger-hero-note" data-t="pk-hero-limit-note">
          <Icon name="info" className="ic" />
          <span><NumWrappedText text={notice.text} /></span>
        </p>
      ))}
    </aside>
  );
}
