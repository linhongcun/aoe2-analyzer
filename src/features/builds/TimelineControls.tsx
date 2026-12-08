import type { ReactNode, RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { BuildOrder } from '../../domain/buildOrder';
import type { MissingCoreUnit } from '../../domain/buildFeasibility';
import type { ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { buildsPath } from '../../domain/buildRoute';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { simSupport, simSupportNote, simSupportTitle } from '../../domain/simSupport';
import { Settings2 } from 'lucide-react';
import { Icon } from '../../shared/ui/Icon';
import { CivPicker } from '../../shared/ui/CivPicker';
import { settingsChangedCount, TimelineMapControls } from './TimelineSettings';
import type { TimelineQuery } from './useTimelineSettings';

const missingSuffix = (missing: readonly MissingCoreUnit[]) =>
  missing.length ? `（不适用：缺${missing.map((u) => u.zh).join('、')}）` : '';

/** 时间线控制区：文明 → 开局 → 地图 → 桌面/手机设置折叠入口与收起态骚扰提醒胶囊（issue 2004）。 */
export function TimelineControls({
  orders,
  bo,
  q,
  set,
  setBtn,
  openSettings,
  deskSettingsOpen,
  onToggleDeskSettings,
  deskSettingsCard,
  harassActiveChip,
  harassmentCount = 0,
  noHouses = false,
  unsupported,
  missingById,
  currentMissing,
  civZh,
  noKnights,
  branchPath,
  mapEnv,
  onSelectMap,
  onSelectTier,
}: {
  orders: readonly BuildOrder[];
  bo: BuildOrder;
  q: TimelineQuery;
  set: (key: string, value: string | null) => void;
  setBtn: RefObject<HTMLButtonElement>;
  openSettings: () => void;
  deskSettingsOpen: boolean;
  onToggleDeskSettings: () => void;
  deskSettingsCard: ReactNode;
  harassActiveChip?: ReactNode;
  harassmentCount?: number;
  noHouses?: boolean;
  unsupported: boolean;
  missingById: Readonly<Record<string, readonly MissingCoreUnit[]>>;
  currentMissing: readonly MissingCoreUnit[];
  civZh: string;
  noKnights: boolean;
  branchPath: (id: string) => string;
  mapEnv?: ResolvedBuildMapEnv;
  onSelectMap?: (mapId: string | null) => void;
  onSelectTier?: (tier: DistanceTier) => void;
}) {
  const mobileChanged = settingsChangedCount(q, mapEnv, harassmentCount, noHouses);
  const deskChanged = settingsChangedCount(q, null, harassmentCount, noHouses);
  const isBranch = bo.id === 'fast-castle-boom' || bo.id === 'fast-castle-knights';
  const hasBranches = isBranch && orders.some((o) => o.id === 'fast-castle-boom') && orders.some((o) => o.id === 'fast-castle-knights');
  const branchLink = (id: string, label: string) => (bo.id === id ? <b>{label}</b> : <Link className="ulink" to={branchPath(id)}>{label}</Link>);

  return (
    <>
      {hasBranches && (
        <div className="tl-branch ds-row-wrap ds-muted-sm">
          <span>城堡后分支：</span>
          {branchLink('fast-castle-boom', '暴经济')}
          <span aria-hidden="true"> · </span>
          {branchLink('fast-castle-knights', '转骑士')}
          {noKnights && <span className="tl-branch-warn nw">{civZh}无骑士</span>}
          <span className="tl-branch-note">（沿用相同前半段）</span>
        </div>
      )}

      <div className="tl-params" data-t="tl-params">
        <div className="tl-ctl-civ ds-surface ds-row">
          <span className="tl-ctl-label ds-muted-xs">文明</span>
          <CivPicker
            id="tlciv" label="文明" none="通用" emptyText="搜索文明"
            disabledGroup="暂不支持 · 文明加成尚未计入" disabledNote="文明加成尚未计入"
            disabledNoteFor={(en) => simSupportNote(en)} disabledTitleFor={(en) => simSupportTitle(en)}
            value={unsupported ? '' : q.civ} isEnabled={simSupport} onChange={(en) => set('civ', en || null)}
          />
        </div>
        <button
          ref={setBtn} type="button" className="tl-setbtn tl-mob-only" onClick={openSettings}
          aria-haspopup="dialog" aria-label={`设置${mobileChanged ? `（${mobileChanged} 项已改）` : ''}`}
        >
          <Settings2 size={16} aria-hidden />
          设置
          {mobileChanged > 0 && <span className="tl-badge" data-t="settings-badge">{mobileChanged}</span>}
        </button>
        <label className="tl-ctl tl-ctl-bo tl-desk-only">
          <span className="tl-ctl-label ds-muted-xs">开局</span>
          <select value={bo.id} onChange={(e) => set('bo', e.target.value)}>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.name.zh}{missingSuffix(missingById[o.id] ?? [])}</option>)}
          </select>
        </label>
        {mapEnv && onSelectMap && onSelectTier && (
          <TimelineMapControls className="tl-map-ctl tl-desk-only ds-row-wrap" mapEnv={mapEnv} showTier={Boolean(mapEnv.mapId)} onSelectMap={onSelectMap} onSelectTier={onSelectTier} />
        )}
        <button
          type="button"
          className="tl-desk-settings-btn tl-desk-only"
          data-testid="tl-desk-settings-btn"
          aria-expanded={deskSettingsOpen}
          aria-controls="tl-desk-settings-card"
          onClick={onToggleDeskSettings}
        >
          <Settings2 size={16} aria-hidden />
          <span>设置</span>
          {deskChanged > 0 && <span className="tl-badge" data-t="desk-settings-badge">{deskChanged}</span>}
          <Icon name="chevron-down" className="ic sbx-fold-chevron" />
        </button>
        <div className="tl-chips tl-mob-only" role="radiogroup" aria-label="开局">
          {orders.map((order) => {
            const missing = missingById[order.id] ?? [];
            return (
              <button
                key={order.id} type="button" role="radio" aria-checked={order.id === bo.id}
                className={`tl-chip${order.id === bo.id ? ' act' : ''}${missing.length ? ' is-infeasible' : ''}`}
                onClick={() => set('bo', order.id)}
              >
                {order.name.zh}
                {missing.length > 0 && <span className="tl-missing-inline ds-tone-bad">(缺{missing[0]!.zh})</span>}
              </button>
            );
          })}
        </div>
      </div>

      {deskSettingsOpen && deskSettingsCard}
      {harassActiveChip}

      {q.civ && currentMissing.length > 0 && (
        <div className="tl-infeasible-warning ds-row" role="status" data-t="infeasible-warn">
          <Icon name="triangle-alert" />
          <div>
            <b>
              {civZh}无法执行此开局：缺少核心兵种
              {currentMissing.map((unit, i) => (
                <span className="nw" key={unit.id}>{i === 0 ? '「' : ''}{unit.zh}{i < currentMissing.length - 1 ? '、' : '」'}</span>
              ))}
            </b>
            <p className="note">下方时间线仅作经济流程参考，建议返回挑选{civZh}可用开局。</p>
            <Link className="tl-infeasible-link" to={buildsPath(q.civ, mapEnv?.mapId ? { mapId: mapEnv.mapId, tier: mapEnv.tier } : null)}>
              查看{civZh}可用开局<Icon name="arrow-right" />
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
