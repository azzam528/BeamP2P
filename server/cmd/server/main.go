package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/azzam528/BeamP2P/server/internal/handler"
	ws "github.com/azzam528/BeamP2P/server/internal/websocket"
)

func listenAddress() (string, error) {
	raw, set := os.LookupEnv("BEAM_ADDR")
	if !set {
		return "127.0.0.1:8080", nil
	}
	addr, err := netip.ParseAddrPort(raw)
	if err != nil || addr.Port() == 0 || addr.Addr().Zone() != "" {
		return "", errors.New("invalid BEAM_ADDR")
	}
	return addr.String(), nil
}

func main() {
	addr, err := listenAddress()
	if err != nil {
		log.Fatal(err)
	}
	signaling, err := ws.NewHandlerFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", handler.Health)
	mux.Handle("GET /ws", signaling)

	server := &http.Server{
		Addr: addr, Handler: mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    16 << 10,
		ErrorLog:          log.New(safeHTTPLog{}, "", 0),
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	result := make(chan error, 1)
	go func() {
		log.Print("Starting BeamP2P signaling server")
		result <- server.ListenAndServe()
	}()
	select {
	case <-result:
		log.Print("HTTP server stopped unexpectedly")
		os.Exit(1)
	case <-ctx.Done():
		stop()
	}

	// HTTP Shutdown does not wait for upgraded connections.
	deadline, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	drained := signaling.BeginShutdown()
	if server.Shutdown(deadline) != nil || !errors.Is(<-result, http.ErrServerClosed) {
		_ = server.Close()
		log.Fatal("HTTP shutdown failed")
	}
	select {
	case <-drained:
		log.Print("BeamP2P signaling server stopped")
	case <-deadline.Done():
		log.Fatal("WebSocket shutdown timed out")
	}
}

// net/http diagnostics can include the remote address and panic details.
type safeHTTPLog struct{}

func (safeHTTPLog) Write(p []byte) (int, error) {
	log.Print("HTTP server error")
	return len(p), nil
}
