package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"infinite-canvas/backend/internal/desktopupdate"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
)

func main() {
	// This local derivative has its own release identity. An upstream Seal
	// updater must never replace the user's Mengyang application.
	desktopupdate.FeedURL = ""
	desktopupdate.PublicKey = ""
	configureMengyangRuntimes()
	// The updater helper must run before defaultDataDir/prepareDesktopApp so a
	// replacement never opens the user database or data directory.
	if done, err := desktopupdate.HandleHelperCommand(os.Args); done {
		if err != nil {
			log.Fatal(err)
		}
		return
	}
	if err := validateDesktopArgs(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	dataDir, err := defaultDataDir()
	if err != nil {
		log.Fatal(err)
	}
	app := newDesktopApp(dataDir)
	app.enableNativeDrop = true
	startupErrorPath := filepath.Join(dataDir, "startup-error.log")
	if err := prepareDesktopApp(app); err != nil {
		_ = os.MkdirAll(dataDir, 0o755)
		_ = os.WriteFile(startupErrorPath, []byte(err.Error()+"\n"), 0o600)
		log.Fatalf("启动本地后端失败: %v", err)
	}
	_ = os.Remove(startupErrorPath)

	err = wails.Run(&options.App{
		Title:  "合流剪辑工作台",
		Width:  1440,
		Height: 960,
		Mac:    &mac.Options{},
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop:     true,
			DisableWebViewDrop: true,
		},
		AssetServer: &assetserver.Options{
			Assets:  assets,
			Handler: desktopAssetHandler{app: app},
		},
		OnStartup:  app.startup,
		OnShutdown: app.shutdown,
		Bind:       []interface{}{app},
	})
	if err != nil {
		log.Fatal(err)
	}
}

func configureMengyangRuntimes() {
	_ = os.Setenv("MENGYANG_DESKTOP_APP_BUNDLE", "1")
	executable, err := os.Executable()
	if err != nil {
		return
	}
	resources := filepath.Join(filepath.Dir(executable), "..", "Resources")
	// A packaged Mengyang instance uses its own pinned runtimes, not the
	// compatibility environment used by the separately installed Seal app.
	entry := filepath.Join(resources, "edit-host", "server.mjs")
	if info, err := os.Stat(entry); err == nil && !info.IsDir() {
		_ = os.Setenv("BEEFTV_EDIT_HOST_ENTRY", entry)
	}
	plugins := filepath.Join(resources, "plugin-packages")
	if info, err := os.Stat(plugins); err == nil && info.IsDir() {
		_ = os.Setenv("CANVAS_OFFICIAL_PLUGIN_DIR", plugins)
	}
}

func prepareDesktopApp(app *DesktopApp) error {
	return app.start(context.Background())
}

func defaultDataDir() (string, error) {
	if override := strings.TrimSpace(os.Getenv("CANVAS_DESKTOP_DATA_DIR")); override != "" {
		return override, nil
	}
	root, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("定位用户应用数据目录: %w", err)
	}
	// Store Heliu Studio user data in its own dedicated directory.
	return filepath.Join(root, "HeliuStudio"), nil
}
