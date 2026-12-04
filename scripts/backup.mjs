import { DatabaseSync, backup } from 'node:sqlite';
import { resolve, dirname } from 'node:path';
import { mkdirSync, existsSync, chmodSync } from 'node:fs';

const destination=process.argv[2];
if (!destination) throw new Error('Provide the path for a new backup file.');
const source=resolve(process.env.NEXBIZOS_DATA_DIR || '.data','nexbizos.sqlite');
const target=resolve(destination);
if (source===target || existsSync(target)) throw new Error('Choose a new backup path.');
mkdirSync(dirname(target),{recursive:true,mode:0o700});
const database=new DatabaseSync(source,{readOnly:true});
try { await backup(database,target); }
finally { database.close(); }
chmodSync(target,0o600);
const restored=new DatabaseSync(target);
try {
  restored.exec('PRAGMA journal_mode=DELETE');
  const result=restored.prepare('PRAGMA integrity_check').all();
  if (result.length!==1 || result[0].integrity_check!=='ok') throw new Error('Backup integrity check failed.');
  console.log('Database backup created and verified.');
} finally { restored.close(); }
