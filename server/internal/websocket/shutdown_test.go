package websocket

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	gorilla "github.com/gorilla/websocket"
)

func TestShutdownDrainsUpgradedConnection(t *testing.T) {
	h := NewHandler()
	s := httptest.NewServer(h)
	defer s.Close()
	url := "ws" + s.URL[len("http"):] + "/ws"
	headers := http.Header{"Origin": {"http://localhost:5173"}}
	conn, _, err := gorilla.DefaultDialer.Dial(url, headers)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	if err := conn.WriteMessage(gorilla.TextMessage, []byte(`{"v":1,"type":"create"}`)); err != nil {
		t.Fatal(err)
	}
	var reply Message
	if err := conn.ReadJSON(&reply); err != nil || reply.Type != "created" {
		t.Fatal("room creation failed", err)
	}
	done := h.BeginShutdown()
	if _, _, err := conn.ReadMessage(); !gorilla.IsCloseError(err, gorilla.CloseGoingAway) {
		t.Fatalf("expected close 1001, got %v", err)
	}
	select {
	case <-done:
		if len(h.slots) != 0 {
			t.Fatal("socket slot leaked")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("handler still active")
	}
	next, resp, err := gorilla.DefaultDialer.Dial(url, headers)
	if err == nil {
		next.Close()
		t.Fatal("upgrade accepted during shutdown")
	}
	if resp == nil || resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatal("expected HTTP 503")
	}
	resp.Body.Close()
}
