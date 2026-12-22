import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../lib/database.js';
import {
  incrementUserChatCount,
  getUserChatCount,
  flushTotalChat,
  resetTotalChatPerGroup,
} from '../lib/totalchat.js';
import {
  findUser,
  scheduleLevelUpdate,
  flushLevelUpdates,
  deleteUser,
} from '../lib/users.js';

test('flushTotalChat menampung hitungan di memori lalu menulis ke SQLite saat di-flush', async () => {
  const groupId = '120363000000000001@g.us';
  const userId = '628999000111@s.whatsapp.net';

  // Bersihkan data uji sebelumnya jika ada
  await resetTotalChatPerGroup(groupId);

  // 1. Tambah 3 chat di memori (belum tentu langsung masuk ke tabel totalchat)
  incrementUserChatCount(groupId, userId);
  incrementUserChatCount(groupId, userId);
  incrementUserChatCount(groupId, userId);

  // Getter harus tetap membaca gabungan DB + buffer memori = 3
  assert.equal(getUserChatCount(groupId, userId), 3);

  // Cek langsung ke SQLite SEBELUM flush: barisnya belum ada di DB
  const beforeRow = getDb()
    .prepare('SELECT count FROM totalchat WHERE group_id = ? AND user_id = ?')
    .get(groupId, '628999000111');
  assert.equal(beforeRow, undefined);

  // 2. Jalankan flush -> sekarang harus masuk ke tabel totalchat di SQLite
  flushTotalChat();

  const afterRow = getDb()
    .prepare('SELECT count FROM totalchat WHERE group_id = ? AND user_id = ?')
    .get(groupId, '628999000111');
  assert.equal(afterRow?.count, 3);

  // Bersihkan lagi data percobaan
  await resetTotalChatPerGroup(groupId);
});

test('scheduleLevelUpdate men-buffer level_cache lalu flushLevelUpdates menyimpannya ke SQLite', () => {
  const testJid = '628999000222@s.whatsapp.net';

  // Pastikan user ada lalu ambil docId-nya
  const userTuple = findUser(testJid, 'test-flush');
  assert.ok(Array.isArray(userTuple), 'User uji seharusnya ditemukan/terdaftar');
  const [docId] = userTuple;

  // Jadwalkan update level_cache di buffer (tanpa flush langsung)
  scheduleLevelUpdate(docId, { level: 2, level_cache: 15 }, { flushImmediately: false });

  // Cek langsung ke SQLite SEBELUM flush: level_cache di DB belum berubah jadi 15
  const beforeRow = getDb()
    .prepare('SELECT level, level_cache FROM users WHERE id = ?')
    .get(docId);
  assert.notEqual(beforeRow?.level_cache, 15);

  // Jalankan flush -> sekarang level dan level_cache di SQLite harus berubah
  flushLevelUpdates();

  const afterRow = getDb()
    .prepare('SELECT level, level_cache FROM users WHERE id = ?')
    .get(docId);
  assert.equal(afterRow?.level, 2);
  assert.equal(afterRow?.level_cache, 15);

  // Hapus user dummy agar tabel users tetap bersih
  deleteUser(docId);
});
