package main

import (
	"bytes"
	"log"
	"strings"
	"testing"
)

func TestHTTPLogRedaction(t *testing.T) {
	var out bytes.Buffer
	old := log.Writer()
	defer log.SetOutput(old)
	log.SetOutput(&out)
	input := []byte("192.0.2.1 123456 sdp ice-pwd:marker\n")
	n, err := (safeHTTPLog{}).Write(input)
	if err != nil || n != len(input) || !strings.HasSuffix(out.String(), "HTTP server error\n") {
		t.Fatal("missing diagnostic")
	}
	for _, field := range strings.Fields(string(input)) {
		if strings.Contains(out.String(), field) {
			t.Fatal("sensitive diagnostic")
		}
	}
}
