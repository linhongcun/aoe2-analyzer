/**
 * 导出预览抽屉底部：有损省略明细卡与常驻边界说明条（issue 1959）。
 */
import type { SandboxDuelExportResult, SandboxDuelSidePlan } from '../../../domain/sandboxDuelTypes';
import { Icon } from '../../../shared/ui/Icon';

interface OmissionEntry {
  readonly key: string;
  readonly sideTag: string;
  readonly content: 'unit' | 'in_training' | 'tech' | 'scale';
  readonly title: string;
  readonly count?: number;
  readonly rawQty?: number;
  readonly finalQty?: number;
  readonly reason: string;
}

function collectSideEntries(plan: SandboxDuelSidePlan, sideTag: string): OmissionEntry[] {
  const out: OmissionEntry[] = [];
  for (const u of plan.omittedUnits) {
    out.push({
      key: `${plan.side}-u-${u.unitId}-${u.code}`,
      sideTag,
      content: 'unit',
      title: u.unitZh,
      count: u.count,
      reason: u.reasonZh,
    });
  }
  for (const t of plan.inTraining) {
    out.push({
      key: `${plan.side}-tr-${t.unitId}`,
      sideTag,
      content: 'in_training',
      title: t.unitZh,
      count: t.count,
      reason: '该时刻仍在训练中，未成军不计入参战数量',
    });
  }
  for (const tk of plan.omittedTechs) {
    out.push({
      key: `${plan.side}-tk-${tk.techId}`,
      sideTag,
      content: 'tech',
      title: tk.techZh,
      reason: tk.reasonZh,
    });
  }
  if (plan.scaled) {
    out.push({
      key: `${plan.side}-scale`,
      sideTag,
      content: 'scale',
      title: '超 200 人上限等比缩放',
      rawQty: plan.rawSelectedTotal,
      finalQty: plan.finalTotal,
      reason: '单位 PK 单侧最多模拟 200 个单位，已按最大余数法等比缩放',
    });
  }
  return out;
}

export function SandboxDuelOmissionsCard({ mode, result }: { readonly mode: 'ab' | 'single'; readonly result: SandboxDuelExportResult }) {
  const entries: OmissionEntry[] = [
    ...collectSideEntries(result.sideA, mode === 'ab' ? 'A 方' : '我方'),
    ...(mode === 'ab' ? collectSideEntries(result.sideB, 'B 方') : []),
  ];

  return (
    <div className="sde-disclosures ds-grid-sm">
      {entries.length > 0 && (
        <section className="sde-omissions" aria-labelledby="sde-omissions-title" data-testid="sde-omissions">
          <h4 id="sde-omissions-title" className="sde-omissions-head ds-row">
            <Icon name="triangle-alert" />
            <span>已剥离与有损省略明细（不写入 PK 参数）</span>
          </h4>
          <ul className="sde-omissions-list ds-list-reset">
            {entries.map((item) => (
              <li key={item.key} className="sde-omission-row ds-row-sm">
                <span className="sde-omission-side nw">{item.sideTag}</span>
                <span className="sde-omission-text">
                  <strong>{item.title}</strong>
                  {item.content === 'unit' && item.count !== undefined && (
                    <>
                      {' '}
                      <span className="num nw">× {item.count}</span>
                    </>
                  )}
                  {item.content === 'in_training' && item.count !== undefined && (
                    <>
                      {' '}
                      （在训 <span className="num nw">× {item.count}</span>）
                    </>
                  )}
                  {item.content === 'scale' && item.rawQty !== undefined && item.finalQty !== undefined && (
                    <>
                      {' '}
                      （原 <span className="num nw">{item.rawQty}</span>
                      <Icon name="arrow-right" className="ic sde-arrow-ic" />
                      <span className="num nw">{item.finalQty} 人</span>）
                    </>
                  )}
                  ：{item.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="sde-boundary-note ds-inset ds-row-sm ds-text2-xs" data-testid="sde-boundary-note">
        <Icon name="info" />
        <span>仅送入该时刻已成军的可战单位与已完成适用军科；高地、走位、建筑火力、治疗/招降与后续增援不在单位 PK 常规伤害模型内。</span>
      </p>
    </div>
  );
}
