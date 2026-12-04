import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir, chmod, rename, unlink } from 'node:fs/promises';
import { resolve, isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function rollingBackup(source, directory, date = new Date()) {
  if (!isAbsolute(directory)) throw new Error('Backup storage must be an absolute private path.');
  const target = join(directory, `${date.getUTCDay()}.sqlite`);
  if (resolve(source) === resolve(target)) throw new Error('Backup cannot replace the active database.');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const temporary = `${target}.${randomUUID()}.tmp`;
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, temporary);
    await chmod(temporary, 0o600);
    const check = new DatabaseSync(temporary);
    try {
      check.exec('PRAGMA journal_mode=DELETE');
      const rows = check.prepare('PRAGMA integrity_check').all();
      if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('Backup integrity check failed.');
    } finally { check.close(); }
    // Replace the weekday slot only after the new snapshot passes verification.
    await rename(temporary, target);
  } finally {
    db.close();
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  return target;
}

export function startRollingBackups(source, directory) {
  let stopped = false;
  let timer;
  async function run() {
    try { await rollingBackup(source, directory); console.log('Daily backup created and integrity verified (seven rotating slots).'); }
    catch (error) { console.error('Daily backup failed:', error.message); }
    if (stopped) return;
    const next = new Date();
    next.setUTCHours(10, 45, 0, 0);
    if (next.getTime() <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
    timer = setTimeout(run, next.getTime() - Date.now());
    timer.unref();
  }
  // Also back up after every deployment/restart, catching up after downtime.
  void run();
  return () => { stopped = true; clearTimeout(timer); };
}
