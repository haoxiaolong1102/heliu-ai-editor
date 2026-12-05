package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

func (s *Service) ListEditingProjects(userID string) ([]model.EditingProject, error) {
	return s.repo.ListEditingProjects(userID)
}
func (s *Service) UserEditingProject(userID, id string) (*model.EditingProject, error) {
	return s.repo.EditingProjectForUser(userID, id)
}

func editingTitle(title string) (string, error) {
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > 150 {
		return "", kernel.BadAuthRequest("请输入 1 至 150 字的工程名称")
	}
	return title, nil
}

func (s *Service) CreateEditingProject(userID, title, operationID string) (*model.EditingProject, error) {
	title, err := editingTitle(title)
	if err != nil {
		return nil, err
	}
	if userID == "" || !editingOperationID.MatchString(operationID) {
		return nil, kernel.BadAuthRequest("新建工程的操作身份无效")
	}
	digest := sha256.Sum256([]byte(userID + "\x00" + operationID))
	now := time.Now().UTC()
	item, err := s.repo.CreateEditingProject(model.EditingProject{ID: "cut_" + hex.EncodeToString(digest[:16]), UserID: userID, Title: title, CreatedAt: now, UpdatedAt: now})
	if err == nil && item.Title != title {
		return nil, kernel.BadAuthRequest("此操作已用于另一个工程名称，请重新新建")
	}
	return item, err
}

func (s *Service) RenameEditingProject(userID, id, title string) (*model.EditingProject, error) {
	title, err := editingTitle(title)
	if err != nil {
		return nil, err
	}
	return s.repo.RenameEditingProject(userID, id, title)
}

func (s *Service) DeleteEditingProject(userID, id string) error {
	editIDs, orphanResourceKeys, err := s.repo.DeleteEditingProjectWithArtifacts(userID, id)
	if err != nil {
		return err
	}
	s.purgeProjectDiskArtifacts(id, editIDs, orphanResourceKeys)
	return nil
}

// purgeProjectDiskArtifacts permanently removes all on-disk edit directories, proxy/preview caches,
// chat session logs, orphaned uploaded resources, and unreferenced blobs bound to a deleted project
// so deleting a project in the UI leaves ZERO disk residue.
func (s *Service) purgeProjectDiskArtifacts(projectID string, knownEditIDs []string, orphanResourceKeys []string) {
	if strings.TrimSpace(s.dataDir) == "" || strings.TrimSpace(projectID) == "" {
		return
	}
	editsBase := filepath.Join(s.dataDir, "edits", "edits")
	sessionsBase := filepath.Join(s.dataDir, "sessions")
	resourcesBase := filepath.Join(s.dataDir, "resources")
	blobsBase := filepath.Join(s.dataDir, "edits", "blobs")

	targetEdits := map[string]struct{}{}
	for _, eid := range knownEditIDs {
		if eid != "" {
			targetEdits[eid] = struct{}{}
		}
	}

	// Scan edits/edits/*/state.json to also catch edits whose references were never written or already cleared.
	if entries, err := os.ReadDir(editsBase); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			eid := entry.Name()
			if _, ok := targetEdits[eid]; ok {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(editsBase, eid, "state.json"))
			if err != nil {
				continue
			}
			var st struct {
				ProjectID string `json:"projectId"`
			}
			if json.Unmarshal(raw, &st) == nil && st.ProjectID == projectID {
				targetEdits[eid] = struct{}{}
			}
		}
	}

	// 1. Remove every matched edit directory (worktree, assets/library, .transcode-cache, preview-cache, export-qa, visual)
	//    and its corresponding chat session directory.
	for eid := range targetEdits {
		safeEdit := filepath.Base(eid)
		if safeEdit != "" && safeEdit != "." && safeEdit != ".." {
			_ = os.RemoveAll(filepath.Join(editsBase, safeEdit))
			sessKey := strings.TrimPrefix(safeEdit, "edit_")
			if sessKey != "" && sessKey != "." && sessKey != ".." {
				_ = os.RemoveAll(filepath.Join(sessionsBase, sessKey))
			}
		}
	}
	safeProj := filepath.Base(projectID)
	if safeProj != "" && safeProj != "." && safeProj != ".." {
		_ = os.RemoveAll(filepath.Join(sessionsBase, safeProj))
		_ = os.Remove(filepath.Join(s.dataDir, "edits", "projects", safeProj+".json"))
	}

	// 2. Remove orphaned uploaded raw media files from data/resources/.
	cleanResBase := filepath.Clean(resourcesBase)
	for _, key := range orphanResourceKeys {
		cleanKey := filepath.Clean(strings.TrimLeft(key, "/\\"))
		if cleanKey == "" || cleanKey == "." || strings.HasPrefix(cleanKey, "..") {
			continue
		}
		target := filepath.Join(cleanResBase, cleanKey)
		if !strings.HasPrefix(target, cleanResBase+string(os.PathSeparator)) {
			continue
		}
		_ = os.Remove(target)
		// Prune empty parent folders inside resources/ safely.
		for dir := filepath.Dir(target); strings.HasPrefix(dir, cleanResBase+string(os.PathSeparator)); dir = filepath.Dir(dir) {
			if os.Remove(dir) != nil {
				break
			}
		}
	}

	// 3. Garbage-collect orphaned blobs in data/edits/blobs/ that are no longer referenced by any remaining edit.
	remainingEntries, err := os.ReadDir(editsBase)
	if err != nil {
		return
	}
	remainingDirs := 0
	var activeContent strings.Builder
	for _, entry := range remainingEntries {
		if !entry.IsDir() {
			continue
		}
		remainingDirs++
		if raw, err := os.ReadFile(filepath.Join(editsBase, entry.Name(), "state.json")); err == nil {
			activeContent.Write(raw)
		}
		if raw, err := os.ReadFile(filepath.Join(editsBase, entry.Name(), "hash-cache.json")); err == nil {
			activeContent.Write(raw)
		}
		if raw, err := os.ReadFile(filepath.Join(editsBase, entry.Name(), "timeline.heliu.json")); err == nil {
			activeContent.Write(raw)
		}
	}
	if remainingDirs == 0 {
		_ = os.RemoveAll(blobsBase)
		_ = os.MkdirAll(blobsBase, 0o755)
		return
	}
	activeBlobRefs := activeContent.String()
	if blobEntries, err := os.ReadDir(blobsBase); err == nil {
		for _, b := range blobEntries {
			name := b.Name()
			if len(name) >= 16 && !strings.Contains(activeBlobRefs, name) {
				_ = os.RemoveAll(filepath.Join(blobsBase, name))
			}
		}
	}
}

// This is assistant scope metadata, not a persisted canvas or a video document.
// Native video source revisions and undo remain in the editing runtime.
func editingAssistantDocument(item *model.EditingProject) (json.RawMessage, error) {
	return json.Marshal(map[string]any{"id": item.ID, "title": item.Title, "workspaceKind": "editing", "revision": 0})
}

func (s *Service) UserAssistantProject(userID, id string) (json.RawMessage, error) {
	if strings.HasPrefix(id, "cut_") {
		item, err := s.UserEditingProject(userID, id)
		if err != nil {
			return nil, err
		}
		return editingAssistantDocument(item)
	}
	return s.UserCanvasProject(userID, id)
}
