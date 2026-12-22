import test from 'node:test';
import assert from 'node:assert/strict';
import spamDetection, { resetSpamState } from '../lib/spamDetection.js';

test('pengirim normal mengembalikan status safe', () => {
  const user = 'test-user-safe@s.whatsapp.net';
  resetSpamState(user);

  const res = spamDetection(user);
  assert.equal(res.status, 'safe');
  assert.equal(res.totalWarnings, 0);
});

test('resetSpamState menghapus warning dan riwayat pengirim', () => {
  const user = 'test-user-reset@s.whatsapp.net';
  resetSpamState(user);

  // Kirim banyak pesan beruntun agar melewati config.SPAM.limit
  let lastRes;
  for (let i = 0; i < 20; i += 1) {
    lastRes = spamDetection(user);
    if (lastRes.status !== 'safe') break;
  }

  assert.notEqual(lastRes.status, 'safe');

  // Setelah di-reset, status kembali safe dan totalWarnings jadi 0
  resetSpamState(user);
  const afterReset = spamDetection(user);
  assert.equal(afterReset.status, 'safe');
  assert.equal(afterReset.totalWarnings, 0);
});
