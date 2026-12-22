# Panduan Debug Log (`VERBOSE_LOG`) — Panel Docker & PM2 (`ryuubot`)

## 1. Tujuan
Mengurangi spam log di *stdout*/log driver agar hemat disk/TBW SSD pada mode *production* (terutama saat banyak *session* jadibot aktif), sambil tetap menyediakan mode debug cepat saat melacak pesan masuk atau pesan yang terlewat.

## 2. Environment Variable
- `VERBOSE_LOG=1`: mengaktifkan log detail (`[CHAT MASUK]`, `[CHAT BERHENTI]`, `[PESAN DILEWATI]`, dsb.).
- `VERBOSE_LOG=0` atau tidak diset: mode senyap/normal untuk *production* (error kritis tetap dicatat).
- `WRITE_TRACE_FILE=1`: opsional, ikut menulis file log jejak ke disk (hindari saat *production* normal jika ingin menekan *write* SSD).

## 3. Cara Pakai di Panel Sendiri / Docker
- **Saat panel membuat / menjalankan container baru:** sertakan `VERBOSE_LOG=1` pada *environment* container (`docker run -e VERBOSE_LOG=1 ...` atau konfigurasi *env* di panel).
- **Cek status & log container:**
  ```bash
  docker ps -a
  docker logs --tail 100 <nama_atau_id_container>
