package app

import (
	"os"
	"path/filepath"
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"infinite-canvas/backend/internal/database"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func TestDeleteEditingProjectPurgesAllDiskResidueAndKeepsSharedResources(t *testing.T) {
	dataDir := t.TempDir()
	db, err := gorm.Open(sqlite.Open(filepath.Join(dataDir, "cleanup.db")), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err := database.MigrateLocalSchema(db); err != nil {
		t.Fatal(err)
	}
	svc := NewLocal(repository.New(db), dataDir)
	userID := "user-cleanup-1"

	projA, err := svc.CreateEditingProject(userID, "测试删除A", "op-clean-a")
	if err != nil {
		t.Fatalf("create projA: %v", err)
	}
	projB, err := svc.CreateEditingProject(userID, "保留项目B", "op-clean-b")
	if err != nil {
		t.Fatalf("create projB: %v", err)
	}

	// Create fake on-disk edit dirs, session dirs, blobs, and uploaded resource files
	editADir := filepath.Join(dataDir, "edits", "edits", "edit_aaaa1111")
	editBDir := filepath.Join(dataDir, "edits", "edits", "edit_bbbb2222")
	sessADir := filepath.Join(dataDir, "sessions", "aaaa1111")
	sessBDir := filepath.Join(dataDir, "sessions", "bbbb2222")
	blobsDir := filepath.Join(dataDir, "edits", "blobs")
	resAFile := filepath.Join(dataDir, "resources", "users", userID, "only_a.mp4")
	resSharedFile := filepath.Join(dataDir, "resources", "users", userID, "shared.mp4")

	for _, d := range []string{
		filepath.Join(editADir, "project", "assets", "library"),
		filepath.Join(editADir, "preview-cache"),
		filepath.Join(editBDir, "project"),
		sessADir, sessBDir, blobsDir, filepath.Dir(resAFile),
	} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.WriteFile(filepath.Join(editADir, "state.json"), []byte(`{"projectId":"`+projA.ID+`","editId":"edit_aaaa1111"}`), 0o600)
	_ = os.WriteFile(filepath.Join(editBDir, "state.json"), []byte(`{"projectId":"`+projB.ID+`","editId":"edit_bbbb2222","blob":"bbbbbbbbbbbbbbbb1234"}`), 0o600)
	_ = os.WriteFile(filepath.Join(sessADir, "chat.jsonl"), []byte(`{"ok":true}`), 0o600)
	_ = os.WriteFile(filepath.Join(sessBDir, "chat.jsonl"), []byte(`{"ok":true}`), 0o600)
	_ = os.WriteFile(filepath.Join(blobsDir, "aaaaaaaaaaaaaaaa9999"), []byte("orphan-blob"), 0o600)
	_ = os.WriteFile(filepath.Join(blobsDir, "bbbbbbbbbbbbbbbb1234"), []byte("active-blob"), 0o600)
	_ = os.WriteFile(resAFile, []byte("raw-video-a"), 0o600)
	_ = os.WriteFile(resSharedFile, []byte("raw-video-shared"), 0o600)

	// Insert resource & reference rows directly via db
	_ = db.Table("resources").Create(map[string]any{
		"id": "res_only_a", "user_id": userID, "kind": "video", "status": "ready",
		"object_key": "users/" + userID + "/only_a.mp4",
	}).Error
	_ = db.Table("resources").Create(map[string]any{
		"id": "res_shared", "user_id": userID, "kind": "video", "status": "ready",
		"object_key": "users/" + userID + "/shared.mp4",
	}).Error
	_ = db.Create(&model.EditingAssetReference{
		ID: "ref_1", UserID: userID, CanvasID: projA.ID, EditID: "edit_aaaa1111", AssetID: "a1", ResourceID: "res_only_a",
	}).Error
	_ = db.Create(&model.EditingAssetReference{
		ID: "ref_2", UserID: userID, CanvasID: projA.ID, EditID: "edit_aaaa1111", AssetID: "a2", ResourceID: "res_shared",
	}).Error
	_ = db.Create(&model.EditingAssetReference{
		ID: "ref_3", UserID: userID, CanvasID: projB.ID, EditID: "edit_bbbb2222", AssetID: "b1", ResourceID: "res_shared",
	}).Error

	// Delete Project A -> ALL Project A residue must be gone, Project B & shared resource must remain!
	if err := svc.DeleteEditingProject(userID, projA.ID); err != nil {
		t.Fatalf("DeleteEditingProject(A): %v", err)
	}
	if _, err := os.Stat(editADir); !os.IsNotExist(err) {
		t.Fatalf("expected editADir to be removed, err=%v", err)
	}
	if _, err := os.Stat(sessADir); !os.IsNotExist(err) {
		t.Fatalf("expected sessADir to be removed, err=%v", err)
	}
	if _, err := os.Stat(resAFile); !os.IsNotExist(err) {
		t.Fatalf("expected unreferenced resAFile to be removed, err=%v", err)
	}
	if _, err := os.Stat(filepath.Join(blobsDir, "aaaaaaaaaaaaaaaa9999")); !os.IsNotExist(err) {
		t.Fatalf("expected orphan blob to be removed, err=%v", err)
	}
	// Shared resource + Project B + active blob MUST stay intact
	if _, err := os.Stat(resSharedFile); err != nil {
		t.Fatalf("expected shared resource to stay intact: %v", err)
	}
	if _, err := os.Stat(editBDir); err != nil {
		t.Fatalf("expected editBDir to stay intact: %v", err)
	}
	if _, err := os.Stat(filepath.Join(blobsDir, "bbbbbbbbbbbbbbbb1234")); err != nil {
		t.Fatalf("expected active blob to stay intact: %v", err)
	}

	// Delete Project B -> NOW shared resource and blobsDir must be 100% wiped too!
	if err := svc.DeleteEditingProject(userID, projB.ID); err != nil {
		t.Fatalf("DeleteEditingProject(B): %v", err)
	}
	if _, err := os.Stat(resSharedFile); !os.IsNotExist(err) {
		t.Fatalf("expected resSharedFile to be removed once last project deleted, err=%v", err)
	}
	if _, err := os.Stat(editBDir); !os.IsNotExist(err) {
		t.Fatalf("expected editBDir to be removed, err=%v", err)
	}
	if _, err := os.Stat(filepath.Join(blobsDir, "bbbbbbbbbbbbbbbb1234")); !os.IsNotExist(err) {
		t.Fatalf("expected last blob to be wiped when 0 edits remain, err=%v", err)
	}
}
