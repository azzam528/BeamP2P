package main

import (
	"errors"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/azzam528/BeamP2P/server/internal/handler"
	ws "github.com/azzam528/BeamP2P/server/internal/websocket"
)

func main() {
	signaling, err := ws.NewHandlerFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handler.Health)
	mux.Handle("GET /ws", signaling)

	addr := "127.0.0.1:8080"
	server := &http.Server{
		Addr: addr, Handler: mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          log.New(safeHTTPLog{}, "", 0),
	}
	log.Print("Starting BeamP2P signaling server")
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Print("HTTP server stopped unexpectedly")
		os.Exit(1)
	}
}

// net/http diagnostics can include the remote address and panic details.
type safeHTTPLog struct{}

func (safeHTTPLog) Write(p []byte) (int, error) {
	log.Print("HTTP server error")
	return len(p), nil
}
