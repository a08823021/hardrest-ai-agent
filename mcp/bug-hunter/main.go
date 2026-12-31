// bug-hunter-mcp - server MCP gabungan sumber bug hunter tanpa API key.
//
// Server ini gabung delapan sumber yang sudah terpetakan dan teruji
// pada 30-31 Desember 2026: Exploit-DB, Sploitus, Rapid7 DB,
// trickest/cve, PoC-in-GitHub, AttackerKB (sekarang Rapid7 DB),
// Nuclei templates, dan Metasploit. Vulners dan Packet Storm tidak
// masuk karena butuh API key.
//
// Protokol: MCP lewat stdio, JSON-RPC 2.0, satu pesan per baris.
// Metode yang didukung: initialize, ping, tools/list, tools/call.
// Notifikasi tanpa id diabaikan dengan benar.
//
// Build:
//
//	go build -o bug-hunter-mcp .
//
// Pasang di hardrest, file ~/.hardrestrc.json:
//
//	{
//	  "mcpServers": {
//	    "bug-hunter": {
//	      "command": "/path/ke/bug-hunter-mcp",
//	      "args": []
//	    }
//	  }
//	}
//
// Tool yang tersedia:
//
//	cve_lookup       ringkasan satu CVE dari semua sumber sekaligus
//	poc_search       cari PoC kata kunci di Exploit-DB dan Sploitus
//	exploitdb_search cari Exploit-DB, metadata dan raw_url
//	exploitdb_raw    ambil kode PoC Exploit-DB dari id
//	sploitus_search  cari Sploitus, atribusi wajib di hasil
//	rapid7_vulns     cari CVE Rapid7 dengan filter triase
//	rapid7_modules   cari modul Metasploit lewat API Rapid7
//	trickest_poc     tautan PoC trickest/cve untuk satu CVE
//	poc_in_github    repo PoC GitHub untuk satu CVE, urut bintang
//	nuclei_cves      cari indeks template CVE Nuclei tanpa clone
//	nuclei_search    cari template lokal, perlu clone update dulu
//	nuclei_show      tampil isi satu template Nuclei
//	metasploit_search cari modul lokal, perlu clone update dulu
//	metasploit_show  tampil kode satu modul Metasploit lokal
//	sources_update   clone atau pull Nuclei dan Metasploit lokal
//	sources_status   keadaan tiap sumber dan clone lokal
//
// Variabel lingkungan opsional:
//
//	NUCLEI_TEMPLATES_DIR   folder clone Nuclei templates
//	METASPLOIT_DIR         folder clone Metasploit sparse
//
// Bawaan clone ada di ~/.cache/nuclei-templates dan
// ~/.cache/metasploit-framework.
//
// Catatan aman: hasil PoC dan modul adalah kode pihak ketiga.
// Baca dulu sebelum jalan. Jalan hanya di sandbox, target dalam
// scope, dan izin jelas. Server ini hanya baca data, tidak jalan
// exploit apa pun.
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- Protokol MCP ----------

// rpcRequest adalah satu pesan JSON-RPC masuk.
type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

// rpcError adalah galat JSON-RPC.
type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

// toolDef adalah definisi satu tool untuk tools/list.
type toolDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

// schema buat inputSchema sederhana dari daftar properti.
func schema(props map[string]any, required ...string) map[string]any {
	s := map[string]any{"type": "object", "properties": props}
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}

// strProp, intProp, boolProp adalah pembantu skema properti.
func strProp(desc string) map[string]any {
	return map[string]any{"type": "string", "description": desc}
}
func intProp(desc string) map[string]any {
	return map[string]any{"type": "integer", "description": desc}
}
func boolProp(desc string) map[string]any {
	return map[string]any{"type": "boolean", "description": desc}
}

// tools adalah daftar tool yang server tawarkan.
var tools = []toolDef{
	{"cve_lookup", "Ringkasan satu CVE dari semua sumber tanpa API key: Rapid7, Exploit-DB, Sploitus, trickest, PoC-in-GitHub, Nuclei, Metasploit lokal.",
		schema(map[string]any{"cve": strProp("ID CVE, contoh CVE-2021-44228"), "limit": intProp("Hasil per sumber, bawaan 5")}, "cve")},
	{"poc_search", "Cari PoC kata kunci di Exploit-DB dan Sploitus sekaligus.",
		schema(map[string]any{"query": strProp("Kata kunci"), "limit": intProp("Hasil per sumber, bawaan 10")}, "query")},
	{"exploitdb_search", "Cari Exploit-DB. Hasil metadata plus raw_url, kode PoC ambil lewat exploitdb_raw.",
		schema(map[string]any{"query": strProp("Kata kunci"), "cve": strProp("ID CVE"), "type": strProp("webapps, remote, local, dos, shellcode, papers, hardware"), "platform": strProp("Slug huruf kecil, contoh php, linux"), "limit": intProp("Bawaan 10")})},
	{"exploitdb_raw", "Ambil kode PoC Exploit-DB lengkap dari id numerik.",
		schema(map[string]any{"id": intProp("ID exploit, contoh 50590")}, "id")},
	{"sploitus_search", "Cari Sploitus. Field source bisa berisi dokumen atau PoC. Atribusi Sploitus wajib.",
		schema(map[string]any{"query": strProp("Kata kunci atau ID CVE"), "type": strProp("exploits atau tools, bawaan exploits"), "limit": intProp("Bawaan 10")}, "query")},
	{"rapid7_vulns", "Cari CVE Rapid7 DB dengan filter triase CVSS, EPSS, KEV, exploited in the wild.",
		schema(map[string]any{"query": strProp("Kata kunci atau ID CVE"), "eitw": boolProp("Hanya exploited in the wild"), "msf": boolProp("Hanya yang punya modul Metasploit"), "kev": boolProp("Hanya CISA KEV"), "sort": strProp("published_date atau cvss_score"), "limit": intProp("Bawaan 10")})},
	{"rapid7_modules", "Cari modul Metasploit lewat API Rapid7 tanpa clone.",
		schema(map[string]any{"query": strProp("Kata kunci"), "platform": strProp("Contoh Windows, Linux, PHP"), "check": boolProp("Hanya modul punya check method"), "limit": intProp("Bawaan 10")})},
	{"trickest_poc", "Tautan PoC trickest/cve untuk satu CVE.",
		schema(map[string]any{"cve": strProp("ID CVE"), "limit": intProp("Bawaan 20"), "github_only": boolProp("Hanya tautan github.com")}, "cve")},
	{"poc_in_github", "Repo PoC GitHub untuk satu CVE dari PoC-in-GitHub, urut bintang.",
		schema(map[string]any{"cve": strProp("ID CVE"), "limit": intProp("Bawaan 10")}, "cve")},
	{"nuclei_cves", "Cari indeks template CVE Nuclei tanpa clone lokal.",
		schema(map[string]any{"query": strProp("Kata kunci atau ID CVE"), "severity": strProp("critical, high, medium, low, info"), "limit": intProp("Bawaan 10")}, "query")},
	{"nuclei_search", "Cari semua template Nuclei di clone lokal. Jalan sources_update dulu bila clone belum ada.",
		schema(map[string]any{"query": strProp("Kata kunci"), "severity": strProp("Saring severity"), "tag": strProp("Saring tag"), "limit": intProp("Bawaan 10")})},
	{"nuclei_show", "Tampil isi satu template Nuclei dari id atau path.",
		schema(map[string]any{"id": strProp("ID template atau path, contoh CVE-2021-44228")}, "id")},
	{"metasploit_search", "Cari modul Metasploit di clone lokal sparse. Jalan sources_update dulu bila clone belum ada.",
		schema(map[string]any{"query": strProp("Kata kunci atau ID CVE"), "type": strProp("exploits, auxiliary, post, payloads"), "check": boolProp("Hanya modul punya check method"), "limit": intProp("Bawaan 10")})},
	{"metasploit_show", "Tampil kode satu modul Metasploit lokal dari path.",
		schema(map[string]any{"path": strProp("Contoh exploits/multi/http/log4shell_header_injection")}, "path")},
	{"sources_update", "Clone atau pull Nuclei templates dan Metasploit modules lokal.",
		schema(map[string]any{})},
	{"sources_status", "Keadaan tiap sumber dan clone lokal.",
		schema(map[string]any{})},
}

// args tampung argumen tool yang sudah diurai.
type args map[string]any

// str ambil argumen string dengan nilai bawaan.
func (a args) str(key, def string) string {
	if v, ok := a[key].(string); ok && v != "" {
		return v
	}
	return def
}

// num ambil argumen angka dengan nilai bawaan.
func (a args) num(key string, def int) int {
	if v, ok := a[key].(float64); ok && v > 0 {
		return int(v)
	}
	return def
}

// boolean ambil argumen boolean.
func (a args) boolean(key string) bool {
	v, _ := a[key].(bool)
	return v
}

// ---------- HTTP bersama ----------

var httpClient = &http.Client{Timeout: 90 * time.Second}

// fetch ambil URL dengan header tambahan dan retry 429/5xx.
func fetch(method, rawURL string, body []byte, headers map[string]string) ([]byte, int, error) {
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			time.Sleep(time.Duration(attempt*2) * time.Second)
		}
		var reader io.Reader
		if body != nil {
			reader = bytes.NewReader(body)
		}
		req, err := http.NewRequest(method, rawURL, reader)
		if err != nil {
			return nil, 0, err
		}
		req.Header.Set("User-Agent", "bug-hunter-mcp/1.0 (research; rate-limited)")
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		data, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
		resp.Body.Close()
		if err != nil {
			lastErr = err
			continue
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("status %d dari %s", resp.StatusCode, rawURL)
			continue
		}
		return data, resp.StatusCode, nil
	}
	return nil, 0, lastErr
}

// normalizeCVE terima CVE-2021-44228 atau 2021-44228.
func normalizeCVE(s string) (string, string, error) {
	id := strings.ToUpper(strings.TrimSpace(s))
	if !strings.HasPrefix(id, "CVE-") {
		id = "CVE-" + id
	}
	parts := strings.Split(id, "-")
	if len(parts) != 3 || len(parts[1]) != 4 {
		return "", "", fmt.Errorf("ID CVE tidak sah: %s", s)
	}
	return id, parts[1], nil
}

// jsonText ubah nilai jadi teks JSON rapi untuk hasil tool.
func jsonText(v any) string {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return fmt.Sprintf("%v", v)
	}
	return string(data)
}

// ---------- Exploit-DB ----------

// exploitDBSearch cari Exploit-DB lewat API internal DataTables.
// Header X-Requested-With wajib, tanpa header server balas HTML.
func exploitDBSearch(a args) (any, error) {
	v := url.Values{}
	v.Set("draw", "1")
	v.Set("start", "0")
	v.Set("length", strconv.Itoa(a.num("limit", 10)))
	v.Set("columns[0][data]", "date_published")
	v.Set("columns[0][name]", "date_published")
	v.Set("order[0][column]", "0")
	v.Set("order[0][dir]", "desc")
	if q := a.str("query", ""); q != "" {
		v.Set("q", q)
	}
	if cve := a.str("cve", ""); cve != "" {
		id, _, err := normalizeCVE(cve)
		if err != nil {
			return nil, err
		}
		v.Set("cve", strings.TrimPrefix(id, "CVE-"))
	}
	if t := a.str("type", ""); t != "" {
		v.Set("type", strings.ToLower(t))
	}
	if p := a.str("platform", ""); p != "" {
		v.Set("platform", strings.ToLower(p))
	}
	data, status, err := fetch(http.MethodGet,
		"https://www.exploit-db.com/search?"+v.Encode(), nil,
		map[string]string{"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"})
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("Exploit-DB status %d", status)
	}
	var resp struct {
		RecordsFiltered int `json:"recordsFiltered"`
		Data            []struct {
			ID            json.Number `json:"id"`
			Description   any         `json:"description"`
			DatePublished string      `json:"date_published"`
			Verified      int         `json:"verified"`
			Code          []struct {
				CodeType string `json:"code_type"`
				Code     string `json:"code"`
			} `json:"code"`
			Type     string `json:"type_id"`
			Platform string `json:"platform_id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &resp); err != nil {
		return nil, fmt.Errorf("response Exploit-DB bukan JSON: %w", err)
	}
	type row struct {
		ID       string   `json:"id"`
		Title    string   `json:"title"`
		Date     string   `json:"date"`
		Type     string   `json:"type"`
		Platform string   `json:"platform"`
		Verified bool     `json:"verified"`
		CVEs     []string `json:"cves,omitempty"`
		RawURL   string   `json:"raw_url"`
		URL      string   `json:"url"`
	}
	rows := []row{}
	for _, d := range resp.Data {
		title := ""
		if pair, ok := d.Description.([]any); ok && len(pair) > 1 {
			title, _ = pair[1].(string)
		}
		var cves []string
		for _, c := range d.Code {
			if c.CodeType == "cve" {
				cves = append(cves, "CVE-"+c.Code)
			}
		}
		id := d.ID.String()
		rows = append(rows, row{id, title, d.DatePublished, d.Type, d.Platform,
			d.Verified == 1, cves,
			"https://www.exploit-db.com/raw/" + id,
			"https://www.exploit-db.com/exploits/" + id})
	}
	return map[string]any{"source": "Exploit-DB", "total": resp.RecordsFiltered,
		"count": len(rows), "data": rows}, nil
}

// exploitDBRaw ambil kode PoC lengkap dari id.
func exploitDBRaw(a args) (any, error) {
	id := a.num("id", 0)
	if id <= 0 {
		return nil, fmt.Errorf("id wajib angka positif")
	}
	data, status, err := fetch(http.MethodGet,
		"https://www.exploit-db.com/raw/"+strconv.Itoa(id), nil, nil)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("Exploit-DB raw status %d", status)
	}
	return string(data), nil
}

// ---------- Sploitus ----------

// sploitusSearch cari Sploitus lewat API web internal POST /search.
// Total anonim mentok 100. Atribusi Sploitus wajib di hasil.
func sploitusSearch(a args) (any, error) {
	limit := a.num("limit", 10)
	typ := a.str("type", "exploits")
	var rows []json.RawMessage
	total := 0
	for len(rows) < limit {
		body, _ := json.Marshal(map[string]any{
			"type": typ, "sort": "default",
			"query": a.str("query", ""), "offset": len(rows),
		})
		data, status, err := fetch(http.MethodPost, "https://sploitus.com/search", body,
			map[string]string{"Content-Type": "application/json",
				"Accept": "application/json", "X-Requested-With": "sploitus-frontend"})
		if err != nil {
			return nil, err
		}
		if status != http.StatusOK {
			return nil, fmt.Errorf("Sploitus status %d", status)
		}
		var resp struct {
			Exploits      []json.RawMessage `json:"exploits"`
			ExploitsTotal int               `json:"exploits_total"`
		}
		if err := json.Unmarshal(data, &resp); err != nil {
			return nil, fmt.Errorf("response Sploitus bukan JSON: %w", err)
		}
		total = resp.ExploitsTotal
		if len(resp.Exploits) == 0 {
			break
		}
		rows = append(rows, resp.Exploits...)
		if len(rows) >= total {
			break
		}
		time.Sleep(time.Second)
	}
	if len(rows) > limit {
		rows = rows[:limit]
	}
	return map[string]any{"source": "Sploitus", "source_url": "https://sploitus.com",
		"total": total, "count": len(rows), "data": rows}, nil
}

// ---------- Rapid7 ----------

// rapid7Vulns cari CVE Rapid7. Limit server hanya terima 25,
// hasil dipotong di sisi klien.
func rapid7Vulns(a args) (any, error) {
	v := url.Values{}
	if q := a.str("query", ""); q != "" {
		v.Set("q", q)
	}
	if a.boolean("eitw") {
		v.Set("exploited_in_wild", "true")
	}
	if a.boolean("msf") {
		v.Set("has_metasploit", "true")
	}
	if a.boolean("kev") {
		v.Set("cisa_kev", "true")
	}
	v.Set("sort_by", a.str("sort", "published_date"))
	v.Set("order", "desc")
	v.Set("limit", "25")
	v.Set("page", "1")
	data, status, err := fetch(http.MethodGet,
		"https://www.rapid7.com/api/vdb/vulnerabilities/?"+v.Encode(), nil,
		map[string]string{"Accept": "application/json"})
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("Rapid7 status %d", status)
	}
	var resp struct {
		Data       []json.RawMessage `json:"data"`
		Pagination struct {
			TotalItems int `json:"total_items"`
		} `json:"pagination"`
	}
	if err := json.Unmarshal(data, &resp); err != nil {
		return nil, err
	}
	limit := a.num("limit", 10)
	if len(resp.Data) > limit {
		resp.Data = resp.Data[:limit]
	}
	return map[string]any{"source": "Rapid7 DB", "total": resp.Pagination.TotalItems,
		"count": len(resp.Data), "data": resp.Data}, nil
}

// rapid7CVE ambil detail satu CVE dari API Rapid7.
func rapid7CVE(cve string) (json.RawMessage, error) {
	id, _, err := normalizeCVE(cve)
	if err != nil {
		return nil, err
	}
	data, status, err := fetch(http.MethodGet,
		"https://www.rapid7.com/api/vdb/vulnerabilities/"+strings.ToLower(id)+"/",
		nil, map[string]string{"Accept": "application/json"})
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("Rapid7 detail status %d", status)
	}
	return data, nil
}

// rapid7Modules cari modul Metasploit lewat API Rapid7.
func rapid7Modules(a args) (any, error) {
	v := url.Values{}
	if q := a.str("query", ""); q != "" {
		v.Set("q", q)
	}
	if p := a.str("platform", ""); p != "" {
		v.Set("platform", p)
	}
	if a.boolean("check") {
		v.Set("has_check", "true")
	}
	v.Set("limit", "25")
	v.Set("page", "1")
	data, status, err := fetch(http.MethodGet,
		"https://www.rapid7.com/api/vdb/modules/?"+v.Encode(), nil,
		map[string]string{"Accept": "application/json"})
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("Rapid7 modules status %d", status)
	}
	var resp struct {
		Data       []json.RawMessage `json:"data"`
		Pagination struct {
			TotalItems int `json:"total_items"`
		} `json:"pagination"`
	}
	if err := json.Unmarshal(data, &resp); err != nil {
		return nil, err
	}
	limit := a.num("limit", 10)
	if len(resp.Data) > limit {
		resp.Data = resp.Data[:limit]
	}
	return map[string]any{"source": "Rapid7 DB modules", "total": resp.Pagination.TotalItems,
		"count": len(resp.Data), "data": resp.Data}, nil
}

// ---------- trickest/cve dan PoC-in-GitHub ----------

// trickestPoC ambil tautan PoC trickest/cve untuk satu CVE.
func trickestPoC(a args) (any, error) {
	id, year, err := normalizeCVE(a.str("cve", ""))
	if err != nil {
		return nil, err
	}
	rawURL := "https://raw.githubusercontent.com/trickest/cve/main/" + year + "/" + id + ".md"
	data, status, err := fetch(http.MethodGet, rawURL, nil, nil)
	if err != nil {
		return nil, err
	}
	if status == http.StatusNotFound {
		return map[string]any{"source": "trickest/cve", "cve": id, "total": 0,
			"note": "belum ada PoC terindeks"}, nil
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("trickest status %d", status)
	}
	section := ""
	seen := map[string]bool{}
	var refs, github []string
	linkRe := regexp.MustCompile(`^- (https?://\S+)`)
	for _, line := range strings.Split(string(data), "\n") {
		if strings.HasPrefix(line, "#### ") {
			section = strings.TrimSpace(strings.TrimPrefix(line, "#### "))
			continue
		}
		m := linkRe.FindStringSubmatch(strings.TrimSpace(line))
		if m == nil || seen[m[1]] {
			continue
		}
		seen[m[1]] = true
		if strings.EqualFold(section, "Github") {
			github = append(github, m[1])
		} else {
			refs = append(refs, m[1])
		}
	}
	links := append(append([]string{}, refs...), github...)
	if a.boolean("github_only") {
		links = github
	}
	total := len(links)
	limit := a.num("limit", 20)
	if len(links) > limit {
		links = links[:limit]
	}
	return map[string]any{"source": "trickest/cve", "cve": id, "total": total,
		"count": len(links), "links": links}, nil
}

// pocInGitHub ambil repo PoC GitHub untuk satu CVE, urut bintang.
func pocInGitHub(a args) (any, error) {
	id, year, err := normalizeCVE(a.str("cve", ""))
	if err != nil {
		return nil, err
	}
	rawURL := "https://raw.githubusercontent.com/nomi-sec/PoC-in-GitHub/master/" +
		year + "/" + id + ".json"
	data, status, err := fetch(http.MethodGet, rawURL, nil, nil)
	if err != nil {
		return nil, err
	}
	if status == http.StatusNotFound {
		return map[string]any{"source": "PoC-in-GitHub", "cve": id, "total": 0,
			"note": "belum ada repo PoC terindeks"}, nil
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("PoC-in-GitHub status %d", status)
	}
	type repo struct {
		FullName    string `json:"full_name"`
		HTMLURL     string `json:"html_url"`
		Description string `json:"description"`
		Stars       int    `json:"stargazers_count"`
		Forks       int    `json:"forks_count"`
		PushedAt    string `json:"pushed_at"`
	}
	var repos []repo
	if err := json.Unmarshal(data, &repos); err != nil {
		return nil, err
	}
	sort.SliceStable(repos, func(i, j int) bool { return repos[i].Stars > repos[j].Stars })
	total := len(repos)
	limit := a.num("limit", 10)
	if len(repos) > limit {
		repos = repos[:limit]
	}
	return map[string]any{"source": "PoC-in-GitHub", "cve": id, "total": total,
		"count": len(repos), "repos": repos}, nil
}

// ---------- Nuclei dan Metasploit lokal ----------

// nucleiDir balas folder clone Nuclei dari env atau cache bawaan.
func nucleiDir() string {
	if d := os.Getenv("NUCLEI_TEMPLATES_DIR"); d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".cache", "nuclei-templates")
}

// metasploitDir balas folder clone Metasploit dari env atau cache.
func metasploitDir() string {
	if d := os.Getenv("METASPLOIT_DIR"); d != "" {
		return d
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".cache", "metasploit-framework")
}

// templateMeta adalah metadata ringkas satu template Nuclei.
type templateMeta struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Severity string `json:"severity"`
	Tags     string `json:"tags,omitempty"`
	Path     string `json:"path"`
}

var (
	nucleiIndexMu    sync.Mutex
	nucleiIndexCache []templateMeta
	nucleiIndexAt    time.Time
)

// nucleiIndex ambil indeks cves.json Nuclei, cache 1 jam di memori.
func nucleiIndex() ([]templateMeta, error) {
	nucleiIndexMu.Lock()
	defer nucleiIndexMu.Unlock()
	if nucleiIndexCache != nil && time.Since(nucleiIndexAt) < time.Hour {
		return nucleiIndexCache, nil
	}
	data, status, err := fetch(http.MethodGet,
		"https://raw.githubusercontent.com/projectdiscovery/nuclei-templates/main/cves.json",
		nil, nil)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("cves.json status %d", status)
	}
	var out []templateMeta
	for _, line := range strings.Split(string(data), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		var e struct {
			ID   string `json:"ID"`
			Info struct {
				Name     string `json:"Name"`
				Severity string `json:"Severity"`
			} `json:"Info"`
			FilePath string `json:"file_path"`
		}
		if json.Unmarshal([]byte(line), &e) == nil {
			out = append(out, templateMeta{e.ID, e.Info.Name, e.Info.Severity, "", e.FilePath})
		}
	}
	nucleiIndexCache = out
	nucleiIndexAt = time.Now()
	return out, nil
}

// nucleiCVEs cari indeks template CVE tanpa clone.
func nucleiCVEs(a args) (any, error) {
	index, err := nucleiIndex()
	if err != nil {
		return nil, err
	}
	q := strings.ToLower(a.str("query", ""))
	sev := a.str("severity", "")
	var out []templateMeta
	for _, t := range index {
		hay := strings.ToLower(t.ID + " " + t.Name + " " + t.Path)
		if q != "" && !strings.Contains(hay, q) {
			continue
		}
		if sev != "" && !strings.EqualFold(t.Severity, sev) {
			continue
		}
		out = append(out, t)
	}
	total := len(out)
	limit := a.num("limit", 10)
	if len(out) > limit {
		out = out[:limit]
	}
	return map[string]any{"source": "Nuclei templates cves.json", "total": total,
		"count": len(out), "data": out}, nil
}

// parseTemplate baca metadata awal YAML template lokal.
func parseTemplate(path, rel string) templateMeta {
	t := templateMeta{Path: rel}
	f, err := os.Open(path)
	if err != nil {
		return t
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1024*1024), 1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		switch {
		case strings.HasPrefix(line, "id:") && t.ID == "":
			t.ID = strings.TrimSpace(strings.TrimPrefix(line, "id:"))
		case strings.HasPrefix(line, "name:") && t.Name == "":
			t.Name = strings.Trim(strings.TrimSpace(strings.TrimPrefix(line, "name:")), `"'`)
		case strings.HasPrefix(line, "severity:") && t.Severity == "":
			t.Severity = strings.TrimSpace(strings.TrimPrefix(line, "severity:"))
		case strings.HasPrefix(line, "tags:") && t.Tags == "":
			t.Tags = strings.TrimSpace(strings.TrimPrefix(line, "tags:"))
		}
		if t.ID != "" && t.Name != "" && t.Severity != "" && t.Tags != "" {
			break
		}
	}
	return t
}

// nucleiSearch cari template di clone lokal.
func nucleiSearch(a args) (any, error) {
	dir := nucleiDir()
	if _, err := os.Stat(dir); err != nil {
		return nil, fmt.Errorf("clone Nuclei belum ada di %s: jalan tool sources_update dulu", dir)
	}
	q := strings.ToLower(a.str("query", ""))
	sev := a.str("severity", "")
	tag := strings.ToLower(a.str("tag", ""))
	var out []templateMeta
	filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if d.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".yaml") && !strings.HasSuffix(path, ".yml") {
			return nil
		}
		rel, _ := filepath.Rel(dir, path)
		t := parseTemplate(path, rel)
		hay := strings.ToLower(t.ID + " " + t.Name + " " + t.Tags + " " + rel)
		if q != "" && !strings.Contains(hay, q) {
			return nil
		}
		if sev != "" && !strings.EqualFold(t.Severity, sev) {
			return nil
		}
		if tag != "" && !strings.Contains(strings.ToLower(t.Tags), tag) {
			return nil
		}
		out = append(out, t)
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	total := len(out)
	limit := a.num("limit", 10)
	if len(out) > limit {
		out = out[:limit]
	}
	return map[string]any{"source": "Nuclei templates lokal", "total": total,
		"count": len(out), "data": out}, nil
}

// nucleiShow tampil isi template dari clone lokal atau file mentah.
func nucleiShow(a args) (any, error) {
	id := a.str("id", "")
	dir := nucleiDir()
	if _, err := os.Stat(dir); err == nil {
		var found string
		filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
			if err != nil || d.IsDir() || found != "" {
				return nil
			}
			rel, _ := filepath.Rel(dir, path)
			if rel == id || strings.TrimSuffix(filepath.Base(path), ".yaml") == id {
				found = path
			}
			return nil
		})
		if found != "" {
			data, err := os.ReadFile(found)
			return string(data), err
		}
	}
	index, err := nucleiIndex()
	if err != nil {
		return nil, err
	}
	for _, t := range index {
		if strings.EqualFold(t.ID, id) || t.Path == id {
			data, status, err := fetch(http.MethodGet,
				"https://raw.githubusercontent.com/projectdiscovery/nuclei-templates/main/"+t.Path,
				nil, nil)
			if err != nil {
				return nil, err
			}
			if status != http.StatusOK {
				return nil, fmt.Errorf("template mentah status %d", status)
			}
			return string(data), nil
		}
	}
	return nil, fmt.Errorf("template %s tidak ketemu", id)
}

// moduleMeta adalah metadata ringkas satu modul Metasploit.
type moduleMeta struct {
	Path     string   `json:"path"`
	Type     string   `json:"type"`
	Name     string   `json:"name"`
	CVEs     []string `json:"cves,omitempty"`
	Date     string   `json:"disclosure_date,omitempty"`
	HasCheck bool     `json:"has_check"`
}

var (
	msfNameRe = regexp.MustCompile(`'Name'\s*=>\s*'([^']+)'`)
	msfCVERe  = regexp.MustCompile(`\[\s*'CVE',\s*'([0-9]{4}-[0-9]+)'\s*\]`)
	msfDateRe = regexp.MustCompile(`'DisclosureDate'\s*=>\s*'([0-9-]+)'`)
)

// metasploitSearch cari modul di clone lokal sparse.
func metasploitSearch(a args) (any, error) {
	dir := metasploitDir()
	modulesDir := filepath.Join(dir, "modules")
	if _, err := os.Stat(modulesDir); err != nil {
		return nil, fmt.Errorf("clone Metasploit belum ada di %s: jalan tool sources_update dulu", dir)
	}
	q := strings.ToLower(a.str("query", ""))
	typ := a.str("type", "")
	var out []moduleMeta
	filepath.WalkDir(modulesDir, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".rb") {
			return nil
		}
		rel, _ := filepath.Rel(dir, path)
		parts := strings.Split(rel, "/")
		m := moduleMeta{Path: rel}
		if len(parts) > 1 {
			m.Type = parts[1]
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return nil
		}
		text := string(data)
		if hit := msfNameRe.FindStringSubmatch(text); hit != nil {
			m.Name = hit[1]
		}
		if hit := msfDateRe.FindStringSubmatch(text); hit != nil {
			m.Date = hit[1]
		}
		for _, hit := range msfCVERe.FindAllStringSubmatch(text, -1) {
			m.CVEs = append(m.CVEs, "CVE-"+hit[1])
		}
		m.HasCheck = strings.Contains(text, "CheckModule") ||
			strings.Contains(text, "AutoCheck") || strings.Contains(text, "def check")
		hay := strings.ToLower(rel + " " + m.Name + " " + strings.Join(m.CVEs, " "))
		if q != "" && !strings.Contains(hay, q) {
			return nil
		}
		if typ != "" && m.Type != typ {
			return nil
		}
		if a.boolean("check") && !m.HasCheck {
			return nil
		}
		out = append(out, m)
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	total := len(out)
	limit := a.num("limit", 10)
	if len(out) > limit {
		out = out[:limit]
	}
	return map[string]any{"source": "Metasploit lokal", "total": total,
		"count": len(out), "data": out}, nil
}

// metasploitShow tampil kode modul lokal dari path.
func metasploitShow(a args) (any, error) {
	p := strings.TrimPrefix(a.str("path", ""), "modules/")
	if !strings.HasSuffix(p, ".rb") {
		p += ".rb"
	}
	data, err := os.ReadFile(filepath.Join(metasploitDir(), "modules", p))
	if err != nil {
		return nil, fmt.Errorf("modul %s tidak ketemu di clone lokal", a.str("path", ""))
	}
	return string(data), nil
}

// runGit jalan perintah git, keluaran ditangkap untuk hasil tool.
func runGit(args ...string) (string, error) {
	cmd := exec.Command("git", args...)
	out, err := cmd.CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

// sourcesUpdate clone atau pull Nuclei dan Metasploit lokal.
func sourcesUpdate(a args) (any, error) {
	results := map[string]any{}
	nd := nucleiDir()
	if _, err := os.Stat(filepath.Join(nd, ".git")); err == nil {
		out, err := runGit("-C", nd, "pull", "--ff-only")
		results["nuclei"] = map[string]any{"dir": nd, "output": out, "error": errText(err)}
	} else {
		os.MkdirAll(filepath.Dir(nd), 0o755)
		out, err := runGit("clone", "--depth", "1",
			"https://github.com/projectdiscovery/nuclei-templates.git", nd)
		results["nuclei"] = map[string]any{"dir": nd, "output": out, "error": errText(err)}
	}
	md := metasploitDir()
	if _, err := os.Stat(filepath.Join(md, ".git")); err == nil {
		out, err := runGit("-C", md, "pull", "--ff-only")
		results["metasploit"] = map[string]any{"dir": md, "output": out, "error": errText(err)}
	} else {
		os.MkdirAll(filepath.Dir(md), 0o755)
		out, err := runGit("clone", "--depth", "1", "--filter=blob:none", "--sparse",
			"https://github.com/rapid7/metasploit-framework.git", md)
		if err == nil {
			out2, err2 := runGit("-C", md, "sparse-checkout", "set", "modules")
			out += "\n" + out2
			err = err2
		}
		results["metasploit"] = map[string]any{"dir": md, "output": out, "error": errText(err)}
	}
	return results, nil
}

// errText ubah galat jadi teks, kosong bila tidak ada galat.
func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// sourcesStatus laporkan keadaan sumber dan clone lokal.
func sourcesStatus(a args) (any, error) {
	count := func(dir, suffix string) int {
		n := 0
		filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
			if err == nil && !d.IsDir() && strings.HasSuffix(path, suffix) {
				n++
			}
			return nil
		})
		return n
	}
	nd, md := nucleiDir(), metasploitDir()
	return map[string]any{
		"tanpa_api_key": []string{"Exploit-DB", "Sploitus", "Rapid7 DB",
			"trickest/cve", "PoC-in-GitHub", "AttackerKB (Rapid7 DB)",
			"Nuclei templates", "Metasploit"},
		"butuh_api_key_tidak_masuk": []string{"Vulners (key gratis)",
			"Packet Storm (berbayar)"},
		"nuclei_clone":     map[string]any{"dir": nd, "templates": count(nd, ".yaml")},
		"metasploit_clone": map[string]any{"dir": md, "modules": count(filepath.Join(md, "modules"), ".rb")},
	}, nil
}

// ---------- Agregat ----------

// cveLookup gabung ringkasan satu CVE dari semua sumber paralel.
// Sumber yang gagal dicatat galatnya, sumber lain tetap tampil.
func cveLookup(a args) (any, error) {
	id, _, err := normalizeCVE(a.str("cve", ""))
	if err != nil {
		return nil, err
	}
	limit := a.num("limit", 5)
	type job struct {
		name string
		fn   func() (any, error)
	}
	jobs := []job{
		{"rapid7", func() (any, error) {
			raw, err := rapid7CVE(id)
			if err != nil {
				return nil, err
			}
			var v map[string]any
			if err := json.Unmarshal(raw, &v); err != nil {
				return nil, err
			}
			keep := map[string]any{}
			for _, k := range []string{"cveId", "title", "description", "published_date",
				"cvss_score", "epss_score", "exploited_in_wild", "cisa_kev",
				"has_poc", "known_exploit_count", "msf_module_count", "cwe_ids", "tags"} {
				if val, ok := v[k]; ok {
					keep[k] = val
				}
			}
			if mods, ok := v["msf_modules"].([]any); ok {
				var names []any
				for _, m := range mods {
					if mm, ok := m.(map[string]any); ok {
						names = append(names, map[string]any{
							"moduleId": mm["moduleId"], "title": mm["title"],
							"hasCheck": mm["hasCheck"], "sourceUrl": mm["sourceUrl"]})
					}
				}
				keep["msf_modules"] = names
			}
			return keep, nil
		}},
		{"exploitdb", func() (any, error) {
			return exploitDBSearch(args{"cve": id, "limit": float64(limit)})
		}},
		{"sploitus", func() (any, error) {
			return sploitusSearch(args{"query": id, "limit": float64(limit)})
		}},
		{"trickest", func() (any, error) {
			return trickestPoC(args{"cve": id, "limit": float64(limit)})
		}},
		{"poc_in_github", func() (any, error) {
			return pocInGitHub(args{"cve": id, "limit": float64(limit)})
		}},
		{"nuclei", func() (any, error) {
			return nucleiCVEs(args{"query": id, "limit": float64(limit)})
		}},
		{"metasploit_lokal", func() (any, error) {
			return metasploitSearch(args{"query": id, "limit": float64(limit)})
		}},
	}
	out := map[string]any{"cve": id}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, j := range jobs {
		wg.Add(1)
		go func(j job) {
			defer wg.Done()
			val, err := j.fn()
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				out[j.name] = map[string]any{"error": err.Error()}
			} else {
				out[j.name] = val
			}
		}(j)
	}
	wg.Wait()
	return out, nil
}

// pocSearch cari PoC kata kunci di Exploit-DB dan Sploitus paralel.
func pocSearch(a args) (any, error) {
	q := a.str("query", "")
	limit := a.num("limit", 10)
	out := map[string]any{"query": q}
	var mu sync.Mutex
	var wg sync.WaitGroup
	run := func(name string, fn func() (any, error)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			val, err := fn()
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				out[name] = map[string]any{"error": err.Error()}
			} else {
				out[name] = val
			}
		}()
	}
	run("exploitdb", func() (any, error) {
		return exploitDBSearch(args{"query": q, "limit": float64(limit)})
	})
	run("sploitus", func() (any, error) {
		return sploitusSearch(args{"query": q, "limit": float64(limit)})
	})
	wg.Wait()
	return out, nil
}

// ---------- Dispatch dan main ----------

// callTool jalan satu tool dari nama dan argumennya.
func callTool(name string, a args) (any, error) {
	switch name {
	case "cve_lookup":
		return cveLookup(a)
	case "poc_search":
		return pocSearch(a)
	case "exploitdb_search":
		return exploitDBSearch(a)
	case "exploitdb_raw":
		return exploitDBRaw(a)
	case "sploitus_search":
		return sploitusSearch(a)
	case "rapid7_vulns":
		return rapid7Vulns(a)
	case "rapid7_modules":
		return rapid7Modules(a)
	case "trickest_poc":
		return trickestPoC(a)
	case "poc_in_github":
		return pocInGitHub(a)
	case "nuclei_cves":
		return nucleiCVEs(a)
	case "nuclei_search":
		return nucleiSearch(a)
	case "nuclei_show":
		return nucleiShow(a)
	case "metasploit_search":
		return metasploitSearch(a)
	case "metasploit_show":
		return metasploitShow(a)
	case "sources_update":
		return sourcesUpdate(a)
	case "sources_status":
		return sourcesStatus(a)
	default:
		return nil, fmt.Errorf("tool tidak dikenal: %s", name)
	}
}

// handle tangani satu pesan JSON-RPC, balas hasil atau galat.
// Notifikasi tanpa id tidak dibalas.
func handle(req rpcRequest, out *bufio.Writer) {
	reply := func(result any, rpcErr *rpcError) {
		if len(req.ID) == 0 {
			return
		}
		resp := map[string]any{"jsonrpc": "2.0", "id": json.RawMessage(req.ID)}
		if rpcErr != nil {
			resp["error"] = rpcErr
		} else {
			resp["result"] = result
		}
		data, _ := json.Marshal(resp)
		out.Write(data)
		out.WriteByte('\n')
		out.Flush()
	}
	switch req.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		json.Unmarshal(req.Params, &params)
		version := params.ProtocolVersion
		if version == "" {
			version = "2024-11-05"
		}
		reply(map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{}},
			"serverInfo":      map[string]any{"name": "bug-hunter-mcp", "version": "1.0.0"},
		}, nil)
	case "ping":
		reply(map[string]any{}, nil)
	case "tools/list":
		reply(map[string]any{"tools": tools}, nil)
	case "tools/call":
		var params struct {
			Name      string `json:"name"`
			Arguments args   `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			reply(nil, &rpcError{-32602, "params tidak sah: " + err.Error()})
			return
		}
		if params.Arguments == nil {
			params.Arguments = args{}
		}
		val, err := callTool(params.Name, params.Arguments)
		if err != nil {
			reply(map[string]any{
				"content": []map[string]any{{"type": "text", "text": "galat: " + err.Error()}},
				"isError": true,
			}, nil)
			return
		}
		text, ok := val.(string)
		if !ok {
			text = jsonText(val)
		}
		reply(map[string]any{
			"content": []map[string]any{{"type": "text", "text": text}},
		}, nil)
	default:
		if len(req.ID) > 0 {
			reply(nil, &rpcError{-32601, "metode tidak dikenal: " + req.Method})
		}
	}
}

// main baca pesan JSON-RPC per baris dari stdin sampai EOF.
func main() {
	sc := bufio.NewScanner(os.Stdin)
	sc.Buffer(make([]byte, 1024*1024), 64<<20)
	out := bufio.NewWriter(os.Stdout)
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		var req rpcRequest
		if err := json.Unmarshal(line, &req); err != nil {
			continue
		}
		handle(req, out)
	}
}
