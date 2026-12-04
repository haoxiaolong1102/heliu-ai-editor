package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"time"

	"infinite-canvas/backend/internal/assets"
	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
)

type EditingMediaHost interface {
	OpenStream(context.Context, string, string, io.Reader, []byte) (*http.Response, error)
}

type NativeEditingMediaHost interface {
	Call(context.Context, string, string, []byte) (json.RawMessage, int, error)
}

type EditingImportMetadata struct {
	Width      int   `json:"width"`
	Height     int   `json:"height"`
	DurationMs int64 `json:"durationMs"`
	HasAudio   bool  `json:"hasAudio"`
}

type ImportEditingAssetRequest struct {
	AssetID          string `json:"assetId"`
	OperationID      string `json:"operationId"`
	ExpectedRevision int64  `json:"expectedRevision"`
	AddToTimeline    *bool  `json:"addToTimeline,omitempty"`
}

var editingOperationID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)

func (s *Service) InspectEditingImport(ctx context.Context, userID, canvasID, editID, resourceID string, host NativeEditingMediaHost) (json.RawMessage, int, error) {
	if !editingOperationID.MatchString(editID) || !editingOperationID.MatchString(resourceID) {
		return nil, http.StatusBadRequest, kernel.BadAuthRequest("素材识别参数无效")
	}
	if _, err := s.UserAssistantProject(userID, canvasID); err != nil {
		return nil, http.StatusNotFound, err
	}
	resource, file, err := s.OpenResource(userID, resourceID)
	if err != nil {
		return nil, http.StatusNotFound, err
	}
	defer file.Close()
	if resource.Kind != "video" && resource.Kind != "audio" {
		return nil, http.StatusBadRequest, kernel.BadAuthRequest("请选择视频或音频")
	}
	input, _ := json.Marshal(map[string]any{"resourceKey": resource.ObjectKey, "kind": resource.Kind, "size": resource.Size})
	route := "/edits/" + url.PathEscape(editID) + "/inspect-import?projectId=" + url.QueryEscape(canvasID)
	raw, status, err := host.Call(ctx, http.MethodPost, route, input)
	if err != nil || status != http.StatusOK {
		return raw, status, err
	}
	var reply struct {
		Code int                   `json:"code"`
		Data EditingImportMetadata `json:"data"`
	}
	if json.Unmarshal(raw, &reply) != nil || reply.Code != 0 || reply.Data.DurationMs <= 0 ||
		(resource.Kind == "video" && (reply.Data.Width <= 0 || reply.Data.Height <= 0)) {
		return nil, http.StatusBadGateway, kernel.BadAuthRequest("剪辑引擎没有返回有效的素材信息")
	}
	if err := s.repo.UpdateEditingImportMetadata(userID, resource.ID, reply.Data.Width, reply.Data.Height, reply.Data.DurationMs); err != nil {
		return nil, http.StatusConflict, kernel.BadAuthRequest("素材已变化，请重新导入")
	}
	return raw, status, nil
}

func (s *Service) ImportEditingAsset(ctx context.Context, userID, canvasID, editID string, req ImportEditingAssetRequest, host EditingMediaHost) (json.RawMessage, int, error) {
	return s.importEditingAsset(ctx, userID, canvasID, editID, req, host, "/assets/import")
}

func (s *Service) ImportHypitAsset(ctx context.Context, userID, canvasID, editID string, req ImportEditingAssetRequest, host EditingMediaHost) (json.RawMessage, int, error) {
	return s.importEditingAsset(ctx, userID, canvasID, editID, req, host, "/hypit/assets/import")
}

func (s *Service) importEditingAsset(ctx context.Context, userID, canvasID, editID string, req ImportEditingAssetRequest, host EditingMediaHost, action string) (json.RawMessage, int, error) {
	if !editingOperationID.MatchString(req.OperationID) || !editingOperationID.MatchString(editID) || req.ExpectedRevision < 0 {
		return nil, 400, kernel.BadAuthRequest("剪辑提交身份无效")
	}
	s.storageMu.Lock()
	defer s.storageMu.Unlock()
	if _, err := s.UserAssistantProject(userID, canvasID); err != nil {
		return nil, 404, err
	}
	item, err := s.repo.AssetForUser(userID, req.AssetID)
	if err != nil {
		return nil, 404, err
	}
	if item.Status == model.AssetVersionStatusArchived {
		return nil, 409, kernel.BadAuthRequest("请先恢复归档素材")
	}
	if item.Kind != "image" && item.Kind != "video" && item.Kind != "audio" {
		return nil, 400, kernel.BadAuthRequest("请选择图片、视频或音频素材")
	}
	var payload struct {
		Data struct {
			StorageKey string `json:"storageKey"`
		} `json:"data"`
		Metadata struct {
			SourceFileName string `json:"sourceFileName"`
		} `json:"metadata"`
	}
	if err := json.Unmarshal([]byte(item.PayloadJSON), &payload); err != nil {
		return nil, 400, err
	}
	resourceID := assets.ResourceID(payload.Data.StorageKey)
	if resourceID == "" {
		return nil, 409, kernel.BadAuthRequest("素材还没有保存到本地资产库")
	}
	resource, body, err := s.OpenResource(userID, resourceID)
	if err != nil {
		return nil, 409, err
	}
	defer body.Close()
	if resource.Kind != item.Kind {
		return nil, 409, kernel.BadAuthRequest("素材与资源类型不一致")
	}
	assetMetadata := map[string]any{"assetId": item.ID, "resourceId": resource.ID, "title": item.Title,
		"sourceFileName": payload.Metadata.SourceFileName,
		"kind":           resource.Kind, "mimeType": resource.MimeType, "size": resource.Size,
		"width": resource.Width, "height": resource.Height, "durationMs": resource.DurationMs,
		"operationId": req.OperationID, "expectedRevision": req.ExpectedRevision}
	if action == "/assets/import" && req.AddToTimeline != nil {
		assetMetadata["addToTimeline"] = *req.AddToTimeline
	}
	metadata, err := json.Marshal(assetMetadata)
	if err != nil {
		return nil, 500, err
	}
	digest := sha256.Sum256([]byte(userID + "\x00" + editID + "\x00" + action + "\x00" + req.OperationID))
	refID := hex.EncodeToString(digest[:])
	// Pin before the runtime commits. A lost response retains the pin so a retry
	// can reconcile the same operation without deletion invalidating undo.
	created, err := s.repo.PinEditingAsset(model.EditingAssetReference{ID: refID, UserID: userID, CanvasID: canvasID,
		EditID: editID, AssetID: item.ID, ResourceID: resource.ID, CreatedAt: time.Now()})
	if err != nil {
		return nil, 409, err
	}
	route := "/edits/" + url.PathEscape(editID) + action + "?projectId=" + url.QueryEscape(canvasID)
	var raw json.RawMessage
	var status int
	native, supportsNative := host.(NativeEditingMediaHost)
	_, isLocalFile := body.(*os.File)
	if supportsNative && isLocalFile && action == "/assets/import" && resource.Provider == "local" {
		// The edit host receives a key from the owned resource, never a caller's path.
		assetMetadata["resourceKey"] = resource.ObjectKey
		nativeInput, _ := json.Marshal(assetMetadata)
		nativeRoute := "/edits/" + url.PathEscape(editID) + "/assets/import-local?projectId=" + url.QueryEscape(canvasID)
		raw, status, err = native.Call(ctx, http.MethodPost, nativeRoute, nativeInput)
		if err != nil {
			return nil, status, err
		}
		var problem struct {
			Reason string `json:"reason"`
		}
		if status == http.StatusNotFound && json.Unmarshal(raw, &problem) == nil && problem.Reason == "not_found" {
			// An older sidecar lacks this entry point. No native write was attempted.
			status = 0
		}
	}
	if status == 0 {
		response, err := host.OpenStream(ctx, http.MethodPost, route, body, metadata)
		if err != nil {
			return nil, 503, err
		}
		defer response.Body.Close()
		raw, err = io.ReadAll(io.LimitReader(response.Body, 32<<20))
		if err != nil || !json.Valid(raw) {
			return nil, 502, kernel.BadAuthRequest("素材导入响应不完整，请重试同一操作")
		}
		status = response.StatusCode
	}
	if created && status >= 400 && status < 500 {
		if err := s.repo.UnpinEditingAsset(userID, refID); err != nil {
			return nil, 500, err
		}
	}
	return raw, status, nil
}
