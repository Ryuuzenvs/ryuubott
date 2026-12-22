//api_ryuu.js
import express from 'express';
import fs from 'fs';
import path from 'path';
import pino from 'pino';

// Engine Zapo-JS & Modul Native Autoresbot
import './lib/zapo/websocket-polyfill.js';
import { WaClient, fetchLatestWaWebVersion } from 'zapo-js';
import { createSessionStore } from './lib/zapo/store.js';
import { connectToWhatsApp } from './lib/connection.js';
import { updateJadibot, listJadibot } from './lib/jadibot.js';
import { sessions } from './lib/cache.js';
import config from './config.js';

// ==========================================
// ⚙️ CONFIGURATION & DEBUG MODE
// ==========================================
const DEBUG_MODE = true;
const PORT = 30001;
const API_SECRET_KEY = 'RYUU_SECRET_KEY_12345';
const MAX_FREE_SLOTS = 9999;
const PAIRING_TIMEOUT_MS = 25000;

const DB_DIR = './database';
const SESSION_PATH = './session';
const BLACKLIST_PATH = path.join(DB_DIR, 'blacklist.json');
const ADMIN_PATH = path.join(DB_DIR, 'admin.json');

const logger = pino({ level: 'silent' });

const logDebug = (tag, message, data = '') => {
  if (!DEBUG_MODE) return;
  const now = new Date();
  const timeStr =
    now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');
  console.log(`[${timeStr}] [${tag}] ${message}`, data ? data : '');
};

const app = express();
app.use(express.json());

const verifyApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey || apiKey !== API_SECRET_KEY) {
    return res.status(401).json({ status: false, message: 'Unauthorized: Invalid API Key' });
  }
  next();
};

// --- ENDPOINT: Request Pairing Code (Zapo-JS) ---
app.post('/api/jadibot/request-code', verifyApiKey, async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    const senderId = phoneNumber ? String(phoneNumber).replace(/\D/g, '') : '';

    if (senderId.length < 10 || senderId.length > 15) {
      return res
        .status(400)
        .json({ status: false, message: 'Nomor WhatsApp tidak valid (10-15 digit).' });
    }

    logDebug('REQUEST', `Request pairing code untuk: ${senderId}`);

    // 1. Cek Blacklist
    let blacklist = [];
    if (fs.existsSync(BLACKLIST_PATH)) {
      try {
        blacklist = JSON.parse(fs.readFileSync(BLACKLIST_PATH, 'utf-8'));
      } catch {}
    }
    if (blacklist.some((item) => item.phoneNumber === senderId)) {
      return res.status(403).json({ status: false, message: 'Nomor ini ada di blacklist.' });
    }

    // 2. Cek Limit Slot (SQLite jadibot)
    // 2. Cek Limit Slot (SQLite jadibot)
    const currentJadibots = await listJadibot();
    const activeCount = Object.values(currentJadibots).filter((b) => b.status === 'active').length;
    logDebug('SLOT_CHECK', `activeCount=${activeCount} | MAX_FREE_SLOTS=${MAX_FREE_SLOTS} | totalRows=${Object.keys(currentJadibots).length}`);
    if (activeCount >= MAX_FREE_SLOTS) {
      return res.status(429).json({ status: false, message: 'Slot bot gratis saat ini penuh.' });
    }

    // 3. Tutup socket lama di cache jika ada
    const folderKey = `session/${senderId}`;
    if (sessions.has(folderKey)) {
      logDebug('CLEAN', `Closing existing session in cache: ${folderKey}`);
      try {
        const oldSock = sessions.get(folderKey);
        oldSock.ev?.removeAllListeners?.();
        await oldSock.ws?.close?.();
      } catch {}
      sessions.delete(folderKey);
    }

    // 4. Bersihkan folder sesi lama agar pairing mulai dari nol
    const sessionFolder = path.join(process.cwd(), SESSION_PATH, senderId);
    if (fs.existsSync(sessionFolder)) {
      logDebug('CLEAN_DIR', `Removing old session folder: ${sessionFolder}`);
      try {
        fs.rmSync(sessionFolder, { recursive: true, force: true });
      } catch {}
    }
    await fs.promises.mkdir(sessionFolder, { recursive: true });
    await updateJadibot(senderId, 'inactive');

    // 5. Siapkan WaClient Zapo-JS
    let version;
    try {
      const latest = await fetchLatestWaWebVersion({ timeoutMs: 10000 });
      version = latest.version;
    } catch {
      version = undefined;
    }

    const storeSession = createSessionStore(sessionFolder);
    const client = new WaClient(
      {
        store: storeSession,
        sessionId: 'default',
        ...(version ? { version } : {}),
        auth: {
          deviceBrowser: 'chrome',
          deviceOsDisplayName: 'Ubuntu',
        },
        connectTimeoutMs: 30000,
        history: { enabled: false },
        keepAliveIntervalMs: 20000,
      },
      logger,
    );

    let isPaired = false;
    let handedOver = false;

    const handOverToMainEngine = async (reasonTag) => {
      if (handedOver) return;
      handedOver = true;
      logDebug(reasonTag, `[${senderId}] Menyerahkan session ke connectToWhatsApp...`);
      await updateJadibot(senderId, 'active');
      try {
        client.removeAllListeners();
        await client.disconnect().catch(() => {});
      } catch {}
      await connectToWhatsApp(folderKey);
    };

    client.on('auth_paired', () => {
      isPaired = true;
      logDebug('PAIRED', `[${senderId}] Perangkat berhasil ditautkan!`);
    });

    client.on('connection', async (event) => {
      logDebug('LIVE_WS', `[${senderId}] Status: ${event.status} | Reason: ${event.reason || '-'}`);

      if (event.status === 'open') {
        await handOverToMainEngine('SUCCESS');
        return;
      }

      if (event.status === 'close') {
        if (handedOver) return;

        // WhatsApp sering memutus sementara (515 / restart) tepat setelah user input kode
        if (isPaired || event.code === 515) {
          await handOverToMainEngine('RESTART_AFTER_PAIR');
          return;
        }

        if (event.isLogout || event.code === 401) {
          logDebug('LOGOUT', `[${senderId}] Session 401/LoggedOut. Deleting folder.`);
          await updateJadibot(senderId, 'stop');
          try {
            client.removeAllListeners();
            await client.disconnect().catch(() => {});
            fs.rmSync(sessionFolder, { recursive: true, force: true });
          } catch {}
        }
      }
    });

    // 6. Tunggu event 'auth_qr' pertama sebagai tanda server siap menerima requestPairingCode
    const rawCode = await new Promise((resolve, reject) => {
      let requested = false;
      const timer = setTimeout(() => {
        if (!requested) {
          client.disconnect().catch(() => {});
          reject(new Error('Timeout menunggu server WhatsApp siap untuk pairing.'));
        }
      }, PAIRING_TIMEOUT_MS);

      client.on('auth_qr', async () => {
        if (requested) return;
        requested = true;
        clearTimeout(timer);

        const customCode = config.pairing_code || undefined;
        try {
          logDebug('PAIRING', `Requesting pairing code [${customCode || 'AUTO'}]...`);
          const code = await client.auth.requestPairingCode(senderId, undefined, customCode);
          resolve(code);
        } catch (errCustom) {
          logDebug('FALLBACK', `Custom code gagal (${errCustom?.message}), mencoba kode standar...`);
          try {
            const fallbackCode = await client.auth.requestPairingCode(senderId);
            resolve(fallbackCode);
          } catch (errFallback) {
            reject(errFallback);
          }
        }
      });

      client.connect().catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    if (!rawCode) {
      return res
        .status(500)
        .json({ status: false, message: 'Gagal mengambil kode pairing dari WhatsApp.' });
    }

    const formattedCode = rawCode.slice(0, 4) + '-' + rawCode.slice(4);
    logDebug('SUCCESS_CODE', `Pairing Code Generated: ${formattedCode}`);

    return res.status(200).json({
      status: true,
      message: 'Kode pairing berhasil dibuat.',
      data: {
        phoneNumber: senderId,
        pairingCode: formattedCode,
        deviceName: config.pairing_code || 'AUTO',
      },
    });
  } catch (error) {
    logDebug('EXCEPTION', `API Error: ${error.message}`);
    return res.status(500).json({ status: false, message: `Error: ${error.message}` });
  }
});

// --- ADMIN ROUTES ---
app.post('/api/admin/login', verifyApiKey, (req, res) => {
  const { username, password } = req.body;
  if (!fs.existsSync(ADMIN_PATH)) {
    return res.status(500).json({ status: false, message: 'Admin DB not found.' });
  }
  const adminData = JSON.parse(fs.readFileSync(ADMIN_PATH, 'utf-8'));
  if (username === adminData.username && password === adminData.password) {
    return res
      .status(200)
      .json({ status: true, message: 'Login Berhasil', token: 'RYUU_ADMIN_SESSION_TOKEN_OK' });
  }
  return res.status(401).json({ status: false, message: 'Username atau Password Admin salah!' });
});

app.get('/api/admin/blacklist', verifyApiKey, (req, res) => {
  let blacklist = [];
  if (fs.existsSync(BLACKLIST_PATH)) {
    blacklist = JSON.parse(fs.readFileSync(BLACKLIST_PATH, 'utf-8'));
  }
  return res.status(200).json({ status: true, data: blacklist });
});

app.post('/api/admin/blacklist/add', verifyApiKey, (req, res) => {
  const { phoneNumber, reason } = req.body;
  const targetNumber = phoneNumber ? String(phoneNumber).replace(/\D/g, '') : '';
  if (!targetNumber) return res.status(400).json({ status: false, message: 'Nomor HP wajib diisi.' });

  let blacklist = [];
  if (fs.existsSync(BLACKLIST_PATH)) {
    blacklist = JSON.parse(fs.readFileSync(BLACKLIST_PATH, 'utf-8'));
  }
  if (blacklist.some((item) => item.phoneNumber === targetNumber)) {
    return res.status(400).json({ status: false, message: 'Nomor sudah ada di blacklist.' });
  }
  blacklist.push({
    phoneNumber: targetNumber,
    reason: reason || 'Di-ban oleh Admin',
    bannedAt: new Date().toISOString(),
  });
  fs.writeFileSync(BLACKLIST_PATH, JSON.stringify(blacklist, null, 2));
  return res
    .status(200)
    .json({ status: true, message: `Nomor ${targetNumber} berhasil di-blacklist!` });
});

app.post('/api/admin/blacklist/remove', verifyApiKey, (req, res) => {
  const { phoneNumber } = req.body;
  const targetNumber = phoneNumber ? String(phoneNumber).replace(/\D/g, '') : '';
  let blacklist = [];
  if (fs.existsSync(BLACKLIST_PATH)) {
    blacklist = JSON.parse(fs.readFileSync(BLACKLIST_PATH, 'utf-8'));
  }
  const newBlacklist = blacklist.filter((item) => item.phoneNumber !== targetNumber);
  fs.writeFileSync(BLACKLIST_PATH, JSON.stringify(newBlacklist, null, 2));
  return res
    .status(200)
    .json({ status: true, message: `Nomor ${targetNumber} dihapus dari blacklist.` });
});

app.listen(PORT, () => logDebug('SYSTEM', `🚀 API Bot WA (Zapo-JS) Running on Port ${PORT}`));
