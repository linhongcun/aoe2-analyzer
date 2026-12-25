/** 混编 200 人口双侧稳态来源横幅（自 MixedDuelInteraction 拆出以保持合并后文件行数 <= 600）。 */
import type { RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { MixedSteadyOriginSession } from '../logic/mixedQuickLoadBridge';

export interface MixedSteadyOriginBannerProps {
  readonly bannerRef: RefObject<HTMLElement>;
  readonly origin: MixedSteadyOriginSession;
  readonly onToggleScale: () => void;
}

export function MixedSteadyOriginBanner({ bannerRef, origin, onToggleScale }: MixedSteadyOriginBannerProps) {
  return (
    <section
      ref={bannerRef}
      className="mix-steady-origin-banner"
      tabIndex={-1}
      role="region"
      aria-label="200 人口稳态对决来源"
      data-testid="mix-steady-origin-banner"
    >
      <div className="mix-steady-origin-copy">
        <p className="mix-steady-origin-title">
          <strong>
            {origin.mode === 'unscaled-analytic'
              ? '已切至原规模快速解析'
              : origin.scaled
                ? '等比共缩编 · 2D 逐单位仿真'
                : '原规模 2D · 未缩编'}
          </strong>
          <span className="num nw"> · {origin.paceMinutes === 4.5 ? '稳健 4.5 分' : origin.paceMinutes === 2 ? '激战 2.0 分' : '常规 3.0 分'}</span>
          {origin.closeFarmReseed && <span> · 已计入补种闭环</span>}
        </p>
        <p className="mix-steady-origin-detail">
          <span>{origin.aCivZh}「{origin.aTitle}」</span>
          <span aria-hidden="true"> vs </span>
          <span>{origin.bCivZh}「{origin.bTitle}」</span>
        </p>
        <p className="mix-steady-origin-metrics">
          {origin.mode === 'unscaled-analytic' ? (
            <span className="num nw">{origin.aOrigTotal} 对 {origin.bOrigTotal}</span>
          ) : origin.scaled ? (
            <>
              <span className="num nw">{origin.aOrigTotal}<Icon name="arrow-right" className="ic mix-steady-arrow" />{origin.aScaledTotal} 对 {origin.bOrigTotal}<Icon name="arrow-right" className="ic mix-steady-arrow" />{origin.bScaledTotal}</span>
              <span className="num nw">统一缩放 ×{origin.scaleFactor.toFixed(4).replace(/\.?0+$/, '')}</span>
              <span className="num nw">原兵力比 {origin.origRatio}∶1</span>
              <span className="num nw">取整后 {origin.scaledRatio}∶1</span>
            </>
          ) : (
            <span className="num nw">{origin.aOrigTotal} 对 {origin.bOrigTotal}（未缩编）</span>
          )}
        </p>
        <p className="mix-steady-origin-meta">
          帝王满战斗科技（A 方 <span className="num nw">{origin.aTechCount} 项</span>、B 方 <span className="num nw">{origin.bTechCount} 项</span>）
          {origin.aTrebExcluded && ' · A 方已忽略巨型投石机'}
          {origin.bTrebExcluded && ' · B 方已忽略巨型投石机'}
        </p>
      </div>
      {origin.scaled && (
        <button
          type="button"
          className="mix-steady-toggle-btn"
          data-testid="mix-steady-toggle-scale"
          onClick={onToggleScale}
        >
          {origin.mode === 'co-scaled-2d' ? '改用原规模快速解析（不缩编）' : '切回等比缩编 2D'}
        </button>
      )}
    </section>
  );
}
