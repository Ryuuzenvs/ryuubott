//plugins/menu.js
// plugins/menu.js

import menuProxy, { loadMenuOnce } from '../database/menu.js';
import config from '../config.js';

import { readFileAsBuffer } from '../lib/fileHelper.js';

import { reply, style, getCurrentDate, readMore } from '../lib/utils.js';

import { isOwner, isPremiumUser } from '../lib/users.js';

import fs from 'fs/promises';
import path from 'path';

/* =========================
   CONFIG
========================= */

const GROUP_LINK = 'https://www.whatsapp.com/channel/0029VaDSRuf05MUekJbazP1D';

const highlight_info = `*.qrisryuu* QRIS RYUU HANYA ADA DISINI
*.owner* UNTUK MENGHUBUNGI OWNER
*.harga* UNTUK MELIHAT HARGA PRODUK
*.role* UNTUK MELIHAT DETAIL ROLE
*.rules* UNTUK MELIHAT RULES
*.benefitbot* UNTUK MELIHAT KEUNTUNGAN`

const CH_LINK = 'https://www.whatsapp.com/channel/0029Vb7oxTuL7UVQhN3bDC1B';

const ENABLE_MENU_AUDIO = false;

const MENU_MEDIA_FILE = '@assets/allmenu.jpg';

const AUDIO_PATH = path.join(process.cwd(), 'database', 'audio');

const AUDIO_FILES = {
  pagi: 'pagi.opus',
  siang: 'siang.opus',
  sore: 'sore.opus',
  petang: 'petang.opus',
  malam: 'malam.opus',
};

/* =========================
   USER ROLE
========================= */

function getUserRole(sender) {
  if (isOwner(sender)) {
    return 'Owner';
  }

  if (isPremiumUser(sender)) {
    return 'Premium';
  }

  return 'User';
}

/* =========================
   GREETING AUDIO
========================= */

function getGreetingFile() {
  const now = new Date();
  const wibHours = (now.getUTCHours() + 7) % 24;

  if (wibHours >= 5 && wibHours <= 10) return AUDIO_FILES.pagi;
  if (wibHours >= 11 && wibHours < 15) return AUDIO_FILES.siang;
  if (wibHours >= 15 && wibHours <= 18) return AUDIO_FILES.sore;
  if (wibHours > 18 && wibHours <= 19) return AUDIO_FILES.petang;

  return AUDIO_FILES.malam;
}

async function getGreetingAudio() {
  try {
    const file = getGreetingFile();
    return await fs.readFile(path.join(AUDIO_PATH, file));
  } catch (err) {
    console.error('Error reading audio:', err);
    return null;
  }
}

/* =========================
   MENU FORMAT
========================= */

function formatMenu(title, items) {
  const formattedItems = items.map((item) => {
    if (typeof item === 'string') {
      return `┣⌬ ${style(item)}`;
    }

    if (typeof item === 'object' && item.command && item.description) {
      return `┣⌬ ${style(`${item.command} ${item.description}`)}`;
    }

    return '┣⌬ [Invalid item]';
  });

  return (
    `┏━『 *${style(String(title || '').toUpperCase())}* 』\n` +
    `┃\n` +
    `${formattedItems.join('\n')}\n` +
    `┗━━━━━━━◧`
  );
}

function buildMainMenu(menuData) {
  const daftarKategori = Object.keys(menuData)
    .map((key) => `┣⌬ ${style(key)}`)
    .join('\n');

  const body =
    `┏━『 *${style('MENU UTAMA')}* 』\n` +
    `┃\n` +
    `${daftarKategori}\n` +
    `┗━━━━━━━◧\n` +
`
${style(highlight_info)}
\n` +
    `_${style('Ketik nama kategori untuk melihat isinya.')}_\n` +
    `_${style('Contoh: .menu ai atau .allmenu untuk menampilkan semua menu')}_`;

  // Link tetap di baris terpisah & di luar style() agar tidak hilang dan bisa diklik
  return `📢 ${style('Saluran')}:\n${CH_LINK}\n\n${body}`
}

function buildAllMenu(pushName, roleUser, date, menuData) {
  const headerInfo =
    `╭─────────────\n` +
    `│ ${style('Name')}   : *${style(pushName || 'Unknown')}*\n` +
    `│ ${style('Status')} : *${style(roleUser)}*\n` +
    `│ ${style('Date')}   : *${style(date)}*\n` +
    `├────\n` +
    `╰──────────────`;

  const sections = Object.keys(menuData)
    .map((key) => formatMenu(key, menuData[key]))
    .join('\n\n');

  return `${headerInfo}\n\n${readMore()}\n\n${sections}`;
}

/* =========================
   SEND AUDIO
========================= */

async function sendMenuAudio(sock, jid, quoted) {
  if (!ENABLE_MENU_AUDIO) return;

  const audio = await getGreetingAudio();
  if (!audio) return;

  await sock.sendMessage(
    jid,
    {
      audio,
      mimetype: 'audio/mp4',
      ptt: true,
    },
    {
      quoted,
    },
  );
}

/* =========================
   MAIN HANDLER
========================= */

async function handle(sock, messageInfo) {
  const { m, remoteJid, pushName, senderLid, content, command, message } = messageInfo;

  const roleUser = getUserRole(senderLid);
  const date = getCurrentDate();
  const category = (content || '').trim().toLowerCase();
  const menuData = await loadMenuOnce();

  let result;

  if (category && menuData[category]) {
    const response = formatMenu(category, menuData[category]);
    result = await reply(m, response);
  } else if (command === 'menu') {
    const response = buildMainMenu(menuData);
    result = await reply(m, response);
  } else if (command === 'allmenu') {
    const response = buildAllMenu(pushName, roleUser, date, menuData);
    const buffer = await readFileAsBuffer(MENU_MEDIA_FILE);

    const caption =
      `\n${response}\n\n` +
      `──────────────────\n` +
      `📢 SALURAN:\n` +
      `${CH_LINK}\n`;

    const msg = { caption };
    const lowerFile = MENU_MEDIA_FILE.toLowerCase();

    if (lowerFile.endsWith('.mp4')) {
      msg.video = buffer;
    } else if (lowerFile.endsWith('.gif')) {
      msg.video = buffer;
      msg.gifPlayback = true;
    } else {
      msg.image = buffer;
    }

    result = await sock.sendMessage(remoteJid, msg, {
      quoted: message,
    });
  }

  if (command === 'allmenu' || (command === 'menu' && !category)) {
    await sendMenuAudio(sock, remoteJid, result);
  }
}

/* =========================
   EXPORT
========================= */

export default {
  Commands: ['menu', 'allmenu'],
  OnlyPremium: false,
  OnlyOwner: false,
  handle,
};
