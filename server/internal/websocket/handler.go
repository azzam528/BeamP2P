package websocket

import (
	"errors"
	"net"
	"net/http"
	"time"
	"unicode/utf8"

	gorilla "github.com/gorilla/websocket"
)

const (
	maxMessageBytes = 64 << 10
	writeWait       = 5 * time.Second
)

func allowedOrigin(r *http.Request) bool {
	origins := r.Header.Values("Origin")
	if len(origins) != 1 {
		return false
	}
	switch origins[0] {
	case "http://localhost:5173", "http://127.0.0.1:5173",
		"http://localhost:8080", "http://127.0.0.1:8080":
		return true
	}
	return false
}

type Handler struct {
	pingPeriod time.Duration
	pongWait   time.Duration
}

func NewHandler() *Handler {
	return &Handler{pingPeriod: 10 * time.Second, pongWait: 25 * time.Second}
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	upgrader := gorilla.Upgrader{CheckOrigin: allowedOrigin, HandshakeTimeout: writeWait}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetReadLimit(maxMessageBytes)
	refresh := func(string) error {
		return conn.SetReadDeadline(time.Now().Add(h.pongWait))
	}
	if err := refresh(""); err != nil {
		return
	}
	conn.SetPongHandler(refresh)

	stop := make(chan struct{})
	done := make(chan struct{})
	go h.heartbeat(conn, stop, done)
	defer func() {
		close(stop)
		<-done
	}()

	for {
		kind, data, err := conn.ReadMessage()
		if err != nil {
			// Gorilla handles peer close frames, protocol errors and the 1009 limit.
			var networkErr net.Error
			if errors.As(err, &networkErr) && networkErr.Timeout() {
				closeWith(conn, gorilla.ClosePolicyViolation, "pong timeout")
			}
			return
		}
		if kind == gorilla.BinaryMessage {
			closeWith(conn, gorilla.CloseUnsupportedData, "text required")
			return
		}
		if !utf8.Valid(data) {
			closeWith(conn, gorilla.CloseInvalidFramePayloadData, "invalid UTF-8")
			return
		}
		response := responseFor(data)
		if err := conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
			return
		}
		if err := conn.WriteJSON(response); err != nil {
			return
		}
	}
}

func closeWith(conn *gorilla.Conn, code int, reason string) {
	// Best effort only: the transport is closed on return even if this fails.
	_ = conn.WriteControl(gorilla.CloseMessage, gorilla.FormatCloseMessage(code, reason), time.Now().Add(writeWait))
}

func (h *Handler) heartbeat(conn *gorilla.Conn, stop <-chan struct{}, done chan<- struct{}) {
	defer close(done)
	ticker := time.NewTicker(h.pingPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			// WriteControl can run alongside WriteJSON without changing its deadline.
			if err := conn.WriteControl(gorilla.PingMessage, nil, time.Now().Add(writeWait)); err != nil {
				_ = conn.Close()
				return
			}
		case <-stop:
			return
		}
	}
}
