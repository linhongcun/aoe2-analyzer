/* 文明详情右栏吸顶「准备一局」卡片（带文明实算工具，零 core.ts / RealCost / SimPanel 导入）。 */
import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { hasFunFormations } from '../../../domain/civFormationLegacyRedirect';
import type { Civ } from '../../../domain/types';
import { Icon, type IconName } from '../../../shared/ui/Icon';

interface CivProfileCardProps {
  readonly civ: Civ;
  readonly notice?: string;
  readonly onCaptureTool?: (targetTestId: string, destinationPath: string) => MouseEventHandler<HTMLAnchorElement>;
}

interface PrepToolItem {
  readonly testId: string;
  readonly to: string;
  readonly destinationPath: string;
  readonly icon: IconName;
  readonly title: string;
  readonly desc: ReactNode;
  readonly featured?: boolean;
}

export function CivProfileCard({ civ, notice, onCaptureTool }: CivProfileCardProps) {
  const tools: readonly PrepToolItem[] = [
    {
      testId: 'civ-profile-tool-formations',
      to: `/formations?civ=${civ.en}`,
      destinationPath: '/formations',
      icon: 'users',
      title: '阵容推荐',
      desc: '默认帝王，可调时代、黄金档位和兵量',
      featured: true,
    },
    ...(hasFunFormations(civ.en)
      ? [
          {
            testId: 'civ-profile-tool-fun-formations',
            to: `/formations?civ=${civ.en}&mode=fun`,
            destinationPath: '/formations',
            icon: 'sparkles' as const,
            title: '趣味玩法',
            desc: `查看${civ.zh}趣味编队，带入单位 PK`,
          },
        ]
      : []),
    {
      testId: 'civ-profile-tool-builds',
      to: `/sandbox?civ=${civ.en}`,
      destinationPath: '/sandbox',
      icon: 'compass',
      title: '沙盘推演',
      desc: '推演经济发展与升时代时机',
    },
    {
      testId: 'civ-profile-tool-production',
      to: `/production?civ=${civ.en}`,
      destinationPath: '/production',
      icon: 'factory',
      title: '持续生产',
      desc: '算不停出兵所需村民配比',
    },
    {
      testId: 'civ-profile-tool-train-total',
      to: `/production?mode=train-total&civ=${civ.en}`,
      destinationPath: '/production',
      icon: 'calculator',
      title: '训练总价',
      desc: '按兵量算资源总价和训练耗时',
    },
  ];

  return (
    <section className="ds-card civ-profile-card" aria-labelledby="civ-profile-title" data-testid="civ-profile-card">
      <h2 id="civ-profile-title" className="ds-card-title" tabIndex={-1}>
        准备一局
      </h2>
      <div className="civ-profile-tools-wrap">
        <p id="civ-profile-tools-title" className="civ-profile-tools-title ds-muted-sm">
          只带入{civ.zh}，其余条件在工具里设置。
        </p>
        {notice && (
          <p className="civ-profile-return-notice" role="status" aria-live="polite">
            {notice}
          </p>
        )}
        <div className="civ-profile-tools" role="group" aria-labelledby="civ-profile-tools-title">
          {tools.map((tool) => (
            <Link
              key={tool.testId}
              className={tool.featured ? 'civ-tool-link is-featured' : 'civ-tool-link'}
              data-testid={tool.testId}
              to={tool.to}
              onClick={onCaptureTool ? onCaptureTool(tool.testId, tool.destinationPath) : undefined}
            >
              <span className="civ-profile-icon civ-tool-icon ds-surface ds-center" aria-hidden="true">
                <Icon name={tool.icon} />
              </span>
              <span className="civ-tool-body">
                <span className="civ-tool-head">
                  <span className="civ-tool-name">{tool.title}</span>
                  <Icon name="chevron-right" className="ic civ-profile-chevron" />
                </span>
                <span className="civ-tool-desc ds-muted-xs">{tool.desc}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
