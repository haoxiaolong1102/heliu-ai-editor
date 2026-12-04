package handler

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"infinite-canvas/backend/internal/app"
)

func TestAssistantReadsOwnedLibraryAssetsDiscoveredDuringTurn(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, err := env.service.LocalWorkspaceOwner()
	if err != nil {
		t.Fatal(err)
	}
	const turnID = "eeee5555eeee5555"
	env.beginTurn(t, turnID, app.AssistantTurnInput{})
	// Both imported and newly-published IDs are longer than 64 characters, and
	// neither was attached when the turn began. Use the real asset service/HTTP.
	for _, prefix := range []string{"mengyang_lib_", "workspace_"} {
		id := prefix + strings.Repeat("a", 64)
		raw, _ := json.Marshal(map[string]any{
			"id": id, "kind": "text", "title": "Owned library asset", "coverUrl": "", "tags": []string{},
			"data": map[string]any{"content": "original library content"},
		})
		if _, err := env.service.UpsertUserAsset(owner.ID, raw); err != nil {
			t.Fatal(err)
		}
		params := mustJSONString(t, map[string]string{"assetId": id})
		status, body := env.opsRaw("asset.get", "", turnID, params)
		if status != http.StatusOK || !strings.Contains(body, "original library content") {
			t.Fatalf("owned library read failed: %d %s", status, body)
		}
		if status, _ = env.opsRaw("asset.get", "", "", params); status != http.StatusForbidden {
			t.Fatalf("host outside an active turn must still be denied: %d", status)
		}
	}
}

func TestAssistantLibraryReadStillRejectsUnownedOrMissingAssets(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	const turnID = "ffff6666ffff6666"
	env.beginTurn(t, turnID, app.AssistantTurnInput{})
	raw := json.RawMessage(`{"id":"foreign-library-asset","kind":"text","title":"Foreign asset","coverUrl":"","tags":[],"data":{"content":"must remain private"}}`)
	if _, err := env.service.UpsertUserAsset("another-workspace", raw); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"foreign-library-asset", "missing-library-asset"} {
		status, body := env.opsRaw("asset.get", "", turnID, mustJSONString(t, map[string]string{"assetId": id}))
		if status != http.StatusForbidden || envelopeReason(t, body) != "scope_denied" {
			t.Fatalf("unowned/missing asset must remain scope denied: %d %s", status, body)
		}
		if strings.Contains(body, "must remain private") {
			t.Fatal("cross-workspace content leaked")
		}
	}
}
