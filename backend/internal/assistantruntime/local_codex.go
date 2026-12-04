package assistantruntime

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// LocalCodexStatus checks the same signed CLI used by the director workflow,
// independently of the assistant model or the running agent-host process.
func (h *Host) LocalCodexStatus(ctx context.Context) string {
	if h.goos() != "darwin" {
		return "unsupported"
	}
	config := BundledConfig(h.executablePath(), "darwin")
	if config.HostCommand == "" {
		return "unavailable"
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "unavailable"
	}
	ctx, cancel := context.WithTimeout(ctx, 14*time.Second)
	defer cancel()
	root := filepath.Dir(config.HostArgs[0])
	command := exec.CommandContext(ctx, config.HostCommand, filepath.Join(root, "codex-director.mjs"), "--check-login")
	command.Dir = root
	command.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin:/usr/sbin:/sbin", "LANG=en_US.UTF-8"}
	output, err := command.Output()
	if err != nil {
		return "unavailable"
	}
	state := strings.TrimSpace(string(output))
	switch state {
	case "ready", "sign-in-required", "missing":
		return state
	default:
		return "unavailable"
	}
}
