package handler

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"infinite-canvas/backend/internal/app"
	"infinite-canvas/backend/internal/model"
)

func assistantTestImageAsset(t *testing.T, env *assistantTestEnv, userID, assetID string) (*model.Resource, []byte) {
	t.Helper()
	var imageBytes bytes.Buffer
	if err := png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 2, 3))); err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", "real-test-image.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(imageBytes.Bytes()); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/upload", &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	if err := request.ParseMultipartForm(1 << 20); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = request.MultipartForm.RemoveAll() })
	resource, err := env.service.UploadLocalResource(userID, request.MultipartForm.File["file"][0], "image", 2, 3, 0)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(map[string]any{"id": assetID, "kind": "image", "title": "Cat face", "coverUrl": "", "tags": []string{},
		"data": map[string]any{"storageKey": "resource:" + resource.ID, "dataUrl": "/api/resources/" + resource.ID + "/file", "width": 2, "height": 3, "bytes": resource.Size, "mimeType": resource.MimeType}})
	if _, err := env.service.UpsertUserAsset(userID, raw); err != nil {
		t.Fatal(err)
	}
	return resource, imageBytes.Bytes()
}

func assistantCanvasDocument(t *testing.T, env *assistantTestEnv) map[string]any {
	t.Helper()
	owner, err := env.service.LocalWorkspaceOwner()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := env.service.UserCanvasProject(owner.ID, env.canvasID)
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestAssistantCanvasCreatesOwnedImageAtPositionAndMovesIt(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, _ := env.service.LocalWorkspaceOwner()
	assetID := "mengyang_lib_" + strings.Repeat("b", 64)
	resource, expectedBytes := assistantTestImageAsset(t, env, owner.ID, assetID)
	const turn = "abcde111abcde111"
	env.beginTurn(t, turn, app.AssistantTurnInput{}) // No explicit reference: discovery during this turn is allowed.
	revision, _ := env.canvasSnapshot(t)
	params := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "expectedRevision": revision,
		"nodes": []any{map[string]any{"title": "Cat face placed", "type": "image", "assetId": assetID, "position": map[string]any{"x": -240.5, "y": 480}}}})
	status, body := env.opsRaw("canvas.nodes.create", "image-insert", turn, params)
	if status != http.StatusOK {
		t.Fatalf("create: %d %s", status, body)
	}
	doc := assistantCanvasDocument(t, env)
	nodes := doc["nodes"].([]any)
	if len(nodes) != 2 || doc["revision"] != float64(revision+1) {
		t.Fatalf("wrong insert: %#v", doc)
	}
	node := nodes[1].(map[string]any)
	metadata := node["metadata"].(map[string]any)
	if metadata["assetId"] != assetID || metadata["storageKey"] != "resource:"+resource.ID || metadata["content"] != "/api/resources/"+resource.ID+"/file" || metadata["nodeRole"] != "result" || metadata["resultOrigin"] != "library" {
		t.Fatalf("not a real image: %#v", metadata)
	}
	if node["position"].(map[string]any)["x"] != -240.5 || node["position"].(map[string]any)["y"] != float64(480) {
		t.Fatalf("wrong position: %#v", node)
	}
	if nodes[0].(map[string]any)["title"] != "起点" {
		t.Fatal("existing node changed")
	}
	_, stream, err := env.service.OpenResource(owner.ID, resource.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	actualBytes, err := io.ReadAll(stream)
	if err != nil || !bytes.Equal(actualBytes, expectedBytes) {
		t.Fatal("inserted resource does not resolve to original PNG bytes")
	}
	if status, body = env.opsRaw("canvas.nodes.create", "image-insert", turn, params); status != http.StatusOK {
		t.Fatalf("replay: %d %s", status, body)
	}
	if current, count := env.canvasSnapshot(t); current != revision+1 || count != 2 {
		t.Fatal("replay duplicated the image")
	}
	update := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "nodeId": node["id"], "expectedRevision": revision + 1,
		"patch": map[string]any{"title": "Cat face moved", "position": map[string]any{"x": 800, "y": 120}}})
	if status, body = env.opsRaw("canvas.node.update", "image-move", turn, update); status != http.StatusOK {
		t.Fatalf("move: %d %s", status, body)
	}
	moved := assistantCanvasDocument(t, env)["nodes"].([]any)[1].(map[string]any)
	if moved["position"].(map[string]any)["x"] != float64(800) || moved["metadata"].(map[string]any)["assetId"] != assetID {
		t.Fatal("move lost image or position")
	}
}

func TestAssistantCanvasBindsExistingImageNodeWithoutReplacingDocument(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, _ := env.service.LocalWorkspaceOwner()
	resource, _ := assistantTestImageAsset(t, env, owner.ID, "bind-existing")
	const turn = "abcde222abcde222"
	env.beginTurn(t, turn, app.AssistantTurnInput{})
	revision, _ := env.canvasSnapshot(t)
	create := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "expectedRevision": revision, "nodes": []any{map[string]any{"title": "empty image", "type": "image", "prompt": "keep editable draft"}}})
	if status, body := env.opsRaw("canvas.nodes.create", "create-empty", turn, create); status != http.StatusOK {
		t.Fatalf("%d %s", status, body)
	}
	node := assistantCanvasDocument(t, env)["nodes"].([]any)[1].(map[string]any)
	update := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "nodeId": node["id"], "expectedRevision": revision + 1, "patch": map[string]any{"assetId": "bind-existing"}})
	if status, body := env.opsRaw("canvas.node.update", "bind-image", turn, update); status != http.StatusOK {
		t.Fatalf("bind: %d %s", status, body)
	}
	doc := assistantCanvasDocument(t, env)
	bound := doc["nodes"].([]any)[1].(map[string]any)
	meta := bound["metadata"].(map[string]any)
	if len(doc["nodes"].([]any)) != 2 || bound["id"] != node["id"] || meta["assetId"] != "bind-existing" || meta["storageKey"] != "resource:"+resource.ID || meta["prompt"] != "keep editable draft" {
		t.Fatalf("wrong partial update %#v", bound)
	}
}

func TestAssistantCanvasImageInsertionRejectsForeignAssetsAndCanvas(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, _ := env.service.LocalWorkspaceOwner()
	assistantTestImageAsset(t, env, owner.ID, "owned-image")
	if err := env.service.Database().Create(&model.Workspace{ID: "other-owner", Name: "Other"}).Error; err != nil {
		t.Fatal(err)
	}
	assistantTestImageAsset(t, env, "other-owner", "foreign-image")
	foreignDoc := json.RawMessage(`{"id":"other-canvas","title":"Other","revision":0,"nodes":[],"connections":[]}`)
	if _, err := env.service.UpsertUserCanvasProject(owner.ID, foreignDoc); err != nil {
		t.Fatal(err)
	}
	const turn = "abcde333abcde333"
	env.beginTurn(t, turn, app.AssistantTurnInput{})
	revision, count := env.canvasSnapshot(t)
	for i, c := range []struct{ asset, canvas, turn string }{{"foreign-image", env.canvasID, turn}, {"missing-image", env.canvasID, turn}, {"owned-image", "other-canvas", turn}, {"owned-image", env.canvasID, ""}} {
		params := mustJSONString(t, map[string]any{"canvasId": c.canvas, "expectedRevision": revision, "nodes": []any{map[string]any{"title": "denied", "type": "image", "assetId": c.asset}}})
		if status, body := env.opsRaw("canvas.nodes.create", "deny-image-"+string(rune('a'+i)), c.turn, params); status == http.StatusOK {
			t.Fatalf("scope widened: %s", body)
		}
		if r, n := env.canvasSnapshot(t); r != revision || n != count {
			t.Fatal("denied request modified canvas")
		}
	}
}

func TestAssistantCanvasImageInsertionIsAtomicAndRequiresCurrentRevision(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, _ := env.service.LocalWorkspaceOwner()
	assistantTestImageAsset(t, env, owner.ID, "atomic-image")
	const turn = "abcde444abcde444"
	env.beginTurn(t, turn, app.AssistantTurnInput{})
	revision, count := env.canvasSnapshot(t)
	for i, nodes := range [][]any{
		{map[string]any{"title": "good", "type": "image", "assetId": "atomic-image"}, map[string]any{"title": "bad", "type": "image", "assetId": "missing"}},
		{map[string]any{"title": "bad-position", "type": "image", "assetId": "atomic-image", "position": map[string]any{"x": 12}}},
		{map[string]any{"title": "bad-range", "type": "image", "assetId": "atomic-image", "position": map[string]any{"x": 1e7, "y": 12}}},
		{map[string]any{"title": "wrong-kind", "type": "text", "assetId": "atomic-image"}},
		{map[string]any{"title": "url-injection", "type": "image", "assetId": "atomic-image", "content": "https://example.com/not-owned.png"}},
	} {
		params := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "expectedRevision": revision, "nodes": nodes})
		if status, body := env.opsRaw("canvas.nodes.create", "atomic-"+string(rune('a'+i)), turn, params); status == http.StatusOK {
			t.Fatalf("invalid batch accepted: %s", body)
		}
		if r, n := env.canvasSnapshot(t); r != revision || n != count {
			t.Fatal("batch failure partially persisted")
		}
	}
	params := mustJSONString(t, map[string]any{"canvasId": env.canvasID, "expectedRevision": revision + 10, "nodes": []any{map[string]any{"title": "stale", "type": "image", "assetId": "atomic-image"}}})
	if status, body := env.opsRaw("canvas.nodes.create", "stale-image", turn, params); status != http.StatusConflict {
		t.Fatalf("CAS lost: %d %s", status, body)
	}
	if r, n := env.canvasSnapshot(t); r != revision || n != count {
		t.Fatal("stale write persisted")
	}
}

func TestAssistantCanvasImageContractIsExposedByRealOpsDiscovery(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18090/api/ops", nil)
	request.Host = "127.0.0.1:18090"
	request.RemoteAddr = "127.0.0.1:12345"
	request.Header.Set("X-Beeftv-Agent-Token", assistantTestHostToken)
	response := httptest.NewRecorder()
	env.router.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("discovery: %d %s", response.Code, response.Body.String())
	}
	var result struct {
		Data struct {
			Ops []struct {
				ID     string         `json:"id"`
				Params map[string]any `json:"params"`
			} `json:"ops"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, op := range result.Data.Ops {
		if op.ID != "canvas.nodes.create" && op.ID != "canvas.node.update" {
			continue
		}
		props := op.Params["properties"].(map[string]any)
		var fields map[string]any
		if op.ID == "canvas.nodes.create" {
			fields = props["nodes"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
		} else {
			fields = props["patch"].(map[string]any)["properties"].(map[string]any)
		}
		if fields["assetId"] == nil || fields["position"] == nil {
			t.Fatalf("missing real tool fields: %#v", op)
		}
		seen++
	}
	if seen != 2 {
		t.Fatalf("discovered %d expected tools", seen)
	}
}
