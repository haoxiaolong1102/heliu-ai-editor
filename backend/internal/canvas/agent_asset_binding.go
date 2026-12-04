package canvas

import (
	"encoding/json"
	"math"
	"net/url"
	"strings"

	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
)

// NodePosition uses pointers so an omitted coordinate cannot silently become zero.
type NodePosition struct {
	X *float64 `json:"x"`
	Y *float64 `json:"y"`
}

func validatedNodePosition(value any) (map[string]any, error) {
	var position NodePosition
	switch value := value.(type) {
	case *NodePosition:
		if value != nil {
			position = *value
		}
	case map[string]any:
		if len(value) != 2 {
			return nil, kernel.BadAuthRequest("position 仅接受完整的 x、y 坐标")
		}
		if x, ok := value["x"].(float64); ok {
			position.X = &x
		}
		if y, ok := value["y"].(float64); ok {
			position.Y = &y
		}
	default:
		return nil, kernel.BadAuthRequest("position 必须是 x、y 坐标")
	}
	if position.X == nil || position.Y == nil || math.IsNaN(*position.X) || math.IsNaN(*position.Y) ||
		math.IsInf(*position.X, 0) || math.IsInf(*position.Y, 0) || math.Abs(*position.X) > 1_000_000 || math.Abs(*position.Y) > 1_000_000 {
		return nil, kernel.BadAuthRequest("position 需要完整、有限且在画布范围内的 x、y 坐标")
	}
	return map[string]any{"x": *position.X, "y": *position.Y}, nil
}

// Resolve media from the owned library, never from model-supplied URLs or metadata.
// This service is transaction-bound by operations, and the normal canvas resource
// invariant and revision CAS still run when the final document is saved.
func (s *Service) bindOwnedImageAsset(userID, nodeType, assetID string, metadata map[string]any) error {
	if nodeType != "image" {
		return kernel.BadAuthRequest("assetId 当前只支持绑定图片节点")
	}
	assetID = strings.TrimSpace(assetID)
	raw, err := s.UserAsset(userID, assetID)
	if err != nil {
		return err
	}
	var item struct {
		Kind string `json:"kind"`
		Data struct {
			StorageKey string `json:"storageKey"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &item); err != nil {
		return kernel.BadAuthRequest("图片素材记录无效")
	}
	key := strings.TrimSpace(item.Data.StorageKey)
	if item.Kind != "image" || !strings.HasPrefix(key, "resource:") {
		return kernel.BadAuthRequest("请选择已保存到素材库的本机图片")
	}
	resourceID := strings.TrimSpace(strings.TrimPrefix(key, "resource:"))
	if resourceID == "" {
		return kernel.BadAuthRequest("图片素材缺少资源")
	}
	resources, err := s.repo.ResourcesForUserIDs(userID, []string{resourceID})
	if err != nil {
		return err
	}
	if len(resources) != 1 || resources[0].Kind != "image" || resources[0].Status != model.ResourceStatusReady {
		return kernel.BadAuthRequest("图片资源不存在、不属于当前工作区或尚未就绪")
	}
	resource := resources[0]
	metadata["assetId"] = assetID
	metadata["storageKey"] = "resource:" + resourceID
	metadata["content"] = "/api/resources/" + url.PathEscape(resourceID) + "/file"
	metadata["mimeType"] = resource.MimeType
	metadata["bytes"] = resource.Size
	metadata["naturalWidth"] = resource.Width
	metadata["naturalHeight"] = resource.Height
	metadata["nodeRole"] = "result"
	metadata["resultOrigin"] = "library"
	metadata["status"] = "success"
	// Replacing an earlier generated result must not keep the old task attached.
	for _, key := range []string{"taskId", "taskStatus", "taskProgress", "errorDetails", "generationErrorCode", "resourceReloadAvailable", "previewContent", "videoPreview", "fileUpload", "fileUploadProgress", "generatedFromNodeId", "importSource"} {
		delete(metadata, key)
	}
	return nil
}
