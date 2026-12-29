package qrandom

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
)

func load(t *testing.T, name string) any {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("..", "vectors", name))
	if err != nil {
		t.Fatal(err)
	}
	v, err := decodeJSON(raw)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

// The engine must give the service's exact results on the shared test vectors.
func TestEngineVectors(t *testing.T) {
	vectors := list(load(t, "engine.json"))
	if len(vectors) <= 100 {
		t.Fatalf("only %d vectors", len(vectors))
	}
	for _, v := range vectors {
		c := obj(v)
		data, _ := hex.DecodeString(str(c["bytes_hex"]))
		src := NewByteSource(data)
		got, err := Run(obj(c["spec"]), src)
		if err != nil {
			t.Fatalf("%v: %v", c["spec"], err)
		}
		if !reflect.DeepEqual(canon(got), c["result"]) {
			t.Fatalf("%v: got %v, want %v", c["spec"], got, c["result"])
		}
		if src.Used != len(data) {
			t.Fatalf("%v: used %d of %d bytes", c["spec"], src.Used, len(data))
		}
	}
}

func TestEngineRunsOut(t *testing.T) {
	spec := map[string]any{"op": "ints", "lo": 1, "hi": 6, "count": 5, "unique": false}
	if _, err := Run(spec, NewByteSource([]byte{1})); !errors.Is(err, ErrExhausted) {
		t.Fatalf("got %v", err)
	}
}

func proofOf(tool string, spec map[string]any, result any, ctx map[string]any, data []byte) map[string]any {
	if data == nil {
		data = []byte{}
	}
	if ctx == nil {
		ctx = map[string]any{}
	}
	p := map[string]any{"id": "TEST", "engine": "qr-engine/1", "time": "2026-01-01T00:00:00.000Z", "tool": tool, "spec": spec,
		"ctx": ctx, "result": result, "bytes_hex": hex.EncodeToString(data), "bytes_sha256": sha256Hex(data), "segments": []any{}}
	return canon(p).(map[string]any)
}

func TestShapeVectors(t *testing.T) {
	cases := list(obj(load(t, "shape.json"))["cases"])
	if len(cases) < 16 {
		t.Fatalf("only %d cases", len(cases))
	}
	for _, v := range cases {
		c := obj(v)
		got := Shape(proofOf(str(c["tool"]), map[string]any{}, c["result"], obj(c["ctx"]), nil))
		if !reflect.DeepEqual(canon(got), c["want"]) {
			t.Fatalf("%v %v:\n got %v\nwant %v", c["tool"], c["ctx"], got, c["want"])
		}
	}
}

func TestShapes(t *testing.T) {
	spec := map[string]any{"op": "ints", "lo": 0, "hi": 9, "count": 1, "unique": false}
	L := func(xs ...any) []any { return xs }
	for _, c := range []struct {
		tool   string
		result any
		ctx    map[string]any
		want   any
	}{
		{"api-coin", L(1, 0), nil, L("heads", "tails")},
		{"api-dice", L(L(3, 4), L(20)), nil, map[string]any{"rolls": L(L(3, 4), L(20)), "total": 27}},
		{"api-pick", L(2, 0), map[string]any{"items": L("a", "b", "c")}, L("c", "a")},
		{"api-strings", L(0, 1, 2, 2), map[string]any{"chars": "xyz", "length": 2}, L("xy", "zz")},
		{"api-decimals", L(5, 123456), map[string]any{"places": 6}, L(0.000005, 0.123456)},
		{"api-bytes", L(0, 255), map[string]any{"format": "hex"}, "00ff"},
		{"api-bytes", L(0, 255), map[string]any{"format": "base64"}, "AP8="},
		{"api-teams", L(3, 0, 2, 1), map[string]any{"items": L("a", "b", "c", "d"), "teams": 2}, map[string]any{"teams": L(L("d", "c"), L("a", "b"))}},
		{"api-cards", L(0, 13, 51, 62), map[string]any{"jokers": false}, L("AS", "AH", "KC", "JS")},
		{"api-cards", L(52, 53, 54), map[string]any{"jokers": true}, L("JOKER", "JOKER", "AS")},
		{"api-sets", L(L(5, 1), L(9, 2)), map[string]any{"sort": true}, L(L(1, 5), L(2, 9))},
		{"api-uuids", L(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15), nil, L("00010203-0405-4607-8809-0a0b0c0d0e0f")},
	} {
		got := Shape(proofOf(c.tool, spec, c.result, c.ctx, nil))
		if !reflect.DeepEqual(canon(got), canon(c.want)) {
			t.Errorf("%s: got %v, want %v", c.tool, got, c.want)
		}
	}
}

func TestWeightedPick(t *testing.T) {
	ctx := map[string]any{"items": []any{"a", "b"}, "weights": []any{1, 2}, "count": 2}
	uniq := map[string]any{"op": "ints", "lo": 0, "hi": 2, "count": 3, "unique": true}
	if got := Shape(proofOf("api-pick", uniq, []any{2, 1, 0}, ctx, nil)); !reflect.DeepEqual(got, []any{"b", "a"}) {
		t.Errorf("unique: %v", got)
	}
	rep := map[string]any{"op": "ints", "lo": 0, "hi": 2, "count": 2, "unique": false}
	if got := Shape(proofOf("api-pick", rep, []any{2, 2}, ctx, nil)); !reflect.DeepEqual(got, []any{"b", "b"}) {
		t.Errorf("repeats: %v", got)
	}
}

func TestNotAnAPICall(t *testing.T) {
	if Shape(proofOf("wheel", nil, 2, nil, nil)) != nil {
		t.Error("a wheel proof has no API answer")
	}
	if Shape(proofOf("api-pick", nil, []any{0}, map[string]any{"items_count": 5000}, nil)) != nil {
		t.Error("a long list cannot be rebuilt")
	}
}

func states(t *testing.T, p map[string]any, o *VerifyOptions) map[string]string {
	t.Helper()
	r, err := Verify(p, o)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, c := range r.Checks {
		out[c.Name] = c.State
	}
	return out
}

func with(p map[string]any, key string, value any) map[string]any {
	out := map[string]any{}
	for k, v := range p {
		out[k] = v
	}
	out[key] = value
	return out
}

func TestChangedProofFails(t *testing.T) {
	spec := map[string]any{"op": "ints", "lo": 1, "hi": 6, "count": 1, "unique": false}
	good := proofOf("number", spec, []any{3}, nil, []byte{2})
	if s := states(t, good, nil); s["bytes"] != "ok" || s["rerun"] != "ok" {
		t.Fatalf("good proof: %v", s)
	}
	if s := states(t, with(good, "result", []any{4}), nil); s["rerun"] != "failed" {
		t.Error("a changed result must fail")
	}
	if s := states(t, with(good, "bytes_hex", "03"), nil); s["bytes"] != "failed" {
		t.Error("changed bytes must fail")
	}
	if s := states(t, with(good, "engine", "qr-engine/9"), nil); s["engine"] != "failed" {
		t.Error("another engine must fail")
	}
	if s := states(t, good, &VerifyOptions{Expect: []int{4}}); s["result"] != "failed" {
		t.Error("a wrong expected result must fail")
	}
	if s := states(t, good, &VerifyOptions{Expect: []int{3}}); s["result"] != "ok" {
		t.Error("the right expected result must pass")
	}
	// a proof that does not say where its bytes came from is not a pass
	if r, _ := Verify(good, nil); !r.Failed() {
		t.Error("a proof with no segments must not pass")
	}
}

func TestTimestamp(t *testing.T) {
	v := obj(load(t, "timestamp.json"))
	raw, _ := hex.DecodeString(str(v["ots_hex"]))
	stamp, err := ReadTimestamp(raw)
	if err != nil {
		t.Fatal(err)
	}
	if stamp.Digest != str(v["record_sha256"]) {
		t.Errorf("digest %s", stamp.Digest)
	}
	want := list(v["bitcoin"])
	if len(stamp.Bitcoin) != len(want) {
		t.Fatalf("got %d attestations, want %d", len(stamp.Bitcoin), len(want))
	}
	for i, w := range want {
		h, _ := toInt(obj(w)["height"])
		if stamp.Bitcoin[i].Height != h || stamp.Bitcoin[i].Root != str(obj(w)["root"]) {
			t.Errorf("attestation %d: %+v", i, stamp.Bitcoin[i])
		}
	}
	if _, err := ReadTimestamp(make([]byte, 80)); err == nil {
		t.Error("80 zero bytes are not a proof")
	}
	if _, err := ReadTimestamp(raw[:len(raw)-5]); err == nil {
		t.Error("a cut proof must be refused")
	}
}

func TestWaitingIsListedButNotCounted(t *testing.T) {
	r := &Report{"X", []Check{{"bytes", "ok", ""}, {"timestamp", "waiting", ""}}}
	if !r.OK() || r.State() != "ok" || !r.Waiting() {
		t.Error("a waiting step must not change an ok report")
	}
	if (&Report{"X", []Check{{"timestamp", "waiting", ""}}}).OK() {
		t.Error("a report with nothing counted is not ok")
	}
	if (&Report{"X", []Check{{"bytes", "ok", ""}, {"timestamp", "failed", ""}}}).State() != "failed" {
		t.Error("a failed timestamp fails the report")
	}
}

// ---- the chain of lock-in records

var (
	chainRec = []byte(`{"batch": "20270101-000000", "blocks": []}`)
	chainFP  = sha256Hex(chainRec)
)

func runChain(t *testing.T, files map[string]any) (string, string) {
	t.Helper()
	old := httpGet
	defer func() { httpGet = old }()
	httpGet = func(url string, _ time.Duration) ([]byte, error) {
		path := strings.SplitN(url, "example.test", 2)[1]
		f, ok := files[path]
		if !ok {
			return nil, &httpError{404}
		}
		if raw, ok := f.([]byte); ok {
			return raw, nil
		}
		return json.Marshal(f)
	}
	return chainCheck("20270101-000000", chainRec, "https://example.test", 5*time.Second)
}

func day(ids ...string) map[string]any {
	var batches []any
	for _, id := range ids {
		batches = append(batches, map[string]any{"batch": id})
	}
	return map[string]any{"day": ids[0][:8], "batches": batches}
}

func prev(batch, fp string) map[string]any {
	return map[string]any{"prev": map[string]any{"batch": batch, "sha256": fp}}
}

// A site where 20270101-000000 is from before the chain: the next batch has
// no prev, and a list seals the earlier ones.
func older(listFP, held string) map[string]any {
	if held == "" {
		held = chainFP
	}
	lst, _ := json.Marshal(map[string]any{"v": 1, "through": "20270101-000130", "n": 2,
		"files": []any{[]any{"20270101-000000", held}, []any{"20270101-000130", strings.Repeat("a", 64)}}})
	if listFP == "" {
		listFP = sha256Hex(lst)
	}
	return map[string]any{
		"/data/commit/day/20270101.json":    day("20270101-000000", "20270101-000130", "20270101-000300"),
		"/data/commit/20270101-000130.json": map[string]any{"blocks": []any{}},
		"/data/commit/anchor.json":          lst,
		"/data/commit/20270101-000300.json": map[string]any{"prev": map[string]any{"batch": "20270101-000130", "sha256": strings.Repeat("b", 64)},
			"anchor": map[string]any{"sha256": listFP}},
	}
}

func TestChain(t *testing.T) {
	zeros := strings.Repeat("0", 64)
	for _, c := range []struct {
		name  string
		files map[string]any
		want  string
		says  string
	}{
		{"sealed by the next batch", map[string]any{
			"/data/commit/day/20270101.json":    day("20270101-000000", "20270101-000130"),
			"/data/commit/20270101-000130.json": prev("20270101-000000", chainFP)}, "ok", ""},
		{"next batch on a later day", map[string]any{
			"/data/commit/day/20270101.json":    day("20270101-000000"),
			"/data/commit/recent.json":          map[string]any{"days": []any{map[string]any{"day": "20270101"}, map[string]any{"day": "20270103"}}},
			"/data/commit/day/20270103.json":    day("20270103-000500"),
			"/data/commit/20270103-000500.json": prev("20270101-000000", chainFP)}, "ok", ""},
		{"a changed record fails", map[string]any{
			"/data/commit/day/20270101.json":    day("20270101-000000", "20270101-000130"),
			"/data/commit/20270101-000130.json": prev("20270101-000000", zeros)}, "failed", ""},
		{"newest batch waits", map[string]any{
			"/data/commit/day/20270101.json": day("20270101-000000"),
			"/data/commit/recent.json":       map[string]any{"days": []any{map[string]any{"day": "20270101"}}}}, "waiting", ""},
		{"batch from before the chain waits", map[string]any{
			"/data/commit/day/20270101.json":    day("20270101-000000", "20270101-000130"),
			"/data/commit/20270101-000130.json": map[string]any{"blocks": []any{}}}, "waiting", "before"},
		{"earlier batch sealed by the list", older("", ""), "ok", "older than the chain"},
		{"a changed list fails", older(zeros, ""), "failed", ""},
		{"a changed earlier record fails", older("", zeros), "failed", ""},
		{"unreadable lists wait", map[string]any{}, "waiting", ""},
	} {
		state, detail := runChain(t, c.files)
		if state != c.want || !strings.Contains(detail, c.says) {
			t.Errorf("%s: got %s (%s), want %s", c.name, state, detail, c.want)
		}
	}
}

// ---- the local secret helpers: the mixing stream and the shapes of what they build

func TestLocal(t *testing.T) {
	q, loc := make([]byte, 64), make([]byte, 32)
	for i := range q {
		q[i] = byte(i)
	}
	for i := range loc {
		loc[i] = byte(100 + i)
	}
	var want []byte
	for n := byte(0); n < 2; n++ {
		mac := hmac.New(sha256.New, loc)
		mac.Write(q)
		mac.Write([]byte{0, 0, 0, 0, 0, 0, 0, n})
		want = mac.Sum(want)
	}
	m, _ := NewMixer(q, loc)
	if !bytes.Equal(m.Read(64), want) {
		t.Fatal("the mixed stream is not HMAC-SHA256(local, quantum + counter)")
	}
	if _, err := NewMixer([]byte("short"), nil); err == nil {
		t.Error("a short run of quantum bytes must be refused")
	}

	m, _ = NewMixer(q, nil)
	seen := map[int]bool{}
	for i := 0; i < 4000; i++ {
		k, _ := m.Below(62)
		seen[k] = true
	}
	if len(seen) != 62 {
		t.Errorf("below(62) gave %d different values", len(seen))
	}
	if k, _ := m.Below(1000); k >= 1000 {
		t.Error("below(1000) out of range")
	}

	match := func(pattern, s string) {
		t.Helper()
		if !regexp.MustCompile(pattern).MatchString(s) {
			t.Errorf("%q does not match %s", s, pattern)
		}
	}
	for i := 0; i < 50; i++ {
		p, err := buildPassword(m, PasswordOptions{Length: 4})
		if err != nil {
			t.Fatal(err)
		}
		if !strings.ContainsAny(p, lowerChars) || !strings.ContainsAny(p, upperChars) || !strings.ContainsAny(p, digitChars) || !strings.ContainsAny(p, symbolChars) {
			t.Errorf("%q lacks a kind of character", p)
		}
	}
	p, _ := buildPassword(m, PasswordOptions{Length: 30, NoSymbols: true, Exclude: "l1O0"})
	match(`^[a-km-zA-NP-Z2-9]{30}$`, p)
	tok, _ := buildToken(m, 0, "", "")
	match(`^[0-9a-f]{64}$`, tok)
	tok, _ = buildToken(m, 24, "base64url", "sk_")
	match(`^sk_[A-Za-z0-9_-]{32}$`, tok)
	tok, _ = buildToken(m, 0, "base62", "")
	match(`^[0-9A-Za-z]{43}$`, tok)
	if k, _ := buildSecretKey(m, "django"); len(k) != 50 {
		t.Errorf("django key has %d characters", len(k))
	}
	k, _ := buildSecretKey(m, "rails")
	match(`^[0-9a-f]{128}$`, k)
	k, _ = buildSecretKey(m, "laravel")
	if raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(k, "base64:")); err != nil || len(raw) != 32 {
		t.Errorf("laravel key %q", k)
	}
	for _, kind := range SecretKinds {
		if k, err := buildSecretKey(m, kind); err != nil || len(k) < 32 {
			t.Errorf("%s: %q %v", kind, k, err)
		}
	}
	cs, err := buildCodes(m, CodeOptions{Count: 500, Length: 8})
	if err != nil {
		t.Fatal(err)
	}
	unique := map[string]bool{}
	for _, c := range cs {
		unique[c] = true
		match(`^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$`, c)
	}
	if len(unique) != 500 {
		t.Errorf("%d different codes of 500", len(unique))
	}
	if _, err := buildCodes(m, CodeOptions{Count: 1000, Length: 4, NoGroups: true, Chars: "digits"}); err == nil {
		t.Error("codes too short for their number must be refused")
	}
	if _, err := buildPassword(m, PasswordOptions{Length: 2}); err == nil {
		t.Error("a password shorter than its kinds must be refused")
	}
	if _, err := buildSecretKey(m, "nope"); err == nil {
		t.Error("an unknown kind must be refused")
	}
}
