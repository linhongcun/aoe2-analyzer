import type { ReactNode } from 'react';
import type { TechEffectEntry } from '../../../domain/techDetailView';
import { effectClause, thumbRingSourceSentence } from '../../../domain/techDetailView';
import { ARMC_CLASS_NOTE } from '../../../domain/affects';
import type { Families } from '../../../domain/family';
import type { Tech, Unit } from '../../../domain/types';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { techEffectText } from '../techEffectText';
import { buildTechEffectHighlights, buildWheelbarrowCarryNote, describeTechEffectRule, THUMB_RING_TECH_ID } from '../logic/techDetailSummary';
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
  readonly notesContent?: ReactNode;
}

function sourceRuleText(clause: string, rofVs: readonly number[] | undefined): string {
  if (!rofVs?.length) return `${clause}。这一范围没有攻击间隔系数。来源字段 s:acc。`;
  return `${clause}。原始系数 ${rofVs.map((value) => `v:${value}`).join('，')}。`;
}

function RuleSummaryText({ text, techId }: { text: string; techId: number }) {
  if (techId === THUMB_RING_TECH_ID) return <ThumbRingEffectText text={text} />;
  return <NumWrappedText text={text} />;
}

function RuleEffectParts({ techId, parts }: { techId: number; parts: readonly string[] }) {
  return (
    <>
      {parts.map((part, idx) => (
        <span className="td-effect-part" key={idx}>
          <span className="td-effect-phrase">
            <RuleSummaryText text={part} techId={techId} />
          </span>
          {idx < parts.length - 1 ? '、' : null}
        </span>
      ))}
    </>
  );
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
  notesContent,
}: TechEffectsSectionProps) {
  const badgeText = entries.length > 0 ? '结构化效果' : hasPartialPreview ? '局部预览' : '文字说明';
  const highlights = buildTechEffectHighlights(tech, entries, allGroupCount, scopeGroupCount, civZh);
  const carryNote = buildWheelbarrowCarryNote(tech.id);
  const isMulti = entries.length >= 2;
  const ruleItems = entries.map((entry) => ({
    entry,
    rule: describeTechEffectRule({ tech, entry, units, unitById, fam, techs }),
  }));

  const renderRuleContent = ({ entry, rule }: (typeof ruleItems)[number]) => (
    <>
      <div className="td-rule-head">
        <div className="td-rule-obj">
          <span className="sr-only">作用对象：</span>
          <strong className="td-rule-cat">{rule.scopeLabel}</strong>
          {rule.buildingNames.length > 0 && (
            <span className="td-rule-bnames">{` · ${rule.buildingNames.join('、')}`}</span>
          )}
        </div>
        <div className="td-rule-count">
          {isMulti && <span className="sr-only">全目录组数：</span>}
          <span className="num nw">{isMulti ? `${rule.groupCount} 组` : `全目录 ${rule.groupCount} 组`}</span>
        </div>
      </div>
      <div className="td-rule-effect">
        <span className="sr-only">增益：</span>
        <div className="td-summary" data-t="effect-summary" data-kind={entry.kind} data-rule={entry.id} data-req={entry.req.join('|')}>
          <RuleEffectParts techId={tech.id} parts={rule.effectParts} />
        </div>
        {rule.isCombo && (
          <p className="td-rule-req" data-t="effect-req">
            <span className="td-rule-req-lead">
              <span className="td-rule-req-badge">需组合</span>
              <span className="sr-only"> </span>
              {rule.reqNames[0] && (
                <span className="td-rule-req-name">
                  {rule.reqNames[0]}
                  {rule.reqNames.length > 1 ? '、' : ''}
                </span>
              )}
            </span>
            {rule.reqNames.slice(1).map((name, idx) => (
              <span className="td-rule-req-name" key={`${name}-${idx}`}>
                {name}
                {idx < rule.reqNames.length - 2 ? '、' : ''}
              </span>
            ))}
          </p>
        )}
      </div>
    </>
  );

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
        isMulti ? (
          <>
            <p className="td-kicker td-rule-intro" data-t="effect-scope-note">
              全目录按规则计组，同一对象可重复出现。下方名单随文明和筛选变化。
            </p>
            <div className="td-rule-table-wrap">
              <div className="td-rule-col-head" aria-hidden="true">
                <span>作用对象</span>
                <span>全目录组数</span>
                <span>增益</span>
              </div>
              <ol className="td-rule-list is-multi" data-t="effect-rule-list" aria-label="效果规则（全目录）">
                {ruleItems.map((item) => (
                  <li className="td-rule-item" key={item.entry.id}>
                    {renderRuleContent(item)}
                  </li>
                ))}
              </ol>
            </div>
          </>
        ) : (
          <div className="td-rule-list is-single" data-t="effect-rule-list">
            {ruleItems.map((item) => (
              <div className="td-rule-item" key={item.entry.id}>
                {renderRuleContent(item)}
              </div>
            ))}
          </div>
        )
      ) : (
        notesContent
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
        <span className="td-kicker" data-t="effect-coverage-note">
          <span className="num nw">{`DE ${DATA_SOURCES.patch?.build ?? ''}`}</span>
          {' · '}
          {entries.length > 0 ? (
            <span className="num nw">{`${entries.length} 条效果规则`}</span>
          ) : hasPartialPreview ? (
            <span>仅展示部分样本</span>
          ) : (
            <span>暂无结构化作用名单</span>
          )}
        </span>
        {entries.length > 0 && hasNotes && (
          <button type="button" className="td-link-btn" onClick={onJumpNotes}>
            查看游戏说明
          </button>
        )}
      </div>
    </section>
  );
}
