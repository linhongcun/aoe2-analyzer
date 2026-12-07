/** 实时战力画像右侧边栏「交互配置」顶层卡片（重置、时代槽、按建筑分组双列科技按钮、唯一实时播报与窄屏滚动锚点保位，issue 1941 / issue 1956）。 */
import { useLayoutEffect, useRef } from 'react';
import { civByEn } from '../../../data';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { TechIcon } from '../../../shared/ui/art';
import type { UnitCoreStateResult } from '../useUnitCoreState';
import { UnitCoreAgeSlot } from './UnitCoreAgeSlot';

const AGE_SHORT: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

interface PendingScrollAnchor {
  readonly el: HTMLElement;
  readonly techId: string | null;
  readonly beforeTop: number;
  readonly ts: number;
}

export interface UnitCoreTechConfigProps {
  readonly u: Unit;
  readonly state: UnitCoreStateResult;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly onPickCiv: (trigger: HTMLElement | null) => void;
  readonly onRecoverOwnerCiv: (ownerCiv: string) => void;
}

export function UnitCoreTechConfig({ u, state, treesPending, treesError, onPickCiv, onRecoverOwnerCiv }: UnitCoreTechConfigProps) {
  const {
    isSingleCiv,
    lockedCiv: effectiveCiv,
    cannotTrain,
    treesReady,
    configAvailableAges: availableAges,
    activeAge,
    configGroups: selectableGroups,
    selectedCount,
    totalSelectable,
    canReset,
    statusMessage,
    handleAgeChange: onChangeAge,
    handleToggleTech: onToggleTech,
    handleReset: onReset,
  } = state;
  const configRef = useRef<HTMLDivElement>(null);
  const pendingAnchorRef = useRef<PendingScrollAnchor | null>(null);

  const captureMobileAnchor = (el: HTMLElement | null) => {
    if (typeof window === 'undefined' || window.innerWidth >= 960 || !el) {
      pendingAnchorRef.current = null;
      return;
    }
    pendingAnchorRef.current = {
      el,
      techId: el.dataset.coreTech ?? null,
      beforeTop: el.getBoundingClientRect().top,
      ts: performance.now(),
    };
  };

  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current;
    if (!pending) return;
    pendingAnchorRef.current = null;
    if (typeof window === 'undefined' || window.innerWidth >= 960 || performance.now() - pending.ts > 400) return;
    const target = pending.el.isConnected
      ? pending.el
      : pending.techId
        ? (configRef.current?.querySelector<HTMLElement>(`[data-core-tech="${pending.techId}"]`) ?? null)
        : null;
    if (!target) return;
    const afterTop = target.getBoundingClientRect().top;
    const delta = afterTop - pending.beforeTop;
    if (Math.abs(delta) > 0.5) window.scrollBy(0, delta);
    const curTop = target.getBoundingClientRect().top;
    const summary = target.closest('.ud-aside-config-zone')?.querySelector<HTMLElement>('[data-t="unit-core-live-summary"]');
    const summaryBottom = summary ? summary.getBoundingClientRect().bottom : 0;
    if (summaryBottom > 0 && curTop < summaryBottom + 6) {
      window.scrollBy(0, curTop - (summaryBottom + 6));
    }
  });

  const handleAgeChange = (age: number) => {
    const ageAnchor =
      configRef.current?.querySelector<HTMLElement>(`[data-age="${age}"]`) ??
      configRef.current?.querySelector<HTMLElement>('[data-t="unit-core-agebar"]') ??
      null;
    captureMobileAnchor(ageAnchor);
    onChangeAge(age);
  };

  const ownerCiv = u.civs[0];
  const ownerCivZh = (ownerCiv ? civByEn(ownerCiv)?.zh : undefined) ?? '归属文明';

  return (
    <div ref={configRef} className="ud-core-config ds-card ds-stack-md" data-t="unit-core-config">
      <div className="ud-config-head ds-row-between">
        <h2 className="ds-card-title ud-config-title">交互配置</h2>
        {effectiveCiv && !cannotTrain && (
          <button
            type="button"
            className="ud-btn ud-config-reset"
            data-t="unit-core-reset"
            disabled={!canReset || !treesReady}
            onClick={(event) => {
              captureMobileAnchor(event.currentTarget);
              onReset();
            }}
          >
            <Icon name="rotate-ccw" />
            <span>重置</span>
          </button>
        )}
      </div>

      {cannotTrain ? (
        <div className="ud-config-guide ds-stack-md" data-t="unit-core-config-blocked">
          <p className="ud-config-guide-text ds-text2-sm">
            {isSingleCiv
              ? `当前文明无法训练${u.zh}，实时配置已停用；可一键切回${ownerCivZh}。`
              : `当前文明无法训练${u.zh}，实时配置已停用；请先切换可训练文明。`}
          </p>
          <button
            type="button"
            className="ud-btn ud-config-guide-btn"
            data-t="unit-core-config-civ-fix"
            onClick={(event) => {
              if (isSingleCiv) {
                if (ownerCiv) onRecoverOwnerCiv(ownerCiv);
              } else {
                onPickCiv(event.currentTarget);
              }
            }}
          >
            {isSingleCiv ? `切回${ownerCivZh}` : '切换可用文明'}
          </button>
        </div>
      ) : !effectiveCiv ? (
        <div className="ud-config-guide ds-stack-md" data-t="unit-core-config-guide">
          <p className="ud-config-guide-text ds-text2-sm">
            选定可训练{u.zh}的文明（共 <span className="num nw">{u.civs.length} 个</span>）后，即可在此直接点亮科技并实时更新雷达轮廓与裸 DPS。
          </p>
          <button type="button" className="ud-btn ud-config-guide-btn" data-t="unit-core-config-civ-guide" onClick={(event) => onPickCiv(event.currentTarget)}>
            <Icon name="arrow-up" />
            <span>在页顶选择文明</span>
          </button>
        </div>
      ) : (
        <>
          <UnitCoreAgeSlot ages={availableAges} value={activeAge} disabled={!treesReady} onChange={handleAgeChange} />

          <div className="ud-config-techs" data-t="unit-core-tech-list">
            <div className="ud-config-techs-head">
              <span className="ud-config-label ds-field-label">
                点亮数值科技（
                <span className="num nw">
                  {selectedCount} / {totalSelectable}
                </span>
                ）
              </span>
            </div>

            {!treesReady ? (
              <p className="ud-config-empty ds-text2-sm">
                {treesError ? '科技树加载失败，请先重试科技树后再勾选。' : treesPending ? '正在加载文明科技树…' : '等待科技树就绪…'}
              </p>
            ) : totalSelectable === 0 ? (
              <p className="ud-config-empty ds-text2-sm" data-t="unit-core-no-techs">
                该文明暂无影响本单位的已建模数值或造价科技；仅文本机制与完整对照见下方模拟器。
              </p>
            ) : (
              selectableGroups.map((group) => (
                <div className="ud-portrait-tech-group" key={group.building}>
                  <h3 className="ud-portrait-group-title">{group.building}</h3>
                  <div className="ud-portrait-tech-grid ds-grid-2">
                    {group.items.map((item) => (
                      <button
                        type="button"
                        key={item.tech.id}
                        className={`ds-subcard ds-row ud-portrait-tech-btn${item.selected ? ' is-on' : ''}${item.aboveAge ? ' is-above-age' : ''}`}
                        aria-pressed={item.selected}
                        title={`${item.tech.zh}${item.shortEffect ? `（${item.shortEffect}）` : ''}`}
                        data-core-tech={item.tech.id}
                        data-tech-age={item.age}
                        onClick={(event) => {
                          captureMobileAnchor(event.currentTarget);
                          onToggleTech(item.tech.id);
                        }}
                      >
                        <TechIcon t={item.tech} />
                        <span className="ud-portrait-tech-copy ds-stack-md">
                          <span className="ud-portrait-tech-top ds-row">
                            <span className="ud-portrait-tech-name ds-ellipsis">{item.tech.zh}</span>
                            {item.aboveAge && <span className="ud-portrait-tech-age nw">{AGE_SHORT[item.age] ?? item.age}</span>}
                          </span>
                          {item.shortEffect && <span className="ud-portrait-tech-ef ds-ellipsis ds-muted-xs">{item.shortEffect}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      <div
        className={statusMessage ? 'ud-config-status ds-text2-xs' : 'ud-config-status is-empty ds-text2-xs'}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-t="unit-core-status"
      >
        {statusMessage ?? ''}
      </div>
    </div>
  );
}
