/**
 * issue 2586：一键地形 / 建筑摆位敏感度雷达父层调度 Hook。
 * 持有双独立 Sim2dClient（均强设 allowSyncFallback: false, waitForReady: true），
 * 统一前置 switchSeqRef 取号中断旧点播并严格守卫迟到成功/失败/finally 清理。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildRadarScenarioPlan,
  evaluateRadarRow,
  RADAR_COPY,
  radarConfigsEqual,
  type RadarFailureKind,
  type RadarRowResult,
  type RadarScenarioSpec,
  type RadarTargetConfig,
} from '../../../domain/duelRadar';
import {
  createSim2dClient,
  SIM2D_DEFAULT_READY_TIMEOUT_MS,
  SIM2D_DEFAULT_RUN_TIMEOUT_MS,
  type Sim2dClient,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dSide,
  type Sim2dSummary,
} from '../../../domain/sim2d/client';
import type { Sim2dCommittedSnapshot } from './useSim2dEngine';

export interface RadarCommittedBundle<TMeta> {
  readonly rowId: string;
  readonly targetConfig: RadarTargetConfig;
  readonly urlSearch: string;
  readonly snapshot: Sim2dCommittedSnapshot<TMeta>;
}

export interface RadarBaseline<TMeta> {
  readonly key: string;
  readonly isMixed: boolean;
  readonly targetConfig: RadarTargetConfig;
  readonly baselineRowId: string;
  readonly baseSummary: Sim2dSummary;
  readonly baseWinner: Sim2dSide | 'draw' | undefined;
  readonly baseIndexPp: number | null;
  readonly originUrlSearch: string;
  readonly originSnapshot: Sim2dCommittedSnapshot<TMeta>;
  readonly buildScenarioInput: (targetConfig: RadarTargetConfig, recordReplay: boolean) => Sim2dInput | null;
  readonly buildScenarioUrl: (targetConfig: RadarTargetConfig) => string;
  readonly buildScenarioSigAndMeta: (targetConfig: RadarTargetConfig, simInput: Sim2dInput) => { readonly sig: string; readonly modeKey: string; readonly meta: TMeta } | null;
}

export type RadarPhase = 'idle' | 'preparing' | 'scanning' | 'done' | 'cancelled' | 'start-failed';

export interface UseDuelRadarOptions<TMeta> {
  readonly clientFactory?: () => Sim2dClient;
  readonly onCommitRow: (bundle: RadarCommittedBundle<TMeta>, opts: { readonly focusMode: 'replay' | 'baseline' }) => void;
  readonly onSameConfigReplay: (rowId: string, opts: { readonly focusMode: 'replay' | 'baseline' }) => void;
  readonly onResetToBaselineState?: (rowId: string) => void;
}

export interface DuelRadarController<TMeta> {
  readonly phase: RadarPhase;
  readonly rows: readonly RadarRowResult[];
  readonly baselineRowId: string | null;
  readonly currentRowId: string | null;
  readonly currentLabel: string;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly notice: string | null;
  readonly switchingRowId: string | null;
  readonly retryingRowId: string | null;
  readonly switchError: { readonly row: RadarRowResult; readonly message: string } | null;
  readonly hasTable: boolean;
  readonly startScan: (baseline: RadarBaseline<TMeta>) => void;
  readonly cancelScan: () => void;
  readonly retryRow: (row: RadarRowResult) => void;
  readonly switchToRow: (row: RadarRowResult, opts?: { readonly focusMode?: 'replay' | 'baseline' }) => void;
  readonly restoreBaseline: () => void;
  readonly invalidate: (reason: 'edit' | 'clear') => void;
}

function defaultRadarClient(): Sim2dClient {
  return createSim2dClient({
    allowSyncFallback: false,
    waitForReady: true,
    runTimeoutMs: SIM2D_DEFAULT_RUN_TIMEOUT_MS,
    readyTimeoutMs: SIM2D_DEFAULT_READY_TIMEOUT_MS,
  });
}

function pendingRow(spec: RadarScenarioSpec): RadarRowResult {
  return { spec, status: 'pending', highlight: 'none', comparable: false, chokepointDeferredNotes: [] };
}

function failedRow(spec: RadarScenarioSpec, kind: RadarFailureKind): RadarRowResult {
  return { spec, status: 'failed', failureKind: kind, highlight: 'none', comparable: false, chokepointDeferredNotes: [] };
}

export function useDuelRadar<TMeta>(opts: UseDuelRadarOptions<TMeta>): DuelRadarController<TMeta> {
  const { clientFactory = defaultRadarClient, onCommitRow, onSameConfigReplay } = opts;

  const scanClientRef = useRef<Sim2dClient | null>(null);
  const switchClientRef = useRef<Sim2dClient | null>(null);
  const scanSeqRef = useRef(0);
  const switchSeqRef = useRef(0);
  const baselineRef = useRef<RadarBaseline<TMeta> | null>(null);
  const lastCommittedRef = useRef<RadarCommittedBundle<TMeta> | null>(null);
  const phaseRef = useRef<RadarPhase>('idle');
  const scanActiveRef = useRef(false);
  const retryInFlightRef = useRef(false);
  const retryQueueRef = useRef<RadarRowResult[]>([]);

  const [phase, setPhaseState] = useState<RadarPhase>('idle');
  const [rows, setRows] = useState<RadarRowResult[]>([]);
  const [baselineRowId, setBaselineRowId] = useState<string | null>(null);
  const [currentRowId, setCurrentRowId] = useState<string | null>(null);
  const [currentLabel, setCurrentLabel] = useState('');
  const [completedCount, setCompletedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [switchingRowId, setSwitchingRowId] = useState<string | null>(null);
  const [retryingRowId, setRetryingRowId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<{ readonly row: RadarRowResult; readonly message: string } | null>(null);

  const setPhase = useCallback((next: RadarPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const ensureScanClient = useCallback(() => {
    if (!scanClientRef.current) scanClientRef.current = clientFactory();
    return scanClientRef.current;
  }, [clientFactory]);

  const ensureSwitchClient = useCallback(() => {
    if (!switchClientRef.current) switchClientRef.current = clientFactory();
    return switchClientRef.current;
  }, [clientFactory]);

  useEffect(() => {
    const scanSeq = scanSeqRef;
    const switchSeq = switchSeqRef;
    return () => {
      scanSeq.current++;
      switchSeq.current++;
      scanClientRef.current?.dispose();
      scanClientRef.current = null;
      switchClientRef.current?.dispose();
      switchClientRef.current = null;
    };
  }, []);

  const runSingleEval = useCallback(
    async (
      client: Sim2dClient,
      baseline: RadarBaseline<TMeta>,
      spec: RadarScenarioSpec,
      onRunPhase?: (p: 'preparing' | 'running') => void,
    ): Promise<RadarRowResult | 'cancelled'> => {
      const simInput = baseline.buildScenarioInput(spec.targetConfig, false);
      if (!simInput) return failedRow(spec, 'error');
      const handle = client.run(simInput, onRunPhase);
      const res = await handle.promise;
      if (res.status === 'cancelled') return 'cancelled';
      if (res.status === 'error') {
        return failedRow(spec, res.errorKind === 'timeout' ? 'timeout' : 'error');
      }
      if (res.data.status !== 'ok') return failedRow(spec, 'error');
      return evaluateRadarRow(spec, res.data.summary, baseline.baseWinner, baseline.baseIndexPp);
    },
    [],
  );

  const drainRetryQueue = useCallback(
    async (req: number) => {
      if (retryInFlightRef.current || scanActiveRef.current) return;
      const baseline = baselineRef.current;
      if (!baseline) {
        retryQueueRef.current = [];
        return;
      }
      retryInFlightRef.current = true;
      try {
        while (scanSeqRef.current === req && retryQueueRef.current.length > 0) {
          const nextRow = retryQueueRef.current.shift()!;
          const specId = nextRow.spec.id;
          setRetryingRowId(specId);
          setRows((prev) => prev.map((r) => (r.spec.id === specId ? { ...r, status: 'retrying', failureKind: undefined } : r)));
          let client: Sim2dClient;
          try {
            client = ensureScanClient();
          } catch {
            if (scanSeqRef.current === req) {
              setRows((prev) => prev.map((r) => (r.spec.id === specId ? failedRow(nextRow.spec, 'error') : r)));
            }
            continue;
          }
          const res = await runSingleEval(client, baseline, nextRow.spec);
          if (scanSeqRef.current !== req) return;
          if (res === 'cancelled') {
            setRows((prev) =>
              prev.map((r) =>
                r.spec.id === specId
                  ? failedRow(nextRow.spec, nextRow.failureKind ?? 'error')
                  : r,
              ),
            );
            continue;
          }
          setRows((prev) => prev.map((r) => (r.spec.id === specId ? res : r)));
        }
      } finally {
        if (scanSeqRef.current === req) {
          retryInFlightRef.current = false;
          setRetryingRowId(null);
        }
      }
    },
    [ensureScanClient, runSingleEval],
  );

  const startScan = useCallback(
    (baseline: RadarBaseline<TMeta>) => {
      const req = ++scanSeqRef.current;
      ++switchSeqRef.current;
      retryQueueRef.current = [];
      retryInFlightRef.current = false;
      setRetryingRowId(null);
      scanClientRef.current?.cancelActive();
      switchClientRef.current?.cancelActive();
      setSwitchingRowId(null);
      setSwitchError(null);
      setNotice(null);

      let client: Sim2dClient;
      try {
        client = ensureScanClient();
      } catch {
        scanActiveRef.current = false;
        setPhase('start-failed');
        setNotice(RADAR_COPY.startFailed);
        return;
      }

      const plan = buildRadarScenarioPlan(baseline.targetConfig, baseline.isMixed);
      const fullBaseline: RadarBaseline<TMeta> = { ...baseline, baselineRowId: plan.baselineRowId };
      baselineRef.current = fullBaseline;
      lastCommittedRef.current = {
        rowId: plan.baselineRowId,
        targetConfig: baseline.targetConfig,
        urlSearch: baseline.originUrlSearch,
        snapshot: baseline.originSnapshot,
      };

      const initialRows: RadarRowResult[] = [];
      if (plan.originRow) {
        initialRows.push(evaluateRadarRow(plan.originRow, baseline.baseSummary, baseline.baseWinner, baseline.baseIndexPp));
      }
      for (const spec of plan.scenarios) {
        if (radarConfigsEqual(spec.targetConfig, baseline.targetConfig)) {
          initialRows.push(evaluateRadarRow(spec, baseline.baseSummary, baseline.baseWinner, baseline.baseIndexPp));
        } else {
          initialRows.push(pendingRow(spec));
        }
      }

      scanActiveRef.current = true;
      setBaselineRowId(plan.baselineRowId);
      setCurrentRowId(plan.baselineRowId);
      setRows(initialRows);
      setTotalCount(plan.scenarios.length);
      setCompletedCount(plan.scenarios.filter((s) => radarConfigsEqual(s.targetConfig, baseline.targetConfig)).length);
      setCurrentLabel('');
      setPhase('preparing');

      void (async () => {
        let done = plan.scenarios.filter((s) => radarConfigsEqual(s.targetConfig, baseline.targetConfig)).length;
        for (const spec of plan.scenarios) {
          if (scanSeqRef.current !== req) return;
          if (radarConfigsEqual(spec.targetConfig, baseline.targetConfig)) continue;
          setCurrentLabel(spec.label);
          setRows((prev) => prev.map((r) => (r.spec.id === spec.id ? { ...r, status: 'scanning' } : r)));
          const result = await runSingleEval(client, fullBaseline, spec, (runPhase) => {
            if (scanSeqRef.current !== req) return;
            setPhase(runPhase === 'preparing' ? 'preparing' : 'scanning');
          });
          if (scanSeqRef.current !== req || result === 'cancelled') return;
          done++;
          setCompletedCount(done);
          setRows((prev) => prev.map((r) => (r.spec.id === spec.id ? result : r)));
        }
        if (scanSeqRef.current !== req) return;
        scanActiveRef.current = false;
        setCurrentLabel('');
        setPhase('done');
        await drainRetryQueue(req);
      })().catch(() => {
        if (scanSeqRef.current !== req) return;
        scanActiveRef.current = false;
        retryQueueRef.current = [];
        retryInFlightRef.current = false;
        setRetryingRowId(null);
        setPhase('start-failed');
        setNotice(RADAR_COPY.startFailed);
      });
    },
    [drainRetryQueue, ensureScanClient, runSingleEval, setPhase],
  );

  const cancelScan = useCallback(() => {
    scanSeqRef.current++;
    scanActiveRef.current = false;
    retryInFlightRef.current = false;
    retryQueueRef.current = [];
    setRetryingRowId(null);
    scanClientRef.current?.cancelActive();
    setRows([]);
    setBaselineRowId(null);
    setCurrentRowId(null);
    setCurrentLabel('');
    setCompletedCount(0);
    setTotalCount(0);
    setPhase('cancelled');
    setNotice(RADAR_COPY.cancelled);
  }, [setPhase]);

  const retryRow = useCallback(
    (row: RadarRowResult) => {
      const baseline = baselineRef.current;
      if (!baseline || row.status !== 'failed') return;
      const req = scanSeqRef.current;
      const specId = row.spec.id;
      if (retryQueueRef.current.some((r) => r.spec.id === specId) || retryingRowId === specId) return;
      setRows((prev) => prev.map((r) => (r.spec.id === specId ? { ...r, status: 'retrying', failureKind: undefined } : r)));
      retryQueueRef.current.push(row);
      if (scanActiveRef.current || retryInFlightRef.current) return;
      void drainRetryQueue(req);
    },
    [drainRetryQueue, retryingRowId],
  );

  const switchToRow = useCallback(
    (row: RadarRowResult, switchOpts?: { readonly focusMode?: 'replay' | 'baseline' }) => {
      const focusMode = switchOpts?.focusMode ?? 'replay';
      // 严格前移：先统一取号并中断任何在途旧切换（覆盖新行、复播当前行、同参重复行、重试与恢复基准）
      const req = ++switchSeqRef.current;
      switchClientRef.current?.cancelActive();
      setSwitchingRowId(null);
      setSwitchError(null);

      const baseline = baselineRef.current;
      const lastCommitted = lastCommittedRef.current;
      if (!baseline || !lastCommitted || row.status !== 'ok') return;

      // 同参复用分支：仅更新当前行、递增一次播放计数并聚焦，旧迟到请求已失效
      if (radarConfigsEqual(row.spec.targetConfig, lastCommitted.targetConfig)) {
        setCurrentRowId(row.spec.id);
        onSameConfigReplay(row.spec.id, { focusMode });
        return;
      }

      // 异参完整局预演：计算期绝不改 URL 或卸载当前可见局
      const simInput = baseline.buildScenarioInput(row.spec.targetConfig, true);
      if (!simInput) {
        if (switchSeqRef.current === req) {
          setSwitchError({ row, message: RADAR_COPY.replayFailed });
        }
        return;
      }

      let client: Sim2dClient;
      try {
        client = ensureSwitchClient();
      } catch {
        if (switchSeqRef.current === req) {
          setSwitchError({ row, message: RADAR_COPY.replayFailed });
        }
        return;
      }

      setSwitchingRowId(row.spec.id);
      const handle = client.run(simInput);
      void handle.promise
        .then((res) => {
          if (switchSeqRef.current !== req) return;
          if (res.status === 'cancelled') return;
          if (res.status !== 'ok') {
            setSwitchError({ row, message: RADAR_COPY.replayFailed });
            return;
          }
          const outcome: Sim2dOutcome = res.data;
          if (
            outcome.status !== 'ok' ||
            (outcome.summary.status !== 'win' && outcome.summary.status !== 'draw') ||
            !outcome.replay
          ) {
            setSwitchError({ row, message: RADAR_COPY.replayFailed });
            return;
          }
          const metaInfo = baseline.buildScenarioSigAndMeta(row.spec.targetConfig, simInput);
          if (!metaInfo) {
            setSwitchError({ row, message: RADAR_COPY.replayFailed });
            return;
          }
          const bundle: RadarCommittedBundle<TMeta> = {
            rowId: row.spec.id,
            targetConfig: row.spec.targetConfig,
            urlSearch: baseline.buildScenarioUrl(row.spec.targetConfig),
            snapshot: { sig: metaInfo.sig, modeKey: metaInfo.modeKey, meta: metaInfo.meta, outcome },
          };
          lastCommittedRef.current = bundle;
          setCurrentRowId(row.spec.id);
          setSwitchError(null);
          onCommitRow(bundle, { focusMode });
        })
        .catch(() => {
          if (switchSeqRef.current !== req) return;
          setSwitchError({ row, message: RADAR_COPY.replayFailed });
        })
        .finally(() => {
          if (switchSeqRef.current === req) {
            setSwitchingRowId(null);
          }
        });
    },
    [ensureSwitchClient, onCommitRow, onSameConfigReplay],
  );

  const restoreBaseline = useCallback(() => {
    const baseline = baselineRef.current;
    if (!baseline) return;
    const baseRow = rows.find((r) => r.spec.id === baseline.baselineRowId);
    if (baseRow && baseRow.status === 'ok') {
      switchToRow(baseRow, { focusMode: 'baseline' });
    }
  }, [rows, switchToRow]);

  const invalidate = useCallback(
    (reason: 'edit' | 'clear') => {
      const wasRunning = phaseRef.current === 'preparing' || phaseRef.current === 'scanning';
      const hadTable = rows.length > 0;
      scanSeqRef.current++;
      switchSeqRef.current++;
      scanActiveRef.current = false;
      retryInFlightRef.current = false;
      retryQueueRef.current = [];
      setRetryingRowId(null);
      scanClientRef.current?.cancelActive();
      switchClientRef.current?.cancelActive();
      baselineRef.current = null;
      lastCommittedRef.current = null;
      setRows([]);
      setBaselineRowId(null);
      setCurrentRowId(null);
      setCurrentLabel('');
      setCompletedCount(0);
      setTotalCount(0);
      setSwitchingRowId(null);
      setSwitchError(null);
      setPhase('idle');
      if (reason === 'edit' && (wasRunning || hadTable)) {
        setNotice(wasRunning ? RADAR_COPY.invalidatedWhileRunning : RADAR_COPY.invalidatedAfterDone);
      } else if (reason === 'clear') {
        setNotice(null);
      }
    },
    [rows.length, setPhase],
  );

  return {
    phase,
    rows,
    baselineRowId,
    currentRowId,
    currentLabel,
    completedCount,
    totalCount,
    notice,
    switchingRowId,
    retryingRowId,
    switchError,
    hasTable: rows.length > 0,
    startScan,
    cancelScan,
    retryRow,
    switchToRow,
    restoreBaseline,
    invalidate,
  };
}
