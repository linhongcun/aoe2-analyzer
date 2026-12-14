/** 实时战力画像异常态、不可训练、无文明引导与科技树加载横幅。 */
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
  readonly owner: Unit;
  readonly isSingleCiv: boolean;
  readonly invalidCiv: Civ | null;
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
  owner,
  isSingleCiv,
  invalidCiv,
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
  if (cannotTrain && invalidCiv) {
    const ownerCiv = owner.civs[0];
    const ownerCivZh = (ownerCiv ? civByEn(ownerCiv)?.zh : undefined) ?? '归属文明';
    return (
      <Banner
        key="unit-core-cannot-train"
        tone="warn"
        icon="triangle-alert"
        role="alert"
        title={`${invalidCiv.zh}无法训练${u.zh}，当前显示基础属性。`}
        dataT="unit-core-cannot-train"
        action={
          <div className="ud-banner-actions ds-wrap">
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
              {isSingleCiv ? `切回${ownerCivZh}` : '切换可用文明'}
            </button>
            <button type="button" className="ud-btn" data-t="unit-core-civ-clear" onClick={() => setCiv('')}>
              清除文明
            </button>
          </div>
        }
      >
        {isSingleCiv
          ? '已拦截不可训练文明的加成与跨工具带入，同类参照仍可查看。'
          : `已拦截不可训练文明的加成与跨工具带入；请选择可训练${u.zh}的文明。`}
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
            请先选择可训练{u.zh}的文明（共 <span className="num nw">{owner.civs.length} 个</span>可用文明）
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
        title="科技树加载失败。已保留链接和配置，暂列基础属性。"
        dataT="unit-core-trees-error"
        action={
          <button type="button" className="ud-btn" data-t="unit-core-trees-retry" onClick={retryTrees} disabled={treesPending}>
            {treesPending ? '正在重试…' : '重试'}
          </button>
        }
      >
        目录基础属性仍可正常查看，可点击重试恢复同类雷达与科技配置。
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
        title="正在读取科技树，先显示基础属性。"
        dataT="unit-core-trees-loading"
      >
        待恢复同类雷达参照与已保存配置。
      </Banner>
    );
  }
  return null;
}
