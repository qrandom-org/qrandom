package qrandom

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
)

// Secrets built on your own machine: passwords, tokens, framework keys and codes.
//
// Nothing made here is sent anywhere. One call fetches private quantum bytes
// (no proof, nothing kept), they are mixed with randomness from your own
// operating system, and the secret is built locally from the mix. Neither
// source alone decides the result: it is as strong as the stronger of the two.

const (
	lowerChars  = "abcdefghijklmnopqrstuvwxyz"
	upperChars  = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	digitChars  = "0123456789"
	symbolChars = "!@#$%^&*()-_=+[]{};:,.?"
	djangoChars = "abcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*(-_=+)"
	base62Chars = digitChars + upperChars + lowerChars
)

var codeSets = map[string]string{
	"safe":    "23456789ABCDEFGHJKLMNPQRSTUVWXYZ",
	"alnum":   upperChars + digitChars,
	"letters": upperChars,
	"digits":  digitChars,
}

// SecretKinds lists the framework secrets SecretKey can build.
var SecretKinds = []string{"jwt256", "jwt384", "jwt512", "nextauth", "django", "laravel", "rails", "flask", "express", "symfony"}

// Mixer is a byte stream keyed by local randomness and fed with quantum
// bytes: HMAC-SHA256(local, quantum + counter).
type Mixer struct {
	key, q []byte
	n      uint64
	buf    []byte
}

// NewMixer builds a Mixer from at least 32 quantum bytes. local is the key
// from your own machine; pass nil to take 32 bytes from the operating system.
func NewMixer(quantum, local []byte) (*Mixer, error) {
	if len(quantum) < 32 {
		return nil, errors.New("need at least 32 quantum bytes")
	}
	if local == nil {
		local = make([]byte, 32)
		if _, err := rand.Read(local); err != nil {
			return nil, err
		}
	}
	return &Mixer{key: local, q: append([]byte(nil), quantum...)}, nil
}

// Read returns the next n bytes of the mixed stream.
func (m *Mixer) Read(n int) []byte {
	for len(m.buf) < n {
		mac := hmac.New(sha256.New, m.key)
		mac.Write(m.q)
		var counter [8]byte
		binary.BigEndian.PutUint64(counter[:], m.n)
		mac.Write(counter[:])
		m.buf = mac.Sum(m.buf)
		m.n++
	}
	out := append([]byte(nil), m.buf[:n]...)
	m.buf = m.buf[n:]
	return out
}

// Below returns a whole number from 0 to k-1, every value equally likely
// (k up to 65,536).
func (m *Mixer) Below(k int) (int, error) {
	if k < 1 || k > 65536 {
		return 0, errors.New("k must be 1 to 65,536")
	}
	size, space := 1, 256
	if k > 256 {
		size, space = 2, 65536
	}
	top := space - space%k
	for {
		v := 0
		for _, b := range m.Read(size) {
			v = v<<8 | int(b)
		}
		if v < top {
			return v % k, nil
		}
	}
}

// Text returns length characters drawn from chars.
func (m *Mixer) Text(chars string, length int) (string, error) {
	set := []rune(chars)
	var sb strings.Builder
	for i := 0; i < length; i++ {
		k, err := m.Below(len(set))
		if err != nil {
			return "", err
		}
		sb.WriteRune(set[k])
	}
	return sb.String(), nil
}

// PasswordOptions sets what a password holds. The zero value means 20
// characters with lower case, upper case, digits and symbols.
type PasswordOptions struct {
	// Length of the password, 20 when left at 0.
	Length int
	// NoLower, NoUpper, NoDigits and NoSymbols switch a kind of character off.
	NoLower, NoUpper, NoDigits, NoSymbols bool
	// Exclude lists characters to leave out, such as "l1O0".
	Exclude string
}

func buildPassword(m *Mixer, o PasswordOptions) (string, error) {
	length := o.Length
	if length == 0 {
		length = 20
	}
	var sets []string
	for _, s := range []struct {
		off   bool
		chars string
	}{{o.NoLower, lowerChars}, {o.NoUpper, upperChars}, {o.NoDigits, digitChars}, {o.NoSymbols, symbolChars}} {
		if s.off {
			continue
		}
		kept := strings.Map(func(r rune) rune {
			if strings.ContainsRune(o.Exclude, r) {
				return -1
			}
			return r
		}, s.chars)
		if kept != "" {
			sets = append(sets, kept)
		}
	}
	if len(sets) == 0 {
		return "", errors.New("switch on at least one kind of character")
	}
	if length < len(sets) || length > 256 {
		return "", fmt.Errorf("length must be %d to 256", len(sets))
	}
	chars := strings.Join(sets, "")
	for { // drawn again until every chosen kind is present: all such passwords stay equally likely
		p, err := m.Text(chars, length)
		if err != nil {
			return "", err
		}
		every := true
		for _, s := range sets {
			if !strings.ContainsAny(p, s) {
				every = false
				break
			}
		}
		if every {
			return p, nil
		}
	}
}

func b64url(b []byte) string {
	return base64.RawURLEncoding.EncodeToString(b)
}

func buildToken(m *Mixer, nbytes int, format, prefix string) (string, error) {
	if nbytes == 0 {
		nbytes = 32
	}
	if nbytes < 16 || nbytes > 1024 {
		return "", errors.New("nbytes must be 16 to 1,024")
	}
	switch format {
	case "", "hex":
		return prefix + hex.EncodeToString(m.Read(nbytes)), nil
	case "base64url":
		return prefix + b64url(m.Read(nbytes)), nil
	case "base62":
		// as many characters as hold the same number of bits
		body, err := m.Text(base62Chars, (nbytes*8*1000+5953)/5954)
		return prefix + body, err
	}
	return "", errors.New("format must be hex, base64url or base62")
}

func buildSecretKey(m *Mixer, kind string) (string, error) {
	switch kind {
	case "jwt256", "express":
		return b64url(m.Read(32)), nil
	case "jwt384":
		return b64url(m.Read(48)), nil
	case "jwt512":
		return b64url(m.Read(64)), nil
	case "nextauth":
		return base64.StdEncoding.EncodeToString(m.Read(32)), nil
	case "", "django":
		return m.Text(djangoChars, 50)
	case "laravel":
		return "base64:" + base64.StdEncoding.EncodeToString(m.Read(32)), nil
	case "rails":
		return hex.EncodeToString(m.Read(64)), nil
	case "flask":
		return hex.EncodeToString(m.Read(32)), nil
	case "symfony":
		return hex.EncodeToString(m.Read(16)), nil
	}
	return "", errors.New("kind must be one of: " + strings.Join(SecretKinds, ", "))
}

// CodeOptions sets what voucher codes look like. The zero value means 10
// codes of 12 characters in groups of 4, from a set with no look-alikes.
type CodeOptions struct {
	// Count of codes, 10 when left at 0.
	Count int
	// Length of each code without the dashes, 12 when left at 0.
	Length int
	// Group size between dashes, 4 when left at 0. NoGroups writes codes
	// without dashes.
	Group    int
	NoGroups bool
	// Chars is safe (no look-alikes, the default), alnum, letters, digits, or
	// your own characters.
	Chars string
	// Prefix is put in front of every code.
	Prefix string
}

func buildCodes(m *Mixer, o CodeOptions) ([]string, error) {
	count, length, group, chars := o.Count, o.Length, o.Group, o.Chars
	if count == 0 {
		count = 10
	}
	if length == 0 {
		length = 12
	}
	if group == 0 {
		group = 4
	}
	if o.NoGroups {
		group = 0
	}
	if chars == "" {
		chars = "safe"
	}
	if set, ok := codeSets[chars]; ok {
		chars = set
	}
	seenRune := map[rune]bool{}
	var set []rune
	for _, r := range chars {
		if !seenRune[r] {
			seenRune[r] = true
			set = append(set, r)
		}
	}
	if len(set) < 2 {
		return nil, errors.New("chars must hold at least 2 different characters")
	}
	if count < 1 || count > 10000 || length < 4 || length > 64 {
		return nil, errors.New("count must be 1 to 10,000 and length 4 to 64")
	}
	if math.Pow(float64(len(set)), float64(length)) < float64(count)*1000 {
		return nil, errors.New("these codes are too short for that many: a guess would hit one too often")
	}
	seen := map[string]bool{}
	out := make([]string, 0, count)
	for len(out) < count {
		c, err := m.Text(string(set), length)
		if err != nil {
			return nil, err
		}
		if seen[c] {
			continue
		}
		seen[c] = true
		if group > 0 {
			r := []rune(c)
			var parts []string
			for i := 0; i < len(r); i += group {
				parts = append(parts, string(r[i:min(i+group, len(r))]))
			}
			c = strings.Join(parts, "-")
		}
		out = append(out, o.Prefix+c)
	}
	return out, nil
}
