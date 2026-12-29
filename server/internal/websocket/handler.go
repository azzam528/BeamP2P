package websocket

import (
	"errors"
	"net"
	"net/http"
	"net/netip"
	"sync"
	"time"
	"unicode/utf8"

	gorilla "github.com/gorilla/websocket"

	"github.com/azzam528/BeamP2P/server/internal/room"
)

const (
	maxMessageBytes = 64 << 10
	writeWait       = 5 * time.Second
)

func (h *Handler) allowedOrigin(r *http.Request) bool {
	origins := r.Header.Values("Origin")
	if len(origins) != 1 {
		return false
	}
	if h.origins != nil {
		return h.origins[origins[0]]
	}
	switch origins[0] {
	case "http://localhost:5173", "http://127.0.0.1:5173",
		"http://localhost:8080", "http://127.0.0.1:8080":
		return true
	}
	return false
}

type Handler struct {
	mu         sync.Mutex
	stopping   chan struct{}
	active     sync.WaitGroup
	origins    map[string]bool
	proxy      netip.Addr
	limits     roomLimiter
	init       sync.Once
	rooms      *room.Registry
	slots      chan struct{}
	pingPeriod time.Duration
	pongWait   time.Duration
}

func NewHandler() *Handler {
	return &Handler{stopping: make(chan struct{}), pingPeriod: 10 * time.Second, pongWait: 25 * time.Second}
}

// BeginShutdown stops admission before waiting, including in-flight upgrades.
func (h *Handler) BeginShutdown() <-chan struct{} {
	h.mu.Lock()
	select {
	case <-h.stopping:
	default:
		close(h.stopping)
	}
	h.mu.Unlock()
	done := make(chan struct{})
	go func() {
		h.active.Wait()
		close(done)
	}()
	return done
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	select {
	case <-h.stopping:
		h.mu.Unlock()
		http.Error(w, "Service Unavailable", http.StatusServiceUnavailable)
		return
	default:
		h.active.Add(1)
		h.mu.Unlock()
	}
	defer h.active.Done()
	ip, ok := h.clientIP(r)
	if !ok {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}
	upgrader := gorilla.Upgrader{CheckOrigin: h.allowedOrigin, HandshakeTimeout: writeWait}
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

	h.init.Do(func() {
		h.rooms = room.New()
		h.slots = make(chan struct{}, room.MaxSockets)
	})
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	default:
		_ = writeMessage(conn, errorMessage("SERVER_BUSY"))
		closeWith(conn, 1013, "busy")
		return
	}
	peer := room.NewPeer()
	session := socketSession{rooms: h.rooms, peer: peer, limits: &h.limits, ip: ip}
	var incoming bucket
	free := time.AfterFunc(room.Free, func() { h.rooms.TimeoutFree(peer) })
	defer free.Stop()
	diagnostics := make(chan Message)
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer conn.Close()
		h.writePump(conn, peer, diagnostics, stop)
	}()
	defer func() {
		h.rooms.Disconnect(peer)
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
		// Allow a complete ICE burst. Charge malformed JSON before decoding.
		if !incoming.take(time.Now(), 180, 150) {
			h.rooms.Reject(peer, "RATE_LIMITED")
			<-done
			return
		}
		response := session.dispatch(data)
		if response.Type != "" {
			select {
			case diagnostics <- response:
			case <-done:
				return
			}
		}
	}
}

func writeMessage(conn *gorilla.Conn, m Message) error {
	if err := conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return err
	}
	return conn.WriteJSON(m)
}

func closeWith(conn *gorilla.Conn, code int, reason string) {
	// Best effort only: the transport is closed on return even if this fails.
	_ = conn.WriteControl(gorilla.CloseMessage, gorilla.FormatCloseMessage(code, reason), time.Now().Add(writeWait))
}

// writePump adalah satu-satunya penulis pesan aplikasi setelah socket diterima.
// Sinyal dan pemberitahuan room mengikuti urutan channel yang sama.
func (h *Handler) writePump(conn *gorilla.Conn, peer *room.Peer, diagnostics <-chan Message, stop <-chan struct{}) {
	ticker := time.NewTicker(h.pingPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-h.stopping:
			closeWith(conn, gorilla.CloseGoingAway, "server shutdown")
			return
		case <-ticker.C:
			if conn.WriteControl(gorilla.PingMessage, nil, time.Now().Add(writeWait)) != nil {
				return
			}
		case m := <-diagnostics:
			if writeMessage(conn, m) != nil {
				return
			}
		case e := <-peer.Events():
			if e.Signal != nil {
				h.rooms.Dequeued(peer, e)
				if conn.SetWriteDeadline(time.Now().Add(writeWait)) != nil {
					return
				}
				if conn.WriteMessage(gorilla.TextMessage, e.Signal) != nil {
					return
				}
				continue
			}
			if writeMessage(conn, roomMessage(e)) != nil {
				return
			}
			switch e.Type {
			case "error":
				code := gorilla.ClosePolicyViolation
				if e.Code == "SERVER_BUSY" {
					code = 1013
				}
				closeWith(conn, code, e.Code)
				return
			case "peer-left", "detached":
				// JSON sudah selesai ditulis sebelum frame penutup dikirim.
				closeWith(conn, gorilla.CloseNormalClosure, e.Reason)
				return
			}
		}
	}
}
