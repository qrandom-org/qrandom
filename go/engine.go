package qrandom

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/bits"
)

// EngineVersion names the mapping rules this library runs. A proof made with
// another engine cannot be re-run here.
const EngineVersion = "qr-engine/1"

// ErrExhausted is returned when a draw asks for more bytes than the source holds.
var ErrExhausted = errors.New("random byte source exhausted")

// ByteSource reads from a fixed run of bytes and records how many were used.
//
// The engine turns a stream of random bytes into results. Every operation is
// deterministic given the bytes, so a proof (the request plus the bytes it
// used) can be re-run by anyone. These are the rules the QRandom service runs:
//
//   - Uint(bits): read ceil(bits/8) bytes big-endian, keep the low bits.
//   - Below(n): 0 if n is 1 (no bytes); else repeat Uint(bit length of n-1)
//     until the value is below n (rejection sampling, no modulo bias).
type ByteSource struct {
	data []byte
	// Used is the number of bytes read so far.
	Used int
}

// NewByteSource wraps a run of bytes.
func NewByteSource(data []byte) *ByteSource {
	return &ByteSource{data: data}
}

// Read returns the next n bytes.
func (s *ByteSource) Read(n int) ([]byte, error) {
	if n < 0 || s.Used+n > len(s.data) {
		return nil, ErrExhausted
	}
	chunk := s.data[s.Used : s.Used+n]
	s.Used += n
	return chunk, nil
}

// Uint reads ceil(bits/8) bytes as one big-endian number and keeps the low bits.
func (s *ByteSource) Uint(nbits int) (uint64, error) {
	if nbits < 1 || nbits > 64 {
		return 0, fmt.Errorf("uint needs 1 to 64 bits, got %d", nbits)
	}
	chunk, err := s.Read((nbits + 7) / 8)
	if err != nil {
		return 0, err
	}
	var v uint64
	for _, b := range chunk {
		v = v<<8 | uint64(b)
	}
	if nbits < 64 {
		v &= 1<<uint(nbits) - 1
	}
	return v, nil
}

// Below returns a uniform number from 0 to n-1.
func (s *ByteSource) Below(n uint64) (uint64, error) {
	if n < 1 {
		return 0, errors.New("below(n) needs n >= 1")
	}
	if n == 1 {
		return 0, nil
	}
	nbits := bits.Len64(n - 1)
	for {
		v, err := s.Uint(nbits)
		if err != nil {
			return 0, err
		}
		if v < n {
			return v, nil
		}
	}
}

// Run runs a request spec against a ByteSource and returns the raw result:
// whole numbers as int64, lists as []any.
//
//   - ints: count x (lo + below(hi-lo+1)), or with unique a partial
//     Fisher-Yates over the virtual list lo..hi, in draw order.
//   - pick: weighted choice; r = below(sum of weights); the first index whose
//     running total exceeds r.
//   - dice: for each group [count, sides], count x (1 + below(sides)).
//   - batch: run each item in order on the same byte stream.
func Run(spec map[string]any, src *ByteSource) (any, error) {
	op, _ := spec["op"].(string)
	switch op {
	case "ints":
		lo, ok1 := toInt(spec["lo"])
		hi, ok2 := toInt(spec["hi"])
		count, ok3 := toInt(spec["count"])
		if !ok1 || !ok2 || !ok3 || hi < lo || count < 0 {
			return nil, errors.New("ints needs whole numbers lo <= hi and a count")
		}
		span := uint64(hi-lo) + 1
		unique, _ := spec["unique"].(bool)
		out := make([]any, 0, int(count))
		if !unique {
			for i := int64(0); i < count; i++ {
				v, err := src.Below(span)
				if err != nil {
					return nil, err
				}
				out = append(out, lo+int64(v))
			}
			return out, nil
		}
		if uint64(count) > span {
			return nil, errors.New("ints cannot draw more unique values than the range holds")
		}
		swapped := map[uint64]uint64{}
		at := func(k uint64) uint64 {
			if v, ok := swapped[k]; ok {
				return v
			}
			return k
		}
		for i := uint64(0); i < uint64(count); i++ {
			r, err := src.Below(span - i)
			if err != nil {
				return nil, err
			}
			j := i + r
			vj, vi := at(j), at(i)
			swapped[j], swapped[i] = vi, vj
			out = append(out, lo+int64(vj))
		}
		return out, nil
	case "pick":
		ws, ok := spec["weights"].([]any)
		if !ok {
			return nil, errors.New("pick needs a list of weights")
		}
		weights := make([]uint64, len(ws))
		var sum uint64
		for i, w := range ws {
			n, ok := toInt(w)
			if !ok || n < 0 {
				return nil, errors.New("pick weights must be whole numbers")
			}
			weights[i] = uint64(n)
			sum += uint64(n)
		}
		r, err := src.Below(sum)
		if err != nil {
			return nil, err
		}
		var acc uint64
		for i, w := range weights {
			acc += w
			if r < acc {
				return int64(i), nil
			}
		}
		return nil, errors.New("unreachable")
	case "dice":
		groups, ok := spec["groups"].([]any)
		if !ok {
			return nil, errors.New("dice needs a list of groups")
		}
		out := make([]any, 0, len(groups))
		for _, g := range groups {
			pair, ok := g.([]any)
			if !ok || len(pair) != 2 {
				return nil, errors.New("a dice group is [count, sides]")
			}
			c, ok1 := toInt(pair[0])
			sides, ok2 := toInt(pair[1])
			if !ok1 || !ok2 || c < 0 || sides < 1 {
				return nil, errors.New("a dice group is [count, sides]")
			}
			rolls := make([]any, 0, int(c))
			for k := int64(0); k < c; k++ {
				v, err := src.Below(uint64(sides))
				if err != nil {
					return nil, err
				}
				rolls = append(rolls, 1+int64(v))
			}
			out = append(out, rolls)
		}
		return out, nil
	case "batch":
		items, ok := spec["items"].([]any)
		if !ok {
			return nil, errors.New("batch needs a list of items")
		}
		out := make([]any, 0, len(items))
		for _, it := range items {
			sub, ok := it.(map[string]any)
			if !ok {
				return nil, errors.New("a batch item is a spec")
			}
			v, err := Run(sub, src)
			if err != nil {
				return nil, err
			}
			out = append(out, v)
		}
		return out, nil
	}
	return nil, fmt.Errorf("unknown op: %q", op)
}

// toInt reads a whole number from a decoded JSON value.
func toInt(v any) (int64, bool) {
	switch n := v.(type) {
	case int64:
		return n, true
	case int:
		return int64(n), true
	case float64:
		if n == math.Trunc(n) && math.Abs(n) < 1<<62 {
			return int64(n), true
		}
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return i, true
		}
	}
	return 0, false
}

// canon rewrites a decoded JSON value so that two equal values compare equal
// with reflect.DeepEqual: whole numbers become int64, other numbers float64.
func canon(v any) any {
	switch x := v.(type) {
	case json.Number:
		if i, err := x.Int64(); err == nil {
			return i
		}
		f, _ := x.Float64()
		return canon(f)
	case float64:
		if x == math.Trunc(x) && math.Abs(x) < 1<<53 {
			return int64(x)
		}
		return x
	case float32:
		return canon(float64(x))
	case int:
		return int64(x)
	case int32:
		return int64(x)
	case uint64:
		return int64(x)
	case []any:
		out := make([]any, len(x))
		for i, it := range x {
			out[i] = canon(it)
		}
		return out
	case []string:
		out := make([]any, len(x))
		for i, it := range x {
			out[i] = it
		}
		return out
	case []int:
		out := make([]any, len(x))
		for i, it := range x {
			out[i] = int64(it)
		}
		return out
	case []int64:
		out := make([]any, len(x))
		for i, it := range x {
			out[i] = it
		}
		return out
	case []float64:
		out := make([]any, len(x))
		for i, it := range x {
			out[i] = canon(it)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, it := range x {
			out[k] = canon(it)
		}
		return out
	}
	return v
}
