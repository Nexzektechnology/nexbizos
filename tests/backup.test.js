import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rollingBackup } from '../scripts/rolling-backup.mjs';

test('daily rotation keeps seven consistent, restorable snapshots while WAL database is live', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nexbizos-backup-'));
  const source = join(root, 'source.sqlite');
  const backups = join(root, 'backups');
  const db = new DatabaseSync(source);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sales(id INTEGER PRIMARY KEY,amount INTEGER)');
  try {
    for (let day = 0; day < 8; day++) {
      db.prepare('INSERT INTO sales VALUES(?,?)').run(day, 10000);
      const target = await rollingBackup(source, backups, new Date(Date.UTC(2026, 11, 4 + day)));
      const restored = new DatabaseSync(target, { readOnly: true });
      try {
        assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM sales').get().count, day + 1);
        assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      } finally { restored.close(); }
    }
    assert.equal(readdirSync(backups).length, 7);
    assert.equal(db.prepare('SELECT SUM(amount) AS amount FROM sales').get().amount, 80000);
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});
