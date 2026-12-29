package qrandom

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Checking a QRandom proof without trusting the service that issued it.
//
// A proof records the request, the random bytes it used and where those bytes
// sit in the published stream. Checking it means:
//
//  1. the bytes still match their fingerprint,
//  2. re-running the open mapping code on those bytes gives the same result,
//  3. the block the bytes came from had its fingerprint published before the draw,
//  4. the published block really holds those bytes at the stated place,
//  5. the published fingerprints were timestamped in the Bitcoin blockchain,
//     so the date in step 3 is not only the service's word,
//  6. the batch committed next carries the fingerprint of this batch's lock-in
//     record, so the record cannot be changed or removed without the next one
//     failing to match.
//
// Steps 3 and 4 read public files from the site. Step 4 can be "pending": a
// block is published once the service has finished using it, usually within
// 20 minutes. Steps 5 and 6 can be "waiting"; a waiting step is listed but
// not counted.

const (
	// Site is the address of the QRandom service.
	Site = "https://www.qrandom.org"
	// Explorer is the public Bitcoin block explorer the timestamp check asks.
	Explorer = "https://mempool.space"

	userAgent = "qrandom-org-go"
)

// The states a check can be in.
const (
	StateOK      = "ok"
	StateFailed  = "failed"
	StatePending = "pending"
	StateWaiting = "waiting"
)

var (
	cardRanks = []string{"A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"}
	cardSuits = []string{"S", "H", "D", "C"}
)

// Check is one step of a verification: a name, a state (ok, failed, pending
// or waiting) and a sentence.
type Check struct {
	Name   string `json:"name"`
	State  string `json:"state"`
	Detail string `json:"detail"`
}

// Report is the outcome of checking a proof.
//
// A check in the "waiting" state (the Bitcoin timestamp before it can be
// confirmed, or the link from the next batch before there is one) is listed
// but not counted.
type Report struct {
	ProofID string
	Checks  []Check
}

// Failed reports whether at least one check failed.
func (r *Report) Failed() bool {
	for _, c := range r.Checks {
		if c.State == StateFailed {
			return true
		}
	}
	return false
}

// Pending reports whether nothing failed but the random data is not public
// yet. Check again later.
func (r *Report) Pending() bool {
	if r.Failed() {
		return false
	}
	for _, c := range r.Checks {
		if c.State == StatePending {
			return true
		}
	}
	return false
}

// Counted holds the checks that decide the state.
func (r *Report) Counted() []Check {
	var out []Check
	for _, c := range r.Checks {
		if c.State != StateWaiting {
			out = append(out, c)
		}
	}
	return out
}

// Waiting reports whether a check is listed but not counted.
func (r *Report) Waiting() bool {
	for _, c := range r.Checks {
		if c.State == StateWaiting {
			return true
		}
	}
	return false
}

// OK reports whether every counted check passed.
func (r *Report) OK() bool {
	counted := r.Counted()
	if len(counted) == 0 {
		return false
	}
	for _, c := range counted {
		if c.State != StateOK {
			return false
		}
	}
	return true
}

// State is "failed", "pending" or "ok".
func (r *Report) State() string {
	if r.Failed() {
		return StateFailed
	}
	if r.Pending() {
		return StatePending
	}
	return StateOK
}

// String lists the proof's state and every check, one per line.
func (r *Report) String() string {
	lines := []string{fmt.Sprintf("Proof %s: %s", r.ProofID, r.State())}
	for _, c := range r.Checks {
		lines = append(lines, fmt.Sprintf("  [%s] %s: %s", c.State, c.Name, c.Detail))
	}
	return strings.Join(lines, "\n")
}

// VerifyOptions changes how Verify runs. The zero value checks everything
// against the live site.
type VerifyOptions struct {
	// BaseURL is the site to read from. Only change it for testing.
	BaseURL string
	// Timeout for each download. The default is 30 seconds.
	Timeout time.Duration
	// Expect is the result the API gave you. When set, one more check confirms
	// that it is what the proof produces.
	Expect any
	// NoTimestamp skips the Bitcoin timestamp check, the only one that
	// contacts a server other than the site.
	NoTimestamp bool
	// Explorer is the block explorer the timestamp check asks (an
	// Esplora-style API). The default is mempool.space.
	Explorer string
	// NoChain skips the check that the next batch carries this batch's
	// fingerprint.
	NoChain bool
}

type httpError struct{ code int }

func (e *httpError) Error() string { return "the site answered " + strconv.Itoa(e.code) }

func missing(err error) bool {
	var he *httpError
	return errors.As(err, &he) && (he.code == 403 || he.code == 404)
}

// httpGet downloads a public file. Tests replace it.
var httpGet = func(url string, timeout time.Duration) ([]byte, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	resp, err := (&http.Client{Timeout: timeout}).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, &httpError{resp.StatusCode}
	}
	return io.ReadAll(resp.Body)
}

func decodeJSON(raw []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	return canon(v), nil
}

func decodeObject(raw []byte) (map[string]any, error) {
	v, err := decodeJSON(raw)
	if err != nil {
		return nil, err
	}
	m, ok := v.(map[string]any)
	if !ok {
		return nil, errors.New("not a JSON object")
	}
	return m, nil
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func proofID(idOrLink string) string {
	s := strings.TrimRight(strings.TrimSpace(idOrLink), "/")
	if i := strings.LastIndex(s, "/"); i >= 0 {
		s = s[i+1:]
	}
	return strings.ToUpper(s)
}

// FetchProof downloads a proof by its id or link. It needs no API key.
func FetchProof(idOrLink string) (map[string]any, error) {
	return fetchProof(idOrLink, Site, 30*time.Second)
}

func fetchProof(idOrLink, base string, timeout time.Duration) (map[string]any, error) {
	pid := proofID(idOrLink)
	raw, err := httpGet(strings.TrimRight(base, "/")+"/api/proof?id="+pid, timeout)
	if err != nil {
		var he *httpError
		if errors.As(err, &he) {
			return nil, fmt.Errorf("proof %s: the site answered %d", pid, he.code)
		}
		return nil, err
	}
	return decodeObject(raw)
}

func parseTime(v any) (time.Time, error) {
	s, _ := v.(string)
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t, nil
	}
	return time.Parse("2006-01-02T15:04:05.999999999", s)
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func obj(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func list(v any) []any {
	l, _ := v.([]any)
	return l
}

func ints(v any) ([]int64, bool) {
	l, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := make([]int64, len(l))
	for i, x := range l {
		n, ok := toInt(x)
		if !ok {
			return nil, false
		}
		out[i] = n
	}
	return out, true
}

func asBytes(r []int64) ([]byte, bool) {
	out := make([]byte, len(r))
	for i, x := range r {
		if x < 0 || x > 255 {
			return nil, false
		}
		out[i] = byte(x)
	}
	return out, true
}

// Shape rebuilds the developer API's answer from a proof. It returns nil when
// the proof is not an API call or does not carry what is needed (a very long
// item list is stored as a fingerprint only).
//
// A proof stores the raw draw: indexes and numbers. The API turns those into
// heads and tails, names, cards and so on by fixed public rules; this repeats
// them. Whole numbers come back as int64, lists as []any and objects as
// map[string]any, the same forms a decoded API answer has.
func Shape(proof map[string]any) (out any) {
	defer func() {
		if recover() != nil {
			out = nil
		}
	}()
	tool := str(proof["tool"])
	if !strings.HasPrefix(tool, "api-") {
		return nil
	}
	c := obj(proof["ctx"])
	if c == nil {
		c = map[string]any{}
	}
	result := proof["result"]
	need := func(key string) any {
		v, ok := c[key]
		if !ok {
			panic("missing")
		}
		return v
	}
	num := func(v any) int64 {
		n, ok := toInt(v)
		if !ok {
			panic("not a number")
		}
		return n
	}
	flat := func() []int64 {
		r, ok := ints(result)
		if !ok {
			panic("not numbers")
		}
		return r
	}
	items := func() []any {
		l, ok := need("items").([]any)
		if !ok {
			panic("no items")
		}
		return l
	}
	switch tool[4:] {
	case "integers":
		return canon(result)
	case "dice":
		var total int64
		for _, g := range list(result) {
			rolls, ok := ints(g)
			if !ok {
				panic("not numbers")
			}
			for _, x := range rolls {
				total += x
			}
		}
		return map[string]any{"rolls": canon(result), "total": total}
	case "coin":
		r := flat()
		faces := make([]any, len(r))
		for i, x := range r {
			if x != 0 {
				faces[i] = "heads"
			} else {
				faces[i] = "tails"
			}
		}
		return faces
	case "pick", "shuffle":
		its, r := items(), flat()
		if ws, ok := c["weights"]; ok {
			var owner []int
			for i, w := range list(ws) {
				for k := int64(0); k < num(w); k++ {
					owner = append(owner, i)
				}
			}
			picked := []any{}
			if unique, _ := obj(proof["spec"])["unique"].(bool); !unique {
				for _, t := range r {
					picked = append(picked, its[owner[t]])
				}
				return picked
			}
			seen := map[int]bool{}
			count := int(num(need("count")))
			for _, t := range r {
				if o := owner[t]; !seen[o] {
					seen[o] = true
					if len(picked) < count {
						picked = append(picked, its[o])
					}
				}
			}
			return picked
		}
		picked := make([]any, len(r))
		for i, x := range r {
			picked[i] = its[x]
		}
		return picked
	case "strings":
		chars, n, r := []rune(str(need("chars"))), int(num(need("length"))), flat()
		words := []any{}
		for k := 0; k < len(r); k += n {
			var sb strings.Builder
			for _, i := range r[k:min(k+n, len(r))] {
				sb.WriteRune(chars[i])
			}
			words = append(words, sb.String())
		}
		return words
	case "uuids":
		b, ok := asBytes(flat())
		if !ok {
			panic("not bytes")
		}
		if strings.HasPrefix(str(c["format"]), "uuid7") {
			ms := num(need("ms"))
			var ids []string
			for k := 0; k < len(b); k += 10 {
				ids = append(ids, UUID7(b[k:k+10], ms))
			}
			sort.Strings(ids)
			sorted := make([]any, len(ids))
			for i, id := range ids {
				sorted[i] = id
			}
			return sorted
		}
		ids := []any{}
		for k := 0; k < len(b); k += 16 {
			u := append([]byte(nil), b[k:k+16]...)
			u[6] = (u[6] & 0x0F) | 0x40
			u[8] = (u[8] & 0x3F) | 0x80
			h := hex.EncodeToString(u)
			ids = append(ids, h[:8]+"-"+h[8:12]+"-"+h[12:16]+"-"+h[16:20]+"-"+h[20:])
		}
		return ids
	case "decimals":
		places, r := int(num(need("places"))), flat()
		vals := make([]any, len(r))
		for i, x := range r {
			// the double nearest to the value written with that many decimal places
			v, _ := strconv.ParseFloat(strconv.FormatFloat(float64(x)/pow10(places), 'f', places, 64), 64)
			vals[i] = canon(v)
		}
		return vals
	case "bytes":
		b, ok := asBytes(flat())
		if !ok {
			panic("not bytes")
		}
		if f, has := c["format"]; !has || str(f) == "hex" {
			return hex.EncodeToString(b)
		}
		return base64.StdEncoding.EncodeToString(b)
	case "teams":
		its, n, r := items(), int(num(need("teams"))), flat()
		teams := make([]any, n)
		for t := 0; t < n; t++ {
			team := []any{}
			for k := t; k < len(r); k += n {
				team = append(team, its[r[k]])
			}
			teams[t] = team
		}
		return map[string]any{"teams": teams}
	case "cards":
		per := int64(52)
		if j, _ := c["jokers"].(bool); j {
			per = 54
		}
		r := flat()
		cards := make([]any, len(r))
		for i, x := range r {
			n := x % per
			if n >= 52 {
				cards[i] = "JOKER"
			} else {
				cards[i] = cardRanks[n%13] + cardSuits[n/13]
			}
		}
		return cards
	case "sets":
		if s, _ := c["sort"].(bool); !s {
			return canon(result)
		}
		sets := []any{}
		for _, g := range list(result) {
			row, ok := ints(g)
			if !ok {
				panic("not numbers")
			}
			sort.Slice(row, func(a, b int) bool { return row[a] < row[b] })
			sets = append(sets, canon(row))
		}
		return sets
	case "gaussian":
		vals := Gaussian(flat(), toFloat(need("mean")), toFloat(need("sd")), int(num(need("places"))))
		return canon(vals)
	case "seed":
		b, ok := asBytes(flat())
		if !ok {
			panic("not bytes")
		}
		s := Seed(b, int(num(need("bits"))))
		return map[string]any{"seed": s.Seed, "hex": s.Hex, "bits": int64(s.Bits)}
	case "assign":
		var ids []any
		if its, ok := c["items"]; ok {
			ids = list(its)
		} else {
			for i := int64(1); i <= num(need("n")); i++ {
				ids = append(ids, i)
			}
		}
		var arms []string
		for _, a := range list(need("arms")) {
			arms = append(arms, str(a))
		}
		var ratio []int
		for _, w := range list(need("ratio")) {
			ratio = append(ratio, int(num(w)))
		}
		var blocks [][]int64
		for _, g := range list(result) {
			row, ok := ints(g)
			if !ok {
				panic("not numbers")
			}
			blocks = append(blocks, row)
		}
		pairs, counts := Assign(blocks, ids, arms, ratio, int(num(need("block"))))
		assignments := make([]any, len(pairs))
		for i, p := range pairs {
			assignments[i] = []any{p[0], p[1]}
		}
		tally := map[string]any{}
		for a, n := range counts {
			tally[a] = int64(n)
		}
		return map[string]any{"assignments": assignments, "counts": tally}
	}
	return nil
}

func toFloat(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int64:
		return float64(n)
	case int:
		return float64(n)
	case json.Number:
		f, err := n.Float64()
		if err == nil {
			return f
		}
	}
	panic("not a number")
}

// timestampCheck is step 5 for one batch: its lock-in record (the raw bytes of
// the commit file) against the Bitcoin blockchain.
func timestampCheck(batch string, record []byte, base string, timeout time.Duration, explorer string) (string, string) {
	raw, err := httpGet(base+"/data/commit/"+batch+".ots", timeout)
	if err != nil {
		if missing(err) {
			return StateWaiting, fmt.Sprintf("Batch %s has no outside timestamp yet. One is requested when a batch is committed.", batch)
		}
		var he *httpError
		if errors.As(err, &he) {
			return StateWaiting, fmt.Sprintf("The timestamp proof of batch %s could not be loaded: the site answered %d.", batch, he.code)
		}
		return StateWaiting, fmt.Sprintf("The timestamp proof of batch %s could not be read: %v.", batch, err)
	}
	stamp, err := ReadTimestamp(raw)
	if err != nil {
		return StateWaiting, fmt.Sprintf("The timestamp proof of batch %s could not be read: %v.", batch, err)
	}
	if stamp.Digest != sha256Hex(record) {
		return StateFailed, fmt.Sprintf("The timestamp proof published for batch %s does not start from its lock-in record.", batch)
	}
	if len(stamp.Bitcoin) == 0 {
		return StateWaiting, fmt.Sprintf("The lock-in record of batch %s has been sent for an outside timestamp. "+
			"It reaches the Bitcoin blockchain a few hours after the batch is committed.", batch)
	}
	height, root := stamp.Bitcoin[0].Height, stamp.Bitcoin[0].Root
	short := timeout
	if short > 8*time.Second {
		short = 8 * time.Second
	}
	block, err := func() (map[string]any, error) {
		hashRaw, err := httpGet(fmt.Sprintf("%s/api/block-height/%d", explorer, height), short)
		if err != nil {
			return nil, err
		}
		blockHash := strings.TrimSpace(string(hashRaw))
		if len(blockHash) != 64 || strings.Trim(blockHash, "0123456789abcdef") != "" {
			return nil, errors.New("no such block")
		}
		blockRaw, err := httpGet(explorer+"/api/block/"+blockHash, short)
		if err != nil {
			return nil, err
		}
		b, err := decodeObject(blockRaw)
		if err != nil {
			return nil, err
		}
		if _, ok := b["merkle_root"].(string); !ok {
			return nil, errors.New("no block header")
		}
		return b, nil
	}()
	if err != nil {
		return StateWaiting, fmt.Sprintf("The timestamp proof of batch %s ends in Bitcoin block %d, but the block explorer (%s) "+
			"could not be reached to compare it: %v.", batch, height, explorer, err)
	}
	if str(block["merkle_root"]) != root {
		return StateFailed, fmt.Sprintf("The timestamp proof of batch %s ends in %s, which is not the root in the header of Bitcoin block %d (%s).",
			batch, root, height, str(block["merkle_root"]))
	}
	if mined, ok := toInt(block["timestamp"]); ok {
		at := time.Unix(mined, 0).UTC().Format("2006-01-02T15:04:05Z")
		return StateOK, fmt.Sprintf("The lock-in record of batch %s is in Bitcoin block %d, mined at %s.", batch, height, at)
	}
	return StateOK, fmt.Sprintf("The lock-in record of batch %s is in Bitcoin block %d, whose header carries the value the proof ends in.", batch, height)
}

// nextBatch is the id of the batch committed after this one, "" when there is
// none yet. Read from the published day lists.
func nextBatch(batch, base string, timeout time.Duration) (string, error) {
	dayList := func(day string) ([]string, error) {
		raw, err := httpGet(base+"/data/commit/day/"+day+".json", timeout)
		if err != nil {
			if missing(err) {
				return nil, nil
			}
			return nil, err
		}
		d, err := decodeObject(raw)
		if err != nil {
			return nil, err
		}
		var ids []string
		for _, b := range list(d["batches"]) {
			id, ok := obj(b)["batch"].(string)
			if !ok {
				return nil, errors.New("a day list entry has no batch id")
			}
			ids = append(ids, id)
		}
		sort.Strings(ids)
		return ids, nil
	}
	if len(batch) < 8 {
		return "", errors.New("not a batch id")
	}
	day := batch[:8]
	here, err := dayList(day)
	if err != nil {
		return "", err
	}
	at := sort.SearchStrings(here, batch)
	if at >= len(here) || here[at] != batch {
		return "", nil
	}
	if at < len(here)-1 {
		return here[at+1], nil
	}
	raw, err := httpGet(base+"/data/commit/recent.json", timeout)
	if err != nil {
		return "", err
	}
	recent, err := decodeObject(raw)
	if err != nil {
		return "", err
	}
	var later []string
	for _, d := range list(recent["days"]) {
		if id := str(obj(d)["day"]); id > day {
			later = append(later, id)
		}
	}
	if len(later) == 0 {
		return "", nil
	}
	sort.Strings(later)
	next, err := dayList(later[0])
	if err != nil || len(next) == 0 {
		return "", err
	}
	return next[0], nil
}

// sealedByList handles a batch from before the chain: its record must be in
// the list of earlier records that the first chained batch carries.
func sealedByList(batch string, record []byte, base string, timeout time.Duration) (string, string) {
	older := fmt.Sprintf("Batch %s was committed before lock-in records were chained. It rests on its own timestamp.", batch)
	unreadable := func(err error) (string, string) {
		if missing(err) {
			return StateWaiting, older
		}
		var he *httpError
		if errors.As(err, &he) {
			return StateWaiting, fmt.Sprintf("The list of earlier lock-in records could not be read: the site answered %d.", he.code)
		}
		return StateWaiting, fmt.Sprintf("The list of earlier lock-in records could not be read: %v.", err)
	}
	raw, err := httpGet(base+"/data/commit/anchor.json", timeout)
	if err != nil {
		return unreadable(err)
	}
	lst, err := decodeObject(raw)
	if err != nil {
		return unreadable(err)
	}
	through, ok := lst["through"].(string)
	if !ok {
		return unreadable(errors.New("the list does not say which batch it runs through"))
	}
	first, err := nextBatch(through, base, timeout)
	if err != nil {
		return unreadable(err)
	}
	if first == "" {
		return StateWaiting, older
	}
	headRaw, err := httpGet(base+"/data/commit/"+first+".json", timeout)
	if err != nil {
		return unreadable(err)
	}
	head, err := decodeObject(headRaw)
	if err != nil {
		return unreadable(err)
	}
	anchor := obj(head["anchor"])
	if len(anchor) == 0 {
		return StateWaiting, older
	}
	if str(anchor["sha256"]) != sha256Hex(raw) || str(obj(head["prev"])["batch"]) != through {
		return StateFailed, fmt.Sprintf("The list of earlier lock-in records does not match the fingerprint that batch %s, the first in the chain, carries.", first)
	}
	held := ""
	for _, row := range list(lst["files"]) {
		if pair := list(row); len(pair) >= 2 && str(pair[0]) == batch {
			held = str(pair[1])
		}
	}
	if held == sha256Hex(record) {
		return StateOK, fmt.Sprintf("Batch %s is older than the chain. Its lock-in record is in the list of the %v earlier records, and batch %s, "+
			"the first in the chain, carries that list's fingerprint.", batch, lst["n"], first)
	}
	return StateFailed, fmt.Sprintf("The list of earlier lock-in records does not hold the fingerprint of batch %s as published now.", batch)
}

// chainCheck is step 6 for one batch: the next batch's lock-in record must
// carry this record's SHA-256.
func chainCheck(batch string, record []byte, base string, timeout time.Duration) (string, string) {
	unreadable := func(err error) (string, string) {
		return StateWaiting, fmt.Sprintf("The batch after %s could not be read to check the link: %v.", batch, err)
	}
	next, err := nextBatch(batch, base, timeout)
	if err != nil {
		return unreadable(err)
	}
	if next == "" {
		return StateWaiting, fmt.Sprintf("No later batch has sealed the lock-in record of batch %s yet. The next batch is committed within minutes.", batch)
	}
	raw, err := httpGet(base+"/data/commit/"+next+".json", timeout)
	if err != nil {
		return unreadable(err)
	}
	commit, err := decodeObject(raw)
	if err != nil {
		return unreadable(err)
	}
	prev := obj(commit["prev"])
	if len(prev) == 0 {
		return sealedByList(batch, record, base, timeout)
	}
	if str(prev["batch"]) == batch && str(prev["sha256"]) == sha256Hex(record) {
		return StateOK, fmt.Sprintf("The next batch, %s, carries the fingerprint of the lock-in record of batch %s.", next, batch)
	}
	return StateFailed, fmt.Sprintf("The next batch, %s, does not carry the fingerprint of the lock-in record of batch %s as published now.", next, batch)
}

// Verify checks a proof. proof is a proof id, a proof link or the proof itself
// (a map[string]any). opts may be nil.
//
// It returns a Report. report.OK() is true only when every counted check passed.
func Verify(proof any, opts *VerifyOptions) (*Report, error) {
	o := VerifyOptions{}
	if opts != nil {
		o = *opts
	}
	if o.BaseURL == "" {
		o.BaseURL = Site
	}
	if o.Timeout == 0 {
		o.Timeout = 30 * time.Second
	}
	if o.Explorer == "" {
		o.Explorer = Explorer
	}
	base := strings.TrimRight(o.BaseURL, "/")

	var p map[string]any
	switch v := proof.(type) {
	case map[string]any:
		p = canon(v).(map[string]any)
	case string:
		fetched, err := fetchProof(v, base, o.Timeout)
		if err != nil {
			return nil, err
		}
		p = fetched
	default:
		return nil, errors.New("a proof is an id, a link or the proof record")
	}

	var checks []Check
	add := func(name, state, detail string) {
		checks = append(checks, Check{name, state, detail})
	}
	pick := func(ok bool, yes, no string) (string, string) {
		if ok {
			return StateOK, yes
		}
		return StateFailed, no
	}

	data, err := hex.DecodeString(str(p["bytes_hex"]))
	if err != nil {
		return nil, errors.New("the proof's bytes are not hex")
	}
	state, detail := pick(sha256Hex(data) == str(p["bytes_sha256"]),
		"The random data matches its fingerprint.", "The random data does not match its fingerprint.")
	add("bytes", state, detail)

	if str(p["engine"]) != EngineVersion {
		add("engine", StateFailed, fmt.Sprintf("The proof was made with %v; this library runs %s.", p["engine"], EngineVersion))
	} else {
		src := NewByteSource(data)
		again, err := Run(obj(p["spec"]), src)
		if err != nil {
			add("rerun", StateFailed, fmt.Sprintf("The draw could not be re-run: %v", err))
		} else {
			state, detail := pick(reflect.DeepEqual(canon(again), canon(p["result"])) && src.Used == len(data),
				"Re-running the draw on the same data gives the same result.",
				"Re-running the draw on the same data gives a different result.")
			add("rerun", state, detail)
		}
	}

	if o.Expect != nil {
		expect := canon(normalize(o.Expect))
		shaped := Shape(p)
		switch {
		case shaped != nil:
			state, detail := pick(reflect.DeepEqual(canon(shaped), expect),
				"The answer you were given is what the proof produces.", "The answer you were given is not what the proof produces.")
			add("result", state, detail)
		case strings.HasPrefix(str(p["tool"]), "api-"):
			add("result", StateFailed, "The proof does not carry what is needed to rebuild the API answer (a long list is stored as a fingerprint only).")
		default:
			state, detail := pick(reflect.DeepEqual(expect, canon(p["result"])), "The result matches the proof.", "The result differs from the proof.")
			add("result", state, detail)
		}
	}

	when, err := parseTime(p["time"])
	if err != nil {
		return nil, errors.New("the proof has no readable time")
	}
	var batches []string
	stamped := map[string][]byte{} // batch -> the raw bytes of its lock-in record
	offset := 0
	for _, s := range list(p["segments"]) {
		seg := obj(s)
		length, _ := toInt(seg["length"])
		seq, _ := toInt(seg["seq"])
		segOffset, _ := toInt(seg["offset"])
		batch := str(seg["batch"])
		var part []byte
		if offset <= len(data) {
			part = data[offset:min(offset+int(length), len(data))]
		}
		offset += int(length)
		label := fmt.Sprintf("block %d", seq)

		raw, err := httpGet(base+"/data/commit/"+batch+".json", o.Timeout)
		var commit map[string]any
		if err == nil {
			commit, err = decodeObject(raw)
		}
		if err != nil {
			add("locked in", StateFailed, fmt.Sprintf("The published record for %s could not be loaded: %v", label, err))
			continue
		}
		if _, seen := stamped[batch]; !seen {
			stamped[batch] = raw
			batches = append(batches, batch)
		}
		locked := false
		for _, b := range list(commit["blocks"]) {
			entry := obj(b)
			if n, ok := toInt(entry["seq"]); ok && n == seq {
				at, err := parseTime(commit["time"])
				locked = err == nil && str(entry["sha256"]) == str(seg["block_sha256"]) && !at.After(when)
				break
			}
		}
		state, detail := pick(locked,
			fmt.Sprintf("The fingerprint of %s was published at %v, before the draw at %v.", label, commit["time"], p["time"]),
			fmt.Sprintf("The fingerprint of %s does not match the published one, or was published after the draw.", label))
		add("locked in", state, detail)

		block, err := httpGet(fmt.Sprintf("%s/data/blocks/%010d.bin", base, seq), o.Timeout)
		if err != nil {
			if missing(err) {
				add("public data", StatePending, fmt.Sprintf("The data of %s is not public yet. It is published once it is used up, usually within 20 minutes.", label))
			} else {
				add("public data", StateFailed, fmt.Sprintf("The data of %s could not be loaded: %v", label, err))
			}
			continue
		}
		end := segOffset + length
		match := sha256Hex(block) == str(seg["block_sha256"]) && segOffset >= 0 && end <= int64(len(block)) &&
			bytes.Equal(block[segOffset:end], part)
		state, detail = pick(match,
			fmt.Sprintf("The published %s holds these bytes at offset %d.", label, segOffset),
			fmt.Sprintf("The published %s does not hold these bytes at the stated place.", label))
		add("public data", state, detail)
	}
	if offset != len(data) {
		add("segments", StateFailed, "The proof's segments do not account for all of its bytes.")
	}
	if !o.NoTimestamp {
		explorer := strings.TrimRight(o.Explorer, "/")
		for _, batch := range batches {
			state, detail := timestampCheck(batch, stamped[batch], base, o.Timeout, explorer)
			add("timestamp", state, detail)
		}
	}
	if !o.NoChain {
		for _, batch := range batches {
			state, detail := chainCheck(batch, stamped[batch], base, o.Timeout)
			add("chain", state, detail)
		}
	}
	return &Report{ProofID: str(p["id"]), Checks: checks}, nil
}

// normalize turns a typed Go value (a struct, a typed slice, a SeedValue)
// into the plain forms a decoded JSON answer has, by a round trip through JSON.
func normalize(v any) any {
	switch v.(type) {
	case map[string]any, []any, string, int64, float64, bool, json.Number:
		return v
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	out, err := decodeJSON(raw)
	if err != nil {
		return v
	}
	return out
}
