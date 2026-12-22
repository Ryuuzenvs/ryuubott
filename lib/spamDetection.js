//lib/spamDetection.js
import config from '../config.js';

const spamLimit = Number(config?.SPAM?.limit) || 5;
const rawCooldownSec = Number(config?.SPAM?.couldown ?? config?.SPAM?.cooldown ?? 5);
const spamCooldownMs = Math.max(1, rawCooldownSec) * 1000;
const maxWarnings = Number(config?.SPAM?.warning) || 3;

// Bersihkan entri idle setelah 30 menit agar Map tidak tumbuh tanpa batas
const IDLE_TTL_MS = 30 * 60 * 1000;

// sender -> { timestamps: number[], warnings: number, lastSeen: number }
const senderStateMap = new Map();

function cleanupStaleSenders(now) {
  for (const [key, state] of senderStateMap.entries()) {
    if (now - state.lastSeen > IDLE_TTL_MS) {
      senderStateMap.delete(key);
    }
  }
}

/**
 * Reset riwayat spam & warning untuk pengirim tertentu (atau semua jika tanpa argumen).
 */
export function resetSpamState(sender) {
  if (!sender) {
    senderStateMap.clear();
    return;
  }
  senderStateMap.delete(sender);
}

/**
 * Evaluasi spam per pengirim.
 * @param {string} sender
 * @returns {{ status: 'safe' | 'warning' | 'blocked', totalWarnings: number }}
 */
export default function spamDetection(sender) {
  if (!sender) {
    return { status: 'safe', totalWarnings: 0 };
  }

  const now = Date.now();
  if (senderStateMap.size > 2000) {
    cleanupStaleSenders(now);
  }

  let state = senderStateMap.get(sender);
  if (!state) {
    state = {
      timestamps: [],
      warnings: 0,
      lastSeen: now,
    };
    senderStateMap.set(sender, state);
  }

  state.lastSeen = now;

  // Buang timestamp di luar jendela cooldown
  state.timestamps = state.timestamps.filter((ts) => now - ts <= spamCooldownMs);
  state.timestamps.push(now);

  if (state.timestamps.length > spamLimit) {
    state.warnings += 1;
    state.timestamps = [];

    if (state.warnings >= maxWarnings) {
      return { status: 'blocked', totalWarnings: state.warnings };
    }

    return { status: 'warning', totalWarnings: state.warnings };
  }

  return { status: 'safe', totalWarnings: state.warnings };
}
