import test from 'node:test';
import assert from 'node:assert/strict';
import { jejakAktif, chatMasuk, chatBerhenti } from '../lib/trace.js';

test('jejakAktif mengembalikan true saat VERBOSE_LOG=1 dan false saat VERBOSE_LOG=0', () => {
  const prevVerbose = process.env.VERBOSE_LOG;
  try {
    process.env.VERBOSE_LOG = '1';
    assert.equal(jejakAktif(), true);

    process.env.VERBOSE_LOG = '0';
    assert.equal(jejakAktif(), false);
  } finally {
    if (prevVerbose === undefined) {
      delete process.env.VERBOSE_LOG;
    } else {
      process.env.VERBOSE_LOG = prevVerbose;
    }
  }
});

test('chatMasuk dan chatBerhenti tidak melempar error saat dipanggil', () => {
  const prevVerbose = process.env.VERBOSE_LOG;
  try {
    process.env.VERBOSE_LOG = '0';
    assert.doesNotThrow(() => {
      chatMasuk({
        pushName: 'TestUser',
        remoteJid: '120363000000000001@g.us',
        fullText: '.menu',
        id: 'MSG12345678',
      });
      chatBerhenti('filter', 'belum acc', {
        pushName: 'TestUser',
        remoteJid: '120363000000000001@g.us',
        fullText: '.menu',
        id: 'MSG12345678',
      });
    });
  } finally {
    if (prevVerbose === undefined) {
      delete process.env.VERBOSE_LOG;
    } else {
      process.env.VERBOSE_LOG = prevVerbose;
    }
  }
});
