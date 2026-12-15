/**
 * 「沙盘动画」页签左栏上部：此刻的基地状态。
 * 按同一 0.1 秒模型时刻展示时代、当前原步与分民差、7 桶村民（含每人视觉标记）、建筑待建/施工/已成、
 * 军队排队/在训/已成军与当刻收支文字说明。
 */
import { useMemo } from 'react';
import type { Core } from '../../../data';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxBaseStateAt } from '../../../domain/sandboxRollingLedger';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { formatCashflowLabel } from './sandboxCashflowLabel';
import { AGE_FULL_ZH } from '../timelineChartModel';

const VIL_BUCKETS = [
  { key: 'food', label: '食物', colorVar: 'var(--res-food)' },
  { key: 'wood', label: '木材', colorVar: 'var(--res-wood)' },
  { key: 'gold', label: '黄金', colorVar: 'var(--res-gold)' },
  { key: 'stone', label: '石料', colorVar: 'var(--res-stone)' },
  { key: 'build', label: '施工', colorVar: 'var(--color-accent)' },
  { key: 'harassed', label: '受扰转场', colorVar: 'var(--color-warn)' },
  { key: 'idle', label: '闲置', colorVar: 'var(--color-muted)' },
] as const;

const fmtDelta = (n: number) => (n > 0 ? `+${n}` : String(n));

export interface SandboxBaseStageProps {
  readonly base: SandboxBaseStateAt;
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly displayTenth: number;
  readonly core: Core;
  readonly onInspectStep: (stepIndex: number) => void;
  readonly onSelectSameTickStep: (stepIndex: number) => void;
}

export function SandboxBaseStage({ base, activeStep, orderedSteps, displayTenth, core, onInspectStep, onSelectSameTickStep }: SandboxBaseStageProps) {
  const v = base.villagers;

  const sameTickSiblings = useMemo(() => {
    if (!activeStep || activeStep.sameTickTotal <= 1 || displayTenth !== activeStep.startAtTenth) return [];
    return orderedSteps.filter((s) => s.sameTickGroupKey === activeStep.sameTickGroupKey);
  }, [orderedSteps, activeStep, displayTenth]);
  const deltaParts = activeStep?.deltaFromPrevStep
    ? VIL_BUCKETS.filter((b) => activeStep.deltaFromPrevStep![b.key] !== 0).map((b) => `${b.label} ${fmtDelta(activeStep.deltaFromPrevStep![b.key])}`)
    : [];

  const pendingBuildings = base.buildings.filter((b) => b.pending > 0);
  const activeBuildings = base.buildings.filter((b) => b.building > 0);
  const doneBuildings = base.buildings.filter((b) => b.done > 0);

  return (
    <section className="sbx-base-stage" aria-labelledby="sbx-base-heading" data-testid="sbx-base-stage">
      <div className="sbx-card-head">
        <div className="sbx-base-head-left">
          <h4 id="sbx-base-heading">此刻的基地</h4>
          <span className="sbx-age-pill" data-testid="sbx-base-age">
            {AGE_FULL_ZH[base.reachedAge]}
          </span>
          <span className="sbx-clock-pill num nw" data-testid="sbx-base-clock">
            {formatSandboxClock(base.atSec)}
          </span>
        </div>
        {activeStep && (
          <button type="button" className="sbx-link-btn" data-testid="sbx-inspect-step-btn" onClick={() => onInspectStep(activeStep.stepIndex)}>
            <span>看这一步</span>
            <Icon name="arrow-right" />
          </button>
        )}
      </div>

      {activeStep && (
        <div className="sbx-base-step-bar">
          <span className="sbx-base-step-tag num nw">第 {activeStep.displayStepNo} 步</span>
          <span className="sbx-base-step-note">{activeStep.noteZh || '村民分配'}</span>
          {deltaParts.length > 0 && (
            <span className="sbx-base-delta" data-testid="sbx-base-vil-delta">
              比上一步：
              {deltaParts.map((part) => (
                <span key={part} className="num nw">
                  {part}
                </span>
              ))}
            </span>
          )}
          {sameTickSiblings.length > 1 && (
            <div className="sbx-base-sametick" data-testid="sbx-base-same-tick">
              <span>
                同刻 <span className="num nw">{sameTickSiblings.length}</span> 步
              </span>
              <div className="sbx-same-tick-btns">
                {sameTickSiblings.map((sib) => {
                  const selected = activeStep.stepIndex === sib.stepIndex;
                  return (
                    <button
                      key={sib.stepIndex}
                      type="button"
                      className={`sbx-sib-btn num nw${selected ? ' is-on' : ''}`}
                      aria-pressed={selected}
                      data-testid={`sbx-base-sib-${sib.stepIndex}`}
                      onClick={() => onSelectSameTickStep(sib.stepIndex)}
                    >
                      第 {sib.displayStepNo} 步
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 1. 村民 7 桶互斥分拆 + 每人视觉标记 */}
      <div className="sbx-base-section" data-testid="sbx-base-villagers">
        <div className="sbx-sec-head">
          <span className="sbx-sec-title">
            <Icon name="users" /> 村民分工
          </span>
          <span className="sbx-sec-meta num nw">
            共 {base.aliveVillagers} 名存活民 · {base.activeTcCount} TC
          </span>
        </div>
        <div className="sbx-vil-grid">
          {VIL_BUCKETS.map((b) => {
            const count = v[b.key];
            const showDotCount = Math.min(count, 24);
            return (
              <div key={b.key} className={`sbx-vil-bucket${count === 0 ? ' is-zero' : ''}`} data-vil-bucket={b.key}>
                <div className="sbx-vil-bucket-head">
                  <span className="sbx-vil-lbl">{b.label}</span>
                  <strong className="num nw">{count} 人</strong>
                </div>
                {count > 0 && (
                  <div className="sbx-vil-dots" aria-hidden="true">
                    {Array.from({ length: showDotCount }, (_, idx) => (
                      <i key={idx} className="sbx-vil-dot" style={{ background: b.colorVar }} />
                    ))}
                    {count > showDotCount && <span className="sbx-vil-more num nw">+{count - showDotCount}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sbx-base-mid-grid">
        {/* 2. 建筑：待建 / 施工 / 已成 */}
        <div className="sbx-base-section" data-testid="sbx-base-buildings">
          <div className="sbx-sec-head">
            <span className="sbx-sec-title">
              <Icon name="hammer" /> 建筑状态
            </span>
            <span className="sbx-sec-meta num nw">
              待建 {pendingBuildings.reduce((s, b) => s + b.pending, 0)} · 施工 {activeBuildings.reduce((s, b) => s + b.building, 0)} · 已成{' '}
              {doneBuildings.reduce((s, b) => s + b.done, 0)}
            </span>
          </div>
          <div className="sbx-bldg-cols">
            <div className="sbx-bldg-group">
              <span className="sbx-sub-kicker">待建</span>
              {pendingBuildings.length > 0 ? (
                <div className="sbx-chip-list">
                  {pendingBuildings.map((b) => (
                    <span key={`p-${b.buildingId}`} className="sbx-chip is-warn">
                      <span>{core.buildingById[b.buildingId]?.zh ?? `建筑 ${b.buildingId}`}</span>
                      <span className="num nw">×{b.pending}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="sbx-muted-empty">无</span>
              )}
            </div>
            <div className="sbx-bldg-group">
              <span className="sbx-sub-kicker">施工中</span>
              {activeBuildings.length > 0 ? (
                <div className="sbx-chip-list">
                  {activeBuildings.map((b) => (
                    <span key={`b-${b.buildingId}`} className="sbx-chip is-accent">
                      <span>{core.buildingById[b.buildingId]?.zh ?? `建筑 ${b.buildingId}`}</span>
                      <span className="num nw">×{b.building}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="sbx-muted-empty">无</span>
              )}
            </div>
            <div className="sbx-bldg-group">
              <span className="sbx-sub-kicker">已建成</span>
              {doneBuildings.length > 0 ? (
                <div className="sbx-chip-list">
                  {doneBuildings.map((b) => (
                    <span key={`d-${b.buildingId}`} className="sbx-chip">
                      <span>{core.buildingById[b.buildingId]?.zh ?? `建筑 ${b.buildingId}`}</span>
                      <span className="num nw">×{b.done}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="sbx-muted-empty">无</span>
              )}
            </div>
          </div>
        </div>

        {/* 3. 人口与军队：排队 / 在训 / 已成军 / 可战 */}
        <div className="sbx-base-section" data-testid="sbx-base-army">
          <div className="sbx-sec-head">
            <span className="sbx-sec-title">
              <Icon name="swords" /> 人口与军队
            </span>
            <span className="sbx-sec-meta num nw">
              人口 {base.popUsed}/{base.popCap} · 已成军 {base.combatArmyDone} · 可战 {base.fightableCount}
            </span>
          </div>
          {base.units.length > 0 ? (
            <div className="sbx-army-rows">
              {base.units.map((u) => {
                const name = core.unitById[u.unitId]?.zh ?? `单位 ${u.unitId}`;
                return (
                  <div key={u.unitId} className="sbx-army-row" data-army-unit={u.unitId}>
                    <span className="sbx-army-name">{name}</span>
                    <div className="sbx-army-stats">
                      <span className="sbx-army-pill num nw">已成军 {u.done}</span>
                      {u.training > 0 && <span className="sbx-army-pill is-accent num nw">在训 {u.training}</span>}
                      {u.queued > 0 && <span className="sbx-army-pill is-warn num nw">排队 {u.queued}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="sbx-muted-empty">此刻暂无非村民军事或辅助单位队列与成军。</p>
          )}
          <p className="sbx-scout-note">
            {base.startingScoutCount > 0 ? (
              <>
                初始侦察 <span className="num nw">{base.startingScoutCount} 名</span> 默认不计入成军与 PK（导出时可按需勾选）。
              </>
            ) : (
              '本次开局无初始侦察单位。'
            )}
          </p>
        </div>
      </div>

      {/* 4. 当刻变化说明（纯文本，减少动态效果与读屏同样可读） */}
      {base.instantEvents.length > 0 && (
        <div className="sbx-instant-box" data-testid="sbx-base-instant-events">
          <span className="sbx-sub-kicker">此刻结算</span>
          <ul className="sbx-instant-list">
            {base.instantEvents.map((ev) => {
              const parts = (['food', 'wood', 'gold', 'stone'] as const)
                .filter((r) => Math.abs(ev.delta[r]) > 1e-6)
                .map((r) => {
                  const zh = r === 'food' ? '食' : r === 'wood' ? '木' : r === 'gold' ? '金' : '石';
                  const vInt = Math.round(ev.delta[r]);
                  return `${zh} ${vInt > 0 ? `+${vInt}` : vInt}`;
                });
              const labelZh = formatCashflowLabel(ev.labelZh, core);
              return (
                <li key={ev.seq}>
                  <span>{labelZh}</span>
                  {parts.length > 0 && <span className="num nw">（{parts.join(' · ')}）</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
