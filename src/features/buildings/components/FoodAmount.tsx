import { useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore, useTrees } from '../../../data/hooks';
import { AGE_ZH } from '../../../domain/ratings';
import { DetailSection } from '../../../shared/ui/DetailBlocks';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import {
  FARM_BUILDING_ID,
  FISH_TRAP_BUILDING_ID,
  MALAY_FISH_TRAP_TECH,
  UGC_RESOURCES_CHECKED,
  UGC_RESOURCES_HREF,
  evaluateFarmFoodByAge,
  fishTrapFoodAmount,
  formatFoodAmount,
  type FarmFoodEvaluation,
} from '../foodAmount';

type FarmSample = 'generic' | 'Chinese' | 'Sicilians';

const SAMPLES: { key: FarmSample; label: string }[] = [
  { key: 'generic', label: '通用参考' },
  { key: 'Chinese', label: civByEn('Chinese')?.zh ?? '中国' },
  { key: 'Sicilians', label: civByEn('Sicilians')?.zh ?? '西西里' },
];

function Amount({ value }: { value: number | null }) {
  return <span className="detail-number nw">{value == null ? '待核' : formatFoodAmount(value)}</span>;
}

function contributionText(row: FarmFoodEvaluation): string {
  const active = row.contributions.filter((x) => x.active).map((x) => x.zh);
  const parts = [active.length ? `${active.join('、')}已生效` : '磨坊科技尚未生效'];
  if (row.civ === 'Chinese' && row.modifiers.missingCropRotation) parts.push('缺轮作');
  if (row.modifiers.chineseTeam === 'self-once') parts.push('本方中国团队效果只计一次');
  if (row.modifiers.sicilianUpgradeMultiplier != null) parts.push('升级新增食物按西西里倍率放大，基础值不放大');
  if (row.pendingReason) parts.push(row.pendingReason);
  return parts.join('；');
}

function FarmAgeRows({ rows, marker }: { rows: FarmFoodEvaluation[]; marker: string }) {
  return (
    <dl className="detail-cost-grid" data-t={marker}>
      {rows.map((row) => (
        <div key={row.age} data-step={String(row.age)}>
          <dt>{AGE_ZH[row.age]}</dt>
          <dd>
            <span data-field="total">
              <Amount value={row.value} />
            </span>{' '}
            <span className="note" data-field="basis">
              {contributionText(row)}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function FarmFood() {
  const core = useCore();
  const trees = useTrees();
  const [sample, setSample] = useState<FarmSample>('generic');
  if (!core || !trees) {
    return (
      <DetailSection title="食物总量">
        <p className="note">科技树资料读取中。</p>
      </DetailSection>
    );
  }
  const civ = sample === 'generic' ? '' : sample;
  const rows = evaluateFarmFoodByAge({ core, trees }, civ);
  const activeTechIds = rows[3]?.contributions.filter((x) => x.active || x.missingReason !== 'not-in-tree').map((x) => x.techId) ?? [];
  const linkIds = sample === 'Chinese' ? [14, 13] : [...new Set(activeTechIds.length ? activeTechIds : [14, 13, 12])];
  return (
    <DetailSection title="食物总量">
      <div data-t="farm-food">
        <p data-t="farm-food-intro">
          按建田时已生效的磨坊科技，查看一块新田用至耗尽可采的食物。模型依据 DE 188329 的游戏数据和文明科技树。客户端取整与末次交粮待核。
        </p>
        <div className="community-tool-row ds-row-wrap" role="radiogroup" aria-label="农田食物样例" onKeyDown={radioKeyboard} data-t="farm-food-samples">
          {SAMPLES.map((item) => (
            <button
              key={item.key}
              type="button"
              className="community-tool-entry bd-btn"
              role="radio"
              aria-checked={sample === item.key}
              tabIndex={sample === item.key ? 0 : -1}
              data-sample={item.key}
              onClick={() => setSample(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <FarmAgeRows rows={rows} marker={`farm-food-${sample}`} />
        <p className="note" data-t="farm-food-team-copy">
          默认比较按 1v1 口径计算，含本方常驻团队加成。中国自身的团队效果只计一次；拥有轮作的文明可计轮作。
        </p>
        <p className="note" data-t="farm-food-source">
          来源：固定 DAT 玩家资源 <span className="detail-number nw">36</span>/<span className="detail-number nw">69</span>、eco.json、effects.json
          与文明科技树。模型值不是客户端实测。
        </p>
        <div className="community-tool-row ds-row-wrap">
          {linkIds.map((id) => (
            <Link key={id} className="community-tool-entry" to={`/tech/${id}`}>
              {core.techById[id]?.zh ?? id}
            </Link>
          ))}
          <a className="community-tool-entry" href={UGC_RESOURCES_HREF} target="_blank" rel="noreferrer">
            UGC 资源表对读
          </a>
          <Link className="community-tool-entry" to="/production">
            持续生产
          </Link>
        </div>
        <p className="note">持续生产不计磨坊科技的农田食物容量。</p>
      </div>
    </DetailSection>
  );
}

function FishTrapFood() {
  const malay = civByEn('Malay')?.zh ?? 'Malay';
  const data = fishTrapFoodAmount();
  return (
    <DetailSection title="食物总量">
      <div data-t="fish-trap-food">
        <p>养鱼场提供的食物总量。这里不算采集速率，也不含其它文明加成。</p>
        <dl className="detail-cost-grid" data-t="fish-trap-food-table">
          <div data-step="base">
            <dt>普通文明实际满额</dt>
            <dd data-field="total">待核</dd>
          </div>
          <div data-step="malay">
            <dt>{malay} DAT 设定值</dt>
            <dd data-field="total">
              <span className="detail-number nw">{data.malayDatSetValue == null ? '待核' : formatFoodAmount(data.malayDatSetValue)}</span>
              <span className="note"> · 实际交粮待核</span>
            </dd>
          </div>
        </dl>
        <p className="note" data-t="fish-trap-pending">
          普通满额为何待核：固定 DAT 的资源 <span className="detail-number nw">88</span> 为{' '}
          <span className="detail-number nw">{data.ordinaryDatResource88 == null ? '待核' : formatFoodAmount(data.ordinaryDatResource88)}</span>，建筑另记{' '}
          <span className="detail-number nw">{data.fishTrapStorage ? formatFoodAmount(data.fishTrapStorage.amount) : '待核'}</span>（type{' '}
          <span className="detail-number nw">{data.fishTrapStorage?.resourceType ?? '待核'}</span>）鱼存储，社区资料记为{' '}
          <span className="detail-number nw">710</span>；两项数据的关系及实际收获仍需核对。
        </p>
        <p className="note" data-t="fish-trap-source">
          {malay}科技 <span className="detail-number nw">{MALAY_FISH_TRAP_TECH}</span> 将资源 <span className="detail-number nw">88</span> 设为{' '}
          <span className="detail-number nw">{data.malayDatSetValue == null ? '待核' : formatFoodAmount(data.malayDatSetValue)}</span>。UGC
          资源表仅保留供对读（核对日期 <span className="detail-number nw">{UGC_RESOURCES_CHECKED}</span>）。
        </p>
        <div className="community-tool-row ds-row-wrap">
          <a className="community-tool-entry" href={UGC_RESOURCES_HREF} target="_blank" rel="noreferrer">
            UGC 资源表对读
          </a>
          <Link className="community-tool-entry" to="/civ/Malay">
            {malay}
          </Link>
        </div>
      </div>
    </DetailSection>
  );
}

/** 只在农田和养鱼场详情挂出。 */
export function FoodAmount({ buildingId }: { buildingId: number }) {
  if (buildingId === FARM_BUILDING_ID) return <FarmFood />;
  if (buildingId === FISH_TRAP_BUILDING_ID) return <FishTrapFood />;
  return null;
}
