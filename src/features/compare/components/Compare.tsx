import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { CivEvaluationData, EvalAge, EvalTheater, GoldState, NavalEvaluationData } from '../../../domain/civEvaluationTypes';
import { resolveCompareQuery, selectCompareCivilization, selectCompareEvalSlice, swapCompareCivilizations } from '../../../domain/compare';
import { parseCompareFact } from '../../../domain/compareFactFormat';
import { TYPE_ZH } from '../../../domain/ratings';
import { defaultTeamBonusConfig, encodeTeamBonuses, updateTeamRoster } from '../../../domain/teamBonuses';
import type { Civ } from '../../../domain/types';
import { PAGES } from '../../../shared/nav/pageRegistry';
import { CivIcon } from '../../../shared/ui/art';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { CivArtLayer } from '../../../shared/ui/CivArtLayer';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { CopyPageLink } from '../../../shared/ui/DetailBlocks';
import { Icon } from '../../../shared/ui/Icon';
import { ListHead } from '../../../shared/ui/layout';
import { NumWrappedText, PosBox, Steps } from '../../../shared/ui/widgets';
import { compareLocationIsCurrent } from '../compareLocation';
import { CompareEvaluation } from './CompareEvaluation';
import './compare.css';
import '../../../shared/ui/contextLinks.css';

/** 页头导语（Issue 1636 体验设计逐字定稿）。 */
export const COMPARE_LEDE = '选定两个文明，对照资料与开局，查看陆战 7 维与海战 6 维客观评估及主观团战参考。';

const DATA_NOTE = '以下四项是文明机制资料，不由能力指数推导。';
const OPENINGS_NOTE = '以下开局由维护者整理，仅作可选打法示例，不是官方推荐，也不由能力指数推导。请按地图、对手和当前局势调整。';

const ROWS: [string, 'uu' | 'ct' | 'it' | 'tb'][] = [
  ['特色兵种', 'uu'],
  ['城堡科技', 'ct'],
  ['帝王科技', 'it'],
  ['团队加成', 'tb'],
];
const cell = (c: Civ, k: (typeof ROWS)[number][1]) => c[k];
const civTypeLabel = (c: Civ) => c.ty.map((t) => TYPE_ZH[t]).join(' · ');
const comparePage = PAGES.find((item) => item.key === 'compare');
const COMPARE_SECTIONS = {
  facts: { scrollId: 'compare-facts', focusId: 'compare-facts-title' },
  eval: { scrollId: 'compare-eval', focusId: 'compare-eval-title' },
} as const;
type CompareSectionKey = keyof typeof COMPARE_SECTIONS;
const compareHashKey = (hash: string): CompareSectionKey | null => (hash === '#compare-facts' ? 'facts' : hash === '#compare-eval' ? 'eval' : null);
const compareScrollBehavior = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
function scrollToCompareSection(key: CompareSectionKey) {
  const ids = COMPARE_SECTIONS[key];
  const target = document.getElementById(ids.scrollId);
  if (!target) return false;
  target.scrollIntoView({ behavior: compareScrollBehavior(), block: 'start' });
  document.getElementById(ids.focusId)?.focus({ preventScroll: true });
  return true;
}

/** issue 772：坏参数/缺参的说明；地址栏被 replace 成完整参数后靠 location.state 保留一次。 */
type CompareLinkNote = { kind: 'invalid' } | { kind: 'picked'; side: 'a' | 'b'; civ: string };
interface CompareLocationState {
  compareLinkNote?: CompareLinkNote;
  compareEvalInvalid?: boolean;
  compareTheaterInvalid?: boolean;
  compareNavalGoldIgnored?: boolean;
}
function resolveLinkNote(input: string): CompareLinkNote | null {
  const resolved = resolveCompareQuery(input);
  if (resolved.invalid) return { kind: 'invalid' };
  if (!resolved.autoPicked) return null;
  const side = resolved.missingB ? 'b' : 'a';
  return { kind: 'picked', side, civ: side === 'b' ? resolved.b : resolved.a };
}

function CivHead({ civ, side }: { civ: Civ; side: 'a' | 'b' }) {
  return (
    <th className={side === 'a' ? 'compare-side-a' : 'compare-side-b'}>
      <Link className="ctx-civ-link compare-civ-link" to={`/civ/${civ.en}`}>
        <CivIcon c={civ} />
        <span>{civ.zh}</span>
      </Link>
    </th>
  );
}

const FACT_NUM_RE = /([+＋−-]?\d+(?:\.\d+)?(?:\s*(?:%|生命值|生命|射程|近甲|穿甲|护甲|伤害|格|名|座|年|秒|分钟|点|倍|次|个|只|条|辆|枚|支|根|件|HP))?)/g;

function FactNumberText({ text }: { text: string }) {
  return text.split(FACT_NUM_RE).map((part, index) =>
    index % 2 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function FactCell({ raw }: { raw: string }) {
  const { main, en, desc } = parseCompareFact(raw);
  if (!en && !desc) return <FactNumberText text={main} />;
  return (
    <div className="compare-fact-cell">
      <span className="compare-fact-main">
        <FactNumberText text={main} />
      </span>
      {en && <span className="compare-fact-en">{en}</span>}
      {desc && (
        <span className="compare-fact-desc">
          <FactNumberText text={desc} />
        </span>
      )}
    </div>
  );
}

export default function Compare({ initialEvalData, initialNavalData }: { initialEvalData?: CivEvaluationData; initialNavalData?: NavalEvaluationData }) {
  const location = useLocation();
  const { pathname, search: query } = location;
  const navigate = useNavigate();
  const { a: aName, b: bName, theater, age, gold, search, needsReplace, invalidEval, invalidTheater, ignoredNavalGold } = resolveCompareQuery(query);
  const locationState = location.state as CompareLocationState | null;
  const linkNote = resolveLinkNote(query) ?? locationState?.compareLinkNote ?? null;
  const evalInvalidNote = invalidEval || !!locationState?.compareEvalInvalid;
  const theaterInvalidNote = invalidTheater || !!locationState?.compareTheaterInvalid;
  const navalGoldIgnoredNote = ignoredNavalGold || !!locationState?.compareNavalGoldIgnored;
  const a = civByEn(aName)!;
  const b = civByEn(bName)!;

  useEffect(() => {
    if (!compareLocationIsCurrent(location, window.location.hash)) return;
    const note = resolveLinkNote(query);
    if (!needsReplace && !note && !invalidEval && !invalidTheater && !ignoredNavalGold && pathname === '/compare') return;
    const nextState: CompareLocationState | undefined =
      note || invalidEval || invalidTheater || ignoredNavalGold
        ? {
            ...(note ? { compareLinkNote: note } : {}),
            ...(invalidEval ? { compareEvalInvalid: true } : {}),
            ...(invalidTheater ? { compareTheaterInvalid: true } : {}),
            ...(ignoredNavalGold ? { compareNavalGoldIgnored: true } : {}),
          }
        : undefined;
    navigate({ pathname: '/compare', search, hash: location.hash }, { replace: true, state: nextState });
  }, [location, pathname, query, search, needsReplace, invalidEval, invalidTheater, ignoredNavalGold, navigate]);

  const previousHash = useRef<string | null>(null);
  useEffect(() => {
    const key = compareHashKey(location.hash);
    if (!key) {
      previousHash.current = null;
      return;
    }
    if (previousHash.current === location.hash) return;
    let frame = 0;
    let tries = 0;
    const scrollWhenReady = () => {
      if (scrollToCompareSection(key)) {
        previousHash.current = location.hash;
        return;
      }
      tries += 1;
      if (tries < 8) frame = requestAnimationFrame(scrollWhenReady);
    };
    frame = requestAnimationFrame(scrollWhenReady);
    return () => cancelAnimationFrame(frame);
  }, [location.hash]);

  const selectCivilization = (side: 'a' | 'b', civ: string) => {
    const next = selectCompareCivilization(query, side, civ);
    if (next !== null) navigate({ pathname: '/compare', search: next, hash: location.hash });
  };
  const swapCivilizations = () => {
    const next = swapCompareCivilizations(query);
    if (next !== null) navigate({ pathname: '/compare', search: next, hash: location.hash });
  };
  const changeEvalSlice = (next: Partial<{ theater: EvalTheater; age: EvalAge; gold: GoldState }>) => {
    const nextSearch = selectCompareEvalSlice(query, next);
    if (nextSearch !== null) navigate({ pathname: '/compare', search: nextSearch, hash: location.hash });
  };
  const teamSearch = encodeTeamBonuses(updateTeamRoster(defaultTeamBonusConfig(), [a.en, b.en]));

  return (
    <section id="compare" className="pane">
      <ListHead title={comparePage?.label ?? '文明对比'} desc={<NumWrappedText text={COMPARE_LEDE} />} level={1} />
      <div className="compare-toolbar">
        <div className="compare-pickers">
          <div className="compare-field compare-field-a civ-art-host">
            <CivArtLayer civ={a.en} side="a" />
            <div className="compare-field-head">
              <span className="civ-side-badge is-a" aria-hidden="true">
                文明 A
              </span>
              {civTypeLabel(a) && <span className="compare-field-type">{civTypeLabel(a)}</span>}
            </div>
            <CivPicker id="ca" label="文明 A" value={a.en} onChange={(en) => selectCivilization('a', en)} />
          </div>
          <button
            type="button"
            className="compare-swap"
            aria-label="互换 A、B 两个对比文明"
            title={a.en === b.en ? 'A、B 文明相同时无需互换' : '互换 A、B 两个对比文明'}
            disabled={a.en === b.en}
            onClick={swapCivilizations}
          >
            <Icon name="arrow-left-right" />
            <span className="compare-swap-label">互换</span>
          </button>
          <div className="compare-field compare-field-b civ-art-host">
            <CivArtLayer civ={b.en} side="b" mirror />
            <div className="compare-field-head">
              <span className="civ-side-badge is-b" aria-hidden="true">
                文明 B
              </span>
              {civTypeLabel(b) && <span className="compare-field-type">{civTypeLabel(b)}</span>}
            </div>
            <CivPicker id="cb" label="文明 B" value={b.en} onChange={(en) => selectCivilization('b', en)} />
          </div>
        </div>
        <div className="compare-share">
          <CopyPageLink key={search} />
          <Link className="compare-team-link" to={'/team-fit?view=bonuses&' + teamSearch}>
            查看这两个文明的团队加成来源
          </Link>
        </div>
      </div>
      <nav className="compare-section-nav" aria-label="本页分区">
        <button type="button" className="compare-section-link" onClick={() => scrollToCompareSection('facts')}>
          资料
        </button>
        <button type="button" className="compare-section-link" onClick={() => scrollToCompareSection('eval')}>
          能力评估
        </button>
      </nav>
      {linkNote?.kind === 'invalid' && (
        <p className="note" role="status">
          链接中的文明无效，已整组回退为默认对比。
        </p>
      )}
      {linkNote?.kind === 'picked' && (
        <p className="note" role="status">
          链接缺少{linkNote.side === 'b' ? '对手' : '我方'}文明，已自动选择「{civByEn(linkNote.civ)?.zh ?? linkNote.civ}」，请按实际补选。
        </p>
      )}
      <section className="compare-facts" id="compare-facts" aria-labelledby="compare-facts-title">
        <h2 id="compare-facts-title" tabIndex={-1}>
          资料对照
        </h2>
        <p className="note">{DATA_NOTE}</p>
        <table>
          <tbody>
            <tr>
              <th />
              <CivHead civ={a} side="a" />
              <CivHead civ={b} side="b" />
            </tr>
            {ROWS.map(([label, key]) => (
              <tr key={key}>
                <td>{label}</td>
                <td className="compare-side-a">
                  <FactCell raw={cell(a, key)} />
                </td>
                <td className="compare-side-b">
                  <FactCell raw={cell(b, key)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="compare-openings" id="compare-openings" aria-labelledby="compare-openings-title" data-testid="compare-openings">
        <h2 className="compare-section-title" id="compare-openings-title">
          参考开局（打法示例）
        </h2>
        <p className="note">{OPENINGS_NOTE}</p>
        <div className="compare-opening-cards">
          {[
            { side: 'a', civ: a },
            { side: 'b', civ: b },
          ].map(({ side, civ }) => (
            <article className={`compare-opening-card compare-opening-card-${side}`} data-testid={`compare-opening-${side}`} key={side}>
              <h3 className="compare-opening-heading">
                <CivIcon c={civ} />
                <span>
                  文明 {side === 'a' ? 'A' : 'B'} · {civ.zh}
                </span>
              </h3>
              <p className="compare-opening-steps">
                <Steps s={civ.op} />
              </p>
            </article>
          ))}
        </div>
      </section>
      <CompareEvaluation
        a={a}
        b={b}
        theater={theater}
        age={age}
        goldState={gold}
        evalInvalidNote={evalInvalidNote}
        theaterInvalidNote={theaterInvalidNote}
        navalGoldIgnoredNote={navalGoldIgnoredNote}
        onSliceChange={changeEvalSlice}
        initialData={initialEvalData}
        initialNavalData={initialNavalData}
      />
      <div id="cpos">
        <PosBox list={[a, b]} />
      </div>
      <CivArtCredit civs={[a.en, b.en]} />
    </section>
  );
}
