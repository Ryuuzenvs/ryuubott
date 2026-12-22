//lib/users_ryuu_helper.js
import config from "../config.js";
import { promises as fsp } from "fs";
import { getDb, safeJsonParse, toJson, initDatabase } from "./database.js";

initDatabase();

const ownerDurationJson = "./database/owner_duration.json";
const MS_IN_A_DAY = 24 * 60 * 60 * 1000;

let savingQueueOwnerDurations = Promise.resolve();
let dbOwnerDuration = {}; // { "628xxx": "ISO_DATE_STRING" atau "PERMANENT" }
let dbOwner = [];
const numberIndex = new Map();
let stmtCache = {};

function getStmt(key, sql) {
  if (!stmtCache[key]) {
    stmtCache[key] = getDb().prepare(sql);
  }
  return stmtCache[key];
}

const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");

async function fileExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function loadOwnerDurations() {
  try {
    if (!(await fileExists(ownerDurationJson))) {
      await fsp.writeFile(ownerDurationJson, JSON.stringify({}, null, 2), "utf8");
    }
    const data = await fsp.readFile(ownerDurationJson, "utf8");
    const parsed = JSON.parse(data);
    dbOwnerDuration = parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    console.error("❌ Error loading owner duration file:", error);
    dbOwnerDuration = {};
  }
}

async function saveOwnerDurations() {
  savingQueueOwnerDurations = savingQueueOwnerDurations.then(async () => {
    try {
      await fsp.writeFile(
        ownerDurationJson,
        JSON.stringify(dbOwnerDuration, null, 2),
        "utf8"
      );
    } catch (error) {
      console.error("❌ Error saving owner duration file:", error);
    }
  });
}

function loadOwners() {
  try {
    const rows = getStmt("allOwners", "SELECT number FROM owners").all();
    dbOwner = rows.map((r) => String(r.number));
  } catch (error) {
    console.error("❌ Error loading owners from SQLite:", error);
    dbOwner = [];
  }
}

function parseAliases(row) {
  const aliases = safeJsonParse(row?.aliases, []);
  return Array.isArray(aliases) ? aliases : [];
}

function rowHasNumber(row, number) {
  return parseAliases(row).some((alias) => digitsOf(alias) === number);
}

function indexRow(row) {
  for (const alias of parseAliases(row)) {
    const number = digitsOf(alias);
    if (number && !numberIndex.has(number)) {
      numberIndex.set(number, row.id);
    }
  }
}

function rowToUser(row) {
  if (!row) return null;
  const afkParsed = safeJsonParse(row.afk, { lastchat: 0, alasan: null });
  const paidLimit =
    typeof afkParsed?.paidLimit === "number" ? afkParsed.paidLimit : 0;

  return {
    username: row.username,
    aliases: parseAliases(row),
    money: row.money ?? 0,
    limit: row.limit_count ?? 0,
    paidLimit,
    level_cache: row.level_cache ?? 0,
    level: row.level ?? 1,
    role: row.role || "user",
    achievement: row.achievement || "gamers",
    status: row.status || "active",
    premium: row.premium || undefined,
    afk: {
      lastchat: afkParsed?.lastchat ?? 0,
      alasan: afkParsed?.alasan ?? null,
    },
    birthday: row.birthday || undefined,
    birthYear: row.birth_year || undefined,
    lastBirthdayWish: row.last_birthday_wish || undefined,
    lastClaim: row.last_claim || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function findRowByNumber(number) {
  if (!number) return undefined;

  const cachedId = numberIndex.get(number);
  if (cachedId) {
    const row = getStmt("rowById", "SELECT * FROM users WHERE id = ?").get(cachedId);
    if (row && rowHasNumber(row, number)) return row;
    numberIndex.delete(number);
  }

  const candidates = getStmt(
    "rowsByAliasLike",
    "SELECT * FROM users WHERE aliases LIKE ? ORDER BY rowid"
  ).all(`%${number}%`);

  for (const row of candidates) {
    if (rowHasNumber(row, number)) {
      indexRow(row);
      return row;
    }
  }
  return undefined;
}

function findRowByExactAlias(jid) {
  if (!jid) return undefined;
  const byNumber = findRowByNumber(digitsOf(jid));
  if (byNumber && parseAliases(byNumber).includes(jid)) return byNumber;

  const candidates = getStmt(
    "rowsByAliasLike",
    "SELECT * FROM users WHERE aliases LIKE ? ORDER BY rowid"
  ).all(`%${jid}%`);
  return candidates.find((row) => parseAliases(row).includes(jid));
}

function generateUUID() {
  return (
    "xxxxxxxxyxxxxyxx".replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    }) + Date.now().toString(16)
  );
}

async function readUsers() {
  const rows = getStmt("readAll", "SELECT * FROM users").all();
  const result = {};
  for (const row of rows) {
    result[row.id] = rowToUser(row);
  }
  return result;
}

function addUser(id, userData = {}) {
  try {
    const existing = getStmt("getById", "SELECT id FROM users WHERE id = ?").get(id);
    if (existing) return false;

    const now = new Date().toISOString();
    const afkObj = {
      lastchat: userData?.afk?.lastchat ?? 0,
      alasan: userData?.afk?.alasan ?? null,
      paidLimit: userData?.paidLimit ?? 0,
    };

    getStmt(
      "insertUser",
      `
      INSERT INTO users (
        id, username, aliases, money, limit_count, level_cache, level,
        role, achievement, status, premium, afk, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    ).run(
      id,
      userData.username || `user_${id}`,
      toJson(userData.aliases || [id]),
      userData.money ?? 0,
      userData.limit ?? 0,
      userData.level_cache ?? 0,
      userData.level ?? 1,
      userData.role || "user",
      userData.achievement || "gamers",
      userData.status || "active",
      userData.premium || null,
      toJson(afkObj),
      now,
      now
    );
    return true;
  } catch (error) {
    console.error("❌ Error addUser:", error.message);
    return false;
  }
}

function isUserRegistered(jid) {
  return Boolean(findRowByExactAlias(jid));
}

function findUserByAnyId(jid) {
  const row = findRowByExactAlias(jid);
  return row ? [row.id, rowToUser(row)] : undefined;
}

function findUserByUsername(username) {
  if (!username || typeof username !== "string") return undefined;
  const uname = username.toLowerCase();
  const row = getStmt("byUsername", "SELECT * FROM users WHERE LOWER(username) = ?").get(uname);
  return row ? [row.id, rowToUser(row)] : undefined;
}

function registerUser(jid, username) {
  const uname = String(username || "").toLowerCase();
  const userByUsername = findUserByUsername(uname);
  const userByJid = findUserByAnyId(jid);

  if (!userByUsername) {
    if (!userByJid) {
      const userId = generateUUID();
      const now = new Date().toISOString();
      getStmt(
        "insertUser",
        `
        INSERT INTO users (
          id, username, aliases, money, limit_count, level_cache, level,
          role, achievement, status, premium, afk, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        userId,
        uname,
        toJson([jid]),
        30,
        3,
        0,
        1,
        "user",
        "gamers",
        "active",
        null,
        toJson({ lastchat: 0, alasan: null, paidLimit: 0 }),
        now,
        now
      );
      return userId;
    }
    return "registered";
  }

  const [usernameUserId, usernameUser] = userByUsername;

  if (userByJid) {
    const [jidUserId] = userByJid;
    return jidUserId === usernameUserId ? "registered" : "taken";
  }

  const isLid = String(jid).endsWith("@lid");
  const isWa = String(jid).endsWith("@s.whatsapp.net");
  const hasSameType = usernameUser.aliases.some(
    (existing) =>
      (isLid && String(existing).endsWith("@lid")) ||
      (isWa && String(existing).endsWith("@s.whatsapp.net"))
  );

  if (!hasSameType) {
    const newAliases = [...usernameUser.aliases, jid];
    getStmt("updateAliases", "UPDATE users SET aliases = ?, updated_at = ? WHERE id = ?").run(
      toJson(newAliases),
      new Date().toISOString(),
      usernameUserId
    );
    return "registered";
  }

  return "taken";
}

function updateUser(id, updateData = {}) {
  const cariData = findUser(id);
  if (!cariData) return false;

  const [docId, oldData] = cariData;
  const next = { ...updateData };

  if (next.money !== undefined) next.money = Math.max(0, next.money);
  if (next.limit !== undefined) next.limit = Math.max(0, next.limit);
  if (next.paidLimit !== undefined) next.paidLimit = Math.max(0, next.paidLimit);

  const merged = { ...oldData, ...next };
  const afkPayload = {
    lastchat: merged?.afk?.lastchat ?? 0,
    alasan: merged?.afk?.alasan ?? null,
    paidLimit: merged?.paidLimit ?? 0,
  };

  getStmt(
    "updateUser",
    `
    UPDATE users SET
      username = ?, aliases = ?, money = ?, limit_count = ?,
      level_cache = ?, level = ?, role = ?, achievement = ?,
      status = ?, premium = ?, afk = ?, updated_at = ?
    WHERE id = ?
  `
  ).run(
    merged.username,
    toJson(merged.aliases ?? []),
    merged.money ?? 0,
    merged.limit ?? 0,
    merged.level_cache ?? 0,
    merged.level ?? 1,
    merged.role ?? "user",
    merged.achievement ?? "gamers",
    merged.status ?? "active",
    merged.premium ?? null,
    toJson(afkPayload),
    new Date().toISOString(),
    docId
  );

  return true;
}

function deleteUser(id) {
  const result = getStmt("deleteUser", "DELETE FROM users WHERE id = ?").run(id);
  return result.changes > 0;
}

function findUser(id) {
  if (!id) return null;

  const byUsername = findUserByUsername(String(id));
  if (byUsername) return byUsername;

  const onlyNumber = digitsOf(id);
  if (onlyNumber) {
    const row = findRowByNumber(onlyNumber);
    if (row) return [row.id, rowToUser(row)];
  }

  return null;
}

function isPremiumUser(remoteJid) {
  const dataUsers = findUser(remoteJid);
  if (!dataUsers) return false;

  const [, userData] = dataUsers;
  if (!userData?.premium) return false;

  const premiumDate = new Date(userData.premium);
  return !isNaN(premiumDate.getTime()) && premiumDate > new Date();
}

function getInactiveUsers() {
  const sevenDaysAgo = new Date(Date.now() - 7 * MS_IN_A_DAY).toISOString();
  const rows = getStmt(
    "inactiveUsers",
    "SELECT id, updated_at FROM users WHERE updated_at < ?"
  ).all(sevenDaysAgo);
  return rows.map((row) => ({ id: row.id, updatedAt: row.updated_at }));
}

function getActiveUsers(totalHariSider = 7) {
  const cutoff = new Date(Date.now() - totalHariSider * MS_IN_A_DAY).toISOString();
  const rows = getStmt(
    "activeUsers",
    "SELECT id, updated_at FROM users WHERE updated_at >= ?"
  ).all(cutoff);
  return rows.map((row) => ({ id: row.id, updatedAt: row.updated_at }));
}

async function resetMoney() {
  getStmt("resetMoney", "UPDATE users SET money = 0, updated_at = ?").run(
    new Date().toISOString()
  );
}

function resetMemberOld() {
  const thirtyDaysMs = 30 * MS_IN_A_DAY;
  const cutoff = new Date(Date.now() - thirtyDaysMs).toISOString();
  const result = getStmt("deleteMemberOld", "DELETE FROM users WHERE updated_at < ?").run(
    cutoff
  );
  return result.changes;
}

async function resetLimit() {
  getStmt("resetLimit", "UPDATE users SET limit_count = 10, updated_at = ?").run(
    new Date().toISOString()
  );
}

async function resetLevel() {
  getStmt("resetLevel", "UPDATE users SET level = 0, updated_at = ?").run(
    new Date().toISOString()
  );
}

async function resetUsers() {
  getStmt("deleteAllUsers", "DELETE FROM users").run();
}

async function resetOwners() {
  getStmt("deleteAllOwners", "DELETE FROM owners").run();
  dbOwner = [];
  dbOwnerDuration = {};
  await saveOwnerDurations();
}

function generateAllOwnerIds() {
  try {
    const ownerNumbers = Array.isArray(config?.owner_number) ? config.owner_number : [];
    const now = Date.now();

    const activeDbOwners = dbOwner.filter((num) => {
      const clean = digitsOf(num);
      const duration = dbOwnerDuration[clean] ?? dbOwnerDuration[num];
      if (!duration || duration === "PERMANENT") return true;
      const expTime = new Date(duration).getTime();
      return !isNaN(expTime) && expTime > now;
    });

    const rawIds = [...ownerNumbers, ...activeDbOwners];
    const allIds = new Set();

    for (const raw of rawIds) {
      if (typeof raw !== "string" || !raw.trim()) continue;
      const trimmed = raw.trim();
      const base = trimmed.includes("@") ? trimmed.split("@")[0] : trimmed;
      if (trimmed.includes("@")) allIds.add(trimmed);
      if (base) {
        allIds.add(`${base}@s.whatsapp.net`);
        allIds.add(`${base}@lid`);
      }
    }

    return Array.from(allIds);
  } catch (error) {
    console.error("Error in generateAllOwnerIds:", error);
    return [];
  }
}

function isOwner(remoteJid) {
  if (!remoteJid) return false;
  const ownerIds = generateAllOwnerIds();
  if (ownerIds.includes(remoteJid)) return true;

  const targetNum = digitsOf(remoteJid);
  if (!targetNum) return false;
  return ownerIds.some((id) => digitsOf(id) === targetNum);
}

function listOwner() {
  const now = Date.now();
  return dbOwner.filter((num) => {
    const clean = digitsOf(num);
    const duration = dbOwnerDuration[clean] ?? dbOwnerDuration[num];
    if (!duration || duration === "PERMANENT") return true;
    const expTime = new Date(duration).getTime();
    return !isNaN(expTime) && expTime > now;
  });
}

function listCoreOwner() {
  const list = Array.isArray(config?.owner_number) ? config.owner_number : [];
  return list.map((number) => `${digitsOf(number)}@s.whatsapp.net`);
}

function addOwner(number, durationInput = "PERMANENT") {
  const cleanNumber = digitsOf(number);
  if (!cleanNumber) return false;

  try {
    getStmt("insertOwner", "INSERT OR IGNORE INTO owners (number) VALUES (?)").run(
      cleanNumber
    );
  } catch {
    // abaikan jika sudah ada
  }

  if (!dbOwner.includes(cleanNumber)) {
    dbOwner.push(cleanNumber);
  }

  if (durationInput === "PERMANENT" || !durationInput) {
    dbOwnerDuration[cleanNumber] = "PERMANENT";
  } else {
    const days = parseInt(durationInput, 10);
    if (!isNaN(days) && days > 0) {
      const expiredDate = new Date(Date.now() + days * MS_IN_A_DAY);
      dbOwnerDuration[cleanNumber] = expiredDate.toISOString();
    } else {
      dbOwnerDuration[cleanNumber] = "PERMANENT";
    }
  }

  saveOwnerDurations();
  return true;
}

function delOwner(number) {
  const cleanNumber = digitsOf(number);
  const idx = dbOwner.findIndex((item) => digitsOf(item) === cleanNumber);
  if (idx === -1) return false;

  getStmt("deleteOwner", "DELETE FROM owners WHERE number = ?").run(cleanNumber);
  dbOwner.splice(idx, 1);
  delete dbOwnerDuration[cleanNumber];
  saveOwnerDurations();
  return true;
}

function getOwnerDurationDetails(number) {
  const cleanNumber = digitsOf(number);
  return dbOwnerDuration[cleanNumber] || "PERMANENT";
}

async function saveUsers() {
  // no-op: SQLite menyimpan perubahan secara langsung
}

async function saveOwners() {
  await saveOwnerDurations();
}

const db = new Proxy(
  {},
  {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      const row = getStmt("getById", "SELECT * FROM users WHERE id = ?").get(prop);
      return row ? rowToUser(row) : undefined;
    },
    set(_target, prop, value) {
      if (typeof prop !== "string") return false;
      if (value && typeof value === "object") {
        const existing = getStmt("getById", "SELECT id FROM users WHERE id = ?").get(prop);
        if (existing) {
          updateUser(prop, value);
        } else {
          addUser(prop, value);
        }
      }
      return true;
    },
  }
);

setInterval(saveOwnerDurations, 15 * 1000);
loadOwners();
loadOwnerDurations();

export {
  readUsers,
  addUser,
  updateUser,
  deleteUser,
  findUser,
  getInactiveUsers,
  getActiveUsers,
  isPremiumUser,
  isOwner,
  listOwner,
  listCoreOwner,
  addOwner,
  delOwner,
  saveUsers,
  saveOwners,
  resetUsers,
  resetOwners,
  resetMoney,
  resetLimit,
  resetLevel,
  resetMemberOld,
  registerUser,
  isUserRegistered,
  db,
  dbOwner,
  getOwnerDurationDetails,
  dbOwnerDuration,
};
