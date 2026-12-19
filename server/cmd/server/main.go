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
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handler.Health)
	mux.Handle("GET /ws", ws.NewHandler())

	addr := "127.0.0.1:8080"
	server := &http.Server{
		Addr: addr, Handler: mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("Starting BeamP2P at http://%s", addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Printf("HTTP server stopped: %v", err)
		os.Exit(1)
	}
}
