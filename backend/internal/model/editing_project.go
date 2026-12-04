package model

import "time"

// EditingProject owns a standalone editing workspace, independently of CanvasProject.
type EditingProject struct {
	ID                             string    `json:"id" gorm:"primaryKey;size:80"`
	UserID                         string    `json:"-" gorm:"index;size:64;not null"`
	Title                          string    `json:"title" gorm:"size:150;not null"`
	CreatedAt                      time.Time `json:"createdAt"`
	UpdatedAt                      time.Time `json:"updatedAt"`
	CreativeBriefRevision          int64     `json:"-" gorm:"not null;default:0"`
	CreativeBriefDraft             string    `json:"-" gorm:"type:text"`
	CreativeBriefConfirmedRevision int64     `json:"-" gorm:"not null;default:0"`
	CreativeBriefConfirmed         string    `json:"-" gorm:"type:text"`
}
