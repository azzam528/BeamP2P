package room

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"sync"
	"time"
)

const (
	Waiting    = 300 * time.Second
	Paired     = 30 * time.Second
	Idle       = 25 * time.Second
	Free       = 10 * time.Second
	MaxRooms   = 128
	MaxSockets = 256
)

// Peer mewakili satu socket. Registry.mu melindungi semua perubahan status
// dan penghitung antrean. Hanya penulis socket yang mengambil pesan.
type Peer struct {
	current        *Room
	ended          bool
	freeUntil      time.Time
	events         chan Event
	localSDPSent   bool
	ready          bool
	candidateCount int
	gatheringDone  bool
	queuedBytes    int
}

// Event membawa pemberitahuan server atau satu pesan signaling yang sudah diperiksa.
type Event struct {
	Type, Code, Role, Reason string
	Signal                   []byte
}

// Events hanya memberi hak baca agar urutan pengiriman ditentukan registry.
func (p *Peer) Events() <-chan Event { return p.events }

type Room struct {
	code                string
	sender, receiver    *Peer
	deadline, idleUntil time.Time
	timer               *time.Timer
}

type Registry struct {
	mu       sync.Mutex
	rooms    map[string]*Room
	generate func() (string, error)
}

func New() *Registry {
	return &Registry{rooms: make(map[string]*Room), generate: randomCode}
}

func randomCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func NewPeer() *Peer {
	return &Peer{events: make(chan Event, maxEvents), freeUntil: time.Now().Add(Free)}
}

func (r *Registry) TimeoutFree(p *Peer) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !p.ended && p.current == nil && !time.Now().Before(p.freeUntil) {
		r.fail(p, "INVALID_STATE")
	}
}

func (r *Registry) available(p *Peer) bool {
	if p.ended {
		return false
	}
	if p.current != nil || !time.Now().Before(p.freeUntil) {
		r.fail(p, "INVALID_STATE")
		return false
	}
	return true
}

func (r *Registry) Create(p *Peer) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.available(p) {
		return
	}
	if len(r.rooms) >= MaxRooms {
		r.fail(p, "SERVER_BUSY")
		return
	}
	for {
		code, err := r.generate()
		if err != nil {
			r.fail(p, "SERVER_BUSY")
			return
		}
		if r.rooms[code] != nil {
			continue
		}
		m := &Room{code: code, sender: p, deadline: time.Now().Add(Waiting)}
		p.current = m
		r.rooms[code] = m
		p.events <- Event{Type: "created", Code: code}
		r.schedule(m)
		return
	}
}

func ValidCode(code string) bool {
	if len(code) != 6 {
		return false
	}
	for i := 0; i < len(code); i++ {
		if code[i] < '0' || code[i] > '9' {
			return false
		}
	}
	return true
}

func (r *Registry) Join(p *Peer, code string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.available(p) {
		return
	}
	if !ValidCode(code) {
		r.fail(p, "BAD_MESSAGE")
		return
	}
	m := r.rooms[code]
	now := time.Now()
	if m == nil || r.expire(m, now) {
		r.fail(p, "ROOM_UNAVAILABLE")
		return
	}
	if m.receiver != nil {
		r.fail(p, "ROOM_FULL")
		return
	}
	m.receiver = p
	p.current = m
	m.deadline = now.Add(Paired)
	m.idleUntil = now.Add(Idle)
	p.events <- Event{Type: "joined", Role: "receiver"}
	m.sender.events <- Event{Type: "joined", Role: "sender"}
	r.schedule(m)
}

// Check both deadlines on every callback, including stale waiting timers.
func (r *Registry) schedule(m *Room) {
	until := m.deadline
	if m.receiver != nil && m.idleUntil.Before(until) {
		until = m.idleUntil
	}
	if m.timer != nil {
		m.timer.Stop()
	}
	m.timer = time.AfterFunc(time.Until(until), func() { r.onDeadline(m) })
}

func (r *Registry) onDeadline(m *Room) {
	r.mu.Lock()
	defer r.mu.Unlock()
	// A stopped timer may already be running when the code is reused.
	if r.rooms[m.code] == m {
		r.expire(m, time.Now())
	}
}

func (r *Registry) expire(m *Room, now time.Time) bool {
	if now.Before(m.deadline) && (m.receiver == nil || now.Before(m.idleUntil)) {
		return false
	}
	if m.receiver == nil {
		r.fail(m.sender, "ROOM_EXPIRED")
	} else {
		r.remove(m, Event{Type: "peer-left", Reason: "timeout"})
	}
	return true
}

// remove dipanggil di bawah mu. Relay menyisakan satu slot untuk pesan akhir.
func (r *Registry) remove(m *Room, terminal Event) {
	delete(r.rooms, m.code)
	m.timer.Stop()
	m.timer = nil
	for _, p := range []*Peer{m.sender, m.receiver} {
		if p == nil {
			continue
		}
		p.current = nil
		if !p.ended {
			p.ended = true
			p.events <- terminal
		}
	}
	m.sender, m.receiver = nil, nil
}

func (r *Registry) fail(p *Peer, code string) {
	p.events <- Event{Type: "error", Code: code}
	r.disconnect(p)
}

func (r *Registry) disconnect(p *Peer) {
	p.ended = true
	if p.current != nil {
		r.remove(p.current, Event{Type: "peer-left", Reason: "disconnect"})
	}
}

func (r *Registry) Disconnect(p *Peer) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.disconnect(p)
}

func (r *Registry) Reject(p *Peer, code string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !p.ended {
		r.fail(p, code)
	}
}
