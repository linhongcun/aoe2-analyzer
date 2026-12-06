/**
 * 沙盘 A/B 控制变量对照聚合出口（issue 1953 · Rule 4 冻结契约）。
 * 仅供懒加载自定义分包与下游 issue 1954 / issue 1955 导入；严禁冷载入口 BuildOrderList.tsx 静态导入本文件。
 */
export * from './sandboxAbTypes';
export * from './sandboxAbPresets';
export * from './sandboxAbDiff';
export * from './sandboxAbCodec';
