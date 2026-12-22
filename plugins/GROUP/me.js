//plugins/GROUP/me.js
import { findUser, isOwner, isPremiumUser, getOwnerDurationDetails } from "../../lib/users_ryuu_helper.js";
import { getCouple, hitungTotalDurasiCouple } from "../../lib/couple.js";
import config from "../../config.js";

const dbg = (step, data = "") => {
  console.log(`[DBG:ME] ${step}`, data);
};

async function handle(sock, messageInfo) {
  const { remoteJid, message, sender, senderLid, content } = messageInfo;
  dbg("START", { remoteJid, sender, senderLid, content, hasSockSend: typeof sock?.sendMessage });

  let targetJid = sender || senderLid;
  if (content && content.trim()) {
    const cleanInput = content.trim();
    dbg("LOOKUP_INPUT", { cleanInput });
    const targetData = await findUser(cleanInput);
    dbg("LOOKUP_INPUT_RESULT", { found: Boolean(targetData), raw: targetData });
    if (!targetData) {
      dbg("RETURN_NOT_FOUND_INPUT");
      return await sock.sendMessage(
        remoteJid,
        { text: `⚠️ _Pengguna dengan ID/Nomor "${cleanInput}" tidak ditemukan di database._` },
        { quoted: message }
      );
    }
    const [, userDataFound] = targetData;
    if (userDataFound?.aliases && userDataFound.aliases.length > 0) {
      targetJid = userDataFound.aliases[0];
      dbg("USING_ALIAS", { targetJid });
    }
  }

  dbg("LOOKUP_TARGET", { targetJid });
  const dataUsers = await findUser(targetJid);
  dbg("LOOKUP_TARGET_RESULT", { found: Boolean(dataUsers), raw: dataUsers });
  if (!dataUsers) {
    dbg("EARLY_RETURN_NO_DATA_USERS", { targetJid });
    return;
  }

  const [docId, userData] = dataUsers;
  dbg("USER_LOADED", { docId, hasUserData: Boolean(userData), role: userData?.role, premium: userData?.premium });

  const targetNumber = String(targetJid || "").split("@")[0].split(":")[0];
  const ownerConfigList = Array.isArray(config.owner_number) ? config.owner_number : [];
  const isFounder = ownerConfigList.includes(targetNumber);
  const isOwnerUser = isOwner(targetJid);
  const isPrem = isPremiumUser(targetJid);
  dbg("ROLE_CHECK", { targetNumber, isFounder, isOwnerUser, isPrem });

  const role = isFounder
    ? "Founder"
    : isOwnerUser
    ? "Owner"
    : isPrem
    ? "Premium"
    : userData?.role || "Member";

  let premiumStatus = "Tidak Aktif";
  try {
    if (isFounder || isOwnerUser) {
      const ownerDuration = getOwnerDurationDetails(targetNumber);
      dbg("OWNER_DURATION", { ownerDuration });
      if (ownerDuration === "PERMANENT" || isFounder) {
        premiumStatus = "Permanen (Owner)";
      } else if (ownerDuration) {
        const pDate = new Date(ownerDuration);
        premiumStatus =
          pDate.toLocaleDateString("id-ID", {
            year: "numeric",
            month: "long",
            day: "numeric",
          }) + " (Owner)";
      }
    } else if (isPrem && userData?.premium) {
      const pDate = new Date(userData.premium);
      premiumStatus = pDate.toLocaleDateString("id-ID", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    }
  } catch (err) {
    dbg("ERR_PREMIUM_STATUS", err?.message || err);
  }

  let coupleStatus = "Single 😭";
  let coupleDurationText = "";
  let coupleData = null;
  const mentionedJidList = [targetJid].filter(Boolean);

  try {
    const userAliases = Array.isArray(userData?.aliases) && userData.aliases.length > 0
      ? userData.aliases
      : [targetJid];
    dbg("COUPLE_ALIASES", { userAliases });

    for (const alias of userAliases) {
      coupleData = getCouple(alias);
      if (coupleData) break;
    }
    dbg("COUPLE_DATA", { coupleData });

    if (coupleData) {
      const partnerJid =
        coupleData.user1 === targetJid || userAliases.includes(coupleData.user1)
          ? coupleData.user2
          : coupleData.user1;
      const partnerNumber = String(partnerJid || "").split("@")[0].split(":")[0];
      const durasi = hitungTotalDurasiCouple(coupleData.acceptedAt);
      coupleStatus = `Berpacaran dengan @${partnerNumber}`;
      coupleDurationText = durasi;
      if (partnerJid) mentionedJidList.push(partnerJid);
      dbg("COUPLE_PARSED", { partnerJid, durasi });
    }
  } catch (err) {
    dbg("ERR_COUPLE", err?.message || err);
  }

  let teks = "";
  if (isFounder) {
    teks =
      `╔═══════ ೋღ 👑 ღೋ ═══════╗\n       𓆩 *FOUNDER PROFILE* 𓆪\n╚══════════════════════╝\n` +
      `╔═「 ♛ IDENTITY ♛ 」\n║╠➤ Id : ${targetJid || 0}\n╠➤ Level : *∞*\n╠➤ Limit : *∞*\n╠➤ Paid Limit : *∞*\n╠➤ Money : *∞*\n` +
      `║╠═「 ♛ ACCOUNT STATUS ♛ 」\n╠➤ Premium : *∞*\n╠➤ Status : *${coupleStatus}*` +
      (coupleData ? `\n╠➤ Durasi : *${coupleDurationText}* 💕` : ``) +
      `\n║╚══════ ♛ *ROYAL OWNER* ♛ ══════╝`;
  } else if (isOwnerUser) {
    teks =
      `╭━━━ ⋆｡°✩ 💎 ✩°｡⋆ ━━━╮\n        𓆩 *OWNER PROFILE* 𓆪\n╰━━━━━━━━━━━━━━━━━━╯\n` +
      `┌─「 ✦ PERSONAL DATA 」\n│├─ ◈ Id : ${targetJid || 0}\n├─ ◈ Level : *${userData?.level || 0}*\n` +
      `├─ ◈ Limit : *${userData?.limit || 0}*\n├─ ◈ Paid Limit : *${userData?.paidLimit || 0}*\n├─ ◈ Money : *${userData?.money || 0}*\n` +
      `│├─「 ✦ STATUS 」\n├─ ◈ Premium : *${premiumStatus}*\n├─ ◈ Status : *${coupleStatus}*` +
      (coupleData ? `\n├─ ◈ Durasi : *${coupleDurationText}* 💕` : ``) +
      `\n│╰━━━ ✧ *EXCLUSIVE ACCESS* ✧ ━━━╯`;
  } else if (isPrem) {
    teks =
      `꧁༺━━━━━━━━━━━━━━━━༻꧂\n    ✦ *PREMIUM ELITE MEMBER* ✦\n╭━━━♛━━━━━━━━━━━━♛━━━╮\n` +
      `┃┃  ♜ Id      : ${targetJid || 0}\n┃  ♜ Level   : *${userData?.level || 0}*\n┃  ♜ Limit   : *∞*\n` +
      `┃  ♜ Paid    : *${userData?.paidLimit || 0}*\n┃  ♜ Money   : *${userData?.money || 0}*\n` +
      `┃  ♜ Premium : *${premiumStatus}*\n┃  ♜ Status  : *${coupleStatus}*` +
      (coupleData ? `\n┃  ♜ Durasi  : *${coupleDurationText}* 💕` : ``) +
      `\n┃╰━━━♛━━━━━━━━━━━━♛━━━╯\n꧁༺━━━━━━━━━━━━━━━━༻꧂`;
  } else {
    teks =
      `╭─── _*PROFILE INFO*_ ├────├──\n│ Id : ${targetJid || 0}\n│ Level : *${userData?.level || 0}*\n` +
      `│ Limit : *${userData?.limit || 0}*\n│ Paid Limit : *${userData?.paidLimit || 0}*\n│ Money : *${userData?.money || 0}*\n` +
      `│ Role : *${role}*\n│ Premium : *${premiumStatus}*\n│ Status : *${coupleStatus}*` +
      (coupleData ? `\n│ Durasi : *${coupleDurationText}* 💕` : ``) +
      `\n│├────╰────────────────────────`;
  }

  dbg("BEFORE_SEND", { remoteJid, teksLength: teks.trim().length, mentionedJidList });

  try {
    const sent = await sock.sendMessage(
      remoteJid,
      {
        text: teks.trim(),
        mentions: mentionedJidList,
        contextInfo: {
          mentionedJid: mentionedJidList,
        },
      },
      { quoted: message }
    );
    dbg("SEND_SUCCESS", { sentId: sent?.key?.id || null });
  } catch (err) {
    dbg("SEND_FAILED", { message: err?.message || err, stack: err?.stack });
  }
}

export default {
  handle,
  Commands: ["me", "limit", "profile"],
  OnlyPremium: false,
  OnlyOwner: false,
};
