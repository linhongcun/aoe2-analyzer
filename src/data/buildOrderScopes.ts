import scopes from 'virtual:build-order-scopes';
import type { BuildOrder } from '../domain/buildOrder';

/** 构建期提取的 8 份开局动作骨架（去除正文与备注），供 bonusUsage/simSupport 使用（issue 2624）。 */
export const buildOrderScopes: BuildOrder[] = scopes as unknown as BuildOrder[];
