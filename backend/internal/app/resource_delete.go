package app

import (
	"errors"
	localasset "infinite-canvas/backend/internal/asset"
	"infinite-canvas/backend/internal/assets"
	"infinite-canvas/backend/internal/model"
	"strings"

	"gorm.io/gorm"
)

func (s *Service) deleteUserAssetWithResources(userID string, assetID string, expectedStatus ...string) error {
	return s.resourceDomain().DeleteUserAssetWithResources(userID, assetID, expectedStatus...)
}

func (s *Service) ForceDeleteUserAssetFromLibrary(userID string, assetID string, expectedStatus ...string) error {
	if s.repo != nil {
		_ = s.repo.UnpinEditingAssetReferencesForAsset(userID, assetID)
	}
	err := s.DeleteUserAsset(userID, assetID, expectedStatus...)
	if err == nil {
		return nil
	}
	hasExpectedStatus := len(expectedStatus) > 0 && strings.TrimSpace(expectedStatus[0]) != ""
	if s.repo != nil && !hasExpectedStatus {
		if deleted, delErr := s.repo.ForceDeleteUserAssetRow(userID, assetID); delErr == nil {
			if deleted || errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
		}
	}
	return err
}

func resourceDeletionJobs(userID string, physicalObjects map[string]*model.Resource) []model.ResourceDeletionJob {
	return localasset.DeletionJobs(userID, physicalObjects)
}

type resourceUsage = localasset.ResourceUsage

func resourceOccupiedMessage(usages []resourceUsage) string {
	return localasset.OccupiedMessage(usages)
}

func collectOwnedAssetDocumentReferences(raw string, resourceIDs map[string]struct{}) error {
	return assets.CollectOwnedDocumentReferences(raw, resourceIDs)
}

func documentReferencesResources(raw string, resourceIDs map[string]struct{}) bool {
	return assets.DocumentReferences(raw, resourceIDs)
}

func documentReferencedResourceIDs(raw string, resourceIDs map[string]struct{}) map[string]struct{} {
	return assets.DocumentReferencedIDs(raw, resourceIDs)
}

func sortedReferenceIDs(values map[string]struct{}) []string {
	return assets.SortedIDs(values)
}

func resourceStorageIdentity(resource *model.Resource) string {
	return localasset.StorageIdentity(resource)
}

func (s *Service) deleteStoredResourceObject(userID string, resource *model.Resource) error {
	return s.resourceDomain().DeleteStoredObject(userID, resource)
}

func (s *Service) deleteLocalResourceObject(objectKey string) error {
	return s.resourceDomain().DeleteLocalObject(objectKey)
}
