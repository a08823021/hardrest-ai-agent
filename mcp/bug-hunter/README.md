# bug-hunter-mcp

Server MCP gabungan sumber bug hunter **tanpa API key**.
Satu file Go, tanpa dependensi luar, protokol MCP lewat stdio.

Sumber yang gabung: Exploit-DB, Sploitus, Rapid7 DB, trickest/cve,
PoC-in-GitHub, AttackerKB (sekarang Rapid7 DB), Nuclei templates,
dan Metasploit. Vulners dan Packet Storm tidak masuk karena butuh
API key.

## Build

```bash
go build -o bug-hunter-mcp .
```

## Pasang di hardrest

Tambah ke `~/.hardrestrc.json`:

```json
{
  "mcpServers": {
    "bug-hunter": {
      "command": "/path/ke/bug-hunter-mcp",
      "args": []
    }
  }
}
```

Tool tampil sebagai `mcp__bug-hunter__<tool>` dan selalu minta izin
sebelum jalan, ikut aturan hardrest.

## Tool

- `cve_lookup` — ringkasan satu CVE dari semua sumber sekaligus.
- `poc_search` — cari PoC kata kunci di Exploit-DB dan Sploitus.
- `exploitdb_search`, `exploitdb_raw` — cari dan ambil kode PoC.
- `sploitus_search` — cari Sploitus, atribusi wajib.
- `rapid7_vulns`, `rapid7_modules` — triase CVE dan modul.
- `trickest_poc`, `poc_in_github` — tautan dan repo PoC per CVE.
- `nuclei_cves`, `nuclei_search`, `nuclei_show` — template deteksi.
- `metasploit_search`, `metasploit_show` — modul lokal.
- `sources_update` — clone atau pull Nuclei dan Metasploit lokal.
- `sources_status` — keadaan sumber dan clone lokal.

## Clone lokal

Tool Nuclei dan Metasploit lokal butuh clone. Jalan
`sources_update` sekali. Bawaan clone ada di
`~/.cache/nuclei-templates` dan `~/.cache/metasploit-framework`.
Ubah lewat `NUCLEI_TEMPLATES_DIR` dan `METASPLOIT_DIR`.
Tool lain jalan tanpa clone.

## Catatan aman

Server ini hanya baca data. Hasil PoC dan modul adalah kode pihak
ketiga. Baca dulu sebelum jalan. Jalan hanya di sandbox, target
dalam scope, dan izin jelas.
