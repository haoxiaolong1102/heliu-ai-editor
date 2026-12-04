// Run a local asset migration through the normal authenticated desktop API.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"

	"infinite-canvas/backend/internal/bootstrap"
)

func main() {
	data := flag.String("data", "", "new workspace data directory")
	script := flag.String("script", "", "asset import script")
	manifest := flag.String("manifest", "", "verified legacy library manifest")
	python := flag.String("python", "/usr/local/bin/python3", "Python executable")
	flag.Parse()
	if *data == "" || *script == "" || *manifest == "" {
		fail(fmt.Errorf("data, script and manifest are required"))
	}
	ctx := context.Background()
	rt, err := bootstrap.Open(ctx, bootstrap.Config{Profile: bootstrap.ProfileDesktop, DataDir: *data, DatabaseDriver: "sqlite", ListenAddr: "127.0.0.1:0", AutoMigrate: true, ShutdownTimeout: time.Minute})
	if err != nil {
		fail(err)
	}
	if err := rt.Start(); err != nil {
		_ = rt.Close(ctx)
		fail(err)
	}
	cmd := exec.Command(*python, *script, "--base-url", rt.BaseURL(), "--token-fd", "0", "--manifest", *manifest)
	cmd.Stdin = strings.NewReader(rt.LaunchToken())
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	err = cmd.Run()
	closeErr := rt.Close(ctx)
	if err != nil {
		fail(err)
	}
	if closeErr != nil {
		fail(closeErr)
	}
}

func fail(err error) { fmt.Fprintln(os.Stderr, err); os.Exit(1) }
