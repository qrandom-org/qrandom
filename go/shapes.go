package qrandom

import (
	"fmt"
	"math"
	"math/big"
	"strings"
)

// Fixed public rules that turn a raw draw into the answer of the newer API
// endpoints.
//
// A proof stores whole numbers only. Anyone can rebuild the answer from them
// with these rules, so every step uses arithmetic that gives the same bits in
// every language: + - * / and square root on IEEE 754 doubles, in a fixed
// order. The logarithm and cosine are written out as series for that reason.
//
// Go may merge a multiplication and an addition into one fused step on some
// processors, which rounds once instead of twice. Each product below is
// wrapped in float64() so that it is rounded on its own, as the rules require.

const (
	ln2    = 0.6931471805599453
	halfPi = 1.5707963267948966
	sqrt2  = 1.4142135623730951
	two46  = 1 << 46
	two48  = 1 << 48
)

// lnUnit is the natural log of n / 2^48, for a whole number n from 1 to 2^48.
func lnUnit(n int64) float64 {
	m, e := float64(n), -48
	for m >= 2.0 {
		m /= 2.0
		e++
	}
	if m > sqrt2 {
		m /= 2.0
		e++
	}
	s := (m - 1.0) / (m + 1.0)
	s2 := float64(s * s)
	acc := 0.0
	for k := 25; k > 0; k -= 2 { // s + s^3/3 + ... + s^25/25, summed from the small end
		acc = float64(acc*s2) + 1.0/float64(k)
	}
	return float64(float64(e)*ln2) + float64(float64(2.0*s)*acc)
}

func sinSeries(x float64) float64 {
	x2, acc := float64(x*x), 0.0
	for k := 19; k > 1; k -= 2 { // terms to x^19, for 0 <= x <= pi/4
		acc = float64((acc + 1.0) * (-x2 / float64(k*(k-1))))
	}
	return float64(x * (acc + 1.0))
}

func cosSeries(x float64) float64 {
	x2, acc := float64(x*x), 0.0
	for k := 18; k > 0; k -= 2 { // terms to x^18
		acc = float64((acc + 1.0) * (-x2 / float64(k*(k-1))))
	}
	return acc + 1.0
}

// cosTurn is cos(2 * pi * b / 2^48) for a whole number b from 0 to 2^48 - 1.
func cosTurn(b int64) float64 {
	q, r := b/two46, b%two46
	t := float64(float64(r) / float64(two46)) // where in the quarter turn, 0 up to 1
	var c, s float64
	if t > 0.5 {
		x := float64((1.0 - t) * halfPi)
		c, s = sinSeries(x), cosSeries(x)
	} else {
		x := float64(t * halfPi)
		c, s = cosSeries(x), sinSeries(x)
	}
	switch q {
	case 0:
		return c
	case 1:
		return -s
	case 2:
		return -c
	}
	return s
}

func pow10(places int) float64 {
	p := 1.0
	for i := 0; i < places; i++ {
		p *= 10.0
	}
	return p
}

// Gaussian is Box-Muller: each pair of 48-bit numbers gives one value, rounded
// to the asked decimal places.
func Gaussian(r []int64, mean, sd float64, places int) []float64 {
	p := pow10(places)
	out := make([]float64, 0, len(r)/2)
	for i := 0; i+1 < len(r); i += 2 {
		z := float64(math.Sqrt(float64(-2.0*lnUnit(r[i]+1))) * cosTurn(r[i+1]))
		v := mean + float64(sd*z)
		out = append(out, math.Floor(float64(v*p)+0.5)/p)
	}
	return out
}

// SeedValue is the answer of the seed call: the number as decimal text, as hex
// and its size in bits.
type SeedValue struct {
	Seed string `json:"seed"`
	Hex  string `json:"hex"`
	Bits int    `json:"bits"`
}

// Seed reads bytes as one big number, first byte first; extra low bits are dropped.
func Seed(r []byte, nbits int) SeedValue {
	v := new(big.Int).SetBytes(r)
	v.Rsh(v, uint(8*len(r)-nbits))
	h := v.Text(16)
	if pad := (nbits+3)/4 - len(h); pad > 0 {
		h = strings.Repeat("0", pad) + h
	}
	return SeedValue{Seed: v.String(), Hex: h, Bits: nbits}
}

// UUID7 builds an RFC 9562 version 7 UUID: 48 bits of time in milliseconds,
// then 74 random bits from ten drawn bytes.
func UUID7(b []byte, ms int64) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "%012x%02x%02x%02x", ms, 0x70|(b[0]&0x0F), b[1], 0x80|(b[2]&0x3F))
	for _, x := range b[3:10] {
		fmt.Fprintf(&sb, "%02x", x)
	}
	h := sb.String()
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

// Assign places participants in study arms by permuted blocks. A block holds
// each arm as many times as its ratio share, repeated to fill the block. Each
// block's drawn order places those slots; people take the slots in the order
// they were listed. It returns the [participant, arm] pairs and a count per arm.
func Assign(r [][]int64, ids []any, arms []string, ratio []int, block int) ([][2]any, map[string]int) {
	var unit []int
	for a, w := range ratio {
		for k := 0; k < w; k++ {
			unit = append(unit, a)
		}
	}
	slots := make([]int, block)
	for k := range slots {
		slots[k] = unit[k%len(unit)]
	}
	counts := map[string]int{}
	for _, a := range arms {
		counts[a] = 0
	}
	pairs := make([][2]any, 0, len(ids))
	for p, who := range ids {
		arm := arms[slots[r[p/block][p%block]]]
		pairs = append(pairs, [2]any{who, arm})
		counts[arm]++
	}
	return pairs, counts
}
