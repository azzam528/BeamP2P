package websocket

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	gorilla "github.com/gorilla/websocket"
)

func TestOriginConfig(t *testing.T) {
	t.Setenv("BEAM_TRUSTED_PROXY", "192.0.2.2")
	for _, bad := range []string{"", "*", "null", "https://*.example.org", origin + "/", origin + "?", "ws://example.org", "https://user@example.org", "https://example.org:65536", origin + ","} {
		t.Setenv("BEAM_ALLOWED_ORIGINS", bad)
		if _, err := NewHandlerFromEnv(); err == nil || (bad != "" && strings.Contains(err.Error(), bad)) {
			t.Fatal("invalid origin accepted or disclosed")
		}
	}
	t.Setenv("BEAM_ALLOWED_ORIGINS", "https://beam.example, https://second.example")
	h, err := NewHandlerFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	url := serve(t, h)
	dial(t, url, "https://second.example").Close()
	for _, from := range []string{origin, "https://beam.example.evil", "https://beam.example:443"} {
		c, res, err := gorilla.DefaultDialer.Dial(url, http.Header{"Origin": {from}})
		if c != nil {
			c.Close()
		}
		if err == nil || res == nil || res.StatusCode != http.StatusForbidden {
			t.Fatal("unexpected handshake")
		}
		res.Body.Close()
	}
	t.Setenv("BEAM_TRUSTED_PROXY", "0.0.0.0/0")
	if _, err := NewHandlerFromEnv(); err == nil {
		t.Fatal("invalid proxy accepted")
	}
}

func TestProxyBoundary(t *testing.T) {
	h := NewHandler()
	r := httptest.NewRequest("GET", "/ws", nil)
	r.RemoteAddr = "127.0.0.1:1234"
	r.Header.Set("X-Real-IP", "::ffff:192.0.2.4")
	r.Header.Set("X-Forwarded-For", "192.0.2.5")
	if ip, ok := h.clientIP(r); !ok || ip.String() != "127.0.0.1" {
		t.Fatal("trusted unauthenticated headers")
	}
	h.proxy = netip.MustParseAddr("127.0.0.1")
	if ip, ok := h.clientIP(r); !ok || ip.String() != "192.0.2.4" {
		t.Fatal("proxy address not normalized")
	}
	for _, values := range [][]string{nil, {"bad"}, {"::1", "::2"}, {"::1, ::2"}} {
		r.Header["X-Real-Ip"] = values
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusBadRequest {
			t.Fatal("accepted ambiguous proxy address")
		}
	}
}

func TestSharedIP(t *testing.T) {
	url := serve(t, NewHandler())
	for range 5 {
		c := dial(t, url, origin)
		createRoom(t, c)
		c.Close()
	}
	expectRejection(t, dial(t, url, origin), createRequest, "RATE_LIMITED")
	const join = `{"v":1,"type":"join","code":"000001"}`
	// Malformed codes also consume join quota without looking up a room.
	for range 10 {
		expectRejection(t, dial(t, url, origin), `{"v":1,"type":"join","code":"123"}`, "BAD_MESSAGE")
	}
	expectRejection(t, dial(t, url, origin), join, "RATE_LIMITED")
}

func TestBucketRefill(t *testing.T) {
	var b bucket
	now := time.Now()
	for range 5 {
		if !b.take(now, 10, 5) {
			t.Fatal("burst rejected")
		}
	}
	if b.take(now, 10, 5) || b.take(now.Add(3*time.Second), 10, 5) || !b.take(now.Add(6*time.Second), 10, 5) {
		t.Fatal("incorrect fractional refill")
	}
}

func TestConcurrentQuotaAndExpiry(t *testing.T) {
	var l roomLimiter
	ip := netip.MustParseAddr("192.0.2.1")
	var accepted atomic.Int32
	var wg sync.WaitGroup
	for range 40 {
		wg.Go(func() {
			if l.allow(ip, "join") {
				accepted.Add(1)
			}
		})
	}
	wg.Wait()
	if accepted.Load() != 10 {
		t.Fatal("join quota not atomic")
	}
	for i := 1; i < maxAddresses; i++ {
		l.allow(netip.AddrFrom4([4]byte{10, 0, byte(i >> 8), byte(i)}), "create")
	}
	if l.allow(ip.Next(), "create") || l.allow(ip, "join") || !l.allow(ip, "create") {
		t.Fatal("table capacity or isolation failed")
	}
	l.timer.Stop()
	for _, q := range l.clients {
		q.last = time.Now().Add(-addressTTL)
	}
	l.sweep()
	if len(l.clients) != 0 || l.timer != nil || !l.allow(ip.Next(), "create") {
		t.Fatal("quota cleanup failed")
	}
	l.timer.Stop()
}

func TestMessageLimit(t *testing.T) {
	c := dial(t, serve(t, NewHandler()), origin)
	// Decoding errors must consume the same budget as valid messages.
	for i := range 180 {
		send(t, c, gorilla.TextMessage, "{")
		var m Message
		if err := c.ReadJSON(&m); err != nil {
			t.Fatal(err)
		}
		if m.Code == "RATE_LIMITED" && i >= 150 {
			expectClose(t, c, 1008)
			return
		}
		if m.Code != "BAD_MESSAGE" {
			t.Fatal("unexpected error")
		}
	}
	t.Fatal("message limit not enforced")
}
