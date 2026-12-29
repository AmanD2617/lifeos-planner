import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectBackup, seal, usage } from '../lib/storage';
import { readBackup, serializeBackup } from '../lib/client';
import { maxBodyBytes } from '../lib/server/validation';

const sample = { jobs: [], days: { '2027-01-01': { memo: 'Résumé 🧭' } } };

test('encrypted export authenticates before restore', async () => {
  const password = 'a test phrase for backups';
  const blob = await seal(sample, password);
  const file = new File([blob], 'sample.lifeos');
  assert.deepEqual(await inspectBackup(file, password), sample);
  await assert.rejects(inspectBackup(file, password + '!'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  bytes[40] ^= 1;
  await assert.rejects(inspectBackup(new File([bytes], 'sample.lifeos'), password));
  assert.ok(usage(sample).bytes > JSON.stringify(sample).length);
});

test('restoring a backup never opts the account into automatic cleanup', () => {
  assert.deepEqual(readBackup(serializeBackup({ ...sample, cleanup: 'auto', trash: [] })), { ...sample, cleanup: 'ask', trash: [] });
});

test('rejects oversize, corrupt, truncated or short-passphrase backups', async () => {
  await assert.rejects(seal(sample, 'too short'));
  await assert.rejects(inspectBackup(new File(['not-json'], 'corrupt.json'), ''));
  await assert.rejects(inspectBackup(new File([new Uint8Array(12)], 'truncated.lifeos'), 'a valid long passphrase'));
  const huge = new File([new Uint8Array(2 * maxBodyBytes + 1)], 'huge.json');
  await assert.rejects(inspectBackup(huge, ''));
});
