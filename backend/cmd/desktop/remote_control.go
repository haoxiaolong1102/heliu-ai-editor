package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

type remoteControlBridge struct {
	mu          sync.RWMutex
	token       string
	descriptor  string
	server      *http.Server
	listener    net.Listener
	lastState   json.RawMessage
	lastUpdated time.Time
}

var (
	remoteControlMu       sync.RWMutex
	remoteControlRegistry = make(map[*DesktopApp]*remoteControlBridge)
)

func (a *DesktopApp) remoteBridge() *remoteControlBridge {
	remoteControlMu.RLock()
	defer remoteControlMu.RUnlock()
	return remoteControlRegistry[a]
}

// ReportRemoteWorkbenchState lets the WebView publish lightweight live telemetry
// (route, projectId, mediaCount, assistant streaming status) to the local bridge.
func (a *DesktopApp) ReportRemoteWorkbenchState(stateJSON string) {
	bridge := a.remoteBridge()
	if bridge == nil {
		return
	}
	trimmed := strings.TrimSpace(stateJSON)
	if trimmed == "" || !json.Valid([]byte(trimmed)) {
		return
	}
	bridge.mu.Lock()
	bridge.lastState = json.RawMessage(trimmed)
	bridge.lastUpdated = time.Now().UTC()
	bridge.mu.Unlock()
}

func newRandomHexToken(byteLen int) (string, error) {
	buf := make([]byte, byteLen)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func (a *DesktopApp) startRemoteControlBridge() {
	if a.remoteBridge() != nil {
		return
	}
	token, err := newRandomHexToken(32)
	if err != nil {
		log.Printf("远程控制桥生成令牌失败: %v", err)
		return
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Printf("远程控制桥监听失败: %v", err)
		return
	}
	descriptorPath := filepath.Join(a.dataDir, "workbench_control.json")
	bridge := &remoteControlBridge{
		token:      token,
		descriptor: descriptorPath,
		listener:   ln,
	}

	mux := http.NewServeMux()
	requireAuth := func(w http.ResponseWriter, r *http.Request) bool {
		got := strings.TrimSpace(r.Header.Get("X-Heliu-Control-Token"))
		if got == "" {
			got = strings.TrimPrefix(strings.TrimSpace(r.Header.Get("Authorization")), "Bearer ")
		}
		if len(got) != len(bridge.token) || subtle.ConstantTimeCompare([]byte(got), []byte(bridge.token)) != 1 {
			http.Error(w, `{"ok":false,"error":"unauthorized"}`, http.StatusUnauthorized)
			return false
		}
		return true
	}

	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		if !requireAuth(w, r) {
			return
		}
		bridge.mu.RLock()
		state := bridge.lastState
		updated := bridge.lastUpdated
		bridge.mu.RUnlock()
		rt := a.runtime()
		baseURL := ""
		if rt != nil {
			baseURL = rt.BaseURL()
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"ok":             true,
			"pid":            os.Getpid(),
			"backendBaseUrl": baseURL,
			"lastUpdated":    updated,
			"state":          state,
		})
	})

	mux.HandleFunc("/launch-edit", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"ok":false,"error":"method_not_allowed"}`, http.StatusMethodNotAllowed)
			return
		}
		if !requireAuth(w, r) {
			return
		}
		var req struct {
			Title      string   `json:"title"`
			LocalPaths []string `json:"localPaths"`
			Prompt     string   `json:"prompt"`
			AutoRun    bool     `json:"autoRun"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024)).Decode(&req); err != nil {
			http.Error(w, `{"ok":false,"error":"invalid_json"}`, http.StatusBadRequest)
			return
		}
		ctx, err := a.dialogContext()
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()), http.StatusServiceUnavailable)
			return
		}
		accepted := a.allowImportPaths(req.LocalPaths)
		reqID, _ := newRandomHexToken(8)
		wailsruntime.WindowUnminimise(ctx)
		wailsruntime.WindowShow(ctx)
		wailsruntime.EventsEmit(ctx, "heliu:remote-launch-edit", map[string]interface{}{
			"requestId":  reqID,
			"title":      strings.TrimSpace(req.Title),
			"localPaths": accepted,
			"prompt":     strings.TrimSpace(req.Prompt),
			"autoRun":    req.AutoRun,
		})
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"ok":            true,
			"requestId":     reqID,
			"acceptedPaths": accepted,
		})
	})

	mux.HandleFunc("/send-prompt", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"ok":false,"error":"method_not_allowed"}`, http.StatusMethodNotAllowed)
			return
		}
		if !requireAuth(w, r) {
			return
		}
		var req struct {
			Prompt  string `json:"prompt"`
			AutoRun bool   `json:"autoRun"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024)).Decode(&req); err != nil {
			http.Error(w, `{"ok":false,"error":"invalid_json"}`, http.StatusBadRequest)
			return
		}
		ctx, err := a.dialogContext()
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()), http.StatusServiceUnavailable)
			return
		}
		reqID, _ := newRandomHexToken(8)
		wailsruntime.WindowUnminimise(ctx)
		wailsruntime.WindowShow(ctx)
		wailsruntime.EventsEmit(ctx, "heliu:remote-send-prompt", map[string]interface{}{
			"requestId": reqID,
			"prompt":    strings.TrimSpace(req.Prompt),
			"autoRun":   req.AutoRun,
		})
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"ok":        true,
			"requestId": reqID,
		})
	})

	mux.HandleFunc("/navigate", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, `{"ok":false,"error":"method_not_allowed"}`, http.StatusMethodNotAllowed)
			return
		}
		if !requireAuth(w, r) {
			return
		}
		var req struct {
			Path string `json:"path"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16*1024)).Decode(&req); err != nil {
			http.Error(w, `{"ok":false,"error":"invalid_json"}`, http.StatusBadRequest)
			return
		}
		ctx, err := a.dialogContext()
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()), http.StatusServiceUnavailable)
			return
		}
		wailsruntime.WindowUnminimise(ctx)
		wailsruntime.WindowShow(ctx)
		wailsruntime.EventsEmit(ctx, "heliu:remote-navigate", map[string]interface{}{
			"path": strings.TrimSpace(req.Path),
		})
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"ok": true})
	})

	bridge.server = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}

	payload, _ := json.MarshalIndent(map[string]interface{}{
		"baseUrl":   "http://" + ln.Addr().String(),
		"token":     token,
		"pid":       os.Getpid(),
		"startedAt": time.Now().UTC().Format(time.RFC3339Nano),
	}, "", "  ")
	_ = os.MkdirAll(filepath.Dir(descriptorPath), 0o700)
	if err := os.WriteFile(descriptorPath, payload, 0o600); err != nil {
		log.Printf("写入远程控制桥描述文件失败: %v", err)
	}

	remoteControlMu.Lock()
	remoteControlRegistry[a] = bridge
	remoteControlMu.Unlock()

	go func() {
		if err := bridge.server.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("远程控制桥异常退出: %v", err)
		}
	}()
}

func (a *DesktopApp) stopRemoteControlBridge(ctx context.Context) {
	remoteControlMu.Lock()
	bridge := remoteControlRegistry[a]
	delete(remoteControlRegistry, a)
	remoteControlMu.Unlock()
	if bridge == nil {
		return
	}
	_ = os.Remove(bridge.descriptor)
	if bridge.server != nil {
		_ = bridge.server.Shutdown(ctx)
	}
}
