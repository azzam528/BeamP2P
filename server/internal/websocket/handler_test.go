package websocket

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	gorilla "github.com/gorilla/websocket"
)

const (
	origin = "http://localhost:5173"
	ping   = `{"v":1,"type":"ping"}`
	pong   = `{"v":1,"type":"pong"}`
	wait   = 4 * time.Second
)

func serve(t *testing.T, h http.Handler) string {
	mux := http.NewServeMux()
	mux.Handle("GET /ws", h)
	s := httptest.NewServer(mux)
	t.Cleanup(s.Close)
	return "ws" + strings.TrimPrefix(s.URL, "http") + "/ws"
}

func dial(t *testing.T, url, from string) *gorilla.Conn {
	t.Helper()
	d := gorilla.Dialer{HandshakeTimeout: wait}
	c, _, err := d.Dial(url, http.Header{"Origin": {from}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	if err := c.SetReadDeadline(time.Now().Add(wait)); err != nil {
		t.Fatal(err)
	}
	if err := c.SetWriteDeadline(time.Now().Add(wait)); err != nil {
		t.Fatal(err)
	}
	return c
}

func send(t *testing.T, c *gorilla.Conn, kind int, data string) {
	t.Helper()
	if err := c.WriteMessage(kind, []byte(data)); err != nil {
		t.Fatal(err)
	}
}

func expect(t *testing.T, c *gorilla.Conn, want string) {
	t.Helper()
	kind, data, err := c.ReadMessage()
	if err != nil || kind != gorilla.TextMessage || strings.TrimSpace(string(data)) != want {
		t.Fatalf("unexpected response (kind %d, length %d, error %v)", kind, len(data), err)
	}
}

func expectClose(t *testing.T, c *gorilla.Conn, code int) {
	t.Helper()
	_, _, err := c.ReadMessage()
	if !gorilla.IsCloseError(err, code) {
		t.Fatalf("want close %d, got %v", code, err)
	}
}

func TestOrigins(t *testing.T) {
	url := serve(t, NewHandler())
	for _, from := range []string{origin, "http://127.0.0.1:5173", "http://localhost:8080", "http://127.0.0.1:8080"} {
		dial(t, url, from).Close()
	}
	for _, values := range [][]string{nil, {"null"}, {origin + "/"}, {origin, "https://example.org"}, {"http://localhost:51730"}} {
		d := gorilla.Dialer{HandshakeTimeout: wait}
		c, res, err := d.Dial(url, http.Header{"Origin": values})
		if c != nil {
			c.Close()
		}
		if err == nil || res == nil || res.StatusCode != 403 {
			t.Fatal("expected forbidden handshake")
		}
		res.Body.Close()
	}
}

func TestMessages(t *testing.T) {
	c := dial(t, serve(t, NewHandler()), origin)
	const bad = `{"v":1,"type":"error","code":"BAD_MESSAGE"}`
	for name, input := range map[string]string{
		"malformed": "{", "multiple": ping + ping, "missingVersion": `{"type":"ping"}`,
		"missingType": `{"v":1}`, "wrongVersionType": `{"v":"1","type":"ping"}`,
		"unknownField": `{"v":1,"type":"ping","code":"x"}`,
		"case":         `{"V":1,"type":"ping"}`, "duplicate": `{"v":1,"v":1,"type":"ping"}`,
		"pingPayload":    `{"v":1,"type":"ping","payload":null}`,
		"missingPayload": `{"v":1,"type":"echo"}`,
		"null":           echo("null"), "number": echo("1"), "tooLong": echo(`"` + strings.Repeat("é", 512) + `x"`),
	} {
		t.Run(name, func(t *testing.T) { send(t, c, gorilla.TextMessage, input); expect(t, c, bad) })
	}
	for _, tc := range []struct{ name, input, want string }{
		{"unknown", `{"v":1,"type":"other"}`, `{"v":1,"type":"error","code":"UNKNOWN_TYPE"}`},
		{"version", `{"v":0,"type":"ping"}`, `{"v":1,"type":"error","code":"UNSUPPORTED_VERSION"}`},
		{"ping", ping, pong},
		{"limit", ping + strings.Repeat(" ", maxMessageBytes-len(ping)), pong},
	} {
		t.Run(tc.name, func(t *testing.T) { send(t, c, gorilla.TextMessage, tc.input); expect(t, c, tc.want) })
	}
	for _, s := range []string{"", "Hello BeamP2P", strings.Repeat("é", 512)} {
		msg := echo(`"` + s + `"`)
		send(t, c, gorilla.TextMessage, msg)
		expect(t, c, msg)
	}
}

func echo(value string) string { return `{"v":1,"type":"echo","payload":` + value + "}" }

func TestViolations(t *testing.T) {
	url := serve(t, NewHandler())
	for _, tc := range []struct {
		name string
		kind int
		data string
		code int
	}{
		{"binary", gorilla.BinaryMessage, "x", 1003}, {"oversize", gorilla.TextMessage, strings.Repeat("x", maxMessageBytes+1), 1009},
		{"largeBinary", gorilla.BinaryMessage, strings.Repeat("x", maxMessageBytes+1), 1009}, {"utf8", gorilla.TextMessage, "\xff", 1007},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := dial(t, url, origin)
			send(t, c, tc.kind, tc.data)
			expectClose(t, c, tc.code)
		})
	}
}

func TestClients(t *testing.T) {
	url := serve(t, NewHandler())
	dial(t, url, origin).Close()
	a, b := dial(t, url, origin), dial(t, url, origin)
	send(t, a, gorilla.TextMessage, echo(`"A"`))
	send(t, b, gorilla.TextMessage, echo(`"B"`))
	expect(t, b, echo(`"B"`))
	expect(t, a, echo(`"A"`))
	send(t, a, gorilla.CloseMessage, string(gorilla.FormatCloseMessage(1000, "")))
	expectClose(t, a, 1000)
	send(t, b, gorilla.TextMessage, ping)
	expect(t, b, pong)
}

func TestHeartbeat(t *testing.T) {
	h := &Handler{pingPeriod: 30 * time.Millisecond, pongWait: 400 * time.Millisecond}
	for _, silent := range []bool{false, true} {
		finished := make(chan struct{})
		url := serve(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer close(finished)
			h.ServeHTTP(w, r)
		}))
		c := dial(t, url, origin)
		start := time.Now()
		count := 0
		respond := c.PingHandler()
		c.SetPingHandler(func(s string) error {
			count++
			if silent {
				return nil
			}
			if time.Since(start) > 2*h.pongWait {
				return c.WriteMessage(gorilla.TextMessage, []byte(ping))
			}
			return respond(s)
		})
		if silent {
			expectClose(t, c, 1008)
			if time.Since(start) < h.pongWait/2 {
				t.Fatal("premature timeout")
			}
		} else {
			expect(t, c, pong)
			c.Close()
		}
		if count == 0 {
			t.Fatal("no control ping")
		}
		select {
		case <-finished:
		case <-time.After(wait):
			t.Fatal("handler did not join heartbeat")
		}
	}
}
