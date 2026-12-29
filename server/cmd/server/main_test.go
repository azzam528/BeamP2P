package main

import (
	"bytes"
	"log"
	"os"
	"strings"
	"testing"
)

func TestListenAddress(t *testing.T) {
	t.Setenv("BEAM_ADDR", "")
	if err := os.Unsetenv("BEAM_ADDR"); err != nil {
		t.Fatal(err)
	}
	if got, err := listenAddress(); err != nil || got != "127.0.0.1:8080" {
		t.Fatal("unsafe native default")
	}
	for _, value := range []string{"0.0.0.0:8080", "127.0.0.1:9000", "[::1]:65535"} {
		t.Setenv("BEAM_ADDR", value)
		if got, err := listenAddress(); err != nil || got != value {
			t.Errorf("rejected %q", value)
		}
	}
	for _, value := range []string{"", ":8080", "secret", "localhost:8080", "127.0.0.1:0", "0.0.0.0:65536", "[::1%eth0]:80", "127.0.0.1:http"} {
		t.Setenv("BEAM_ADDR", value)
		if _, err := listenAddress(); err == nil || err.Error() != "invalid BEAM_ADDR" {
			t.Errorf("missing safe error for %q", value)
		}
	}
}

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
