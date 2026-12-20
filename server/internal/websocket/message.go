package websocket

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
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
	// Preserve explicit null so ping can reject even a null payload.
	Code    jsontext.Value `json:"code"`
	Payload jsontext.Value `json:"payload"`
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

func dispatch(data []byte, rooms *room.Registry, peer *room.Peer) Message {
	var req request
	err := json.Unmarshal(data, &req, json.RejectUnknownMembers(true))
	if err != nil {
		// Identify room requests even when an unknown member precedes type.
		var header struct {
			Type string `json:"type"`
		}
		_ = json.Unmarshal(data, &header)
		req.Type = header.Type
	}
	isRoom := req.Type == "create" || req.Type == "join"
	reject := func(code string) Message {
		if isRoom {
			rooms.Reject(peer, code)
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
	if req.Type != "join" && len(req.Code) != 0 || isRoom && len(req.Payload) != 0 {
		return reject(CodeBadMessage)
	}
	switch req.Type {
	case "create":
		rooms.Create(peer)
		return Message{}
	case "join":
		var code string
		if json.Unmarshal(req.Code, &code) != nil {
			return reject(CodeBadMessage)
		}
		rooms.Join(peer, code)
		return Message{}
	case TypePing:
		if len(req.Payload) != 0 {
			return errorMessage(CodeBadMessage)
		}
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
