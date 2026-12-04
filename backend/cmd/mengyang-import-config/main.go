// Import an existing local model configuration into a new, separately encrypted
// workspace. This maintenance command never prints credentials or reads Codex auth.
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"infinite-canvas/backend/internal/workspace"
)

func main() {
	source := flag.String("source", "", "existing workspace")
	destination := flag.String("destination", "", "new workspace")
	flag.Parse()
	if *source == "" || *destination == "" {
		fmt.Fprintln(os.Stderr, "Both workspace paths are required")
		os.Exit(2)
	}
	if _, err := os.Stat(filepath.Join(*destination, workspace.LocalProviderConfigFile)); !os.IsNotExist(err) {
		fmt.Fprintln(os.Stderr, "Destination already has model settings; no changes made")
		os.Exit(1)
	}
	if err := os.MkdirAll(*destination, 0o700); err != nil {
		fail(err)
	}
	from, err := workspace.NewProviderConfig(*source)
	if err != nil {
		fail(err)
	}
	body, err := from.ReadLocalModelConfig()
	if err != nil {
		fail(err)
	}
	to, err := workspace.NewProviderConfig(*destination)
	if err != nil {
		fail(err)
	}
	if err := to.SaveLocalModelConfig(body); err != nil {
		fail(err)
	}
	fmt.Println("Model connection imported into a separately encrypted workspace; source unchanged.")
}

func fail(err error) {
	// Error values from the storage layer contain file/validation context, not
	// credential payloads. Do not print the configuration body on failure.
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}
