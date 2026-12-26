package websocket

import (
	"errors"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// NewHandlerFromEnv reads the policy once, before accepting connections.
func NewHandlerFromEnv() (*Handler, error) {
	h := NewHandler()
	if raw, ok := os.LookupEnv("BEAM_ALLOWED_ORIGINS"); ok {
		h.origins = make(map[string]bool)
		for _, value := range strings.Split(raw, ",") {
			value = strings.TrimSpace(value)
			u, err := url.Parse(value)
			if err != nil || (u.Scheme != "https" && u.Scheme != "http") ||
				u.Hostname() == "" || value != u.Scheme+"://"+u.Host ||
				strings.ContainsAny(value, "*%") || strings.HasSuffix(value, ":") {
				return nil, errors.New("invalid BEAM_ALLOWED_ORIGINS")
			}
			if port := u.Port(); port != "" {
				if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
					return nil, errors.New("invalid origin port in BEAM_ALLOWED_ORIGINS")
				}
			}
			h.origins[value] = true
		}
	}
	if raw, ok := os.LookupEnv("BEAM_TRUSTED_PROXY"); ok {
		ip, err := netip.ParseAddr(raw)
		if err != nil || ip.Zone() != "" || ip.IsUnspecified() {
			return nil, errors.New("invalid BEAM_TRUSTED_PROXY")
		}
		h.proxy = ip.Unmap()
	}
	return h, nil
}

func (h *Handler) clientIP(r *http.Request) (netip.Addr, bool) {
	remote, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}, false
	}
	ip := remote.Addr().Unmap()
	if ip != h.proxy {
		return ip, true
	}
	// The configured proxy must overwrite this header with one bare address.
	values := r.Header.Values("X-Real-IP")
	if len(values) != 1 {
		return netip.Addr{}, false
	}
	ip, err = netip.ParseAddr(values[0])
	return ip.Unmap(), err == nil && ip.Zone() == ""
}
