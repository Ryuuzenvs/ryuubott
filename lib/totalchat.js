//lib/totalchat.js
/**
 * lib/totalchat.js - Manajemen Total Chat menggunakan SQLite + In-Memory Batching
 *
 * Mengurangi SQLite WAL write per pesan dengan menampung delta hitungan di Map
 * dan me-flush secara berkala atau saat shutdown.
 */

import { getDb, initDatabase } from './database.js';

initDatabase();

const FLUSH_INTERVAL_MS = 15 * 60 * 1000; // 900_000 ms = 15 menit

// Key: `${groupId}::${bareUserId}` -> { groupId, userId, delta }
const pendingChatMap = new Map();
let stmtCache = {};
let flushTimer = null;

function bareNumber(nilai) {
  if (typeof nilai !== 'string' || !nilai) return null;
  const depan = nilai.split('@')[0].split(':')[0];
  return depan || null;
}

function getToday() {
  return new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function getStmt(key, sql) {
  if (!stmtCache[key]) {
    stmtCache[key] = getDb().prepare(sql);
  }
  return stmtCache[key];
}

function makeMapKey(groupId, userId) {
  const normalizedUser = bareNumber(userId) || userId;
  return {
    normalizedUser,
    mapKey: `${groupId}::${normalizedUser}`,
  };
}

/**
 * Flush seluruh delta chat yang masih tertahan di memori ke SQLite.
 */
function flushTotalChat() {
  if (pendingChatMap.size === 0) return 0;

  const entries = Array.from(pendingChatMap.values());
  pendingChatMap.clear();

  const db = getDb();
  const today = getToday();

  const getChatStmt = getStmt(
    'getChat',
    'SELECT * FROM totalchat WHERE group_id = ? AND user_id = ?',
  );
  const incChatStmt = getStmt(
    'incrementChat',
    'UPDATE totalchat SET count = count + ? WHERE group_id = ? AND user_id = ?',
  );
  const insChatStmt = getStmt(
    'insertChat',
    'INSERT INTO totalchat (group_id, user_id, count, created_at) VALUES (?, ?, ?, ?)',
  );

  const tx = db.transaction((items) => {
    for (const item of items) {
      if (!item.delta || item.delta <= 0) continue;
      const existing = getChatStmt.get(item.groupId, item.userId);
      if (existing) {
        incChatStmt.run(item.delta, item.groupId, item.userId);
      } else {
        insChatStmt.run(item.groupId, item.userId, item.delta, today);
      }
    }
  });

  try {
    tx(entries);
    return entries.length;
  } catch (err) {
    // Kembalikan delta ke Map jika transaksi gagal agar tidak hilang
    for (const item of entries) {
      const { mapKey } = makeMapKey(item.groupId, item.userId);
      const prev = pendingChatMap.get(mapKey);
      if (prev) {
        prev.delta += item.delta;
      } else {
        pendingChatMap.set(mapKey, { ...item });
      }
    }
    console.error('❌ Error flushTotalChat:', err.message);
    return 0;
  }
}

function startFlushTimer() {
  if (flushTimer) return;
  flushTimer = setInterval(() => {
    flushTotalChat();
  }, FLUSH_INTERVAL_MS);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
}

startFlushTimer();

/**
 * Tambah jumlah chat pengguna dalam grup (di-buffer di memori).
 */
function incrementUserChatCount(groupId, userId) {
  if (!groupId || !userId) return;
  const { normalizedUser, mapKey } = makeMapKey(groupId, userId);

  const current = pendingChatMap.get(mapKey);
  if (current) {
    current.delta += 1;
  } else {
    pendingChatMap.set(mapKey, {
      groupId,
      userId: normalizedUser,
      delta: 1,
    });
  }
}

/**
 * Dapatkan jumlah chat pengguna dalam grup (DB + pending buffer).
 */
function getUserChatCount(groupId, userId) {
  const { normalizedUser, mapKey } = makeMapKey(groupId, userId);
  const row = getStmt(
    'getChat',
    'SELECT * FROM totalchat WHERE group_id = ? AND user_id = ?',
  ).get(groupId, normalizedUser);

  const dbCount = row ? row.count : 0;
  const pendingDelta = pendingChatMap.get(mapKey)?.delta || 0;
  return dbCount + pendingDelta;
}

/**
 * Dapatkan total chat semua pengguna dalam grup (DB + pending buffer).
 */
function getTotalChatPerGroup(groupId) {
  const rows = getStmt(
    'getChatByGroup',
    'SELECT * FROM totalchat WHERE group_id = ?',
  ).all(groupId);

  const result = {};
  for (const row of rows) {
    const key = bareNumber(row.user_id) || row.user_id;
    result[key] = (result[key] || 0) + row.count;
  }

  for (const item of pendingChatMap.values()) {
    if (item.groupId === groupId && item.delta > 0) {
      const key = bareNumber(item.userId) || item.userId;
      result[key] = (result[key] || 0) + item.delta;
    }
  }

  return result;
}

/**
 * Reset total chat dalam grup tertentu (termasuk buffer pending di grup tersebut).
 */
async function resetTotalChatPerGroup(groupId) {
  for (const [mapKey, item] of pendingChatMap.entries()) {
    if (item.groupId === groupId) {
      pendingChatMap.delete(mapKey);
    }
  }
  const result = getStmt('deleteChatByGroup', 'DELETE FROM totalchat WHERE group_id = ?').run(
    groupId,
  );
  return result.changes > 0;
}

/**
 * Reset total chat seluruh grup (termasuk seluruh buffer pending).
 */
async function resetAllTotalChat() {
  pendingChatMap.clear();
  getStmt('deleteAllChat', 'DELETE FROM totalchat').run();
}

export {
  incrementUserChatCount,
  getUserChatCount,
  getTotalChatPerGroup,
  resetTotalChatPerGroup,
  resetAllTotalChat,
  flushTotalChat,
};
