package room

import (
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func next(t *testing.T, p *Peer) Event {
	t.Helper()
	select {
	case e := <-p.Events():
		return e
	default:
		t.Fatal("missing event")
		return Event{}
	}
}

func create(t *testing.T, r *Registry) (*Peer, string) {
	t.Helper()
	p := NewPeer()
	r.Create(p)
	e := next(t, p)
	if e.Type != "created" || !ValidCode(e.Code) {
		t.Fatalf("unexpected event: %+v", e)
	}
	t.Cleanup(func() { r.Disconnect(p) })
	return p, e.Code
}

func TestCollisionAndReuse(t *testing.T) {
	r := New()
	codes := []string{"000001", "000001", "000002", "000001"}
	r.generate = func() (string, error) { s := codes[0]; codes = codes[1:]; return s, nil }
	a, first := create(t, r)
	_, second := create(t, r)
	if first != "000001" || second != "000002" {
		t.Fatal("collision or lost zero")
	}
	old := a.current
	r.Disconnect(a)
	b, reused := create(t, r)
	old.deadline = time.Now()
	r.onDeadline(old)
	r.Disconnect(a)
	if reused != first || r.rooms[first] != b.current || b.current == old {
		t.Fatal("stale disconnect")
	}
}

func TestConcurrentJoin(t *testing.T) {
	r := New()
	s, code := create(t, r)
	var wg sync.WaitGroup
	start := make(chan struct{})
	peers := make([]*Peer, 20)
	for i := range peers {
		p := NewPeer()
		peers[i] = p
		wg.Go(func() { <-start; r.Join(p, code) })
	}
	close(start)
	wg.Wait()
	var winner *Peer
	for _, p := range peers {
		e := next(t, p)
		if e.Type == "joined" && e.Role == "receiver" {
			if winner != nil {
				t.Fatal("multiple receivers")
			}
			winner = p
		} else if e.Type != "error" || e.Code != "ROOM_FULL" {
			t.Fatalf("unexpected event %+v", e)
		}
	}
	if winner == nil || next(t, s).Role != "sender" {
		t.Fatal("missing pair")
	}
	wg.Go(func() { r.Disconnect(s) })
	wg.Go(func() { r.Disconnect(winner) })
	wg.Wait()
	if len(r.rooms) != 0 || len(s.events)+len(winner.events) != 1 {
		t.Fatal("disconnect cleanup")
	}
}

func TestExpiry(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := New()
		// Synchronize reads with timer callbacks, including future deadlines.
		roomCount := func() int {
			r.mu.Lock()
			defer r.mu.Unlock()
			return len(r.rooms)
		}
		s, code := create(t, r)
		time.Sleep(Waiting)
		synctest.Wait()
		if next(t, s).Code != "ROOM_EXPIRED" || roomCount() != 0 {
			t.Fatal("waiting cleanup")
		}
		p := NewPeer()
		r.Join(p, code)
		if next(t, p).Code != "ROOM_UNAVAILABLE" {
			t.Fatal("expired join")
		}
		s, code = create(t, r)
		time.Sleep(Waiting - time.Second)
		p = NewPeer()
		r.Join(p, code)
		next(t, p)
		next(t, s)
		time.Sleep(Idle - time.Second)
		synctest.Wait()
		if roomCount() != 1 {
			t.Fatal("old waiting deadline removed pair")
		}
		time.Sleep(time.Second)
		synctest.Wait()
		for _, peer := range []*Peer{s, p} {
			if e := next(t, peer); e.Type != "peer-left" || e.Reason != "timeout" {
				t.Fatal(e)
			}
		}
		if roomCount() != 0 {
			t.Fatal("idle cleanup")
		}
	})
}

func TestJoinAtDeadline(t *testing.T) {
	r := New()
	s, code := create(t, r)
	r.mu.Lock()
	s.current.timer.Stop()
	s.current.deadline = time.Now()
	r.mu.Unlock()
	p := NewPeer()
	r.Join(p, code)
	if next(t, p).Code != "ROOM_UNAVAILABLE" || next(t, s).Code != "ROOM_EXPIRED" {
		t.Fatal("expired room admitted receiver")
	}
}

func TestCapacityAndFreeTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		r := New()
		p := NewPeer()
		time.Sleep(Free)
		r.TimeoutFree(p)
		if next(t, p).Code != "INVALID_STATE" {
			t.Fatal("free timeout")
		}
		for range MaxRooms {
			create(t, r)
		}
		p = NewPeer()
		r.Create(p)
		if next(t, p).Code != "SERVER_BUSY" {
			t.Fatal("room limit")
		}
	})
}

func TestDuplicateJoin(t *testing.T) {
	r := New()
	s, code := create(t, r)
	p := NewPeer()
	r.Join(p, code)
	next(t, p)
	next(t, s)
	r.Join(p, code)
	if next(t, p).Code != "INVALID_STATE" || next(t, s).Reason != "disconnect" || len(r.rooms) != 0 {
		t.Fatal("duplicate join")
	}
}
