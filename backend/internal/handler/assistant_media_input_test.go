package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"infinite-canvas/backend/internal/model"
)

func TestAssistantMediaAdmissionChecksTypeScopeAndText(t *testing.T) {
	raw := json.RawMessage(`{"nodes":[{"id":"video-node","type":"video","title":"实际素材名"}]}`)
	valid := assistantMediaInput{ID: "one", Name: "伪造标题", Kind: "video", NodeID: "video-node"}
	items, err := normalizeAssistantMedia(nil, "owner", "project", raw, nil, []assistantMediaInput{valid})
	if err != nil || items[0].Name != "实际素材名" {
		t.Fatal("did not canonicalize actual node", err)
	}
	cases := []assistantMediaInput{
		{ID: "one", Name: "missing", Kind: "video", NodeID: "foreign-node"},
		{ID: "one", Name: "wrong-kind", Kind: "audio", NodeID: "video-node"},
		{ID: "one", Name: "unscoped", Kind: "video", AssetID: "not-referenced"},
		{ID: "one", Name: "both", Kind: "video", AssetID: "a", NodeID: "video-node"},
		{ID: "one", Name: "absolute", Kind: "video", AssetID: "a", EditFile: "/tmp/video.mp4"},
		{ID: "one", Name: "nested", Kind: "video", AssetID: "a", EditFile: "assets/library/../reference.mp4"},
		{ID: "one", Name: "node edit file", Kind: "video", NodeID: "video-node", EditFile: "assets/library/" + strings.Repeat("a", 64) + ".mp4"},
		{ID: "one", Name: "text.txt", Kind: "text", EditFile: "assets/library/" + strings.Repeat("a", 64) + ".mp4"},
		{ID: "one", Name: "sample.pdf", Kind: "text", Content: "not parsed PDF"},
		{ID: "one", Name: "sample.txt", Kind: "text", Content: "binary\x00data"},
		{ID: "one", Name: "sample.txt", Kind: "text", Content: strings.Repeat("字", 16001)},
	}
	for _, item := range cases {
		if _, err := normalizeAssistantMedia(nil, "owner", "project", raw, nil, []assistantMediaInput{item}); err == nil {
			t.Fatalf("invalid input accepted: %s", item.Name)
		}
	}
	text := assistantMediaInput{ID: "subtitle", Name: "字幕.srt", Kind: "text", Content: "1\n00:00:00,000 --> 00:00:01,000\nSeal"}
	if _, err := normalizeAssistantMedia(nil, "owner", "project", raw, nil, []assistantMediaInput{text}); err != nil {
		t.Fatal(err)
	}
	if _, err := normalizeAssistantMedia(nil, "owner", "project", raw, nil, []assistantMediaInput{text, text}); err == nil {
		t.Fatal("duplicate file accepted")
	}
}

type assistantEditMediaTestHost func(context.Context, string, string, []byte) (json.RawMessage, int, error)

func (host assistantEditMediaTestHost) Call(ctx context.Context, method, route string, body []byte) (json.RawMessage, int, error) {
	return host(ctx, method, route, body)
}

func TestAssistantEditMediaUsesActiveEditAndCommittedImportReceipt(t *testing.T) {
	hash := strings.Repeat("a", 64)
	file := "assets/library/" + hash + ".mp4"
	ctx := context.Background()
	scope := &editWorkspaceContext{Mode: "edit", ProjectID: "cut_project", EditID: "edit_current", Revision: 3}
	media := assistantMediaInput{ID: "attached", Name: "录屏.mov", Kind: "video", AssetID: "attached_asset", EditFile: file}
	another := assistantMediaInput{ID: "duplicate", Name: "重复录屏.mov", Kind: "video", AssetID: "second_asset", EditFile: file}
	poolKind := "video"
	host := assistantEditMediaTestHost(func(_ context.Context, method, route string, _ []byte) (json.RawMessage, int, error) {
		if method != http.MethodGet {
			t.Fatalf("unexpected edit method %q", method)
		}
		switch route {
		case "/edits/edit_current?projectId=cut_project":
			return json.RawMessage(fmt.Sprintf(`{"code":0,"data":{"projectId":"cut_project","editId":"edit_current","revision":3,"receipts":{
				"import_one":{"result":{"assetId":"attached_asset","resourceId":"r1","file":%q,"sha256":%q}},
				"import_two":{"result":{"assetId":"second_asset","resourceId":"r2","file":%q,"sha256":%q}},
				"unrelated":{"result":[1,2]}}}}`, file, hash, file, hash)), http.StatusOK, nil
		case "/edits/edit_current/materials?projectId=cut_project":
			return json.RawMessage(fmt.Sprintf(`{"code":0,"data":{"materials":[{"file":%q,"kind":%q}]}}`, file, poolKind)), http.StatusOK, nil
		default:
			t.Fatalf("unexpected edit path %q", route)
			return nil, 0, nil
		}
	})
	if err := validateAssistantEditMedia(ctx, scope, host, []assistantMediaInput{media, another}); err != nil {
		t.Fatalf("active attachments rejected: %v", err)
	}
	unlinked := media
	unlinked.AssetID = "not_linked_to_this_file"
	if err := validateAssistantEditMedia(ctx, scope, host, []assistantMediaInput{unlinked}); err == nil {
		t.Fatal("attachment with forged asset and file relation accepted")
	}
	if err := validateAssistantEditMedia(ctx, nil, host, []assistantMediaInput{media}); err == nil {
		t.Fatal("edit file accepted without active edit context")
	}
	poolKind = "audio"
	if err := validateAssistantEditMedia(ctx, scope, host, []assistantMediaInput{media}); err == nil {
		t.Fatal("attachment with unavailable video in media pool accepted")
	}
	scope.Revision--
	if err := validateAssistantEditMedia(ctx, scope, host, []assistantMediaInput{media}); !errors.Is(err, errAssistantEditMediaConflict) {
		t.Fatalf("stale attachment snapshot was not rejected as a conflict: %v", err)
	}
}

func TestAssistantMediaAssetAdmissionUsesAuthoritativeOwnedRecord(t *testing.T) {
	env := newAssistantTestEnv(t, nil)
	owner, err := env.service.LocalWorkspaceOwner()
	if err != nil {
		t.Fatal(err)
	}
	asset := model.Asset{ID: "media", UserID: owner.ID, Kind: "video", Title: "实际视频", Status: model.AssetVersionStatusConfirmed, PayloadJSON: `{"kind":"audio","title":"旧标题","status":"archived","data":{}}`}
	if err := env.service.Database().Create(&asset).Error; err != nil {
		t.Fatal(err)
	}
	refs := []assistantReference{{Kind: "asset", ID: "media"}}
	item := assistantMediaInput{ID: "attachment", Name: "伪造", Kind: "video", AssetID: "media"}
	result, err := normalizeAssistantMedia(env.service, owner.ID, env.canvasID, nil, refs, []assistantMediaInput{item})
	if err != nil || result[0].Name != "实际视频" {
		t.Fatal("did not use authoritative asset", err)
	}
	if _, err := normalizeAssistantMedia(env.service, "foreign", env.canvasID, nil, refs, []assistantMediaInput{item}); err == nil {
		t.Fatal("foreign asset accepted")
	}
	if err := env.service.Database().Model(&asset).Update("status", model.AssetVersionStatusArchived).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := normalizeAssistantMedia(env.service, owner.ID, env.canvasID, nil, refs, []assistantMediaInput{item}); err == nil {
		t.Fatal("archived asset accepted")
	}
}
