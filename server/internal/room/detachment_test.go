package room

import (
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func negotiatedPeers(t *testing.T, registry *Registry) (*Peer, *Peer) {
	t.Helper()
	sender, receiver := pairPeers(t, registry)
	registry.Relay(sender, "offer", []byte("offer"), false)
	takeSignal(t, registry, receiver, "offer")
	registry.Relay(receiver, "answer", []byte("answer"), false)
	takeSignal(t, registry, sender, "answer")
	return sender, receiver
}

func TestConcurrentReadyAndReuse(t *testing.T) {
	registry := New()
	registry.generate = func() (string, error) { return "123456", nil }
	sender, receiver := negotiatedPeers(t, registry)
	old := sender.current
	// Isi seluruh kuota sinyal, sisakan slot terakhir untuk detached.
	for range maxEvents - 1 {
		registry.Relay(sender, "ice-candidate", []byte("ice"), false)
	}
	var group sync.WaitGroup
	group.Go(func() { registry.Ready(sender) })
	group.Go(func() { registry.Ready(receiver) })
	group.Wait()
	if len(registry.rooms) != 0 || old.timer != nil || old.sender != nil || old.receiver != nil {
		t.Fatal("room retained after detach")
	}
	for range maxEvents - 1 {
		takeSignal(t, registry, receiver, "ice-candidate")
	}
	for _, peer := range []*Peer{sender, receiver} {
		registry.Disconnect(peer)
		if !peer.ended || peer.current != nil || next(t, peer).Type != "detached" || len(peer.events) != 0 {
			t.Fatal("expected only detached")
		}
	}
	fresh, code := create(t, registry)
	registry.onDeadline(old)
	registry.Ready(sender)
	registry.Disconnect(receiver)
	if registry.rooms[code] != fresh.current || fresh.ended {
		t.Fatal("old callback affected new room")
	}
}

func TestReadyTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		registry := New()
		sender, receiver := negotiatedPeers(t, registry)
		time.Sleep(Idle - time.Second)
		registry.Ready(sender)
		time.Sleep(time.Second)
		synctest.Wait()
		registry.mu.Lock()
		waiting := sender.ready && !receiver.ready && len(registry.rooms) == 1 && len(sender.events)+len(receiver.events) == 0
		registry.mu.Unlock()
		if !waiting {
			t.Fatal("first ready must refresh idle and keep room active")
		}
		time.Sleep(Paired - Idle)
		registry.Ready(receiver)
		synctest.Wait()
		for _, peer := range []*Peer{sender, receiver} {
			event := next(t, peer)
			if event.Type != "peer-left" || event.Reason != "timeout" || peer.current != nil || len(peer.events) != 0 {
				t.Fatal("paired deadline must win")
			}
		}
	})
}

func TestReadyDisconnect(t *testing.T) {
	for _, concurrent := range []bool{false, true} {
		registry := New()
		sender, receiver := negotiatedPeers(t, registry)
		registry.Ready(sender)
		var group sync.WaitGroup
		if concurrent {
			group.Go(func() { registry.Ready(receiver) })
		}
		registry.Disconnect(sender)
		group.Wait()
		registry.Ready(receiver)
		event := next(t, receiver)
		if concurrent && event.Type == "detached" {
			if next(t, sender).Type != "detached" {
				t.Fatal("inconsistent detach")
			}
		} else if event.Type != "peer-left" || event.Reason != "disconnect" {
			t.Fatal("missing disconnect")
		}
		if len(registry.rooms)+len(sender.events)+len(receiver.events) != 0 {
			t.Fatal("duplicate terminal event or retained room")
		}
	}
}
