/** 实时战力画像异常态、不可训练、无文明引导与科技树加载横幅（issue 1941）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { Civ, Unit } from '../../../domain/types';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { openUnitCivFrom } from '../unitCivGuide';

function Banner({
  tone,
  icon,
  role,
  title,
  children,
  action,
  dataT,
}: {
  tone: 'info' | 'warn' | 'bad';
  icon: IconName;
  role: 'status' | 'alert';
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  dataT: string;
}) {
  return (
    <div className={`ds-wrap ud-core-banner is-${tone}`} role={role} data-t={dataT}>
      <Icon name={icon} />
      <div>
        <strong>{title}</strong>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

export interface UnitCoreBannerProps {
  readonly u: Unit;
  readonly isSingleCiv: boolean;
  readonly context?: Civ;
  readonly cannotTrain: boolean;
  readonly invalidCombatProjection: boolean;
  readonly guided: boolean;
  readonly needTrees: boolean;
  readonly treesReady: boolean;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly retryTrees: () => void;
  readonly setCiv: (en: string) => void;
}

export function UnitCoreBanner({
  u,
  isSingleCiv,
  context,
  cannotTrain,
  invalidCombatProjection,
  guided,
  needTrees,
  treesReady,
  treesPending,
  treesError,
  retryTrees,
  setCiv,
}: UnitCoreBannerProps) {
  if (invalidCombatProjection) {
    return (
      <Banner
        key="unit-core-invalid"
        tone="bad"
        icon="triangle-alert"
        role="alert"
        title="本单位攻击或护甲类别资料异常，已停用实时画像与科技计算，仅展示目录基础属性。"
        dataT="unit-core-invalid"
      />
    );
  }
  if (cannotTrain && context) {
    const ownerCiv = u.civs[0];
    return (
      <Banner
        key="unit-core-cannot-train"
        tone="warn"
        icon="triangle-alert"
        role="alert"
        title={`${context.zh}无法训练${u.zh}，当前维持目录基础属性`}
        dataT="unit-core-cannot-train"
        action={
          <button
            type="button"
            className="ud-btn"
            data-t="unit-core-civ-fix"
            onClick={(event) => {
              if (isSingleCiv) {
                if (ownerCiv) setCiv(ownerCiv);
              } else {
                openUnitCivFrom('unit-core-title', event.currentTarget);
              }
            }}
          >
            {isSingleCiv ? `切回${(ownerCiv ? civByEn(ownerCiv)?.zh : undefined) ?? '归属文明'}` : '切换可用文明'}
          </button>
        }
      >
        {isSingleCiv
          ? '已拦截不可训练文明的加成与满科技计算；可一键切回归属文明查看加成与满科技。'
          : `已拦截不可训练文明的加成与满科技计算；请选择可训练${u.zh}的文明以查看实算结果。`}
      </Banner>
    );
  }
  if (guided) {
    return (
      <Banner
        key="unit-core-guide"
        tone="info"
        icon="info"
        role="status"
        title={
          <>
            请先选择可训练{u.zh}的文明（共 <span className="num nw">{u.civs.length} 个</span>可用文明）
          </>
        }
        dataT="unit-core-guide"
        action={
          <button
            type="button"
            className="ud-btn ud-civ-guide-btn"
            data-t="unit-core-civ-guide"
            onClick={(event) => openUnitCivFrom('unit-core-title', event.currentTarget)}
          >
            <Icon name="arrow-up" />
            选择文明
          </button>
        }
      >
        不同文明的科技树与被动加成各异，本站不构造无归属文明的通用满科技；下方暂保留目录基础属性。
      </Banner>
    );
  }
  if (needTrees && treesError) {
    return (
      <Banner
        key="unit-core-trees-error"
        tone="bad"
        icon="circle-alert"
        role="alert"
        title="科技树资料加载失败，暂无法计算加成与满科技"
        dataT="unit-core-trees-error"
        action={
          <button type="button" className="ud-btn" onClick={retryTrees} disabled={treesPending}>
            {treesPending ? '正在重试…' : '重试科技树'}
          </button>
        }
      >
        目录基础属性仍可正常查看，可点击重试恢复。
      </Banner>
    );
  }
  if (needTrees && (treesPending || !treesReady)) {
    return (
      <Banner
        key="unit-core-trees-loading"
        tone="info"
        icon="refresh-cw"
        role="status"
        title="正在加载文明科技树，稍后自动显示计算结果"
        dataT="unit-core-trees-loading"
      >
        加载完成前，下方暂保留目录基础属性。
      </Banner>
    );
  }
  return null;
}
