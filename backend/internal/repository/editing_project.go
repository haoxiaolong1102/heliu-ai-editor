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
	return r.db.Transaction(func(tx *gorm.DB) error {
		_ = tx.Where("user_id = ? AND canvas_id = ?", userID, id).Delete(&model.EditingAssetReference{}).Error
		result := tx.Where("user_id = ? AND id = ?", userID, id).Delete(&model.EditingProject{})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		return nil
	})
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
