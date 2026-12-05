package repository

import (
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"infinite-canvas/backend/internal/model"
)

func (r *Repository) EditingProjectForUser(userID, id string) (*model.EditingProject, error) {
	var item model.EditingProject
	err := r.db.Where("user_id = ? AND id = ?", userID, id).First(&item).Error
	return &item, err
}

func (r *Repository) ListEditingProjects(userID string) ([]model.EditingProject, error) {
	items := []model.EditingProject{}
	err := r.db.Select("id", "title", "created_at", "updated_at").Where("user_id = ?", userID).Order("updated_at DESC").Find(&items).Error
	return items, err
}

func (r *Repository) CreateEditingProject(item model.EditingProject) (*model.EditingProject, error) {
	if err := r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(&item).Error; err != nil {
		return nil, err
	}
	return r.EditingProjectForUser(item.UserID, item.ID)
}

func (r *Repository) RenameEditingProject(userID, id, title string) (*model.EditingProject, error) {
	result := r.db.Model(&model.EditingProject{}).Where("user_id = ? AND id = ?", userID, id).Update("title", title)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return r.EditingProjectForUser(userID, id)
}

func (r *Repository) DeleteEditingProject(userID, id string) error {
	_, _, err := r.DeleteEditingProjectWithArtifacts(userID, id)
	return err
}

// DeleteEditingProjectWithArtifacts atomically removes the editing project DB row, its asset links,
// assistant turns, and any uploaded resource rows that are no longer referenced by any other project,
// returning the associated edit IDs and orphaned local resource object keys for immediate disk cleanup.
func (r *Repository) DeleteEditingProjectWithArtifacts(userID, id string) ([]string, []string, error) {
	editIDSet := map[string]struct{}{}
	resourceIDSet := map[string]struct{}{}
	var orphanKeys []string

	err := r.db.Transaction(func(tx *gorm.DB) error {
		var refs []model.EditingAssetReference
		if tx.Migrator().HasTable(&model.EditingAssetReference{}) {
			_ = tx.Where("user_id = ? AND canvas_id = ?", userID, id).Find(&refs).Error
			for _, ref := range refs {
				if ref.EditID != "" {
					editIDSet[ref.EditID] = struct{}{}
				}
				if ref.ResourceID != "" {
					resourceIDSet[ref.ResourceID] = struct{}{}
				}
			}
			_ = tx.Where("user_id = ? AND canvas_id = ?", userID, id).Delete(&model.EditingAssetReference{}).Error
		}
		if tx.Migrator().HasTable("assistant_turns") {
			_ = tx.Table("assistant_turns").Where("canvas_id = ?", id).Delete(nil).Error
		}
		if tx.Migrator().HasTable("assistant_media_proposals") {
			_ = tx.Table("assistant_media_proposals").Where("canvas_id = ?", id).Delete(nil).Error
		}

		result := tx.Where("user_id = ? AND id = ?", userID, id).Delete(&model.EditingProject{})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}

		// Delete unreferenced resource rows and collect their physical storage keys for disk cleanup.
		for resID := range resourceIDSet {
			var otherRefs int64
			if tx.Migrator().HasTable(&model.EditingAssetReference{}) {
				_ = tx.Model(&model.EditingAssetReference{}).Where("resource_id = ?", resID).Count(&otherRefs).Error
			}
			if otherRefs == 0 && tx.Migrator().HasTable("asset_representations") {
				_ = tx.Table("asset_representations").Where("resource_id = ?", resID).Count(&otherRefs).Error
			}
			if otherRefs == 0 && tx.Migrator().HasTable("canvas_snapshot_resources") {
				_ = tx.Table("canvas_snapshot_resources").Where("resource_id = ?", resID).Count(&otherRefs).Error
			}
			if otherRefs > 0 {
				continue
			}
			var row struct {
				ObjectKey         string `gorm:"column:object_key"`
				PlaybackObjectKey string `gorm:"column:playback_object_key"`
			}
			if err := tx.Table("resources").Select("object_key, playback_object_key").Where("id = ? AND user_id = ?", resID, userID).Take(&row).Error; err == nil {
				if row.ObjectKey != "" {
					orphanKeys = append(orphanKeys, row.ObjectKey)
				}
				if row.PlaybackObjectKey != "" {
					orphanKeys = append(orphanKeys, row.PlaybackObjectKey)
				}
				_ = tx.Table("resources").Where("id = ? AND user_id = ?", resID, userID).Delete(nil).Error
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	editIDs := make([]string, 0, len(editIDSet))
	for eid := range editIDSet {
		editIDs = append(editIDs, eid)
	}
	return editIDs, orphanKeys, nil
}

func (r *Repository) UnpinEditingAssetReferencesForAsset(userID, assetID string) error {
	resourceID := assetID
	if len(assetID) > len("resource:") && assetID[:len("resource:")] == "resource:" {
		resourceID = assetID[len("resource:"):]
	}
	return r.db.Where("user_id = ? AND (asset_id = ? OR resource_id = ?)", userID, assetID, resourceID).Delete(&model.EditingAssetReference{}).Error
}

func (r *Repository) EditingResourceIDForAsset(userID, canvasID, assetID string) (string, error) {
	var ref model.EditingAssetReference
	err := r.db.Where("user_id = ? AND canvas_id = ? AND asset_id = ?", userID, canvasID, assetID).Order("id DESC").First(&ref).Error
	if err != nil {
		return "", err
	}
	return ref.ResourceID, nil
}

func (r *Repository) ForceDeleteUserAssetRow(userID, assetID string) (bool, error) {
	var deleted bool
	err := r.db.Transaction(func(tx *gorm.DB) error {
		if tx.Migrator().HasTable(&model.ProjectAssetLink{}) {
			_ = tx.Where("asset_id = ?", assetID).Delete(&model.ProjectAssetLink{}).Error
		}
		result := tx.Where("id = ? AND user_id = ?", assetID, userID).Delete(&model.Asset{})
		if result.Error != nil {
			return result.Error
		}
		deleted = result.RowsAffected > 0
		return nil
	})
	return deleted, err
}
