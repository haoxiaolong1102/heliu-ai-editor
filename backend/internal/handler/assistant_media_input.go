package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"

	"infinite-canvas/backend/internal/app"
)

type assistantMediaInput struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	AssetID  string `json:"assetId,omitempty"`
	NodeID   string `json:"nodeId,omitempty"`
	Content  string `json:"content,omitempty"`
	EditFile string `json:"editFile,omitempty"`
}

var assistantEditMediaPath = regexp.MustCompile(`^assets/library/([a-f0-9]{64})\.(mp4|mov|m4v|webm|mp3|wav|m4a|ogg)$`)
var errAssistantEditMediaConflict = errors.New("工程刚刚发生变化，请重新发送这条剪辑要求")

func normalizeAssistantMedia(svc *app.Service, userID, projectID string, raw json.RawMessage, references []assistantReference, items []assistantMediaInput) ([]assistantMediaInput, error) {
	if len(items) > 8 {
		return nil, errors.New("一次最多附带或引用 8 项音视频和文字文件")
	}
	total := 0
	seen := map[string]bool{}
	assets := map[string]bool{}
	for _, ref := range references {
		if ref.Kind == "asset" {
			assets[ref.ID] = true
		}
	}
	var doc struct {
		Nodes []struct {
			ID    string `json:"id"`
			Type  string `json:"type"`
			Title string `json:"title"`
		} `json:"nodes"`
	}
	_ = json.Unmarshal(raw, &doc)
	out := make([]assistantMediaInput, 0, len(items))
	for _, item := range items {
		if item.ID == "" || len(item.ID) > 160 || seen[item.ID] || utf8.RuneCountInString(item.Name) > 240 || strings.ContainsAny(item.Name, "\r\n\x00") {
			return nil, errors.New("附件信息无效")
		}
		if item.EditFile != "" && (item.AssetID == "" || item.NodeID != "" || (item.Kind != "video" && item.Kind != "audio") ||
			!assistantEditMediaPath.MatchString(item.EditFile)) {
			return nil, errors.New("工程附件文件路径无效")
		}
		seen[item.ID] = true
		if item.Kind == "text" {
			ext := strings.ToLower(filepath.Ext(item.Name))
			if !strings.Contains("|.txt|.md|.json|.csv|.srt|.vtt|", "|"+ext+"|") || item.AssetID != "" || item.NodeID != "" || strings.ContainsRune(item.Content, '\x00') || utf8.RuneCountInString(item.Content) > 16000 {
				return nil, errors.New("文字附件须为 UTF-8 文字或字幕文件，最多 16000 字符")
			}
			total += utf8.RuneCountInString(item.Content)
			if total > 64000 {
				return nil, errors.New("文字附件合计不能超过 64000 字符")
			}
		} else {
			if item.Kind != "video" && item.Kind != "audio" || item.Content != "" || (item.AssetID == "") == (item.NodeID == "") {
				return nil, errors.New("音视频附件引用无效")
			}
			var kind, title string
			if item.AssetID != "" {
				if !assets[item.AssetID] {
					return nil, errors.New("附件未包含在本轮素材引用中")
				}
				actualTitle, actualKind, err := svc.AssistantMediaAssetIdentity(userID, projectID, item.AssetID)
				if err != nil {
					return nil, err
				}
				kind, title = actualKind, actualTitle
			} else {
				for _, node := range doc.Nodes {
					if node.ID == item.NodeID {
						kind, title = node.Type, node.Title
						break
					}
				}
			}
			if kind != item.Kind {
				return nil, errors.New("附件与当前工程的素材类型不一致")
			}
			item.Name = string([]rune(title)[:min(len([]rune(title)), 240)])
		}
		out = append(out, item)
	}
	return out, nil
}

func validateAssistantEditMedia(ctx context.Context, workspace *editWorkspaceContext, host app.NativeEditingMediaHost, items []assistantMediaInput) error {
	var attached []assistantMediaInput
	for _, item := range items {
		if item.EditFile != "" {
			attached = append(attached, item)
		}
	}
	if len(attached) == 0 {
		return nil
	}
	if workspace == nil || workspace.Mode != "edit" || host == nil {
		return errors.New("工程附件只能发送到当前剪辑工程")
	}

	route := "/edits/" + url.PathEscape(workspace.EditID)
	scope := "?projectId=" + url.QueryEscape(workspace.ProjectID)
	var state struct {
		Code int `json:"code"`
		Data struct {
			ProjectID string `json:"projectId"`
			EditID    string `json:"editId"`
			Revision  int64  `json:"revision"`
			Receipts  map[string]struct {
				Result json.RawMessage `json:"result"`
			} `json:"receipts"`
		} `json:"data"`
	}
	raw, status, err := host.Call(ctx, http.MethodGet, route+scope, nil)
	if err != nil || status != http.StatusOK || json.Unmarshal(raw, &state) != nil || state.Code != 0 ||
		state.Data.ProjectID != workspace.ProjectID || state.Data.EditID != workspace.EditID {
		return errors.New("暂时无法核验工程附件，请重试发送")
	}
	if state.Data.Revision != workspace.Revision {
		return errAssistantEditMediaConflict
	}
	// A committed native import receipt preserves the asset-to-file relation,
	// including when identical bytes were imported under multiple asset IDs.
	imported := make(map[[2]string]bool)
	for _, receipt := range state.Data.Receipts {
		var result struct {
			AssetID    string `json:"assetId"`
			ResourceID string `json:"resourceId"`
			File       string `json:"file"`
			SHA256     string `json:"sha256"`
		}
		if json.Unmarshal(receipt.Result, &result) != nil {
			continue
		}
		match := assistantEditMediaPath.FindStringSubmatch(result.File)
		if len(match) != 0 && result.SHA256 == match[1] && result.AssetID != "" && result.ResourceID != "" {
			imported[[2]string{result.AssetID, result.File}] = true
		}
	}
	for _, item := range attached {
		if !imported[[2]string{item.AssetID, item.EditFile}] {
			return errors.New("附件与当前时间线中已导入的文件不一致，请重新添加附件")
		}
	}

	var pool struct {
		Code int `json:"code"`
		Data struct {
			Materials []struct {
				File string `json:"file"`
				Kind string `json:"kind"`
			} `json:"materials"`
		} `json:"data"`
	}
	raw, status, err = host.Call(ctx, http.MethodGet, route+"/materials"+scope, nil)
	if err != nil || status != http.StatusOK || json.Unmarshal(raw, &pool) != nil || pool.Code != 0 {
		return errors.New("暂时无法读取工程媒体池，请重试发送")
	}
	existing := make(map[string]string, len(pool.Data.Materials))
	for _, material := range pool.Data.Materials {
		existing[material.File] = material.Kind
	}
	for _, item := range attached {
		if existing[item.EditFile] != item.Kind {
			return errors.New("附件已从工程媒体池移除，请重新添加附件")
		}
	}
	return nil
}
