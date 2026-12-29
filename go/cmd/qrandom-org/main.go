// Command qrandom-org checks a QRandom proof on this machine.
//
//	go run github.com/qrandom-org/qrandom/go/cmd/qrandom-org@latest verify HGMYGWR76R7L
//
// verify exits with 0 when every check passed, 1 when one failed and 2 when
// the random data is not public yet (try again in 20 minutes). Neither
// command needs an API key.
package main

import (
	"encoding/json"
	"fmt"
	"os"

	qrandom "github.com/qrandom-org/qrandom/go"
)

const usage = `Usage:
  qrandom-org verify <proof id or link> [--json] [--no-timestamp]   check a proof on this machine
  qrandom-org proof <proof id or link>             print the proof record as JSON
  qrandom-org --version

verify exits with 0 when every check passed, 1 when one failed,
and 2 when the random data is not public yet (try again in 20 minutes).
The Bitcoin timestamp check asks a public block explorer (mempool.space).
While it is waiting it is listed but not counted. --no-timestamp skips it.`

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(argv []string) int {
	asJSON, stamp := false, true
	var args []string
	for _, a := range argv {
		switch a {
		case "--json":
			asJSON = true
		case "--no-timestamp":
			stamp = false
		default:
			args = append(args, a)
		}
	}
	if len(args) == 1 && (args[0] == "--version" || args[0] == "-V") {
		fmt.Println("qrandom-org " + qrandom.Version)
		return 0
	}
	if len(args) != 2 || (args[0] != "verify" && args[0] != "proof") {
		fmt.Println(usage)
		if len(args) == 1 && (args[0] == "--help" || args[0] == "-h" || args[0] == "help") {
			return 0
		}
		return 64
	}
	if args[0] == "proof" {
		proof, err := qrandom.FetchProof(args[1])
		if err != nil {
			fmt.Fprintln(os.Stderr, "qrandom-org:", err)
			return 1
		}
		out, _ := json.MarshalIndent(proof, "", "  ")
		fmt.Println(string(out))
		return 0
	}
	report, err := qrandom.Verify(args[1], &qrandom.VerifyOptions{NoTimestamp: !stamp})
	if err != nil {
		fmt.Fprintln(os.Stderr, "qrandom-org:", err)
		return 1
	}
	if asJSON {
		out, _ := json.MarshalIndent(map[string]any{"id": report.ProofID, "state": report.State(), "checks": report.Checks}, "", "  ")
		fmt.Println(string(out))
	} else {
		fmt.Println(report)
	}
	switch {
	case report.OK():
		return 0
	case report.Failed():
		return 1
	}
	return 2
}
