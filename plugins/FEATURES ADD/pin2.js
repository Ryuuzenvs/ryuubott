//plugins/FEATURES ADD/pin2.js
import axios from "axios";
import config from "../../config.js";
import mess from "../../strings.js";
import { logCustom } from "../../lib/logger.js";
import { isOwner, isPremiumUser } from "../../lib/users.js";

// Fungsi bantuan untuk memberi jeda (mencegah spam/rate-limit WA)
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Fungsi kirim pesan dengan quote
async function sendMessageWithQuote(sock, remoteJid, message, text) {
    await sock.sendMessage(remoteJid, { text }, { quoted: message });
}

// Fungsi utama
async function handle(sock, messageInfo) {
    const { remoteJid, message, content, prefix, command, sender } = messageInfo;

    try {
        const rawQuery = content.trim();

        // Validasi input kosong
        if (!rawQuery) {
            return sendMessageWithQuote(
                sock,
                remoteJid,
                message,
                `_⚠️ Format Penggunaan:_ \n\n_💬 Contoh:_ _*${prefix + command} Zhao Lusi*_ atau _*${prefix + command} fotobunga 5*_`
            );
        }

        // --- PARSING QUERY DAN JUMLAH ---
        let query = rawQuery;
        let requestedCount = 1; // Default 1 gambar

        const parts = rawQuery.split(" ");
        const lastPart = parts[parts.length - 1];

        // Cek apakah argumen terakhir adalah angka
        if (!isNaN(lastPart) && parts.length > 1) {
            requestedCount = parseInt(lastPart, 10);
            query = parts.slice(0, -1).join(" "); // Hapus angka dari kata kunci
        }

        // --- LOGIKA PEMBATASAN ROLE ---
        const isOwnerUser = isOwner(sender);
        const isPremUser = isPremiumUser(sender);

        let maxAllowed = 1; // Batas default free user
        if (isOwnerUser) {
            maxAllowed = 100000000; // Batasi maksimal 20 agar bot tidak hang/spam
        } else if (isPremUser) {
            maxAllowed = 10;
        }

        // Validasi batas jumlah
        if (requestedCount > maxAllowed) {
            const limitMsg = isPremUser
                ? `⭐ Premium User maksimal *${maxAllowed}* gambar.`
                : `👤 Free User maksimal *${maxAllowed}* gambar. Upgrade Premium untuk max 10 gambar.`;
            return sendMessageWithQuote(
                sock,
                remoteJid,
                message,
                `❌ Jumlah melebihi batas.\n\n${limitMsg}`
            );
        }

        // Pastikan minimal 1 gambar
        const max_result = Math.max(1, requestedCount);

        // Tampilkan reaksi loading
        await sock.sendMessage(remoteJid, { react: { text: "⏰", key: message.key } });

        // Tembak API Pinterest
        const response = await axios.get(
            `https://api.siputzx.my.id/api/s/pinterest?query=${encodeURIComponent(query)}`
        );
        const data = response.data;

        // Ambil hasil sesuai jumlah yang diminta
        const results = data?.data?.slice(0, max_result);

        if (!results||results.length === 0) {
            await sock.sendMessage(remoteJid, { react: { text: "❌", key: message.key } });
            return sendMessageWithQuote(sock, remoteJid, message, `❌ Tidak ditemukan hasil untuk: *${query}*`);
        }

        // Filter hanya item yang memiliki image_url
        const validItems = results.filter((item) => item.image_url);

        if (validItems.length === 0) {
            await sock.sendMessage(remoteJid, { react: { text: "❌", key: message.key } });
            return sendMessageWithQuote(sock, remoteJid, message, "❌ Gagal memuat URL gambar.");
        }

        // --- PROSES PENGIRIMAN GAMBAR (SATU PER SATU VIA BUFFER) ---
        let sentCount = 0;

        for (let i = 0; i < validItems.length; i++) {
            const imgUrl = validItems[i].image_url;

            try {
                // Unduh gambar sebagai Buffer agar tidak gagal dimuat oleh server WA
                const imgResponse = await axios.get(imgUrl, {
                    responseType: "arraybuffer",
                    timeout: 15000, // Timeout 15 detik per gambar
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
                    }
                });

                const imageBuffer = Buffer.from(imgResponse.data, "binary");

                // Kirim gambar ke WhatsApp
                await sock.sendMessage(
                    remoteJid,
                    {
                        image: imageBuffer,
                        // Caption hanya dipasang di gambar pertama
                        caption:
                            sentCount === 0
                                ? `${mess.general.success}\n\n🔍 Hasil pencarian: *${query}* (${validItems.length} gambar)`
                                : ""
                    },
                    { quoted: message }
                );

                sentCount++;

                // Beri jeda 1 detik antar gambar jika mengirim lebih dari 1
                if (i < validItems.length - 1) {
                    await delay(1000);
                }
            } catch (imgErr) {
                // Jika 1 URL gambar rusak/gagal diunduh, lewati dan lanjut ke gambar berikutnya
                console.log(`[Pinterest] Gagal mengunduh/mengirim gambar ke-${i + 1}:`, imgErr.message);
            }
        }

        // Cek apakah ada gambar yang berhasil terkirim
        if (sentCount > 0) {
            await sock.sendMessage(remoteJid, { react: { text: "✅", key: message.key } });
        } else {
            await sock.sendMessage(remoteJid, { react: { text: "❌", key: message.key } });
            await sendMessageWithQuote(sock, remoteJid, message, "❌ Semua gambar gagal diunduh dari server Pinterest.");
        }

    } catch (error) {
        console.error("Kesalahan saat memproses perintah Pinterest:", error);
        logCustom("info", content, `ERROR-COMMAND-${command}.txt`);
        await sock.sendMessage(remoteJid, { react: { text: "😭", key: message.key } });
        const errorMessage = `⚠️ Maaf, terjadi kesalahan saat mencari gambar di Pinterest.\n\n*Detail Error:* ${error.message||error}`;
        await sendMessageWithQuote(sock, remoteJid, message, errorMessage);
    }
}

export default {
    handle,
    Commands: ["pin", "pinterest", "pins", "pin2"],
    OnlyPremium: false,
    OnlyOwner: false,
    limitDeduction: 1
};
