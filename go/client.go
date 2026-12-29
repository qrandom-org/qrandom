// Package qrandom is the official Go client for QRandom
// (https://www.qrandom.org): random results from a quantum random number
// generator, each with a proof anyone can check.
//
// Checking a proof needs no API key:
//
//	report, err := qrandom.Verify("HGMYGWR76R7L", nil)
//	fmt.Println(report)
//
// Drawing needs a free key from https://www.qrandom.org/account/ (API keys tab):
//
//	q := qrandom.New("YOUR_KEY")
//	draw, err := q.Integers(1, 100, 5, false)
//	fmt.Println(draw.Result, draw.ProofURL)
//
// Documentation: https://www.qrandom.org/developers/
package qrandom

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Version of this library.
const Version = "0.6.0"

// Error is returned when the API refuses a request. Status is the HTTP
// status, 0 when the service could not be reached.
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Message }

// Draw is one answer from the API.
type Draw struct {
	// Result holds the values you asked for, as decoded JSON: whole numbers
	// are int64, lists are []any and objects are map[string]any.
	Result any
	// Source is "quantum" when the bytes came from the quantum device.
	Source string
	// Time is when the draw ran (UTC, ISO 8601).
	Time string
	// ProofID is the id of the public proof, empty for private bytes.
	ProofID string
	// ProofURL is a page anyone can open to check the result.
	ProofURL string
	// Private is true for private bytes, which have no proof.
	Private bool
	// Raw is the whole answer.
	Raw map[string]any

	client *Client
}

// Ints returns the result as whole numbers, for calls that answer with a flat
// list of them (Integers). It returns nil for any other result.
func (d *Draw) Ints() []int64 {
	out, _ := ints(d.Result)
	return out
}

// Strings returns the result as text, for calls that answer with a flat list
// of strings (Coin, Pick, Shuffle, Strings, UUIDs, Cards). It returns nil for
// any other result.
func (d *Draw) Strings() []string {
	l, ok := d.Result.([]any)
	if !ok {
		return nil
	}
	out := make([]string, len(l))
	for i, x := range l {
		s, ok := x.(string)
		if !ok {
			return nil
		}
		out[i] = s
	}
	return out
}

// Proof downloads the full proof record from the site.
func (d *Draw) Proof() (map[string]any, error) {
	if d.ProofID == "" {
		return nil, &Error{0, "private bytes have no proof"}
	}
	return d.client.Proof(d.ProofID)
}

// Verify checks this result against its proof on this machine. See Verify.
func (d *Draw) Verify() (*Report, error) {
	if d.ProofID == "" {
		return nil, &Error{0, "private bytes have no proof"}
	}
	return Verify(d.ProofID, &VerifyOptions{BaseURL: d.client.BaseURL, Timeout: d.client.Timeout, Expect: d.Result})
}

// Client calls the QRandom developer API.
//
// Every draw method except PrivateBytes returns a Draw whose result has a
// public proof. After each call, Limit and Remaining hold the day's allowance
// from the response; both are -1 before the first call.
type Client struct {
	// APIKey is your key from https://www.qrandom.org/account/ (API keys tab).
	APIKey string
	// BaseURL is the site to call. Only change it for testing.
	BaseURL string
	// Timeout for each request. The default is 30 seconds.
	Timeout time.Duration
	// Limit and Remaining are the day's allowance, read from the last response.
	Limit, Remaining int
}

// New returns a client. An empty key is read from the QRANDOM_KEY environment
// variable.
func New(apiKey string) *Client {
	if apiKey == "" {
		apiKey = os.Getenv("QRANDOM_KEY")
	}
	return &Client{APIKey: apiKey, BaseURL: Site, Timeout: 30 * time.Second, Limit: -1, Remaining: -1}
}

func (c *Client) base() string {
	if c.BaseURL == "" {
		return Site
	}
	return strings.TrimRight(c.BaseURL, "/")
}

// ---- transport

func (c *Client) get(what string, params url.Values) (map[string]any, error) {
	u := c.base() + "/api/v1/" + what
	if len(params) > 0 {
		u += "?" + params.Encode()
	}
	return c.send(http.MethodGet, u, nil)
}

func (c *Client) send(method, u string, body any) (map[string]any, error) {
	if c.APIKey == "" {
		return nil, &Error{0, "no API key: pass one to New or set QRANDOM_KEY"}
	}
	var reader io.Reader
	var data []byte
	if body != nil {
		var err error
		if data, err = json.Marshal(body); err != nil {
			return nil, err
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, u, reader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-api-key", c.APIKey)
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-amz-content-sha256", sha256Hex(data)) // the site's CDN only passes a body that carries its fingerprint
	}
	timeout := c.Timeout
	if timeout == 0 {
		timeout = 30 * time.Second
	}
	resp, err := (&http.Client{Timeout: timeout}).Do(req)
	if err != nil {
		return nil, &Error{0, "could not reach the API: " + err.Error()}
	}
	defer resp.Body.Close()
	if v, err := strconv.Atoi(resp.Header.Get("x-ratelimit-limit")); err == nil && v >= 0 {
		c.Limit = v
	}
	if v, err := strconv.Atoi(resp.Header.Get("x-ratelimit-remaining")); err == nil && v >= 0 {
		c.Remaining = v
	}
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, &Error{0, "could not reach the API: " + err.Error()}
	}
	answer, jsonErr := decodeObject(raw)
	if resp.StatusCode >= 400 {
		message, _ := answer["error"].(string)
		if message == "" {
			message = fmt.Sprintf("the API answered %d", resp.StatusCode)
		}
		return nil, &Error{resp.StatusCode, message}
	}
	if jsonErr != nil {
		return nil, &Error{resp.StatusCode, "the API answer could not be read"}
	}
	return answer, nil
}

type params url.Values

func (p params) set(key string, value any) params {
	switch v := value.(type) {
	case bool:
		url.Values(p).Set(key, strconv.FormatBool(v))
	case string:
		url.Values(p).Set(key, v)
	case float64:
		url.Values(p).Set(key, strconv.FormatFloat(v, 'g', -1, 64))
	default:
		url.Values(p).Set(key, fmt.Sprint(v))
	}
	return p
}

func (c *Client) draw(what string, p params) (*Draw, error) {
	data, err := c.get(what, url.Values(p))
	if err != nil {
		return nil, err
	}
	proof := obj(data["proof"])
	private, _ := data["private"].(bool)
	return &Draw{Result: data["result"], Source: str(data["source"]), Time: str(data["time"]),
		ProofID: str(proof["id"]), ProofURL: str(proof["url"]), Private: private, Raw: data, client: c}, nil
}

// the line break form is the one that lets entries hold commas and bars
func joinItems(items []string) (string, error) {
	if len(items) == 0 {
		return "", errors.New("items must be non-empty text without line breaks")
	}
	clean := make([]string, len(items))
	for i, x := range items {
		x = strings.TrimSpace(x)
		if x == "" || strings.Contains(x, "\n") {
			return "", errors.New("items must be non-empty text without line breaks")
		}
		clean[i] = x
	}
	return strings.Join(clean, "\n") + "\n", nil
}

func lastPart(id string) string {
	s := strings.TrimRight(strings.TrimSpace(id), "/")
	if i := strings.LastIndex(s, "/"); i >= 0 {
		s = s[i+1:]
	}
	return url.PathEscape(s)
}

func oneID(value string) string {
	s := strings.TrimRight(strings.TrimSpace(value), "/")
	if i := strings.LastIndex(s, "f="); i >= 0 {
		return url.PathEscape(s[i+2:])
	}
	if i := strings.LastIndex(s, "/"); i >= 0 {
		s = s[i+1:]
	}
	if i := strings.Index(s, "#"); i >= 0 {
		s = s[:i]
	}
	return url.PathEscape(s)
}

// ---- draws with a proof

// Integers draws whole numbers from min to max, both included. unique means
// no repeats.
func (c *Client) Integers(min, max int64, count int, unique bool) (*Draw, error) {
	return c.draw("integers", params{}.set("min", min).set("max", max).set("count", count).set("unique", unique))
}

// Dice rolls dice in the usual notation: "2d6", "1d20+2d6". The result has
// the rolls and their total.
func (c *Client) Dice(roll string) (*Draw, error) {
	return c.draw("dice", params{}.set("roll", roll))
}

// Coin flips coins: a list of "heads" and "tails".
func (c *Client) Coin(count int) (*Draw, error) {
	return c.draw("coin", params{}.set("count", count))
}

// Pick picks from a list. Write "Ann*3" to give an entry three chances.
// unique means nobody is picked twice.
func (c *Client) Pick(items []string, count int, unique bool) (*Draw, error) {
	joined, err := joinItems(items)
	if err != nil {
		return nil, err
	}
	return c.draw("pick", params{}.set("items", joined).set("count", count).set("unique", unique))
}

// Shuffle returns the whole list in random order.
func (c *Client) Shuffle(items []string) (*Draw, error) {
	joined, err := joinItems(items)
	if err != nil {
		return nil, err
	}
	return c.draw("shuffle", params{}.set("items", joined))
}

// Strings draws random text from digits, upper case and lower case letters.
func (c *Client) Strings(length, count int) (*Draw, error) {
	return c.draw("strings", params{}.set("length", length).set("count", count).set("digits", true).set("upper", true).set("lower", true))
}

// StringsFrom draws random text from your own character set.
func (c *Client) StringsFrom(chars string, length, count int) (*Draw, error) {
	return c.draw("strings", params{}.set("length", length).set("count", count).set("chars", chars))
}

// UUIDs draws UUIDs. Version 7 gives time-ordered ones (RFC 9562), sorted;
// anything else gives version 4.
func (c *Client) UUIDs(count, version int) (*Draw, error) {
	if version != 7 {
		version = 4
	}
	return c.draw("uuids", params{}.set("count", count).set("version", version))
}

// Decimals draws numbers from 0 up to, but not including, 1, with the given
// number of decimal places.
func (c *Client) Decimals(count, places int) (*Draw, error) {
	return c.draw("decimals", params{}.set("count", count).set("places", places))
}

// Bytes draws public random bytes, as "hex" or "base64" text. They are
// published in the proof: not for secrets.
func (c *Client) Bytes(count int, format string) (*Draw, error) {
	if format == "" {
		format = "hex"
	}
	return c.draw("bytes", params{}.set("count", count).set("format", format))
}

// Teams splits a list into teams. Give either how many teams, or how many
// people per team, and 0 for the other.
func (c *Client) Teams(items []string, teams, size int) (*Draw, error) {
	joined, err := joinItems(items)
	if err != nil {
		return nil, err
	}
	p := params{}.set("items", joined)
	if teams > 0 {
		p.set("teams", teams)
	}
	if size > 0 {
		p.set("size", size)
	}
	return c.draw("teams", p)
}

// Cards draws playing cards without replacement, like "QH" and "10S".
func (c *Client) Cards(count, decks int, jokers bool) (*Draw, error) {
	if decks < 1 {
		decks = 1
	}
	return c.draw("cards", params{}.set("count", count).set("decks", decks).set("jokers", jokers))
}

// Sets draws several sets of numbers, no repeats inside a set: lottery-style
// lines.
func (c *Client) Sets(min, max int64, pick, sets int, sort bool) (*Draw, error) {
	return c.draw("sets", params{}.set("min", min).set("max", max).set("pick", pick).set("sets", sets).set("sort", sort))
}

// Gaussian draws numbers from a normal distribution with the given mean and
// standard deviation.
func (c *Client) Gaussian(count int, mean, sd float64, places int) (*Draw, error) {
	return c.draw("gaussian", params{}.set("count", count).set("mean", mean).set("sd", sd).set("places", places))
}

// Seed draws one seed for a random number generator, with a proof to cite.
// The result holds the seed as decimal text ("seed"), as hex ("hex") and its
// size ("bits"). R and Stata take 31 bits.
func (c *Client) Seed(bits int) (*Draw, error) {
	return c.draw("seed", params{}.set("bits", bits))
}

// AssignOptions describes a random assignment to study arms.
type AssignOptions struct {
	// Items names the participants. Leave it empty and set N to number them 1 to N.
	Items []string
	N     int
	// Arms names the arms; the default is Treatment and Control.
	Arms []string
	// Ratio is the allocation ratio, one number per arm, such as 2, 1.
	Ratio []int
	// Block is the block size, a multiple of the ratio numbers added up.
	// Left at 0: one block for everyone.
	Block int
}

// Assign allocates participants to study arms, in blocks and by ratio.
func (c *Client) Assign(o AssignOptions) (*Draw, error) {
	p := params{}
	if len(o.Items) > 0 {
		joined, err := joinItems(o.Items)
		if err != nil {
			return nil, err
		}
		p.set("items", joined)
	} else if o.N > 0 {
		p.set("n", o.N)
	}
	if len(o.Arms) > 0 {
		joined, err := joinItems(o.Arms)
		if err != nil {
			return nil, err
		}
		p.set("arms", joined)
	}
	if len(o.Ratio) > 0 {
		parts := make([]string, len(o.Ratio))
		for i, w := range o.Ratio {
			parts[i] = strconv.Itoa(w)
		}
		p.set("ratio", strings.Join(parts, ":"))
	}
	if o.Block > 0 {
		p.set("block", o.Block)
	}
	return c.draw("assign", p)
}

// ---- announced draws: a public page, entries locked, run at a set time

// DrawOptions describes an announced draw.
type DrawOptions struct {
	// Title of the draw's public page.
	Title string
	// Entries is the entry list. It is locked and fingerprinted the moment
	// the draw is made.
	Entries []string
	// Winners to draw, 1 when left at 0. Backups stand in when a winner is replaced.
	Winners, Backups int
	// DrawAt is when to draw. Left at the zero time, the draw runs now.
	DrawAt time.Time
	// Prizes names a prize per winner, in order.
	Prizes []string
	// Mix mixes in a public random value that does not exist yet (drand).
	// Left nil it is on for a draw set at least two minutes ahead; then not
	// even QRandom can know the result early.
	Mix *bool
	// HideEntries keeps the entry list off the public page; winners are
	// always shown.
	HideEntries bool
	// Tickets reads "Ann*3" as three tickets for Ann. Once: nobody wins twice.
	Tickets, Once bool
	// Listed puts the draw on the public draws page. This cannot be undone.
	// Left false, only people with the link find it.
	Listed bool
}

// CreateDraw sets up an announced draw and returns it: id, url, status,
// winners (names, once drawn), backups, proof and more.
func (c *Client) CreateDraw(o DrawOptions) (map[string]any, error) {
	winners := o.Winners
	if winners == 0 {
		winners = 1
	}
	entries := o.Entries
	if entries == nil {
		entries = []string{}
	}
	body := map[string]any{"title": o.Title, "entries": entries, "winners": winners, "backups": o.Backups, "show": !o.HideEntries}
	if !o.DrawAt.IsZero() {
		body["draw_at"] = o.DrawAt.UTC().Format(time.RFC3339)
	}
	if len(o.Prizes) > 0 {
		body["prizes"] = o.Prizes
	}
	if o.Mix != nil {
		body["mix"] = *o.Mix
	}
	if o.Tickets {
		body["tickets"] = true
	}
	if o.Once {
		body["once"] = true
	}
	if o.Listed {
		body["listed"] = true
	}
	return c.send(http.MethodPost, c.base()+"/api/v1/draws", body)
}

// GetDraw reads an announced draw by id or link: its status, and the winners
// once it has run.
func (c *Client) GetDraw(id string) (map[string]any, error) {
	return c.send(http.MethodGet, c.base()+"/api/v1/draws/"+lastPart(id), nil)
}

// Draws lists your announced draws, newest first.
func (c *Client) Draws() ([]any, error) {
	answer, err := c.send(http.MethodGet, c.base()+"/api/v1/draws", nil)
	if err != nil {
		return nil, err
	}
	return list(answer["draws"]), nil
}

// DeleteDraw deletes an announced draw. Its page then shows a short note that
// it existed and was deleted.
func (c *Client) DeleteDraw(id string) (map[string]any, error) {
	return c.send(http.MethodDelete, c.base()+"/api/v1/draws/"+lastPart(id), nil)
}

// ReplaceWinner replaces a winner: the next unused backup takes that place
// (1 is the first winner).
//
// reason is required, 3 to 140 characters, such as "Did not claim the prize
// in time". The draw's page keeps the first result, struck through, with the
// time and your reason.
func (c *Client) ReplaceWinner(id string, place int, reason string) (map[string]any, error) {
	if strings.TrimSpace(reason) == "" {
		return nil, errors.New("ReplaceWinner needs a reason of 3 to 140 characters; the draw's page shows it")
	}
	if place == 0 {
		place = 1
	}
	return c.send(http.MethodPost, c.base()+"/api/v1/draws/"+oneID(id)+"/replace-winner", map[string]any{"place": place, "reason": reason})
}

// ListDraw puts a draw on the public draws page. This cannot be undone.
func (c *Client) ListDraw(id string) (map[string]any, error) {
	return c.send(http.MethodPost, c.base()+"/api/v1/draws/"+oneID(id)+"/list", map[string]any{})
}

// ---- entry forms: people add themselves from a link or a QR code until the closing time

// FormOptions describes an entry form.
type FormOptions struct {
	// Title of the form's public page.
	Title string
	// ClosesAt is when entries close, a few minutes to three months ahead.
	// The form then shuts by itself and its entries, in the order they
	// arrived, become the locked list of an announced draw.
	ClosesAt time.Time
	// Winners to draw, 1 when left at 0. Backups stand in when a winner is replaced.
	Winners, Backups int
	// DrawAt is when that draw runs: the closing time itself, or one minute
	// to 30 days after it. Left at the zero time, ten minutes after.
	DrawAt time.Time
	// Label is the words above the entry box, such as "Your name".
	Label string
	// Prizes names a prize per winner, in order.
	Prizes []string
	// Mix set to false turns off mixing in a public random value (on by
	// default when the draw is at least a minute after closing).
	Mix *bool
	// HideEntries keeps the entry list off the public pages.
	HideEntries bool
	// Listed puts the draw on the public draws page.
	Listed bool
	// ConfirmEmail asks each entrant for an email address and sends it a
	// code to finish the entry; an address enters once. Addresses are never
	// public. After the draw, GetDraw gives you winner_emails and backup_emails.
	ConfirmEmail bool
}

// CreateForm opens an entry form and returns it: id, url (the page people
// enter on), pictures (qr, wide, tall), status and more.
//
// Nothing in the API adds or edits an entry: entrants add themselves, and you
// can only remove one (RemoveEntry). Each entrant gets a receipt whose link
// later says what became of the entry.
func (c *Client) CreateForm(o FormOptions) (map[string]any, error) {
	if o.ClosesAt.IsZero() {
		return nil, errors.New("CreateForm needs a closing time")
	}
	winners := o.Winners
	if winners == 0 {
		winners = 1
	}
	body := map[string]any{"title": o.Title, "closes_at": o.ClosesAt.UTC().Format(time.RFC3339), "winners": winners,
		"backups": o.Backups, "show": !o.HideEntries}
	if !o.DrawAt.IsZero() {
		body["draw_at"] = o.DrawAt.UTC().Format(time.RFC3339)
	}
	if o.Label != "" {
		body["label"] = o.Label
	}
	if len(o.Prizes) > 0 {
		body["prizes"] = o.Prizes
	}
	if o.Mix != nil {
		body["mix"] = *o.Mix
	}
	if o.Listed {
		body["listed"] = true
	}
	if o.ConfirmEmail {
		body["confirm_email"] = true
	}
	return c.send(http.MethodPost, c.base()+"/api/v1/forms", body)
}

// GetForm reads an entry form by id or link: its status and count, the
// entries (with a key each when it is yours), and its draw once closed.
func (c *Client) GetForm(id string) (map[string]any, error) {
	return c.send(http.MethodGet, c.base()+"/api/v1/forms/"+oneID(id), nil)
}

// Forms lists your entry forms, newest first.
func (c *Client) Forms() ([]any, error) {
	answer, err := c.send(http.MethodGet, c.base()+"/api/v1/forms", nil)
	if err != nil {
		return nil, err
	}
	return list(answer["forms"]), nil
}

// CancelForm cancels an open entry form: its entries are deleted and no draw
// runs. On a closed form, it removes the form from your list.
func (c *Client) CancelForm(id string) (map[string]any, error) {
	return c.send(http.MethodDelete, c.base()+"/api/v1/forms/"+oneID(id), nil)
}

// RemoveEntry removes one entry from an open form, by the key GetForm gives
// for it.
func (c *Client) RemoveEntry(formID, key string) (map[string]any, error) {
	return c.send(http.MethodDelete, c.base()+"/api/v1/forms/"+oneID(formID)+"/entries/"+url.PathEscape(key), nil)
}

// ---- secrets, built on this machine. Nothing made here is sent anywhere.

func (c *Client) mixer() (*Mixer, error) {
	d, err := c.PrivateBytes(64, "hex")
	if err != nil {
		return nil, err
	}
	text, _ := d.Result.(string)
	quantum, err := hex.DecodeString(text)
	if err != nil {
		return nil, &Error{0, "the private bytes could not be read"}
	}
	return NewMixer(quantum, nil)
}

// Password builds a password with at least one character of every kind
// switched on. One API request.
func (c *Client) Password(o PasswordOptions) (string, error) {
	m, err := c.mixer()
	if err != nil {
		return "", err
	}
	return buildPassword(m, o)
}

// Token builds an API token or session secret: "hex", "base64url" or
// "base62", with an optional prefix such as "sk_". nbytes 0 means 32.
func (c *Client) Token(nbytes int, format, prefix string) (string, error) {
	m, err := c.mixer()
	if err != nil {
		return "", err
	}
	return buildToken(m, nbytes, format, prefix)
}

// SecretKey builds a framework secret in the form the framework expects:
// django, flask, rails, laravel, symfony, express, nextauth, jwt256, jwt384
// or jwt512.
func (c *Client) SecretKey(kind string) (string, error) {
	m, err := c.mixer()
	if err != nil {
		return "", err
	}
	return buildSecretKey(m, kind)
}

// Codes builds voucher or coupon codes, no two the same.
func (c *Client) Codes(o CodeOptions) ([]string, error) {
	m, err := c.mixer()
	if err != nil {
		return nil, err
	}
	return buildCodes(m, o)
}

// ---- no proof

// PrivateBytes fetches bytes for secrets: never stored, never published, no
// proof. Mix them with randomness from your own machine before using them as
// a key.
func (c *Client) PrivateBytes(count int, format string) (*Draw, error) {
	if format == "" {
		format = "hex"
	}
	return c.draw("private-bytes", params{}.set("count", count).set("format", format))
}

// Usage reads today's allowance: limit, used, left, day and reset time. It
// does not count as a request.
func (c *Client) Usage() (map[string]any, error) {
	return c.get("usage", nil)
}

// ---- proofs

// Proof downloads a proof by id or link.
func (c *Client) Proof(id string) (map[string]any, error) {
	timeout := c.Timeout
	if timeout == 0 {
		timeout = 30 * time.Second
	}
	return fetchProof(id, c.base(), timeout)
}

// Verify checks a proof (an id, a link or the proof itself) against this
// client's site. See the package-level Verify.
func (c *Client) Verify(proof any, opts *VerifyOptions) (*Report, error) {
	o := VerifyOptions{}
	if opts != nil {
		o = *opts
	}
	if o.BaseURL == "" {
		o.BaseURL = c.base()
	}
	if o.Timeout == 0 {
		o.Timeout = c.Timeout
	}
	return Verify(proof, &o)
}
