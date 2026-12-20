package websocket

import (
	"encoding/json"
	"testing"

	"github.com/azzam528/BeamP2P/server/internal/room"
	gorilla "github.com/gorilla/websocket"
)

const createRequest = `{"v":1,"type":"create"}`

func createRoom(t *testing.T, c *gorilla.Conn) string {
	t.Helper()
	send(t, c, gorilla.TextMessage, createRequest)
	kind, data, err := c.ReadMessage()
	var msg Message
	if err != nil || kind != gorilla.TextMessage || json.Unmarshal(data, &msg) != nil || !room.ValidCode(msg.Code) || msg.Version != 1 || msg.Type != "created" || msg.TTL != 300 || msg.Role != "" {
		t.Fatalf("invalid created: %s %v", data, err)
	}
	return msg.Code
}

func TestRoomPairing(t *testing.T) {
	url := serve(t, NewHandler())
	s := dial(t, url, origin)
	code := createRoom(t, s)
	join := `{"v":1,"type":"join","code":"` + code + `"}`
	p := dial(t, url, origin)
	send(t, p, gorilla.TextMessage, join)
	expect(t, p, `{"v":1,"type":"joined","role":"receiver"}`)
	expect(t, s, `{"v":1,"type":"joined","role":"sender"}`)
	third := dial(t, url, origin)
	send(t, third, gorilla.TextMessage, join)
	expect(t, third, `{"v":1,"type":"error","code":"ROOM_FULL"}`)
	expectClose(t, third, 1008)
	p.Close()
	expect(t, s, `{"v":1,"type":"peer-left","reason":"disconnect"}`)
	expectClose(t, s, 1000)
	retry := dial(t, url, origin)
	send(t, retry, gorilla.TextMessage, join)
	expect(t, retry, `{"v":1,"type":"error","code":"ROOM_UNAVAILABLE"}`)
	expectClose(t, retry, 1008)
}

func TestRoomErrors(t *testing.T) {
	url := serve(t, NewHandler())
	for _, input := range []string{
		`{"v":1,"type":"join","code":123456}`,
		`{"v":1,"type":"join","code":"12345"}`,
		`{"v":1,"type":"join","code":"01234a"}`,
		`{"v":1,"type":"join"}`,
		`{"v":1,"type":"create","payload":null}`,
		`{"v":1,"type":"create","code":null}`,
		`{"v":1,"extra":1,"type":"create"}`,
	} {
		c := dial(t, url, origin)
		send(t, c, gorilla.TextMessage, input)
		expect(t, c, `{"v":1,"type":"error","code":"BAD_MESSAGE"}`)
		expectClose(t, c, 1008)
	}
	c := dial(t, url, origin)
	createRoom(t, c)
	send(t, c, gorilla.TextMessage, createRequest)
	expect(t, c, `{"v":1,"type":"error","code":"INVALID_STATE"}`)
	expectClose(t, c, 1008)
}
