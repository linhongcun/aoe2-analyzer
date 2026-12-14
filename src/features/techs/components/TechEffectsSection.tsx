import type { TechEffectEntry } from '../../../domain/techDetailView';
import { browseAffected, browseGroupCount, effectClause, thumbRingSourceSentence } from '../../../domain/techDetailView';
import { ARMC_CLASS_NOTE } from '../../../domain/affects';
import type { Families } from '../../../domain/family';
import type { Tech, Unit } from '../../../domain/types';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { techEffectText } from '../techEffectText';
import { buildTechEffectHighlights, buildWheelbarrowCarryNote, REDEMPTION_TECH_ID, techZhByEn, THUMB_RING_TECH_ID } from '../logic/techDetailSummary';
import { ThumbRingEffectText } from './ThumbRingEffectText';

export interface TechEffectsSectionProps {
  readonly tech: Tech;
  readonly entries: readonly TechEffectEntry[];
  readonly units: Unit[];
  readonly unitById: Record<number, Unit>;
  readonly fam: Families;
  readonly techs: readonly Tech[];
  readonly allGroupCount: number;
  readonly scopeGroupCount: number | null;
  readonly civZh: string | null;
  readonly hasPartialPreview: boolean;
  readonly hasNotes: boolean;
  readonly onJumpNotes: () => void;
}

function sourceRuleText(clause: string, rofVs: readonly number[] | undefined): string {
  if (!rofVs?.length) return `${clause}。这一范围没有攻击间隔系数。来源字段 s:acc。`;
  return `${clause}。原始系数 ${rofVs.map((value) => `v:${value}`).join('，')}。`;
}

function RuleSummaryText({ text, techId }: { text: string; techId: number }) {
  if (techId === THUMB_RING_TECH_ID) return <ThumbRingEffectText text={text} />;
  return <NumWrappedText text={text} />;
}

export function TechEffectsSection({
  tech,
  entries,
  units,
  unitById,
  fam,
  techs,
  allGroupCount,
  scopeGroupCount,
  civZh,
  hasPartialPreview,
  hasNotes,
  onJumpNotes,
}: TechEffectsSectionProps) {
  const badgeText = entries.length > 0 ? '结构化效果' : hasPartialPreview ? '局部预览' : '文字说明';
  const highlights = buildTechEffectHighlights(tech, entries, allGroupCount, scopeGroupCount, civZh);
  const carryNote = buildWheelbarrowCarryNote(tech.id);

  return (
    <section className="td-section ds-panel" id="tech-research" aria-label="效果与依据">
      <div className="td-section-head">
        <h2 tabIndex={-1}>效果与依据</h2>
        <span className="td-badge" data-t="effect-mode-badge">
          {badgeText}
        </span>
      </div>

      {highlights.length > 0 && (
        <dl className="td-effect-highlights" data-t="effect-highlights">
          {highlights.map((item) => (
            <div className="td-effect-hl-cell" key={item.key} data-hl={item.key}>
              <dt>{item.label}</dt>
              <dd>
                <NumWrappedText text={item.value} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {entries.length > 0 ? (
        <div className="td-rule-list" data-t="effect-rule-list">
          {entries.map((entry) => {
            const clause = effectClause(entry.parts, (text) => techEffectText(tech.id, text));
            const selfOnlyCombo = entry.kind === 'combo' && entry.req.length > 0 && entry.req.every((en) => en === tech.en);
            const isCombo = entry.kind === 'combo' && !selfOnlyCombo;
            const summaryText = isCombo ? `需要${entry.req.map((en) => techZhByEn(techs, en)).join('、')}：${clause}` : clause;
            const view = browseAffected(entry.units, entry.buildings, units, unitById, fam);
            const groupCount = browseGroupCount(view);
            const scopeNames = [...view.groups.map((g) => g.name), ...(view.buildings.length > 0 ? ['建筑'] : [])];

            return (
              <div className="td-rule-item ds-subcard" key={entry.id}>
                <div className="td-rule-main">
                  {isCombo && <span className="td-badge is-warn">需组合</span>}
                  <p className="td-summary" data-t="effect-summary" data-kind={entry.kind} data-rule={entry.id} data-req={entry.req.join('|')}>
                    <RuleSummaryText text={summaryText} techId={tech.id} />
                  </p>
                </div>
                <p className="td-kicker td-rule-scope">
                  <span>{scopeNames.join('、')}</span>
                  <span> · </span>
                  <span className="num nw">{`全目录 ${groupCount} 组`}</span>
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="td-text-only-box ds-subcard" data-t="effect-text-only">
          <p>
            {tech.id === REDEMPTION_TECH_ID
              ? '本项改变招降范围和条件，详见游戏说明。'
              : hasPartialPreview
                ? '以下展示可核对的局部样本，完整说明请查看游戏说明。'
                : '暂未收录结构化作用名单，请查看游戏说明。'}
          </p>
        </div>
      )}

      {carryNote && (
        <p className="td-carry-note ds-subcard" data-t="carry-capacity-note">
          <Icon name="info" />
          <span>
            <NumWrappedText text={carryNote} />
          </span>
        </p>
      )}

      {tech.id === THUMB_RING_TECH_ID && entries.length > 0 && (
        <>
          <p className="td-kicker">每条对应下面各自的名单。</p>
          <details className="td-source" data-t="effect-source">
            <summary>
              <Icon name="chevron-right" />
              <span>原始系数与来源</span>
            </summary>
            <p className="td-kicker">上面每条各有自己的作用范围。倍率只是近似，原始系数不同就不合并。</p>
            <ul>
              {entries.map((entry) => {
                const clause = effectClause(entry.parts, (text) => techEffectText(tech.id, text));
                return (
                  <li data-t="effect-source-rule" data-rule={entry.id} key={entry.id}>
                    <ThumbRingEffectText text={sourceRuleText(clause, entry.rofVs)} />
                  </li>
                );
              })}
            </ul>
            <p className="td-kicker">
              <ThumbRingEffectText text={thumbRingSourceSentence(DATA_SOURCES.patch?.build ?? '待确认')} />
            </p>
          </details>
        </>
      )}

      {tech.id === 574 && (
        <p className="note" data-t="royal-heirs-armc">
          <NumWrappedText text={ARMC_CLASS_NOTE} />
        </p>
      )}

      <div className="td-section-foot">
        <span className="td-kicker">
          <span className="num nw">{`DE ${DATA_SOURCES.patch?.build ?? ''}`}</span>
          {' · '}
          {entries.length > 0 ? <span className="num nw">{`${entries.length} 条效果规则`}</span> : <span>仅文字说明</span>}
        </span>
        {hasNotes && (
          <button type="button" className="td-link-btn" onClick={onJumpNotes}>
            查看游戏说明
          </button>
        )}
      </div>
    </section>
  );
}
