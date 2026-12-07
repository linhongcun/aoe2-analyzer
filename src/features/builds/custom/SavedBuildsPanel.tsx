/** 本地多方案收藏列表与三类容错提示（issue 1846）。 */
import { useState } from 'react';
import { civByEn } from '../../../data';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { formatMapEnvLabel } from '../../../domain/buildMapEnv';
import { hasMapHerdChoice, isMapHerdPresetId, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { SAVED_BUILD_NAME_MAX, SAVED_BUILDS_MAX, type RecalcNoticeMeta, type SavedCustomBuild } from './savedBuildsStore';

function buildQuickSummary(item: SavedCustomBuild): string {
  const civZh = item.goal.civ === 'Generic' ? '通用' : (civByEn(item.goal.civ)?.zh ?? item.goal.civ);
  const ageZh = (AGE_SHORT_ZH as Record<number, string>)[item.goal.targetAge] ?? '城堡';
  const tags: string[] = [`${civZh} · ${ageZh}`];
  if (!item.mapEnv) {
    tags.push('通用标准陆图（旧收藏默认）');
  } else {
    const model = getMapPhysicalModel(item.mapEnv.mapId);
    if (model && hasMapHerdChoice(model)) {
      const rawHerd = item.mapEnv.herd ?? item.goal.mapContext?.herd ?? item.goal.mapFood?.herd;
      const preset = resolveMapHerdPreset(model, isMapHerdPresetId(rawHerd) ? rawHerd : undefined);
      if (preset) tags.push(preset.shortLabelZh);
    }
  }
  if (item.goal.feudalTransition) tags.push(`封建过渡 ×${item.goal.feudalTransition.count}`);
  if (item.goal.market && item.goal.market.strategy !== 'none') tags.push('含市场交易');
  return tags.join(' · ');
}

export function SavedBuildsPanel({
  items,
  corruptedCount,
  memoryFallback,
  recalcNotice,
  selectedAId,
  selectedBId,
  onLoad,
  onSetSlot,
  onDuplicate,
  onRename,
  onDelete,
}: {
  items: readonly SavedCustomBuild[];
  corruptedCount: number;
  memoryFallback: boolean;
  recalcNotice: RecalcNoticeMeta | null;
  selectedAId: string | null;
  selectedBId: string | null;
  onLoad: (item: SavedCustomBuild) => void;
  onSetSlot: (slot: 'A' | 'B', id: string) => void;
  onDuplicate: (id: string) => void;
  onRename: (id: string, nextName: string) => { ok: boolean; messageZh?: string };
  onDelete: (id: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const startEdit = (item: SavedCustomBuild) => {
    setEditingId(item.id);
    setEditValue(item.name);
    setEditError(null);
  };

  const commitEdit = (id: string) => {
    const res = onRename(id, editValue);
    if (res.ok) {
      setEditingId(null);
      setEditError(null);
    } else {
      setEditError(res.messageZh ?? '改名失败');
    }
  };

  const handleDelete = (id: string, index: number) => {
    const nextFocusId = items[index + 1]?.id ?? items[index - 1]?.id ?? null;
    onDelete(id);
    requestAnimationFrame(() => {
      if (nextFocusId) {
        document.querySelector<HTMLElement>(`[data-saved-load="${nextFocusId}"]`)?.focus();
      } else {
        document.getElementById('cbo-saved-heading')?.focus();
      }
    });
  };

  return (
    <section className="cbo-saved-panel ds-card ds-grid" aria-labelledby="cbo-saved-heading">
      <div className="cbo-section-head ds-row-wrap">
        <Icon name="scroll" />
        <h3 id="cbo-saved-heading" tabIndex={-1}>
          本地方案收藏
        </h3>
        <span className="cbo-pill num nw">
          {items.length}/{SAVED_BUILDS_MAX} 套
        </span>
      </div>

      {corruptedCount > 0 && (
        <div className="cbo-banner is-warn ds-row" role="status">
          <Icon name="triangle-alert" />
          <span>
            <strong>
              已跳过 <span className="num nw">{corruptedCount} 条</span>损坏的本地收藏
            </strong>{' '}
            — 其余 <span className="num nw">{items.length} 套</span>完好方案已保留并正常载入；如浏览器禁用存储或达到配额上限，将自动回退当前会话内存态。
          </span>
        </div>
      )}

      {memoryFallback && (
        <div className="cbo-banner is-warn ds-row" role="status">
          <Icon name="triangle-alert" />
          <span>
            <strong>本地存储受限，已回退内存模式</strong> — 本次未持久化保存，刷新后将丢失；当页演算与双方案对照仍正常可用。
          </span>
        </div>
      )}

      {recalcNotice && (
        <div className="cbo-banner is-link ds-row" role="status">
          <Icon name="info" />
          <span>
            <strong>已按当前版本重新计算较早收藏</strong> — 「{recalcNotice.name}」保存于较早版本，已按当前数据（
            <span className="num nw">{recalcNotice.patch}</span>）与模拟模型（
            <span className="num nw">{recalcNotice.modelVersion}</span>）实时重算。
          </span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="cbo-saved-empty ds-inset ds-row ds-muted-sm">
          <Icon name="inbox" />
          <p>暂无本地收藏方案。请在「自定义规划」生成满意方案后点击「保存方案」，也可在下方直接用当前编辑方案与社区经典模板对照。</p>
        </div>
      ) : (
        <ul className="cbo-saved-grid ds-grid-2 ds-list-reset">
          {items.map((item, idx) => {
            const civ = civByEn(item.goal.civ);
            const isA = selectedAId === item.id;
            const isB = selectedBId === item.id;
            const isEditing = editingId === item.id;
            const errId = `cbo-rename-err-${item.id}`;
            return (
              <li className="cbo-saved-card ds-subcard ds-grid-sm" key={item.id}>
                <div className="cbo-saved-head ds-row-between">
                  <div className="cbo-saved-title-row ds-row">
                    {civ && <CivIcon c={civ} />}
                    <strong>{item.name}</strong>
                    {item.mapEnv && (
                      <span className="cbo-pill is-link nw">{formatMapEnvLabel(item.mapEnv.mapId, item.mapEnv.tier)}</span>
                    )}
                  </div>
                  <div className="cbo-saved-tags ds-wrap">
                    {isA && <span className="cbo-pill is-good">基准 A</span>}
                    {isB && <span className="cbo-pill is-link">对照 B</span>}
                  </div>
                </div>
                <p className="note num">{buildQuickSummary(item)}</p>
                {isEditing ? (
                  <div className="cbo-rename-box">
                    <label htmlFor={`cbo-rename-${item.id}`} className="cbo-sr-only">
                      修改方案名称
                    </label>
                    <input
                      id={`cbo-rename-${item.id}`}
                      type="text"
                      maxLength={SAVED_BUILD_NAME_MAX}
                      value={editValue}
                      aria-invalid={editError ? true : undefined}
                      aria-describedby={editError ? errId : undefined}
                      onChange={(e) => {
                        setEditValue(e.target.value);
                        if (editError) setEditError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitEdit(item.id);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                          setEditError(null);
                        }
                      }}
                    />
                    {editError && (
                      <p id={errId} className="cbo-inline-error">
                        {editError}
                      </p>
                    )}
                    <div className="cbo-saved-actions ds-wrap">
                      <button type="button" className="cbo-primary-sm" onClick={() => commitEdit(item.id)}>
                        保存名称
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditError(null);
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="cbo-saved-actions ds-wrap">
                    <button type="button" data-saved-load={item.id} className="cbo-primary-sm" onClick={() => onLoad(item)}>
                      载入
                    </button>
                    <button type="button" onClick={() => onSetSlot('A', item.id)}>
                      设为 A
                    </button>
                    <button type="button" onClick={() => onSetSlot('B', item.id)}>
                      设为 B
                    </button>
                    <button type="button" disabled={items.length >= SAVED_BUILDS_MAX} onClick={() => onDuplicate(item.id)}>
                      复制
                    </button>
                    <button type="button" onClick={() => startEdit(item)}>
                      改名
                    </button>
                    <button type="button" className="is-danger" onClick={() => handleDelete(item.id, idx)}>
                      删除
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
