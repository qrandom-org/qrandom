// Five numbers from 1 to 100 in Go. Set QRANDOM_KEY to your API key first.
//
//	go run main.go
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
)

type answer struct {
	Result []int  `json:"result"`
	Error  string `json:"error"`
	Proof  struct {
		URL string `json:"url"`
	} `json:"proof"`
}

func main() {
	req, _ := http.NewRequest("GET", "https://www.qrandom.org/api/v1/integers?min=1&max=100&count=5", nil)
	req.Header.Set("x-api-key", os.Getenv("QRANDOM_KEY"))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer res.Body.Close()

	var a answer
	if err := json.NewDecoder(res.Body).Decode(&a); err != nil || res.StatusCode != 200 {
		fmt.Fprintln(os.Stderr, "request failed:", res.Status, a.Error)
		os.Exit(1)
	}
	fmt.Println("Numbers:", a.Result)
	fmt.Println("Proof:", a.Proof.URL)
}
