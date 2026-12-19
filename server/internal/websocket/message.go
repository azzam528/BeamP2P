package websocket

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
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
	Payload jsontext.Value `json:"payload"`
}

type Message struct {
	Version int     `json:"v"`
	Type    string  `json:"type"`
	Payload *string `json:"payload,omitempty"`
	Code    string  `json:"code,omitempty"`
}

func errorMessage(code string) Message {
	return Message{Version: ProtocolVersion, Type: TypeError, Code: code}
}

func responseFor(data []byte) Message {
	var req request
	if err := json.Unmarshal(data, &req, json.RejectUnknownMembers(true)); err != nil || req.Version == nil || req.Type == "" {
		return errorMessage(CodeBadMessage)
	}
	if *req.Version != ProtocolVersion {
		return errorMessage(CodeBadVersion)
	}
	switch req.Type {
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
