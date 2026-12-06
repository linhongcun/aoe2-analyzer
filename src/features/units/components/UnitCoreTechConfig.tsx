/** 实时战力画像右侧交互配置卡（重置、文明态、时代槽、按建筑分组双列科技按钮与唯一实时播报，issue 1941）。 */
import type { Civ, Unit } from '../../../domain/types';
import type { UnitCoreSelectableGroup } from '../../../domain/unitPortrait';
import { CivIcon, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { UnitCoreAgeSlot } from './UnitCoreAgeSlot';

const AGE_SHORT: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

export interface UnitCoreTechConfigProps {
  readonly u: Unit;
  readonly isSingleCiv: boolean;
  readonly effectiveCiv: Civ | null;
  readonly cannotTrain: boolean;
  readonly treesReady: boolean;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly availableAges: readonly number[];
  readonly activeAge: number;
  readonly selectableGroups: readonly UnitCoreSelectableGroup[];
  readonly selectedCount: number;
  readonly totalSelectable: number;
  readonly canReset: boolean;
  readonly statusMessage: string | null;
  readonly onChangeAge: (age: number) => void;
  readonly onToggleTech: (techId: number) => void;
  readonly onReset: () => void;
  readonly onPickCiv: (trigger: HTMLElement | null) => void;
}

export function UnitCoreTechConfig({
  u,
  isSingleCiv,
  effectiveCiv,
  cannotTrain,
  treesReady,
  treesPending,
  treesError,
  availableAges,
  activeAge,
  selectableGroups,
  selectedCount,
  totalSelectable,
  canReset,
  statusMessage,
  onChangeAge,
  onToggleTech,
  onReset,
  onPickCiv,
}: UnitCoreTechConfigProps) {
  return (
    <div className="ud-core-config" data-t="unit-core-config">
      <div className="ud-config-head">
        <h3 className="ud-config-title">交互配置</h3>
        {effectiveCiv && !cannotTrain && (
          <button
            type="button"
            className="ud-btn ud-config-reset"
            data-t="unit-core-reset"
            disabled={!canReset || !treesReady}
            onClick={onReset}
          >
            <Icon name="rotate-ccw" />
            <span>重置</span>
          </button>
        )}
      </div>

      {cannotTrain ? (
        <p className="ud-config-guide-text" data-t="unit-core-config-blocked">
          当前文明无法训练{u.zh}，实时配置已停用；请通过上方提示切换可用文明。
        </p>
      ) : !effectiveCiv ? (
        <div className="ud-config-guide" data-t="unit-core-config-guide">
          <p className="ud-config-guide-text">
            选定可训练{u.zh}的文明（共 <span className="num nw">{u.civs.length} 个</span>）后，即可在此直接点亮科技并实时更新雷达轮廓与裸 DPS。
          </p>
          <button
            type="button"
            className="ud-btn ud-config-guide-btn"
            data-t="unit-core-config-civ-guide"
            onClick={(event) => onPickCiv(event.currentTarget)}
          >
            <Icon name="arrow-up" />
            <span>在页顶选择文明</span>
          </button>
        </div>
      ) : (
        <>
          <div className="ud-config-civ-row" data-t="unit-core-config-civ">
            <span className="ud-config-civ-who">
              <CivIcon c={effectiveCiv} alt="" />
              <strong>{effectiveCiv.zh}</strong>
            </span>
            {isSingleCiv ? (
              <span className="ud-config-civ-tag">专属文明</span>
            ) : (
              <button
                type="button"
                className="ud-btn ud-config-civ-btn"
                data-t="unit-core-change-civ"
                onClick={(event) => onPickCiv(event.currentTarget)}
              >
                换文明
              </button>
            )}
          </div>

          <UnitCoreAgeSlot ages={availableAges} value={activeAge} disabled={!treesReady} onChange={onChangeAge} />

          <div className="ud-config-techs" data-t="unit-core-tech-list">
            <div className="ud-config-techs-head">
              <span className="ud-config-label">
                点亮数值科技（<span className="num nw">{selectedCount} / {totalSelectable}</span>）
              </span>
            </div>

            {!treesReady ? (
              <p className="ud-config-empty">
                {treesError ? '科技树加载失败，请点击上方重试后勾选科技。' : treesPending ? '正在加载文明科技树…' : '等待科技树就绪…'}
              </p>
            ) : totalSelectable === 0 ? (
              <p className="ud-config-empty" data-t="unit-core-no-techs">
                该文明暂无影响本单位的已建模数值或造价科技；仅文本机制与完整对照见下方模拟器。
              </p>
            ) : (
              selectableGroups.map((group) => (
                <div className="ud-portrait-tech-group" key={group.building}>
                  <h4 className="ud-portrait-group-title">{group.building}</h4>
                  <div className="ud-portrait-tech-grid">
                    {group.items.map((item) => (
                      <button
                        type="button"
                        key={item.tech.id}
                        className={`ud-portrait-tech-btn${item.selected ? ' is-on' : ''}${item.aboveAge ? ' is-above-age' : ''}`}
                        aria-pressed={item.selected}
                        title={`${item.tech.zh}${item.shortEffect ? `（${item.shortEffect}）` : ''}`}
                        data-core-tech={item.tech.id}
                        data-tech-age={item.age}
                        onClick={() => onToggleTech(item.tech.id)}
                      >
                        <TechIcon t={item.tech} />
                        <span className="ud-portrait-tech-copy">
                          <span className="ud-portrait-tech-top">
                            <span className="ud-portrait-tech-name">{item.tech.zh}</span>
                            {item.aboveAge && <span className="ud-portrait-tech-age nw">{AGE_SHORT[item.age] ?? item.age}</span>}
                          </span>
                          {item.shortEffect && <span className="ud-portrait-tech-ef">{item.shortEffect}</span>}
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
        className={statusMessage ? 'ud-config-status' : 'ud-config-status is-empty'}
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
