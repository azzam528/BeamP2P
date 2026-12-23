package websocket

import (
	"strings"
	"testing"

	gorilla "github.com/gorilla/websocket"
)

const (
	offer         = `{"v":1,"type":"offer","sdp":"v=0\r\n..."}`
	ready         = `{"v":1,"type":"ready"}`
	answer        = `{"v":1,"type":"answer","sdp":"v=0\r\nanswer"}`
	ice           = `{"v":1,"type":"ice-candidate","candidate":{"candidate":"candidate:1","sdpMid":"0","sdpMLineIndex":0}}`
	endGeneration = `{"v":1,"type":"ice-candidate","candidate":{"candidate":"","sdpMLineIndex":0,"usernameFragment":null}}`
	endGathering  = `{"v":1,"type":"ice-candidate","candidate":null}`
	disconnected  = `{"v":1,"type":"peer-left","reason":"disconnect"}`
)

func pairSockets(t *testing.T, url string) (*gorilla.Conn, *gorilla.Conn) {
	t.Helper()
	sender := dial(t, url, origin)
	code := createRoom(t, sender)
	receiver := dial(t, url, origin)
	send(t, receiver, gorilla.TextMessage, `{"v":1,"type":"join","code":"`+code+`"}`)
	expect(t, receiver, `{"v":1,"type":"joined","role":"receiver"}`)
	expect(t, sender, `{"v":1,"type":"joined","role":"sender"}`)
	return sender, receiver
}

func forward(t *testing.T, source, target *gorilla.Conn, message string) {
	t.Helper()
	send(t, source, gorilla.TextMessage, message)
	expect(t, target, message)
}

func TestSignaling(t *testing.T) {
	url := serve(t, NewHandler())
	sender, receiver := pairSockets(t, url)
	otherSender, otherReceiver := pairSockets(t, url)
	forward(t, sender, receiver, offer)
	forward(t, sender, receiver, ice)
	forward(t, receiver, sender, answer)
	forward(t, receiver, sender, ice)
	for _, message := range []string{endGeneration, endGathering} {
		forward(t, sender, receiver, message)
		forward(t, receiver, sender, message)
	}
	// Pesan pertama di room kedua harus tetap milik pasangan kedua.
	forward(t, otherSender, otherReceiver, `{"v":1,"type":"offer","sdp":"other"}`)
	forward(t, otherReceiver, otherSender, `{"v":1,"type":"answer","sdp":"other"}`)
	sender.Close()
	expect(t, receiver, disconnected)
	expectClose(t, receiver, 1000)
	forward(t, otherSender, otherReceiver, ice)
	otherReceiver.Close()
	expect(t, otherSender, disconnected)
	expectClose(t, otherSender, 1000)
}

func expectRejection(t *testing.T, source *gorilla.Conn, message, code string) {
	t.Helper()
	send(t, source, gorilla.TextMessage, message)
	expect(t, source, `{"v":1,"type":"error","code":"`+code+`"}`)
	expectClose(t, source, 1008)
}

func TestUnpairedSignaling(t *testing.T) {
	url := serve(t, NewHandler())
	for _, message := range []string{offer, answer, ice, endGathering, ready} {
		expectRejection(t, dial(t, url, origin), message, "INVALID_STATE")
		waiting := dial(t, url, origin)
		createRoom(t, waiting)
		expectRejection(t, waiting, message, "INVALID_STATE")
	}
}

func TestSignalingOrder(t *testing.T) {
	url := serve(t, NewHandler())
	for _, test := range []struct {
		name         string
		setup        []string
		fromReceiver bool
		message      string
	}{
		{"receiver offer", nil, true, offer},
		{"sender answer", []string{offer}, false, answer},
		{"early answer", nil, true, answer},
		{"before offer", nil, true, ready},
		{"before answer", []string{offer}, false, ready},
		{"duplicate offer", []string{offer}, false, offer},
		{"duplicate answer", []string{offer, answer}, true, answer},
		{"sender ICE", nil, false, ice},
		{"receiver ICE", []string{offer}, true, ice},
		{"early null", nil, false, endGathering},
		{"after null", []string{offer, endGathering}, false, ice},
	} {
		t.Run(test.name, func(t *testing.T) {
			sender, receiver := pairSockets(t, url)
			for _, message := range test.setup {
				if message == answer {
					forward(t, receiver, sender, message)
				} else {
					forward(t, sender, receiver, message)
				}
			}
			source, target := sender, receiver
			if test.fromReceiver {
				source, target = receiver, sender
			}
			expectRejection(t, source, test.message, "INVALID_STATE")
			expect(t, target, disconnected)
			expectClose(t, target, 1000)
		})
	}
}

func TestDetached(t *testing.T) {
	url := serve(t, NewHandler())
	for _, firstRole := range []string{"sender", "receiver"} {
		t.Run(firstRole, func(t *testing.T) {
			sender, receiver := pairSockets(t, url)
			forward(t, sender, receiver, offer)
			forward(t, receiver, sender, answer)
			first, second := sender, receiver
			if firstRole == "receiver" {
				first, second = receiver, sender
			}
			send(t, first, gorilla.TextMessage, ready)
			// ICE dari socket yang sama membuktikan ready pertama sudah diproses.
			forward(t, first, second, ice)
			forward(t, second, first, endGathering)
			send(t, second, gorilla.TextMessage, ready)
			for _, peer := range []*gorilla.Conn{first, second} {
				expect(t, peer, `{"v":1,"type":"detached"}`)
				expectClose(t, peer, gorilla.CloseNormalClosure)
			}
		})
	}
}

func TestInvalidReady(t *testing.T) {
	url := serve(t, NewHandler())
	for _, message := range []string{
		`{"v":1,"type":"ready","candidate":null}`,
		`{"v":1,"type":"ready","role":"sender"}`,
		`{"v":1,"type":"ready","v":1}`,
		`{"v":1,"type":"detached"}`,
	} {
		expectRejection(t, dial(t, url, origin), message, "BAD_MESSAGE")
	}
	expectRejection(t, dial(t, url, origin), `{"v":2,"type":"ready"}`, "UNSUPPORTED_VERSION")
	sender, receiver := pairSockets(t, url)
	forward(t, sender, receiver, offer)
	forward(t, receiver, sender, answer)
	send(t, receiver, gorilla.TextMessage, ready)
	expectRejection(t, receiver, ready, "INVALID_STATE")
	expect(t, sender, disconnected)
	expectClose(t, sender, 1000)
}

func TestInvalidSignaling(t *testing.T) {
	url := serve(t, NewHandler())
	for name, message := range map[string]string{
		"missing":     `{"v":1,"type":"offer"}`,
		"empty":       `{"v":1,"type":"offer","sdp":""}`,
		"null":        `{"v":1,"type":"answer","sdp":null}`,
		"number":      `{"v":1,"type":"offer","sdp":1}`,
		"large":       `{"v":1,"type":"offer","sdp":"` + strings.Repeat("é", 24577) + `"}`,
		"target":      `{"target":"x","v":1,"type":"offer","sdp":"x"}`,
		"room":        `{"v":1,"type":"offer","code":"123456","sdp":"x"}`,
		"mixed":       `{"v":1,"type":"offer","candidate":null,"sdp":"x"}`,
		"duplicate":   `{"v":1,"type":"offer","sdp":"x","sdp":"y"}`,
		"multiple":    offer + ice,
		"malformed":   "{",
		"metadata":    `{"v":1,"type":"meta","name":"x"}`,
		"echo":        echo(`"x"`),
		"missing ICE": `{"v":1,"type":"ice-candidate"}`,
	} {
		t.Run(name, func(t *testing.T) {
			sender, receiver := pairSockets(t, url)
			expectRejection(t, sender, message, "BAD_MESSAGE")
			expect(t, receiver, disconnected)
		})
	}
	sender, receiver := pairSockets(t, url)
	expectRejection(t, sender, `{"v":2,"type":"offer","sdp":"x"}`, "UNSUPPORTED_VERSION")
	expect(t, receiver, disconnected)
}

func TestCandidateValidation(t *testing.T) {
	url := serve(t, NewHandler())
	for name, object := range map[string]string{
		"array":            `[]`,
		"missing":          `{"sdpMid":"0"}`,
		"null":             `{"candidate":null,"sdpMid":"0"}`,
		"no identifier":    `{"candidate":"x","sdpMid":null,"sdpMLineIndex":null}`,
		"negative":         `{"candidate":"x","sdpMLineIndex":-1}`,
		"fraction":         `{"candidate":"x","sdpMLineIndex":0.5}`,
		"overflow":         `{"candidate":"x","sdpMid":"0","sdpMLineIndex":65536}`,
		"target":           `{"candidate":"x","sdpMid":"0","target":"y"}`,
		"duplicate":        `{"candidate":"x","sdpMid":"0","sdpMid":"1"}`,
		"candidate length": `{"candidate":"` + strings.Repeat("é", 1025) + `","sdpMid":"0"}`,
		"mid length":       `{"candidate":"x","sdpMid":"` + strings.Repeat("a", 65) + `"}`,
		"fragment length":  `{"candidate":"x","sdpMid":"0","usernameFragment":"` + strings.Repeat("a", 257) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			sender, receiver := pairSockets(t, url)
			forward(t, sender, receiver, offer)
			expectRejection(t, sender, `{"v":1,"type":"ice-candidate","candidate":`+object+`}`, "BAD_MESSAGE")
			expect(t, receiver, disconnected)
		})
	}
}

func TestSignalingLimits(t *testing.T) {
	url := serve(t, NewHandler())
	sender, receiver := pairSockets(t, url)
	forward(t, sender, receiver, `{"v":1,"type":"offer","sdp":"`+strings.Repeat("é", 24576)+`"}`)
	forward(t, sender, receiver, `{"v":1,"type":"ice-candidate","candidate":{"candidate":"`+strings.Repeat("a", 2048)+`","sdpMid":"`+strings.Repeat("a", 64)+`","sdpMLineIndex":65535,"usernameFragment":"`+strings.Repeat("a", 256)+`"}}`)
	send(t, receiver, gorilla.TextMessage, answer+strings.Repeat(" ", maxMessageBytes+1-len(answer)))
	expectClose(t, receiver, 1009)
	expect(t, sender, disconnected)
}
