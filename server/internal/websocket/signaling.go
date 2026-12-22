package websocket

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
)

const (
	maxSDPBytes       = 49152
	maxCandidateBytes = 2048
	maxMidBytes       = 64
	maxFragmentBytes  = 256
)

// allowedFields menolak kolom milik pesan lain, bahkan jika nilainya null.
// jsontext.Value membedakan kolom yang hilang dari null yang dikirim sengaja.
func (req request) allowedFields() bool {
	if req.Code != nil && req.Type != "join" {
		return false
	}
	if req.Payload != nil && req.Type != TypeEcho {
		return false
	}
	if req.SDP != nil && req.Type != "offer" && req.Type != "answer" {
		return false
	}
	return req.Candidate == nil || req.Type == "ice-candidate"
}

// iceCandidate memakai pointer agar indeks nol dan string kosong tetap
// dapat dibedakan dari nilai null atau kolom yang tidak dikirim.
type iceCandidate struct {
	Candidate        *string `json:"candidate"`
	Mid              *string `json:"sdpMid"`
	LineIndex        *uint16 `json:"sdpMLineIndex"`
	UsernameFragment *string `json:"usernameFragment"`
}

// validCandidate memeriksa bentuk dan ukuran setelah JSON dibaca.
// Browser tujuan yang menafsirkan isi kandidat dan SDP.
func validCandidate(raw jsontext.Value) bool {
	if raw.Kind() == 'n' {
		return true
	}
	var candidate iceCandidate
	if json.Unmarshal(raw, &candidate, json.RejectUnknownMembers(true)) != nil {
		return false
	}
	if candidate.Candidate == nil || len(*candidate.Candidate) > maxCandidateBytes {
		return false
	}
	if candidate.Mid == nil && candidate.LineIndex == nil {
		return false
	}
	if candidate.Mid != nil && len(*candidate.Mid) > maxMidBytes {
		return false
	}
	return candidate.UsernameFragment == nil || len(*candidate.UsernameFragment) <= maxFragmentBytes
}
