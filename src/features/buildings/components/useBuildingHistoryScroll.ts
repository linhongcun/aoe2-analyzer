import { useAnchorActivation, useSettledAnchorScroll } from '../../../shared/ui/useSettledAnchorScroll';

export function useBuildingHistoryScroll(id: string, locationKey: string, enabled: boolean, resourcesReady: boolean) {
  const { activation, activate } = useAnchorActivation({ entityId: id, targetId: 'building-history', enabled });
  useSettledAnchorScroll({
    targetId: 'building-history',
    key: activation?.key ?? `inactive:${id}:${locationKey}`,
    enabled: enabled && activation !== null,
    resourcesReady,
  });
  return activate;
}
