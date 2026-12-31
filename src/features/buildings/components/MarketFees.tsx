import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore } from '../../../data/hooks';
import { DetailSection } from '../../../shared/ui/DetailBlocks';
import { Icon } from '../../../shared/ui/Icon';
import { useSuppressAnchorOnHistoryPop } from '../../../shared/utils/routeScrollOwner';
import {
  BANKING_TECH_ID,
  COINAGE_TECH_ID,
  GRAND_TRUNK_ROAD_TECH_ID,
  GUILDS_TECH_ID,
  HINDUSTANIS_EN,
  MARKET_BUILDING_ID,
  SARACENS_EN,
  UGC_MARKET_CHECKED,
  UGC_MARKET_HREF,
  marketFeeFacts,
  type MarketFeeFacts,
  type MarketRate,
} from '../../../domain/marketFeeFacts';
import { MARKET_FEE_ANCHOR } from '../marketFees';

function Rate({ rate }: { rate: MarketRate | null }) {
  return (
    <span className="detail-number num nw" data-field="rate">
      {rate ? rate.percent : '待确认'}
    </span>
  );
}

function TechName({ id }: { id: number }) {
  const core = useCore();
  return <>{core?.techById[id]?.zh ?? String(id)}</>;
}

function formatPatchLabel(patch: string | null): string | null {
  if (!patch) return null;
  const trimmed = patch.trim();
  if (!trimmed) return null;
  const match = /DE\s+Update\s+(\d+)/i.exec(trimmed);
  return match ? `DE 更新 ${match[1]}` : trimmed;
}

/**
 * 只在市场详情挂出。用既有 detail-cost-grid，不新增 table。
 * issue 338 里市场页的表格基准是空列表。
 */
export function MarketFees({ buildingId, facts }: { buildingId: number; facts?: MarketFeeFacts }) {
  const location = useLocation();
  const suppressAnchorOnHistoryPop = useSuppressAnchorOnHistoryPop();
  const shown = buildingId === MARKET_BUILDING_ID;
  useEffect(() => {
    if (!shown || suppressAnchorOnHistoryPop || location.hash !== `#${MARKET_FEE_ANCHOR}`) return;
    // 双 rAF 等待 DetailChapterNav 首次同步 --detail-nav-top / --detail-chapter-bar-h，确保标题不被吸顶条遮挡。
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        document.getElementById(MARKET_FEE_ANCHOR)?.scrollIntoView({ block: 'start' });
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      if (inner) window.cancelAnimationFrame(inner);
    };
  }, [location.hash, shown, suppressAnchorOnHistoryPop]);
  if (!shown) return null;
  const data = facts ?? marketFeeFacts();
  const civ = civByEn(SARACENS_EN)?.zh ?? SARACENS_EN;
  const hindustanis = civByEn(HINDUSTANIS_EN)?.zh ?? HINDUSTANIS_EN;
  const patchLabel = formatPatchLabel(data.patch);
  return (
    <div id={MARKET_FEE_ANCHOR}>
      <DetailSection title="交易费与进贡税">
        <div data-t="market-fees">
          <p>市场买卖按交易费扣黄金，向其他玩家进贡按进贡税扣资源。下面只对照这两项被设成多少。</p>
          <p className="note">这里只对照费率，不写买卖顺序，也不写进贡节奏。</p>
          <h3>交易费</h3>
          <dl className="detail-cost-grid" data-t="market-fee-trade">
            <div data-step="trade-default">
              <dt>默认</dt>
              <dd>
                <Rate rate={data.tradeDefault} />
              </dd>
            </div>
            <div data-step="guilds">
              <dt>
                <TechName id={GUILDS_TECH_ID} />
              </dt>
              <dd>
                <Rate rate={data.guilds} />
              </dd>
            </div>
            <div data-step="hindustanis-gtr">
              <dt>
                {hindustanis}（
                <TechName id={GRAND_TRUNK_ROAD_TECH_ID} />）
              </dt>
              <dd>
                <Rate rate={data.hindustanisGtr} />
              </dd>
            </div>
            <div data-step="saracens">
              <dt>{civ}</dt>
              <dd>
                <Rate rate={data.saracens} />
              </dd>
            </div>
          </dl>
          <h3>进贡税</h3>
          <dl className="detail-cost-grid" data-t="market-fee-tribute">
            <div data-step="tribute-default">
              <dt>默认</dt>
              <dd>
                <Rate rate={data.tributeDefault} />
              </dd>
            </div>
            <div data-step="coinage">
              <dt>
                <TechName id={COINAGE_TECH_ID} />
              </dt>
              <dd>
                <Rate rate={data.coinage} />
              </dd>
            </div>
            <div data-step="banking">
              <dt>
                <TechName id={BANKING_TECH_ID} />
              </dt>
              <dd>
                <Rate rate={data.banking} />
              </dd>
            </div>
          </dl>
          {data.baselineExported ? (
            <p className="note" data-t="market-fee-ugc">
              effects 或 civEco 里已经有资源 <span className="detail-number num nw">78</span> 或 <span className="detail-number num nw">46</span> 的设置与 UGC
              默认相同，默认交易费和进贡税改为待确认。
            </p>
          ) : (
            <p className="note" data-t="market-fee-ugc">
              默认交易费、默认进贡税 <Rate rate={data.tradeDefault} /> 的出处是 UGC #78 / #46（核对{' '}
              <span className="detail-number num nw">{UGC_MARKET_CHECKED}）。</span>
              站内 effects 与 civEco 没有这条基准 set，这不是 DE 导出。
            </p>
          )}
          <p className="note" data-t="market-fee-export">
            研究行会可降低交易费。
            {data.hindustanisGtr ? (
              <>
                印度斯坦研究城堡时代特色科技「大干道」后，交易费降至 <span className="detail-number num nw">{data.hindustanisGtr.percent}</span>。
              </>
            ) : (
              '印度斯坦研究「大干道」后的交易费待确认。'
            )}
            萨拉森自带交易费减免。铸币术降低进贡税，银行业免除进贡税。以上效果来自游戏数据（
            {patchLabel ? <span className="num nw">{patchLabel}</span> : '版本待确认'}）。
          </p>
          <div className="community-tool-row ds-row-wrap">
            <Link className="community-tool-entry market-budget-primary" to="/market" data-testid="market-fees-budget-entry">
              <Icon name="store" />
              前往市场买卖预算
            </Link>
            <Link className="community-tool-entry" to={`/tech/${GUILDS_TECH_ID}`}>
              <TechName id={GUILDS_TECH_ID} />
            </Link>
            <Link className="community-tool-entry" to={`/tech/${GRAND_TRUNK_ROAD_TECH_ID}`}>
              <TechName id={GRAND_TRUNK_ROAD_TECH_ID} />
            </Link>
            <Link className="community-tool-entry" to={`/tech/${COINAGE_TECH_ID}`}>
              <TechName id={COINAGE_TECH_ID} />
            </Link>
            <Link className="community-tool-entry" to={`/tech/${BANKING_TECH_ID}`}>
              <TechName id={BANKING_TECH_ID} />
            </Link>
            <Link className="community-tool-entry" to={`/civ/${SARACENS_EN}`}>
              {civ}
            </Link>
            <a className="community-tool-entry" href={UGC_MARKET_HREF} target="_blank" rel="noreferrer">
              UGC 资源表
            </a>
          </div>
        </div>
      </DetailSection>
    </div>
  );
}
