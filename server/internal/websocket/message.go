package websocket

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"net/netip"
	"time"

	"github.com/azzam528/BeamP2P/server/internal/room"
)

const (
	ProtocolVersion = 1
	TypePing        = "ping"
	TypePong        = "pong"
	TypeEcho        = "echo"
	TypeError       = "error"
	CodeBadMessage  = "BAD_MESSAGE"
	CodeUnknownType = "UNKNOWN_TYPE"
	CodeBadVersion  = "UNSUPPORTED_VERSION"
	maxEchoBytes    = 1024
)

type request struct {
	Version *int   `json:"v"`
	Type    string `json:"type"`
	// Simpan bentuk JSON agar null tetap berbeda dari kolom yang hilang.
	Code      jsontext.Value `json:"code"`
	Payload   jsontext.Value `json:"payload"`
	SDP       jsontext.Value `json:"sdp"`
	Candidate jsontext.Value `json:"candidate"`
}

type Message struct {
	Version int     `json:"v"`
	Type    string  `json:"type"`
	Payload *string `json:"payload,omitempty"`
	Role    string  `json:"role,omitempty"`
	Reason  string  `json:"reason,omitempty"`
	TTL     int     `json:"ttlSec,omitempty"`
	Code    string  `json:"code,omitempty"`
}

func errorMessage(code string) Message {
	return Message{Version: ProtocolVersion, Type: TypeError, Code: code}
}

// socketSession hanya dipakai oleh pembaca socket. Setelah memasuki protokol
// room, diagnostik lama tidak boleh menyisipkan pesan ke sesi signaling.
type socketSession struct {
	limits       *roomLimiter
	ip           netip.Addr
	rooms        *room.Registry
	peer         *room.Peer
	roomProtocol bool
}

// dispatch memisahkan balasan diagnostik dari kejadian yang diantrekan registry.
func (session *socketSession) dispatch(data []byte) Message {
	var req request
	err := json.Unmarshal(data, &req, json.RejectUnknownMembers(true))
	if err != nil {
		// Kenali jenis permintaan meskipun kolom asing muncul sebelum type.
		var header struct {
			Type string `json:"type"`
		}
		_ = json.Unmarshal(data, &header)
		req.Type = header.Type
	}
	switch req.Type {
	case "create", "join", "offer", "answer", "ice-candidate", "ready", "detached":
		session.roomProtocol = true
	}
	reject := func(code string) Message {
		if session.roomProtocol {
			session.rooms.Reject(session.peer, code)
			return Message{}
		}
		return errorMessage(code)
	}
	if err != nil || req.Version == nil || req.Type == "" {
		return reject(CodeBadMessage)
	}
	if *req.Version != ProtocolVersion {
		return reject(CodeBadVersion)
	}
	if !req.allowedFields() {
		return reject(CodeBadMessage)
	}
	if (req.Type == "create" || req.Type == "join") && !session.limits.allow(session.ip, req.Type) {
		return reject("RATE_LIMITED")
	}
	switch req.Type {
	case "ready":
		session.rooms.Ready(session.peer)
		return Message{}
	case "create":
		session.rooms.Create(session.peer)
		return Message{}
	case "join":
		var code string
		if json.Unmarshal(req.Code, &code) != nil {
			return reject(CodeBadMessage)
		}
		session.rooms.Join(session.peer, code)
		return Message{}
	case "offer", "answer":
		var sdp string
		if json.Unmarshal(req.SDP, &sdp) != nil || len(sdp) == 0 || len(sdp) > maxSDPBytes {
			return reject(CodeBadMessage)
		}
		session.rooms.Relay(session.peer, req.Type, data, false)
		return Message{}
	case "ice-candidate":
		if !validCandidate(req.Candidate) {
			return reject(CodeBadMessage)
		}
		endOfCandidates := req.Candidate.Kind() == 'n'
		session.rooms.Relay(session.peer, req.Type, data, endOfCandidates)
		return Message{}
	}
	if session.roomProtocol {
		return reject(CodeBadMessage)
	}
	return diagnosticResponse(req)
}

// diagnosticResponse mempertahankan alat uji lama untuk socket bebas.
func diagnosticResponse(req request) Message {
	switch req.Type {
	case TypePing:
		return Message{Version: ProtocolVersion, Type: TypePong}
	case TypeEcho:
		var payload *string
		if err := json.Unmarshal(req.Payload, &payload); err != nil || payload == nil || len(*payload) > maxEchoBytes {
			return errorMessage(CodeBadMessage)
		}
		return Message{Version: ProtocolVersion, Type: TypeEcho, Payload: payload}
	default:
		return errorMessage(CodeUnknownType)
	}
}

func roomMessage(e room.Event) Message {
	m := Message{Version: ProtocolVersion, Type: e.Type, Code: e.Code, Role: e.Role, Reason: e.Reason}
	if e.Type == "created" {
		m.TTL = int(room.Waiting / time.Second)
	}
	return m
}
