package websocket

import (
	"net/netip"
	"sync"
	"time"
)

const (
	maxAddresses = 4096
	addressTTL   = 10 * time.Minute
)

// A zero bucket starts full. Its owner serializes access.
type bucket struct {
	last   time.Time
	tokens float64
}

func (b *bucket) take(now time.Time, perMinute, burst float64) bool {
	if b.last.IsZero() {
		b.tokens = burst
	} else {
		b.tokens = min(burst, b.tokens+now.Sub(b.last).Minutes()*perMinute)
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

type addressQuota struct {
	create, join bucket
	last         time.Time
}

type roomLimiter struct {
	mu      sync.Mutex
	clients map[netip.Addr]*addressQuota
	timer   *time.Timer
}

func (l *roomLimiter) allow(ip netip.Addr, operation string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	q := l.clients[ip]
	if q == nil {
		if len(l.clients) >= maxAddresses {
			return false
		}
		if l.clients == nil {
			l.clients = make(map[netip.Addr]*addressQuota)
		}
		q = new(addressQuota)
		l.clients[ip] = q
		if l.timer == nil {
			l.timer = time.AfterFunc(addressTTL, l.sweep)
		}
	}
	q.last = now
	if operation == "create" {
		return q.create.take(now, 10, 5)
	}
	return q.join.take(now, 30, 10)
}

// One timer for the entire table. Never evict a live quota to admit a new IP.
func (l *roomLimiter) sweep() {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	next := addressTTL
	for ip, q := range l.clients {
		left := addressTTL - now.Sub(q.last)
		if left <= 0 {
			delete(l.clients, ip)
		} else {
			next = min(next, left)
		}
	}
	if len(l.clients) == 0 {
		l.timer = nil
		return
	}
	l.timer.Reset(max(next, time.Second))
}
