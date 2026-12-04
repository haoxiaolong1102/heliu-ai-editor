package repository

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"infinite-canvas/backend/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var builtinEditingAssetsSeeded sync.Map

func ensureDesktopBuiltinEditingAssets(db *gorm.DB, userID string) {
	if strings.TrimSpace(userID) == "" || strings.TrimSpace(os.Getenv("MENGYANG_DESKTOP_APP_BUNDLE")) != "1" {
		return
	}
	if _, done := builtinEditingAssetsSeeded.Load(userID); done {
		return
	}
	builtinEditingAssetsSeeded.Store(userID, true)
	// Ensure existing builtin_* records include data.bytes so frontend strict schema validation always succeeds.
	_ = db.Exec(`UPDATE assets SET payload_json = json_set(payload_json, '$.data.bytes', length(COALESCE(json_extract(payload_json, '$.data.dataUrl'), ''))) WHERE user_id = ? AND id LIKE 'builtin_%' AND json_type(payload_json, '$.data.bytes') IS NULL`, userID).Error

	cfgDir, err := os.UserConfigDir()
	if err != nil {
		return
	}
	marker := filepath.Join(cfgDir, "MengyangStudio", fmt.Sprintf(".builtin-editing-assets-v2-%s", userID))
	if _, err := os.Stat(marker); err == nil {
		return
	}
	now := time.Now().UTC()
	svgDataURI := func(bg1, bg2, accent, badge, title, sub string) string {
		svg := fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%%" stop-color="%s"/><stop offset="100%%" stop-color="%s"/></linearGradient></defs><rect width="640" height="360" rx="24" fill="url(#g)"/><rect x="36" y="34" width="136" height="34" rx="17" fill="%s"/><text x="104" y="57" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="800" fill="#0A0B0E">%s</text><text x="40" y="188" font-family="system-ui,sans-serif" font-size="42" font-weight="800" fill="#FFFFFF">%s</text><text x="40" y="242" font-family="system-ui,sans-serif" font-size="21" font-weight="500" fill="rgba(255,255,255,0.78)">%s</text></svg>`, bg1, bg2, accent, badge, title, sub)
		return "data:image/svg+xml;utf8," + strings.ReplaceAll(strings.ReplaceAll(svg, "#", "%23"), "\n", "")
	}
	seeds := []struct {
		id, title, tag, bg1, bg2, accent, sub string
	}{
		{"builtin_plate_intro", "高能酸柠片头大字卡", "片头底板", "#141926", "#090B10", "#D4FF33", "2.5s 震撼开场大字底板 · 适合口播与测评黄金前3秒"},
		{"builtin_plate_chapter", "黑金章节转折过场卡", "片头底板", "#090B10", "#1E2434", "#D4FF33", "2.0s 段落结构切换黑卡 · 让长视频叙事层次分明"},
		{"builtin_fx_lime_wipe", "酸柠光效划像转场", "转场特效", "#141821", "#252B3B", "#D4FF33", "0.45s 潮流高能扫光 · 适合口播切镜与重点转折"},
		{"builtin_fx_flash_white", "闪白卡点转场", "转场特效", "#1E222D", "#384152", "#FFFFFF", "0.35s 柔光闪白叠化 · 适合快节奏混剪卡点"},
		{"builtin_fx_glitch_cut", "赛博故障切屏转场", "转场特效", "#111622", "#1F293D", "#00F5D4", "0.30s RGB 扫描线故障 · 适合科技与测评开场"},
		{"builtin_fx_film_burn", "暖光胶片漏光转场", "转场特效", "#2B1610", "#4A2318", "#FF942E", "0.55s 复古暖色胶片漏光 · 适合情绪叙事与Vlog过渡"},
		{"builtin_filter_teal_orange", "青橙电影感调色预设", "调色滤镜", "#0D2B33", "#362017", "#38BDF8", "4.0s 冷暖反差电影调色层 · 一键提升随手拍画面质感"},
		{"builtin_filter_shutter_bars", "2.35:1 宽银幕电影遮幅", "调色滤镜", "#07080B", "#1E222D", "#D4FF33", "4.0s 上下电影黑边遮罩 · 瞬间营造宽银幕大片感"},
		{"builtin_sticker_lime_card", "酸柠黄重点字卡模板", "花字贴纸", "#171A24", "#222736", "#D4FF33", "2.8s 高亮胶囊字卡 · 一键提炼视频核心看点"},
		{"builtin_sticker_chapter", "右上角章节角标模板", "花字贴纸", "#12151E", "#1E2433", "#D4FF33", "3.5s 磨砂暗色角标 · 适合多段落结构化叙事"},
		{"builtin_sticker_quote", "底部金句横幅模板", "花字贴纸", "#10121A", "#1C202E", "#D4FF33", "3.2s 电影感下三分之一字幕条 · 突出核心金句"},
		{"builtin_sticker_speaker", "人物出场名片条模板", "花字贴纸", "#121622", "#222A3D", "#D4FF33", "3.5s 主讲人身份与核心观点介绍条"},
	}
	for _, item := range seeds {
		cover := svgDataURI(item.bg1, item.bg2, item.accent, item.tag, item.title, item.sub)
		payload := map[string]any{
			"id":        item.id,
			"title":     item.title,
			"kind":      "image",
			"category":  model.AssetCategoryMaterial,
			"status":    model.AssetVersionStatusConfirmed,
			"source":    "内置剪辑素材",
			"tags":      []string{"内置剪辑资产", item.tag},
			"coverUrl":  cover,
			"createdAt": now.Format(time.RFC3339Nano),
			"updatedAt": now.Format(time.RFC3339Nano),
			"metadata": map[string]any{
				"builtinEditingAsset": true,
				"description":         item.sub,
			},
			"data": map[string]any{
				"dataUrl":  cover,
				"width":    640,
				"height":   360,
				"bytes":    len(cover),
				"mimeType": "image/svg+xml",
			},
		}
		raw, err := json.Marshal(payload)
		if err != nil {
			continue
		}
		row := model.Asset{
			ID:          item.id,
			UserID:      userID,
			Kind:        "image",
			Category:    model.AssetCategoryMaterial,
			Status:      model.AssetVersionStatusConfirmed,
			Title:       item.title,
			PayloadJSON: string(raw),
			CreatedAt:   now,
			UpdatedAt:   now,
		}
		_ = db.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error
	}
	_ = os.MkdirAll(filepath.Dir(marker), 0o755)
	_ = os.WriteFile(marker, []byte(now.Format(time.RFC3339)), 0o600)
}

var ErrAssetFolderAssignmentConflict = errors.New("asset folder assignment conflict")

const (
	assetFolderAssignmentAttempts = 3
	userAssetRecentDuration       = 30 * 24 * time.Hour
	userAssetLinkedProjectLabel   = "已关联项目"
	userAssetUnlinkedProjectLabel = "未关联项目"
)

type UserAssetPageFilter struct {
	Kind          string
	Category      string
	FolderID      *string
	Uncategorized bool
	Status        string
	Query         string
	Favorite      bool
	Recent        bool
	Project       string
	Generated     bool
}

type UserAssetFacetRow struct {
	Key   string
	Count int64
}

func (r *Repository) UserAssetsPage(userID string, page int, pageSize int, filter UserAssetPageFilter) ([]model.Asset, int64, error) {
	ensureDesktopBuiltinEditingAssets(r.db, userID)
	var assets []model.Asset
	var total int64
	// 素材库页面只展示媒体与文本素材；entity 角色卡由项目资产页管理。列表与 facets 必须同口径排除，
	// 否则 facets 会计入 entity，前端出现“全部计数 30 但列表为空”的矛盾。
	query := userAssetFilteredQuery(r.db.Model(&model.Asset{}).Where("user_id = ? AND kind <> ?", userID, "entity"), filter, true)
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order("updated_at desc, id desc").Offset((page - 1) * pageSize).Limit(pageSize).Find(&assets).Error
	return assets, total, err
}

func (r *Repository) UserAssetFacets(userID string, status string) ([]UserAssetFacetRow, []UserAssetFacetRow, []UserAssetFacetRow, error) {
	ensureDesktopBuiltinEditingAssets(r.db, userID)
	base := func() *gorm.DB {
		return userAssetFilteredQuery(r.db.Model(&model.Asset{}).Where("user_id = ? AND kind <> ?", userID, "entity"), UserAssetPageFilter{Status: status}, false)
	}
	var kindRows []UserAssetFacetRow
	if err := base().Select("kind AS key, COUNT(*) AS count").Group("kind").Scan(&kindRows).Error; err != nil {
		return nil, nil, nil, err
	}
	var categoryRows []UserAssetFacetRow
	if err := base().Select("category AS key, COUNT(*) AS count").Group("category").Scan(&categoryRows).Error; err != nil {
		return nil, nil, nil, err
	}
	var folderRows []UserAssetFacetRow
	if err := base().Select("folder_id AS key, COUNT(*) AS count").Group("folder_id").Scan(&folderRows).Error; err != nil {
		return nil, nil, nil, err
	}
	return kindRows, categoryRows, folderRows, nil
}

func (r *Repository) UserAssetQuickFilterCounts(userID string) (favorite int64, recent int64, err error) {
	base := func() *gorm.DB {
		return r.db.Model(&model.Asset{}).Where("user_id = ? AND kind <> ?", userID, "entity")
	}
	if err := userAssetFilteredQuery(base(), UserAssetPageFilter{Status: "active", Favorite: true}, false).Count(&favorite).Error; err != nil {
		return 0, 0, err
	}
	if err := userAssetFilteredQuery(base(), UserAssetPageFilter{Status: "active", Recent: true}, false).Count(&recent).Error; err != nil {
		return 0, 0, err
	}
	return favorite, recent, nil
}

func (r *Repository) UserAssetProjectCounts(userID string) ([]UserAssetFacetRow, error) {
	expr := userAssetProjectLabelSQL()
	var rows []UserAssetFacetRow
	err := userAssetFilteredQuery(
		r.db.Model(&model.Asset{}).Where("user_id = ? AND kind <> ?", userID, "entity"),
		UserAssetPageFilter{Status: "active"},
		false,
	).Select(expr + " AS key, COUNT(*) AS count").Group(expr).Scan(&rows).Error
	return rows, err
}

func (r *Repository) UserAssetGeneratedCounts(userID string) (total int64, kindRows []UserAssetFacetRow, err error) {
	base := func() *gorm.DB {
		return userAssetFilteredQuery(
			r.db.Model(&model.Asset{}).Where("user_id = ? AND kind <> ?", userID, "entity"),
			UserAssetPageFilter{Status: "active", Generated: true},
			false,
		)
	}
	if err := base().Count(&total).Error; err != nil {
		return 0, nil, err
	}
	if err := base().Select("kind AS key, COUNT(*) AS count").Group("kind").Scan(&kindRows).Error; err != nil {
		return 0, nil, err
	}
	return total, kindRows, nil
}

func userAssetFilteredQuery(query *gorm.DB, filter UserAssetPageFilter, includeSearch bool) *gorm.DB {
	if value := strings.TrimSpace(filter.Kind); value != "" {
		query = query.Where("kind = ?", value)
	}
	if value := strings.TrimSpace(filter.Category); value != "" {
		query = query.Where("category = ?", value)
	}
	if filter.Uncategorized {
		query = query.Where("folder_id = ''")
	} else if filter.FolderID != nil {
		query = query.Where("folder_id = ?", strings.TrimSpace(*filter.FolderID))
	}
	query = query.Where("COALESCE(json_extract(payload_json, '$.source'), '') <> '文件导入'").
		Where("COALESCE(json_extract(payload_json, '$.metadata.editingProjectLocal'), 0) NOT IN (1, 'true', '1')").
		Where("COALESCE(json_extract(payload_json, '$.metadata.generationEffectKey'), '') NOT LIKE 'editing-file:%'")
	switch strings.TrimSpace(filter.Status) {
	case "active":
		query = query.Where("status <> ?", model.AssetVersionStatusArchived)
	case "archived":
		query = query.Where("status = ?", model.AssetVersionStatusArchived)
	case "":
	default:
		query = query.Where("status = ?", strings.TrimSpace(filter.Status))
	}
	if includeSearch {
		if value := strings.ToLower(strings.TrimSpace(filter.Query)); value != "" {
			pattern := "%" + value + "%"
			query = query.Where("LOWER(title) LIKE ? OR LOWER(payload_json) LIKE ?", pattern, pattern)
		}
	}
	if filter.Favorite {
		query = query.Where("json_extract(payload_json, '$.metadata.favorite') IN (1, 'true', '1')")
	}
	if filter.Recent {
		query = query.Where("updated_at >= ?", time.Now().UTC().Add(-userAssetRecentDuration))
	}
	if value := strings.TrimSpace(filter.Project); value != "" {
		query = query.Where(userAssetProjectLabelSQL()+" = ?", value)
	}
	if filter.Generated {
		query = query.Where(userAssetGeneratedSQL())
	}
	return query
}

func userAssetGeneratedSQL() string {
	return `(kind IN ('image','video','audio') AND (
		json_extract(payload_json, '$.source') = '生成任务'
		OR (json_type(payload_json, '$.metadata.generationEffectKey') = 'text'
			AND COALESCE(json_extract(payload_json, '$.metadata.generationEffectKey'), '') NOT LIKE 'editing-file:%')
	))`
}

func userAssetProjectLabelSQL() string {
	return `CASE
		WHEN TRIM(COALESCE(CAST(json_extract(payload_json, '$.metadata.projectName') AS TEXT), '')) != ''
			THEN TRIM(CAST(json_extract(payload_json, '$.metadata.projectName') AS TEXT))
		WHEN COALESCE(json_array_length(payload_json, '$.metadata.projectIds'), 0) > 0
			THEN '` + userAssetLinkedProjectLabel + `'
		ELSE '` + userAssetUnlinkedProjectLabel + `'
	END`
}

func (r *Repository) AssetFolders(userID string) ([]model.AssetFolder, error) {
	var folders []model.AssetFolder
	err := r.db.Where("user_id = ?", userID).Order("position asc, created_at asc").Find(&folders).Error
	return folders, err
}

func (r *Repository) AssetFolderForUser(userID string, folderID string) (*model.AssetFolder, error) {
	var folder model.AssetFolder
	if err := r.db.First(&folder, "id = ? AND user_id = ?", folderID, userID).Error; err != nil {
		return nil, err
	}
	return &folder, nil
}

func (r *Repository) AssetFolderNameExists(userID string, nameKey string, excludeID string) (bool, error) {
	query := r.db.Model(&model.AssetFolder{}).Where("user_id = ? AND name_key = ?", userID, nameKey)
	if excludeID != "" {
		query = query.Where("id <> ?", excludeID)
	}
	var count int64
	err := query.Count(&count).Error
	return count > 0, err
}

func (r *Repository) NextAssetFolderPosition(userID string) (int, error) {
	var row struct{ Maximum int }
	err := r.db.Model(&model.AssetFolder{}).Select("COALESCE(MAX(position), -1) AS maximum").Where("user_id = ?", userID).Scan(&row).Error
	return row.Maximum + 1, err
}

func (r *Repository) CreateAssetFolder(folder *model.AssetFolder) error {
	return r.db.Create(folder).Error
}

func (r *Repository) UpdateAssetFolder(folder *model.AssetFolder) error {
	result := r.db.Model(&model.AssetFolder{}).Where("id = ? AND user_id = ?", folder.ID, folder.UserID).Updates(map[string]any{
		"name": folder.Name, "name_key": folder.NameKey, "updated_at": folder.UpdatedAt,
	})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func (r *Repository) MoveUserAssetsToFolder(userID string, assetIDs []string, folderID string) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if strings.TrimSpace(folderID) != "" {
			var folder model.AssetFolder
			if err := tx.First(&folder, "id = ? AND user_id = ?", folderID, userID).Error; err != nil {
				return err
			}
		}
		return moveUserAssetsToFolder(tx, userID, assetIDs, folderID)
	})
}

func (r *Repository) AssignUserAssetFolder(userID, assetID, folderID, payloadJSON string, expectedPayloadJSON string, now time.Time) (bool, error) {
	result := r.db.Model(&model.Asset{}).Where("id = ? AND user_id = ? AND payload_json = ?", assetID, userID, expectedPayloadJSON).Updates(map[string]any{
		"folder_id": folderID, "payload_json": payloadJSON, "updated_at": now,
	})
	if result.Error != nil {
		return false, result.Error
	}
	return result.RowsAffected == 1, nil
}

func (r *Repository) DeleteAssetFolder(userID string, folderID string) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var folder model.AssetFolder
		if err := tx.First(&folder, "id = ? AND user_id = ?", folderID, userID).Error; err != nil {
			return err
		}
		var assets []model.Asset
		if err := tx.Where("user_id = ? AND folder_id = ?", userID, folderID).Find(&assets).Error; err != nil {
			return err
		}
		ids := make([]string, len(assets))
		for index := range assets {
			ids[index] = assets[index].ID
		}
		if err := moveUserAssetsToFolder(tx, userID, ids, ""); err != nil {
			return err
		}
		result := tx.Delete(&model.AssetFolder{}, "id = ? AND user_id = ?", folderID, userID)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		return nil
	})
}

func moveUserAssetsToFolder(tx *gorm.DB, userID string, assetIDs []string, folderID string) error {
	if len(assetIDs) == 0 {
		return nil
	}
	var assets []model.Asset
	if err := tx.Where("user_id = ? AND id IN ?", userID, assetIDs).Find(&assets).Error; err != nil {
		return err
	}
	if len(assets) != len(assetIDs) {
		return gorm.ErrRecordNotFound
	}
	for index := range assets {
		if err := assignAssetFolder(tx, userID, assets[index], folderID); err != nil {
			return err
		}
	}
	return nil
}

func assignAssetFolder(tx *gorm.DB, userID string, item model.Asset, folderID string) error {
	current := item
	for attempt := 0; attempt < assetFolderAssignmentAttempts; attempt++ {
		now := time.Now().UTC()
		payloadJSON, err := assetPayloadWithFolder(current.PayloadJSON, folderID, now)
		if err != nil {
			return err
		}
		result := tx.Model(&model.Asset{}).Where("id = ? AND user_id = ? AND payload_json = ?", current.ID, userID, current.PayloadJSON).Updates(map[string]any{
			"folder_id": folderID, "payload_json": payloadJSON, "updated_at": now,
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 1 {
			return nil
		}
		if err := tx.Where("id = ? AND user_id = ?", current.ID, userID).First(&current).Error; err != nil {
			return err
		}
	}
	return ErrAssetFolderAssignmentConflict
}

func assetPayloadWithFolder(payloadJSON string, folderID string, updatedAt time.Time) (string, error) {
	var payload map[string]any
	if err := json.Unmarshal([]byte(payloadJSON), &payload); err != nil {
		return "", err
	}
	if folderID == "" {
		delete(payload, "folderId")
	} else {
		payload["folderId"] = folderID
	}
	payload["updatedAt"] = updatedAt.Format(time.RFC3339Nano)
	encoded, err := json.Marshal(payload)
	return string(encoded), err
}

func IsAssetFolderNotFound(err error) bool {
	return errors.Is(err, gorm.ErrRecordNotFound)
}
