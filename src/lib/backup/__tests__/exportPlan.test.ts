import { describe, it, expect } from 'vitest';
import { useStore } from '../../../store/useStore';
import { buildPlanBackup } from '../exportPlan';
import { validatePlanBackup } from '../validatePlanBackup';

// Plan Export / Backup Tool — EXPORT phase. buildPlanBackup is a pure read over the real store;
// no mocking needed (it never writes, never touches sync/auth).

describe('buildPlanBackup — plan-only scope', () => {
  it('excludes the sharing/transport config (viewers roster + nextViewerIndex + removedViewers + nostrRelays)', () => {
    useStore.setState({
      viewers: [{ index: 0, pubkeyHex: 'abc123', npub: 'npub1test', label: 'Viewer', tier: 'trusted', keyVersion: 1 }],
      nextViewerIndex: 1, removedViewers: ['def456'], nostrRelays: ['wss://r.example'],
    } as never);

    const backup = buildPlanBackup(useStore.getState());

    expect('viewers' in backup.plan.settings).toBe(false);
    expect('nextViewerIndex' in backup.plan.settings).toBe(false);
    expect('removedViewers' in backup.plan.settings, 'the removed keys').toBe(false);
    expect('nostrRelays' in backup.plan.settings).toBe(false);
    // restore for other suites
    useStore.setState({ viewers: [], nextViewerIndex: 0, removedViewers: [] } as never);
  });

  it('includes a sampling of real plan settings', () => {
    useStore.setState({ income: 7777, creditLine: 22222, cbLtvTriggerPct: 80 } as never);

    const backup = buildPlanBackup(useStore.getState());

    expect(backup.plan.settings.income).toBe(7777);
    expect(backup.plan.settings.creditLine).toBe(22222);
    expect(backup.plan.settings.cbLtvTriggerPct).toBe(80);
  });

  it('includes the full records set (monthlyLog, deletedMonths, dayLog, deletedDayEvents)', () => {
    const entry = { month: 1, btcBought: 0.01, loggedAt: 1000, btcHeld: 0, expensesActual: 3500 } as never;
    const dayEvent = { id: 'd1', date: '2026-06-01', ts: 111, kind: 'draw', amount: 500 } as never;
    useStore.setState({
      monthlyLog: [entry],
      deletedMonths: { 2: 999 },
      dayLog: [dayEvent],
      deletedDayEvents: { d2: 888 },
    } as never);

    const backup = buildPlanBackup(useStore.getState());

    expect(backup.plan.records.monthlyLog).toEqual([entry]);
    expect(backup.plan.records.deletedMonths).toEqual({ 2: 999 });
    expect(backup.plan.records.dayLog).toEqual([dayEvent]);
    expect(backup.plan.records.deletedDayEvents).toEqual({ d2: 888 });
  });

  it('the wrapper has format/schemaVersion/storeVersion/exportedAt/plan', () => {
    const backup = buildPlanBackup(useStore.getState());

    expect(backup.format).toBe('personal-bloc-plan-backup');
    expect(typeof backup.schemaVersion).toBe('number');
    expect(typeof backup.storeVersion).toBe('number');
    expect(typeof backup.exportedAt).toBe('string');
    expect(backup.plan).toBeDefined();
    expect(backup.plan.settings).toBeDefined();
    expect(backup.plan.records).toBeDefined();
  });

  it('⭐ WHEN EACH BALANCE WAS SAID — for each figure with its own date the file carries when this device\'s plan log last said it, and when this device last heard from the others: times, no amounts; a figure the log never said is left out (Restore v1.9)', () => {
    const word = (field: string, ts: number, value: unknown) => ({ id: `${field}-${ts}`, ts, device: 'd', kind: 'set', field, value });
    useStore.setState({ monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, lastPlanEventsSyncAt: 1_700_000_000, planEvents: [
      word('advisorActualBlocBalance', 100, 64000), word('advisorActualBlocBalanceAsOf', 100, '2026-01-05'),
      word('advisorActualBlocBalance', 300, 6000), word('advisorActualBlocBalanceAsOf', 300, '2026-01-01'),   // a deletion set it back to an older day
      word('cbLoanBalance', 200, 300), word('cbLoanBalanceAsOf', 200, '2026-01-03'), word('cbLoanBalanceAsOf', 250, '2026-01-04'),   // its date said again, alone
      word('coldStorageBtc', 150, 0.5), word('coldStorageBtcAsOf', 150, 150),
      word('income', 400, 4000),
    ] } as never);
    const { figureTimes, ...rest } = buildPlanBackup(useStore.getState()).plan;
    expect(figureTimes, 'WHEN EACH BALANCE WAS SAID; the contact to the end of its second, which the copy\'s own stamp rounds down').toEqual({
      said: { advisorActualBlocBalance: 300, cbLoanBalance: 250, coldStorageBtc: 150 }, heard: 1_700_000_001_000,
    });
    expect(Object.keys(rest).sort(), 'WHEN EACH BALANCE WAS SAID the rest of the plan as before').toEqual(['records', 'settings']);
    // An addition, not a new format: the same version, and the validator takes the file with it and without it.
    const file = JSON.parse(JSON.stringify(buildPlanBackup(useStore.getState())));
    const before = structuredClone(file); delete before.plan.figureTimes;
    expect([file.schemaVersion, validatePlanBackup(file).ok, validatePlanBackup(before).ok], 'WHEN EACH BALANCE WAS SAID both are read').toEqual([1, true, true]);
    useStore.setState({ planEvents: [], lastPlanEventsSyncAt: null } as never);
    expect(buildPlanBackup(useStore.getState()).plan.figureTimes, 'WHEN EACH BALANCE WAS SAID an empty log, and never in contact').toEqual({ said: {}, heard: 0 });
    // …but one that was itself restored, and not in touch since, hands on what its backup's device had heard (v1.10).
    useStore.setState({ restoreFollows: { pubkey: null, at: 900, heard: 700, left: {} } } as never);
    expect(buildPlanBackup(useStore.getState()).plan.figureTimes?.heard, 'WHEN EACH BALANCE WAS SAID itself restored').toBe(700);
    useStore.setState({ lastPlanEventsSyncAt: 1_700_000_000 } as never);
    expect(buildPlanBackup(useStore.getState()).plan.figureTimes?.heard, 'WHEN EACH BALANCE WAS SAID in touch since').toBe(1_700_000_001_000);
    useStore.setState({ restoreFollows: null } as never);
  });

  it('excludes device-local/session fields (naturally absent — not in buildSettingsPayload/the records set)', () => {
    useStore.setState({
      devMode: true, viewerMode: true, planDirty: true, initialSettingsPullDone: true, nostrPubkey: 'pk',
    } as never);

    const backup = buildPlanBackup(useStore.getState());

    expect('devMode' in backup.plan.settings).toBe(false);
    expect('viewerMode' in backup.plan.settings).toBe(false);
    expect('planDirty' in backup.plan.settings).toBe(false);
    expect('initialSettingsPullDone' in backup.plan.settings).toBe(false);
    expect('nostrPubkey' in backup.plan.settings).toBe(false);
  });
});
