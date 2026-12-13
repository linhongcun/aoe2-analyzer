/* 文明详情右栏吸顶「准备一局」卡片（带文明实算工具，零 core.ts / RealCost / SimPanel 导入）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Civ } from '../../../domain/types';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import './civ-profile-card.css';

interface CivProfileCardProps {
  readonly civ: Civ;
}

interface PrepToolItem {
  readonly testId: string;
  readonly to: string;
  readonly icon: IconName;
  readonly title: string;
  readonly desc: ReactNode;
}

export function CivProfileCard({ civ }: CivProfileCardProps) {
  const isNaval = civ.ty.includes('naval');
  const tools: readonly PrepToolItem[] = [
    {
      testId: 'civ-profile-tool-builds',
      to: `/sandbox?civ=${civ.en}`,
      icon: 'compass',
      title: '沙盘推演',
      desc: '自由推演经济与升时代时点',
    },
    {
      testId: 'civ-profile-tool-production',
      to: `/production?civ=${civ.en}`,
      icon: 'factory',
      title: '持续生产',
      desc: '算不停出兵所需村民配比',
    },
    {
      testId: 'civ-profile-tool-train-total',
      to: `/production?mode=train-total&civ=${civ.en}`,
      icon: 'calculator',
      title: '训练总价',
      desc: '算指定兵量资源与训练耗时',
    },
    {
      testId: 'civ-profile-tool-compare',
      to: `/compare?a=${civ.en}`,
      icon: 'scale',
      title: '文明对比',
      desc: isNaval ? (
        <>
          对照对手与陆战 <span className="num nw">7 维</span>、海战 <span className="num nw">6 维</span>
        </>
      ) : (
        <>
          对照对手与陆战 <span className="num nw">7 维</span>客观能力
        </>
      ),
    },
  ];

  return (
    <section className="ds-card civ-profile-card" aria-labelledby="civ-profile-title" data-testid="civ-profile-card">
      <h2 id="civ-profile-title" className="ds-card-title">
        准备一局
      </h2>
      <div className="civ-profile-tools-wrap">
        <p id="civ-profile-tools-title" className="civ-profile-tools-title ds-field-label">
          带入工具实算 · {civ.zh}
        </p>
        <div className="civ-profile-tools ds-grid-2-sm" role="group" aria-labelledby="civ-profile-tools-title">
          {tools.map((tool) => (
            <Link key={tool.testId} className="civ-tool-link" data-testid={tool.testId} to={tool.to}>
              <span className="civ-profile-icon civ-tool-icon ds-surface ds-center" aria-hidden="true">
                <Icon name={tool.icon} />
              </span>
              <span className="civ-tool-body">
                <span className="civ-tool-name">{tool.title}</span> <span className="civ-tool-desc ds-muted-xs">{tool.desc}</span>
              </span>
              <Icon name="chevron-right" className="ic civ-profile-chevron" />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
