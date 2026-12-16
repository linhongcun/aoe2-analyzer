/** 单位画像内的武器与对比类型切换控件、独立普通/精锐档位切换及单类型静态参照条。 */
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Unit, UnitForm } from '../../../domain/types';
import type { PeerRadarReferenceModel } from '../../../domain/unitPeerRadar';
import type { PeerComparisonResult } from '../../../domain/unitPeers';
import { Icon } from '../../../shared/ui/Icon';
import { UNIT_FORM_FOCUS_SELECTORS, type UnitFormAnchorRequest } from '../unitFormAnchor';

export interface TargetLinkSpec {
  readonly to: string;
  readonly state?: unknown;
  readonly notice: string | null;
}

export interface UnitFormArchetypeSwitchProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly base: Unit;
  readonly elite: Unit | undefined;
  readonly alternate: UnitForm | null;
  readonly isE: boolean;
  readonly peerComparison: PeerComparisonResult | null;
  readonly peerReference: PeerRadarReferenceModel | null;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  readonly targetLinkFor: (targetId: number) => TargetLinkSpec;
  readonly onTransitionNotice?: (targetId: number, notice: string | null) => void;
  readonly captureFormSwitch?: (request: UnitFormAnchorRequest) => void;
}

function plainLinkClick(event: ReactMouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey;
}

function DenominatorCopy({
  peerReference,
  referenceState,
  includeOtherFormNote = false,
}: {
  peerReference: PeerRadarReferenceModel | null;
  referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  includeOtherFormNote?: boolean;
}) {
  if (referenceState === 'loading') {
    return <span className="ud-arch-meta">参照待恢复</span>;
  }
  if (referenceState === 'error') {
    return <span className="ud-arch-meta">科技树未就绪，暂未统计同类样本</span>;
  }
  if (!peerReference || peerReference.archetype === null) return null;
  const uni = peerReference.uniformDenominator;
  return (
    <span className="ud-arch-meta">
      {includeOtherFormNote ? '换武器会同时更换对比类型。' : null}
      本表同类 · 含自身 ·{' '}
      {uni ? (
        <>
          各项 <span className="num nw">{uni.subjects} 个单位</span> / <span className="num nw">{uni.combos} 组</span>
        </>
      ) : (
        '分项核样本'
      )}
      {includeOtherFormNote ? '。另一形态只列入基础表。' : ''}
    </span>
  );
}

function TierRadiogroup({
  isE,
  baseLink,
  eliteLink,
  baseTierId,
  eliteTierId,
  onSelect,
  captureFormSwitch,
}: {
  isE: boolean;
  baseLink: TargetLinkSpec;
  eliteLink: TargetLinkSpec;
  baseTierId: number;
  eliteTierId: number;
  onSelect?: (targetId: number, notice: string | null) => void;
  captureFormSwitch?: (request: UnitFormAnchorRequest) => void;
}) {
  const clickTier = (event: ReactMouseEvent<HTMLAnchorElement>, checked: boolean, targetId: number, link: TargetLinkSpec) => {
    if (checked) {
      if (plainLinkClick(event)) event.preventDefault();
      return;
    }
    if (plainLinkClick(event)) {
      captureFormSwitch?.({ targetUnitId: targetId, focusSelector: UNIT_FORM_FOCUS_SELECTORS.tier, anchorEl: event.currentTarget });
    }
    onSelect?.(targetId, link.notice);
  };
  const keyDownTier = (event: ReactKeyboardEvent<HTMLAnchorElement>, checked: boolean) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    if (!checked) event.currentTarget.click();
  };

  return (
    <div className="eseg ud-tier-eseg" role="radiogroup" aria-label="普通或精锐">
      <Link
        role="radio"
        aria-checked={!isE}
        className={isE ? undefined : 'on'}
        to={baseLink.to}
        state={baseLink.state}
        onClick={(event) => clickTier(event, !isE, baseTierId, baseLink)}
        onKeyDown={(event) => keyDownTier(event, !isE)}
      >
        普通
      </Link>
      <Link
        role="radio"
        aria-checked={isE}
        className={isE ? 'on' : undefined}
        to={eliteLink.to}
        state={eliteLink.state}
        onClick={(event) => clickTier(event, isE, eliteTierId, eliteLink)}
        onKeyDown={(event) => keyDownTier(event, isE)}
      >
        精锐
      </Link>
    </div>
  );
}

export function UnitFormArchetypeSwitch({
  u,
  owner,
  base,
  elite,
  alternate,
  isE,
  peerComparison,
  peerReference,
  referenceState,
  targetLinkFor,
  onTransitionNotice,
  captureFormSwitch,
}: UnitFormArchetypeSwitchProps) {
  const form = owner.form;
  const showTier = Boolean(elite && (!alternate || alternate.kind === 'weapon'));
  const baseTierId = alternate && base.form ? base.form.id : base.id;
  const eliteTierId = alternate && elite?.form ? elite.form.id : (elite?.id ?? base.id);
  const baseLink = showTier ? targetLinkFor(baseTierId) : null;
  const eliteLink = showTier ? targetLinkFor(eliteTierId) : null;

  const notify = (targetId: number, notice: string | null) => {
    onTransitionNotice?.(targetId, notice);
  };
  const clickFormLink = (event: ReactMouseEvent<HTMLAnchorElement>, active: boolean, targetId: number, notice: string | null, focusSelector: string) => {
    if (active) {
      if (plainLinkClick(event)) event.preventDefault();
      return;
    }
    if (plainLinkClick(event)) captureFormSwitch?.({ targetUnitId: targetId, focusSelector, anchorEl: event.currentTarget });
    onTransitionNotice?.(targetId, notice);
  };
  const tierGroup =
    showTier && baseLink && eliteLink ? (
      <TierRadiogroup
        isE={isE}
        baseLink={baseLink}
        eliteLink={eliteLink}
        baseTierId={baseTierId}
        eliteTierId={eliteTierId}
        onSelect={notify}
        captureFormSwitch={captureFormSwitch}
      />
    ) : null;

  // 1. 孟加拉战车：武器与对比类型合并切换 + 独立普通/精锐档位
  if (form?.kind === 'weapon') {
    const rangedLink = targetLinkFor(owner.id);
    const meleeLink = targetLinkFor(form.id);
    const isMelee = Boolean(alternate);
    return (
      <div className="ud-arch-switch is-weapon" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">武器与对比类型</span>
            <DenominatorCopy peerReference={peerReference} referenceState={referenceState} includeOtherFormNote />
          </div>
          {tierGroup}
        </div>
        <div className="ud-weapon-cards" role="group" aria-label="武器与对比类型">
          <Link
            to={rangedLink.to}
            state={rangedLink.state}
            aria-current={!isMelee ? 'page' : undefined}
            className={`ud-weapon-card${!isMelee ? ' is-active' : ''}`}
            data-weapon="ranged"
            onClick={(event) => clickFormLink(event, !isMelee, owner.id, rangedLink.notice, UNIT_FORM_FOCUS_SELECTORS.weapon)}
          >
            <span className="ud-weapon-head">
              <Icon name="bow-arrow" />
              <strong>远程</strong>
              {!isMelee && <Icon name="check" className="ic ud-weapon-check" />}
            </span>
            <span className="ud-weapon-arch">重甲远程骑乘与战车</span>
            <span className="ud-weapon-sub">
              <span className="num nw">3 个单位</span>
            </span>
          </Link>
          <Link
            to={meleeLink.to}
            state={meleeLink.state}
            aria-current={isMelee ? 'page' : undefined}
            className={`ud-weapon-card${isMelee ? ' is-active' : ''}`}
            data-weapon="melee"
            onClick={(event) => clickFormLink(event, isMelee, form.id, meleeLink.notice, UNIT_FORM_FOCUS_SELECTORS.weapon)}
          >
            <span className="ud-weapon-head">
              <Icon name="sword" />
              <strong>近战</strong>
              {isMelee && <Icon name="check" className="ic ud-weapon-check" />}
            </span>
            <span className="ud-weapon-arch">主力重骑兵</span>
            <span className="ud-weapon-sub">
              <span className="num nw">3 个单位</span>
            </span>
          </Link>
        </div>
      </div>
    );
  }

  // 2. 蜀国战车：集中射击 / 掩护，沿用同一同类表，无精锐档
  if (form?.kind === 'barrage') {
    const focusLink = targetLinkFor(owner.id);
    const barrageLink = targetLinkFor(form.id);
    const isBarrage = Boolean(alternate);
    return (
      <div className="ud-arch-switch is-barrage" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">实际形态 · {peerComparison?.archetypeZh ?? ''}</span>
            <span className="ud-arch-meta">切换射击方式，沿用同类表。</span>
          </div>
          <div className="ud-form-pills" role="group" aria-label="射击方式">
            <Link
              to={focusLink.to}
              state={focusLink.state}
              aria-current={!isBarrage ? 'page' : undefined}
              className={`ud-form-pill${!isBarrage ? ' is-active' : ''}`}
              onClick={(event) => clickFormLink(event, !isBarrage, owner.id, focusLink.notice, UNIT_FORM_FOCUS_SELECTORS.barrage)}
            >
              集中射击
            </Link>
            <Link
              to={barrageLink.to}
              state={barrageLink.state}
              aria-current={isBarrage ? 'page' : undefined}
              className={`ud-form-pill${isBarrage ? ' is-active' : ''}`}
              onClick={(event) => clickFormLink(event, isBarrage, form.id, barrageLink.notice, UNIT_FORM_FOCUS_SELECTORS.barrage)}
            >
              掩护
            </Link>
          </div>
        </div>
        <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
      </div>
    );
  }

  // 3. 保加利亚骑兵：骑乘阵亡单向下马，不提供再次上马切换
  if (form?.kind === 'dismount') {
    const isDismount = Boolean(alternate);
    const otherId = isDismount ? owner.id : form.id;
    const otherLink = targetLinkFor(otherId);
    return (
      <div className="ud-arch-switch is-dismount" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">
              实际形态 · {isDismount ? '下马资料' : '骑乘资料'}
              {peerComparison ? ` · ${peerComparison.archetypeZh}` : ''}
            </span>
            <span className="ud-arch-meta">骑乘阵亡后单向下马，不能重新上马。</span>
          </div>
          <div className="ud-arch-actions">
            {tierGroup}
            <Link
              className="ud-btn ud-dismount-link"
              to={otherLink.to}
              state={otherLink.state}
              onClick={(event) => clickFormLink(event, false, otherId, otherLink.notice, UNIT_FORM_FOCUS_SELECTORS.dismount)}
            >
              <Icon name={isDismount ? 'arrow-left' : 'arrow-right'} />
              {isDismount ? '查看骑乘资料' : '查看下马资料'}
            </Link>
          </div>
        </div>
        <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
      </div>
    );
  }

  // 4. 单类型常规单位：有同类表显示静态对比类型条；有精锐档显示普通/精锐切换
  if (!peerComparison && !showTier) return null;

  return (
    <div className="ud-arch-switch is-single" data-t="unit-form-archetype-switch" data-unit-id={u.id}>
      <div className="ud-arch-top ds-row-wrap-between">
        <div className="ud-arch-head-copy">
          {peerComparison && (
            <>
              <span className="ud-arch-kicker">
                对比类型 · <strong>{peerComparison.archetypeZh}</strong>
              </span>
              <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
            </>
          )}
        </div>
        {tierGroup}
      </div>
    </div>
  );
}
