package qrandom

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"sort"
	"unicode/utf8"
)

// Reads an OpenTimestamps proof file.
//
// A proof is a chain of small steps (add bytes in front, add bytes behind,
// hash) that starts at a file's SHA-256 fingerprint. A finished proof ends in
// "Bitcoin block <height>": the value reached at that point is the Merkle root
// that the block's own header carries. A proof that has not reached Bitcoin
// yet ends in the address of a calendar server instead.

var (
	otsHead, _    = hex.DecodeString("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108")
	otsBitcoin, _ = hex.DecodeString("0588960d73d71901")
	otsPending, _ = hex.DecodeString("83dfe30d2ef90c8e")
)

// BitcoinAttestation is where a timestamp proof ends: a block height and the
// Merkle root the proof reaches, written the way Bitcoin tools show it.
type BitcoinAttestation struct {
	Height int64
	Root   string
}

// Timestamp is what an OpenTimestamps proof says.
type Timestamp struct {
	// Digest is the SHA-256 fingerprint the proof starts from, in hex.
	Digest string
	// Bitcoin lists the blocks the proof ends in, lowest first.
	Bitcoin []BitcoinAttestation
	// Pending lists calendar servers that have not reached Bitcoin yet.
	Pending []string
}

func otsVaruint(b []byte, i int) (int64, int, error) {
	var n int64
	var shift uint
	for {
		if i >= len(b) {
			return 0, 0, errors.New("the timestamp proof is cut short")
		}
		c := b[i]
		i++
		if shift > 56 {
			return 0, 0, errors.New("the timestamp proof has a bad length")
		}
		n |= int64(c&0x7F) << shift
		shift += 7
		if c&0x80 == 0 {
			return n, i, nil
		}
	}
}

func otsVarbytes(b []byte, i int) ([]byte, int, error) {
	n, j, err := otsVaruint(b, i)
	if err != nil {
		return nil, 0, err
	}
	if n > 4096 || j+int(n) > len(b) {
		return nil, 0, errors.New("the timestamp proof has a bad length")
	}
	return b[j : j+int(n)], j + int(n), nil
}

// ReadTimestamp reads an OpenTimestamps proof of a SHA-256 fingerprint.
func ReadTimestamp(b []byte) (*Timestamp, error) {
	if len(b) < len(otsHead)+33 || !bytes.Equal(b[:len(otsHead)], otsHead) {
		return nil, errors.New("not an OpenTimestamps proof of a SHA-256 fingerprint")
	}
	digest := b[len(otsHead) : len(otsHead)+32]
	out := &Timestamp{Digest: hex.EncodeToString(digest)}

	var node func(msg []byte, i, depth int) (int, error)
	node = func(msg []byte, i, depth int) (int, error) {
		if depth > 64 {
			return 0, errors.New("the timestamp proof is nested too deeply")
		}
		for {
			if i >= len(b) {
				return 0, errors.New("the timestamp proof is cut short")
			}
			op := b[i]
			i++
			switch {
			case op == 0xFF:
				j, err := node(msg, i, depth+1)
				if err != nil {
					return 0, err
				}
				i = j
			case op == 0x00:
				if i+8 > len(b) {
					return 0, errors.New("the timestamp proof is cut short")
				}
				tag := b[i : i+8]
				payload, j, err := otsVarbytes(b, i+8)
				if err != nil {
					return 0, err
				}
				if bytes.Equal(tag, otsBitcoin) {
					height, _, err := otsVaruint(payload, 0)
					if err != nil {
						return 0, err
					}
					root := make([]byte, len(msg))
					for k := range msg {
						root[k] = msg[len(msg)-1-k]
					}
					out.Bitcoin = append(out.Bitcoin, BitcoinAttestation{Height: height, Root: hex.EncodeToString(root)})
				} else if bytes.Equal(tag, otsPending) {
					if u, _, err := otsVarbytes(payload, 0); err == nil && utf8.Valid(u) {
						out.Pending = append(out.Pending, string(u))
					}
				}
				return j, nil
			case op == 0x08:
				sum := sha256.Sum256(msg)
				msg = sum[:]
			case op == 0xF0 || op == 0xF1:
				arg, j, err := otsVarbytes(b, i)
				if err != nil {
					return 0, err
				}
				i = j
				next := make([]byte, 0, len(msg)+len(arg))
				if op == 0xF0 {
					next = append(append(next, msg...), arg...)
				} else {
					next = append(append(next, arg...), msg...)
				}
				msg = next
			default:
				return 0, errors.New("the timestamp proof uses a step this library does not know")
			}
		}
	}

	end, err := node(digest, len(otsHead)+32, 0)
	if err != nil {
		return nil, err
	}
	if end != len(b) {
		return nil, errors.New("the timestamp proof has extra bytes at the end")
	}
	sort.SliceStable(out.Bitcoin, func(a, c int) bool { return out.Bitcoin[a].Height < out.Bitcoin[c].Height })
	return out, nil
}
