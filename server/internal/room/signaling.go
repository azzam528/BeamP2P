package room

import "time"

const (
	maxCandidates = 128
	maxEvents     = 32
	// Sisihkan ruang untuk created, joined dan satu pesan penutup.
	// Setiap pemberitahuan server v1 berukuran kurang dari 128 byte.
	maxSignalBytes = (128 << 10) - 3*128
)

// Relay menerima JSON yang sudah divalidasi. Pemanggil menyerahkan kepemilikan
// data ke antrean dan tidak boleh mengubah isinya setelah fungsi ini dipanggil.
func (registry *Registry) Relay(source *Peer, kind string, data []byte, endOfCandidates bool) {
	registry.mu.Lock()
	defer registry.mu.Unlock()

	if source.ended {
		return
	}
	session := source.current
	now := time.Now()
	if session != nil && registry.expire(session, now) {
		return
	}
	if session == nil || session.receiver == nil {
		registry.fail(source, "INVALID_STATE")
		return
	}

	if code := session.acceptSignal(source, kind, endOfCandidates); code != "" {
		registry.fail(source, code)
		return
	}
	target := session.receiver
	if source == session.receiver {
		target = session.sender
	}

	// Semua pengirim memegang mu. Selama pemeriksaan ini penulis socket
	// hanya bisa mengurangi isi channel. Satu slot terakhir selalu tersedia
	// untuk error, peer-left atau detached, bahkan saat kedua peer lambat.
	if len(target.events) >= maxEvents-1 || target.queuedBytes+len(data) > maxSignalBytes {
		registry.fail(target, "SERVER_BUSY")
		return
	}
	target.queuedBytes += len(data)
	target.events <- Event{Type: kind, Signal: data}

	// Aktivitas sah hanya memperpanjang batas diam, bukan umur total pasangan.
	session.idleUntil = now.Add(Idle)
	registry.schedule(session)
}

// Ready mencatat kesiapan satu peer setelah offer dan answer diterima.
// Hanya browser yang bisa memeriksa hello di DataChannel.
func (registry *Registry) Ready(peer *Peer) {
	registry.mu.Lock()
	defer registry.mu.Unlock()

	if peer.ended {
		return
	}
	session := peer.current
	now := time.Now()
	if session != nil && registry.expire(session, now) {
		return
	}
	if session == nil || session.receiver == nil || peer.ready ||
		!session.sender.localSDPSent || !session.receiver.localSDPSent {
		registry.fail(peer, "INVALID_STATE")
		return
	}

	peer.ready = true
	if session.sender.ready && session.receiver.ready {
		registry.remove(session, Event{Type: "detached"})
		return
	}
	// ICE masih boleh lewat selama menunggu peer kedua.
	session.idleUntil = now.Add(Idle)
	registry.schedule(session)
}

// acceptSignal memeriksa sekaligus mencatat urutan di bawah kunci registry.
// String kosong sebagai hasil berarti pesan diterima.
func (session *Room) acceptSignal(source *Peer, kind string, endOfCandidates bool) string {
	switch kind {
	case "offer":
		if source != session.sender || source.localSDPSent {
			return "INVALID_STATE"
		}
		source.localSDPSent = true
	case "answer":
		if source != session.receiver || !session.sender.localSDPSent || source.localSDPSent {
			return "INVALID_STATE"
		}
		source.localSDPSent = true
	case "ice-candidate":
		if !source.localSDPSent || source.gatheringDone {
			return "INVALID_STATE"
		}
		if endOfCandidates {
			source.gatheringDone = true
			return ""
		}
		if source.candidateCount >= maxCandidates {
			return "RATE_LIMITED"
		}
		source.candidateCount++
	default:
		return "BAD_MESSAGE"
	}
	return ""
}

// Dequeued mengembalikan kuota byte saat penulis mengambil sinyal.
// Kunci sudah dilepas sebelum penulis menunggu jaringan.
func (registry *Registry) Dequeued(peer *Peer, event Event) {
	registry.mu.Lock()
	defer registry.mu.Unlock()
	peer.queuedBytes -= len(event.Signal)
}
