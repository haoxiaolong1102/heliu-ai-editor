package bootstrap

import (
	"errors"

	"infinite-canvas/backend/internal/model"
)

// ImportLocalFileResource stores a desktop-dropped or natively picked media
// file directly into the local resource store without WebView HTTP chunking.
func (r *Runtime) ImportLocalFileResource(sourcePath, kind, idempotencyKey string) (*model.Resource, error) {
	if r == nil || r.service == nil {
		return nil, errors.New("本地后端尚未就绪")
	}
	owner, err := r.service.LocalWorkspaceOwner()
	if err != nil {
		return nil, err
	}
	return r.service.ImportLocalFileResource(owner.ID, sourcePath, kind, idempotencyKey)
}
