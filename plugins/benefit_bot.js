//plugins/benefit_bot.js
import { sendMessageWithMention } from "../lib/utils.js";

async function handle(sock, messageInfo) {
  const { remoteJid, message, sender, senderType } = messageInfo;

  const benefitText = `
*DETAIL BENEFIT BOT WA*

1. *V1 (Ryuu Server)*: Gabung server, aturan & akses ikut pihak ryuu.
2. *V2 (Server Private)*: Server sendiri, fitur standar .
3. *V3 (Server Private + Server Private2)*: Server sendiri + aktif 30 hari non-stop, fitur standar.
4. *V4 (Server Private + full fitur)*: Server sendiri + dapat apikey (akses full fitur).
5. *V5 (Server Private2 + full fitur)*: Server sendiri + aktif 30 hari non-stop + apikey (akses full fitur).

📌 *CUSTOM FITUR*
- Request tambah atau modifikasi fitur khusus sesuai dengan kebutuhanmu.
- Sistem pengerjaan langsung disesuaikan dengan script bot yang digunakan.
- Harga menyesuaikan dengan tingkat kesulitan fitur yang diminta.

*─── [ CATATAN ] ───*
- Patuhi *.rules* yang berlaku agar benefit tidak hangus.
- Konsultasi lebih lanjut? Ketik *.owner*

_Hai @${sender.split("@")[0]}, pilih paket yang sesuai kebutuhanmu!_
`;

  await sendMessageWithMention(
    sock,
    remoteJid,
    benefitText.trim(),
    message,
    senderType
  );
}

export default {
  handle,
  Commands: ["benefitbot"],
  OnlyPremium: false,
  OnlyOwner: false,
};

