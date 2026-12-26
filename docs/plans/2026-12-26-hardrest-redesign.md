# Planning hardrest-ai-agent

Tanggal: 2026-12-26
Repo: a08823021/hardrest-ai-agent
Keadaan awal: main ac05387, 1 commit, 1 contributor, CI sukses

## Fakta awal

- Commit terakhir sumber adalah 2026-09-03.
- Hari ini adalah 2026-12-26.
- Selisih waktu adalah 3 bulan 23 hari.
- Versi paket adalah 0.2.3.
- Repo punya 99 file.
- Kode sumber punya 6.804 baris TypeScript.
- Tes punya 189 kasus.
- Produk ini adalah agen coding CLI dan TUI.
- Produk ini tidak punya web UI.
- Produk ini tidak punya server backend.
- Kata backend dalam plan ini berarti inti agen, provider, tool, sesi, dan sandbox.

## Tujuan

1. Perbaiki semua bagian usang.
2. Naik fitur agen.
3. Desain ulang UI dan UX terminal.
4. Desain ulang arsitektur inti.
5. Jaga batas keamanan workspace.
6. Jaga file LICENSE MIT tetap utuh.

## Bukan tujuan

1. Buat web UI pada fase awal.
2. Tiru semua fitur agen besar.
3. Klaim provider baru tanpa tes live.
4. Hapus atribusi lisensi.
5. Ubah semua kode dalam satu commit besar.

## Temuan usang

Angka versi baru saya cek pada 2026-12-26.

| Bagian | Versi sekarang | Versi terbaru | Risiko |
|---|---|---|---|
| openai | 4.104.0 | 7.82.1 | Beda 3 versi major |
| dotenv | 16.6.1 | 18.0.10 | Beda 2 versi major |
| chalk | 5.6.2 | 6.0.1 | Beda 1 versi major |
| typescript | 5.9.3 | 7.1.2 | Beda 2 versi major |
| vitest | 4.1.10 | 5.1.2 | Beda 1 versi major |
| tsx | 4.22.4 | 4.23.16 | Naik minor |
| ignore | 7.0.6 | 7.0.18 | Naik patch |
| re2js | 2.8.6 | 2.13.1 | Naik minor |

Temuan lain:

- `@types/node` masih seri 20.
- Mesin Node yang didukung adalah 22 dan 24.
- Tipe Node tidak cocok dengan mesin Node.
- Workflow CI masih pakai actions seri 4.
- Workflow publish sudah pakai actions seri 6.
- Nama paket masih `@sudotsu/opend-ai`.
- URL repo dalam paket masih arah repo lama.
- Nama bin masih `opend` dan `opend-ai`.
- Nama env masih seri `VENICE_*`.
- Nama file config masih `.opendrc`.
- Model bawaan masih model lama dari config.
- Verifikasi live Venice belum selesai.
- Verifikasi live Ollama belum selesai.
- Provider generik masih status eksperimen.
- Windows asli belum punya sandbox aman.
- File `src/agent.ts` punya 842 baris.
- File `src/index.ts` punya 740 baris.
- File `src/tools.ts` punya 645 baris.
- Tiga file itu pegang terlalu banyak tugas.
- Repo belum punya lint.
- Repo belum punya format kode otomatis.
- Repo belum punya bot update dependensi.
- UI belum punya salin jawaban.
- UI belum punya palet perintah.
- UI belum punya render markdown penuh.
- UI belum dukung `NO_COLOR`.
- Agen belum dukung MCP.
- Agen belum dukung tool paralel.
- Agen belum dukung subagent.
- Agen belum dukung gambar.
- Agen belum baca aturan proyek seperti `AGENTS.md` secara bawaan.

## Fase 0: Keputusan pemilik

Fase ini perlu keputusan Rosyid.
Fase ini blokir fase lain.

Keputusan:

1. Nama produk tetap `opend-ai` atau ganti `hardrest`.
2. Nama bin tetap `opend` atau ganti `hardrest`.
3. Nama paket npm tetap atau ganti scope baru.
4. Provider utama tetap Venice atau ganti provider lain.
5. Model bawaan tetap atau ganti model baru.
6. Target OS utama Linux saja atau Linux, macOS, dan Windows.
7. Versi rilis target 0.3.0 atau 1.0.0.

Kriteria selesai:

- Semua keputusan tercatat dalam file keputusan.
- Nama produk, bin, paket, env, dan config punya peta ganti nama.
- Nama lama punya masa transisi yang jelas.

## Fase 1: Fondasi dan bagian usang

Prioritas: P0.
Ukuran: sedang.

Tugas:

1. Naik dependensi patch dan minor dulu.
2. Jalan tes setelah tiap naik dependensi.
3. Naik `openai` per versi major.
4. Perbaiki API provider setelah tiap naik major.
5. Naik `dotenv` dan `chalk` per versi major.
6. Naik `typescript` dan `vitest` per versi major.
7. Samakan `@types/node` dengan Node 22 dan 24.
8. Uji Node 26 sebelum dukung Node 26.
9. Naik actions CI ke seri 6.
10. Tambah lint.
11. Tambah format kode.
12. Tambah bot update dependensi.
13. Tambah audit keamanan dependensi dalam CI.
14. Perbaiki nama paket, URL repo, dan metadata repo.
15. Perbaiki README, banner, dan contoh config.
16. Hapus rujukan repo lama yang tidak perlu.
17. Jaga atribusi LICENSE tetap utuh.

Kriteria selesai:

- Semua dependensi ada pada versi target.
- Tes 189 kasus tetap lulus.
- Tes baru untuk API baru lulus.
- CI lulus pada Linux dan Windows.
- CI lulus pada Node 22 dan 24.
- Audit dependensi tidak punya temuan tinggi.
- Paket hasil build bisa pasang dan jalan.

## Fase 2: Desain ulang backend

Prioritas: P0.
Ukuran: besar.

Arsitektur target:

```text
src/
  core/       loop agen, keadaan, peristiwa, batas putaran
  provider/   Venice, Ollama, OpenAI-compatible, mock
  tools/      file, perintah, cari, izin, sandbox
  session/    simpan, muat, cari, ekspor, hapus
  context/    riwayat, ringkasan, aturan proyek, memori
  ui/         TUI, render, input, persetujuan, status
  cli/        argumen, perintah, mode exec
```

Tugas:

1. Pisah `agent.ts` jadi loop inti dan layanan provider.
2. Pisah `index.ts` jadi CLI dan UI.
3. Pisah `tools.ts` per jenis tool.
4. Buat tipe peristiwa agen yang jelas.
5. UI hanya baca peristiwa dari inti.
6. Inti tidak tulis langsung ke terminal.
7. Buat antarmuka provider yang sama untuk semua provider.
8. Tambah batas waktu dan coba ulang per provider.
9. Tambah tangani batas laju provider.
10. Tambah tool paralel untuk tool baca saja.
11. Jaga tool tulis tetap urut dan perlu izin.
12. Tambah pengendali konvergensi dari catatan handoff lama.
13. Catat mutasi gagal sebagai belum terpasang.
14. Wajib verifikasi file setelah mutasi.
15. Tambah titik cek ulang pada putaran ke-8.
16. Turun batas putaran bawaan dari 50 ke kisaran 20 sampai 24.
17. Baca `AGENTS.md` proyek secara bawaan.
18. Tambah memori proyek yang bisa pengguna lihat dan hapus.
19. Ganti checkpoint salin folder jadi checkpoint berbasis git bila aman.
20. Tambah sandbox macOS.
21. Tambah jalan aman untuk Windows atau nyatakan batas itu jelas.
22. Tambah klien MCP setelah inti stabil.
23. Tambah subagent setelah MCP dan izin stabil.

Kriteria selesai:

- Tidak ada file inti di atas 400 baris tanpa alasan tertulis.
- Tes unit tutup loop, provider, tool, dan sesi.
- Tes integrasi mock provider lulus.
- Mutasi gagal tidak pernah tampil sebagai sukses.
- Sandbox gagal tertutup bila alat sandbox tidak ada.
- Pengguna bisa lihat provider, workspace, dan izin aktif.

## Fase 3: Naik fitur

Prioritas: P1.
Ukuran: besar.

Fitur target:

1. Lanjut sesi terakhir dengan satu perintah.
2. Cari sesi lama.
3. Ekspor sesi ke markdown.
4. Ganti model dalam sesi.
5. Ganti provider dalam sesi.
6. Lihat biaya dan token secara langsung.
7. Lihat diff sebelum dan sesudah tugas.
8. Batal tugas dengan aman.
9. Ulang tugas terakhir.
10. Simpan perintah favorit.
11. Dukung lampiran gambar bila model dukung gambar.
12. Dukung tool MCP dari server pilihan pengguna.
13. Dukung subagent untuk tugas baca dan riset.
14. Dukung worktree git untuk tugas terpisah.
15. Mode rencana: agen buat rencana, pengguna setuju, agen jalan.
16. Mode tinjau: agen hanya baca dan beri temuan.
17. Perintah doctor untuk cek config, provider, dan sandbox.

Kriteria selesai:

- Tiap fitur punya tes.
- Tiap fitur punya teks bantuan.
- Tiap fitur tampil dalam README.
- Fitur tulis tetap perlu izin pengguna.
- Fitur baru tidak buka akses keluar workspace.

## Fase 4: Desain ulang UI dan UX

Prioritas: P1.
Ukuran: besar.

Tata letak target:

```text
┌ status: model · provider · workspace · izin · token · biaya ┐
│ riwayat chat dan hasil tool                                  │
│ blok pikir bisa lipat dan buka                               │
│ kartu tool: nama, argumen ringkas, keadaan, durasi           │
│ kartu izin: diff, risiko, pilihan tombol                     │
├ input multi-baris dengan petunjuk perintah                   ┤
└ petunjuk tombol: kirim, batal, salin, bantuan                ┘
```

Tugas:

1. Buat bilah status tetap.
2. Tampil model, provider, workspace, dan mode izin.
3. Tampil token, biaya, dan durasi tugas.
4. Buat palet perintah dengan tombol `/`.
5. Tambah lengkapi otomatis nama perintah dan path file.
6. Tambah riwayat input dan cari riwayat.
7. Tambah input multi-baris yang jelas.
8. Render markdown: judul, daftar, tabel, tautan, dan blok kode.
9. Tambah tombol salin jawaban terakhir.
10. Tambah tombol salin blok kode.
11. Tambah label bahasa pada blok kode.
12. Tampil diff dengan warna tambah dan hapus.
13. Kartu izin punya pilihan setuju, tolak, setuju selalu, dan ubah.
14. Tampil alasan izin dalam bahasa sederhana.
15. Blok pikir bisa lipat, buka, dan sembunyi.
16. Hasil tool panjang bisa lipat dan buka.
17. Tambah cap waktu tiap pesan.
18. Tambah keadaan kosong yang jelas.
19. Tambah keadaan galat dengan langkah perbaiki.
20. Tangani ubah ukuran terminal tanpa rusak tata letak.
21. Dukung `NO_COLOR`.
22. Dukung mode teks polos untuk pembaca layar.
23. Dukung kurangi gerak untuk spinner.
24. Jaga target tombol dan petunjuk tetap terbaca pada terminal sempit.
25. Hapus emoji dari UI.
26. Pakai ikon teks yang konsisten.

Kriteria selesai:

- Pengguna baru bisa jalan tugas pertama tanpa baca README penuh.
- Semua perintah lama tetap jalan atau punya peta ganti.
- Salin jawaban jalan dalam satu tombol atau satu perintah.
- Izin tulis selalu tampil diff atau ringkasan risiko.
- UI tetap rapi pada lebar terminal 60, 80, dan 120 kolom.
- Mode tanpa warna tetap terbaca penuh.

## Fase 5: Verifikasi dan rilis

Prioritas: P0 untuk rilis.
Ukuran: sedang.

Tugas:

1. Jalan ulang eval deterministik.
2. Jalan ulang probe Promptfoo yang dulu kena bug workspace.
3. Jalan verifikasi live Venice.
4. Jalan verifikasi live Ollama.
5. Uji provider generik dengan harness yang sama.
6. Banding skor sebelum dan sesudah desain ulang.
7. Perbarui README dan CHANGELOG.
8. Perbarui dokumen keamanan dan provider.
9. Perbarui handoff proyek.
10. Buat rilis pratinjau dulu.
11. Naik versi rilis setelah pratinjau stabil.

Kriteria selesai:

- Skor eval tidak turun tanpa alasan tertulis.
- Klaim provider cocok dengan bukti tes live.
- CI hijau pada commit rilis.
- Paket npm cocok dengan isi repo.
- Catatan rilis sebut perubahan pecah dengan jelas.

## Urutan kerja

1. Fase 0: keputusan pemilik.
2. Fase 1: fondasi dan bagian usang.
3. Fase 2: backend.
4. Fase 4: UI dan UX di atas peristiwa inti baru.
5. Fase 3: fitur baru.
6. Fase 5: verifikasi dan rilis.

Alasan urutan:

- UI baru perlu peristiwa inti yang stabil.
- Fitur baru perlu izin dan sandbox yang stabil.
- Rilis perlu bukti eval dan tes live.

## Aturan commit

1. Satu commit pegang satu perubahan utuh.
2. Satu pull request pegang satu fase kecil.
3. Tes jalan sebelum push.
4. CI harus hijau sebelum merge.
5. Keputusan besar masuk file keputusan.
6. Plan ini diperbarui setelah tiap fase selesai.

## Risiko utama

- Naik `openai` tiga versi major bisa ubah API streaming dan tool.
- Ganti nama produk bisa pecah config pengguna lama.
- Sandbox macOS dan Windows perlu bukti tes asli.
- MCP dan subagent buka permukaan izin baru.
- UI TUI penuh bisa berat pada terminal lama.
- Model bawaan baru perlu eval ulang.

## Langkah berikut

Rosyid pilih satu:

1. Setujui plan dan mulai Fase 0.
2. Minta revisi plan.
3. Push plan ini ke repo dulu.

## Keputusan Fase 0 (2026-12-26)

- Nama produk: hardrest.
- Nama bin utama: hardrest.
- Bin lama opend dan opend-ai tetap sebagai alias masa transisi.
- Provider utama: GripHub Router.
- Alamat provider utama: https://griphubrouter.web.id/v1
- Model bawaan: gpt-6-luna.
- Alasan model: harga 0,3 kredit per 1 juta token.
- Harga itu paling murah pada daftar status model 2026-12-26.
- Status model itu up dan available.
- Uji satu tool call sukses dalam 2,39 detik.
- Model cadangan pertama: gpt-5.6-luna.
- Model cadangan kedua: deepseek-v4.1-flash.
- Sumber status dan harga: GET /api/user-usage.
- Cara itu sama dengan repo ghc pada packages/core/src/account.ts.
- Venice, Ollama, dan provider generik tetap sebagai profile.
- Target OS utama: Linux.
- Sandbox macOS dan Windows masuk fase lanjut.
- Versi target: 0.3.0.
- Env baru memakai awalan HARDREST_.
- Env lama VENICE_ tetap dibaca sebagai cadangan.
- File config baru adalah .hardrestrc.json.
- File config lama .opendrc.json tetap dibaca sebagai cadangan.


## Catatan 2026-12-26 lanjutan

- Venice dan Ollama dihapus atas perintah pemilik.
- Publish npm dilewati atas perintah pemilik.
