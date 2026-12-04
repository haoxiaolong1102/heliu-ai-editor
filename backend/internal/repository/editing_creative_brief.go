package repository

import (
	"errors"

	"gorm.io/gorm"
	"infinite-canvas/backend/internal/model"
)

var ErrCreativeBriefConflict = errors.New("creative brief revision conflict")

func (r *Repository) WriteEditingCreativeBrief(userID, projectID string, expected int64, draft string, confirm bool, guard func(*gorm.DB) error) (*model.EditingProject, error) {
	var item model.EditingProject
	err := r.db.Transaction(func(tx *gorm.DB) error {
		if guard != nil {
			if err := guard(tx); err != nil {
				return err
			}
		}
		project := tx.Model(&model.EditingProject{}).Where("user_id = ? AND id = ?", userID, projectID)
		update := project.Session(&gorm.Session{}).Where("creative_brief_revision = ?", expected)
		var result *gorm.DB
		if confirm {
			result = update.Where("creative_brief_draft <> ''").Updates(map[string]any{
				"creative_brief_confirmed_revision": expected,
				"creative_brief_confirmed":          gorm.Expr("creative_brief_draft"),
			})
		} else {
			result = update.Updates(map[string]any{
				"creative_brief_revision": expected + 1,
				"creative_brief_draft":    draft,
			})
		}
		if result.Error != nil {
			return result.Error
		}
		if err := project.First(&item).Error; err != nil {
			return err
		}
		if result.RowsAffected == 0 && (confirm || item.CreativeBriefRevision != expected+1 || item.CreativeBriefDraft != draft) {
			return ErrCreativeBriefConflict
		}
		return nil
	})
	return &item, err
}
