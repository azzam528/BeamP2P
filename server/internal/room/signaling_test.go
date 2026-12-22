package room

import (
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

func pairPeers(t *testing.T, registry *Registry) (*Peer, *Peer) {
	t.Helper()
	sender, code := create(t, registry)
	receiver := NewPeer()
	registry.Join(receiver, code)
	if next(t, receiver).Role != "receiver" || next(t, sender).Role != "sender" {
		t.Fatal("pairing failed")
	}
	return sender, receiver
}

func takeSignal(t *testing.T, registry *Registry, target *Peer, kind string) {
	t.Helper()
	event := next(t, target)
	if event.Type != kind || event.Signal == nil {
		t.Fatal("missing signal", kind)
	}
	registry.Dequeued(target, event)
}

func TestConcurrentSignaling(t *testing.T) {
	registry := New()
	sender, receiver := pairPeers(t, registry)
	registry.Relay(sender, "offer", []byte("offer"), false)
	registry.Relay(receiver, "answer", []byte("answer"), false)
	var group sync.WaitGroup
	for _, source := range []*Peer{sender, receiver} {
		group.Go(func() {
			for i := range 20 {
				registry.Relay(source, "ice-candidate", []byte{byte(i)}, false)
			}
		})
	}
	group.Wait()
	takeSignal(t, registry, receiver, "offer")
	takeSignal(t, registry, sender, "answer")
	for _, peer := range []*Peer{sender, receiver} {
		for i := range 20 {
			event := next(t, peer)
			if event.Type != "ice-candidate" || len(event.Signal) != 1 || event.Signal[0] != byte(i) {
				t.Fatal("out of order")
			}
			registry.Dequeued(peer, event)
		}
		if peer.queuedBytes != 0 {
			t.Fatal("byte quota not released")
		}
	}
	group.Go(func() { registry.Disconnect(receiver) })
	group.Go(func() { registry.Relay(sender, "ice-candidate", []byte("late"), false) })
	group.Wait()
	if next(t, sender).Reason != "disconnect" || len(registry.rooms) != 0 || sender.current != nil || receiver.current != nil {
		t.Fatal("disconnect cleanup")
	}
}

func TestCandidateQuota(t *testing.T) {
	registry := New()
	sender, receiver := pairPeers(t, registry)
	registry.Relay(sender, "offer", []byte("offer"), false)
	registry.Relay(receiver, "answer", []byte("answer"), false)
	takeSignal(t, registry, receiver, "offer")
	takeSignal(t, registry, sender, "answer")
	for range 128 {
		registry.Relay(sender, "ice-candidate", []byte("ice"), false)
		takeSignal(t, registry, receiver, "ice-candidate")
	}
	registry.Relay(receiver, "ice-candidate", []byte("ice"), false)
	takeSignal(t, registry, sender, "ice-candidate")
	registry.Relay(sender, "ice-candidate", []byte("ice"), false)
	if next(t, sender).Code != "RATE_LIMITED" || next(t, receiver).Reason != "disconnect" {
		t.Fatal("candidate quota")
	}
}

func TestSlowConsumer(t *testing.T) {
	for _, test := range []struct {
		name           string
		size, accepted int
	}{
		{"events", 1, 31},
		{"bytes", 48 << 10, 2},
	} {
		t.Run(test.name, func(t *testing.T) {
			registry := New()
			sender, receiver := pairPeers(t, registry)
			data := make([]byte, test.size)
			registry.Relay(sender, "offer", data, false)
			for range test.accepted {
				registry.Relay(sender, "ice-candidate", data, false)
			}
			if len(registry.rooms) != 0 || next(t, sender).Reason != "disconnect" {
				t.Fatal("slow consumer cleanup")
			}
			takeSignal(t, registry, receiver, "offer")
			for range test.accepted - 1 {
				takeSignal(t, registry, receiver, "ice-candidate")
			}
			if next(t, receiver).Code != "SERVER_BUSY" || receiver.queuedBytes != 0 {
				t.Fatal("missing terminal event")
			}
		})
	}
}

func TestSignalingDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		registry := New()
		sender, receiver := pairPeers(t, registry)
		time.Sleep(24 * time.Second)
		registry.Relay(sender, "offer", []byte("offer"), false)
		takeSignal(t, registry, receiver, "offer")
		time.Sleep(2 * time.Second)
		synctest.Wait()
		registry.Relay(receiver, "answer", []byte("answer"), false)
		takeSignal(t, registry, sender, "answer")
		time.Sleep(4 * time.Second)
		synctest.Wait()
		for _, peer := range []*Peer{sender, receiver} {
			if next(t, peer).Reason != "timeout" || peer.current != nil || !peer.ended {
				t.Fatal("paired deadline")
			}
		}
		if len(registry.rooms) != 0 {
			t.Fatal("room leaked")
		}
	})
}
