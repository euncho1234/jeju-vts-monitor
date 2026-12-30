import fs from 'node:fs';
import path from 'node:path';
import {
  ensureSnapshotDefaults,
  readSeedSnapshot,
  runAutoSyncCycle,
} from '../lib/vtsSyncCore.js';

const livePath = path.resolve(process.env.LIVE_SNAPSHOT_PATH || 'data/liveSnapshot.json');
const backupPath = path.resolve(process.env.BACKUP_SNAPSHOT_PATH || 'data/backup_prev.json');
const force = process.env.FORCE_SYNC === 'true';

let currentSnapshot;
if (fs.existsSync(livePath)) {
  try {
    currentSnapshot = ensureSnapshotDefaults(
      JSON.parse(fs.readFileSync(livePath, 'utf8')),
      process.env,
    );
    console.log(`[sync-all] Loaded existing live snapshot (${currentSnapshot.voyages.length} voyages)`);
  } catch (err) {
    console.warn(`[sync-all] Failed to parse existing live snapshot, falling back to seed: ${err?.message}`);
    currentSnapshot = readSeedSnapshot(process.env);
  }
} else {
  currentSnapshot = readSeedSnapshot(process.env);
  console.log(`[sync-all] Seeded initial snapshot (${currentSnapshot.voyages.length} voyages)`);
}

const { snapshot: updated, backupPayload, changed } = await runAutoSyncCycle({
  snapshot: currentSnapshot,
  force,
  env: process.env,
});

fs.mkdirSync(path.dirname(livePath), { recursive: true });
if (backupPayload) {
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(backupPath, JSON.stringify(backupPayload));
  console.log(`[sync-all] Saved 1-generation pre-merge backup_prev (${backupPayload.voyages?.length || 0} voyages)`);
}
fs.writeFileSync(livePath, JSON.stringify(updated));

const latestObs = updated.dailyObservationLogs?.[0];
const tomorrowKst = new Date(Date.now() + 9 * 60 * 60 * 1000 + 86400000).toISOString().slice(0, 10);
const tomorrowVoyageCount = updated.voyages.filter((v) =>
  String(v.aprtfEtryptDt || '').startsWith(tomorrowKst),
).length;
console.log(
  JSON.stringify(
    {
      ok: true,
      changed,
      voyages: updated.voyages.length,
      tomorrowKst,
      tomorrowVoyageCount,
      portMisAutoOk: updated.portMisAutoSync?.lastOk,
      vsslEtryndLinked: updated.vsslEtryndStatus?.linked,
      vsslEtryndCount: updated.vsslEtryndStatus?.fetchedCount || 0,
      vsslEtryndError: updated.vsslEtryndStatus?.errorMessage || '',
      kmaState: updated.kmaWarningStatus?.state,
      ferryLinked: updated.ferryStatus?.linked,
      tideLinked: updated.tideCurrentStatus?.linked,
      weatherZones: updated.liveSeaConditions?.length || 0,
      mergeGuardStatus: updated.mergeGuardStatus?.status,
      predictionRecords: updated.predictionRecords?.length || 0,
      todayObservation: latestObs
        ? {
            date: latestObs.date,
            syncSuccess: latestObs.syncSuccess,
            syncFail: latestObs.syncFail,
            ferryDisruptedCount: latestObs.ferryDisruptedCount,
          }
        : null,
    },
    null,
    2,
  ),
);
