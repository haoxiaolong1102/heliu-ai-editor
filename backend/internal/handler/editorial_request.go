package handler

import "regexp"

var editorialProposalIDPattern = regexp.MustCompile(`^proposal_[0-9a-f]{32}$`)
var hyperframesCandidateIDPattern = regexp.MustCompile(`^candidate_[0-9a-f]{32}$`)

// A role is presentation/execution scope within the same owned Pi session, not
// a new project or an alternate route around turn admission.
type editorialRequest struct {
	EditorialRole         string `json:"editorialRole"`
	ExportRequested       bool   `json:"exportRequested"`
	ResumeWorkflowID      string `json:"resumeWorkflowId"`
	EditorialAction       string `json:"editorialAction"`
	EditorialExpectedRole string `json:"editorialExpectedRole"`
	EditorialReview       bool   `json:"editorialReview"`
	EditorialProposalID   string `json:"editorialProposalId"`
	EditorialCandidateID  string `json:"editorialCandidateId"`
	EditorialMode         string `json:"editorialMode"`
}

func validEditorialRequest(request editorialRequest, workspace *editWorkspaceContext) bool {
	role, action, expectedRole := request.EditorialRole, request.EditorialAction, request.EditorialExpectedRole
	if request.EditorialMode != "" && (request.EditorialMode != "vlog" || role != "direct" || !request.EditorialReview || request.ExportRequested) {
		return false
	}
	if role == "" {
		return !request.ExportRequested && !request.EditorialReview && request.ResumeWorkflowID == "" &&
			action == "" && expectedRole == "" && request.EditorialProposalID == "" && request.EditorialCandidateID == ""
	}
	switch role {
	case "auto", "shotcraft", "analyze", "rough_cut", "direct", "fine_cut", "deliver":
	default:
		return false
	}
	if action == "approve" {
		if request.ExportRequested || !editorialProposalIDPattern.MatchString(request.EditorialProposalID) {
			return false
		}
		switch expectedRole {
		case "direct":
			if !hyperframesCandidateIDPattern.MatchString(request.EditorialCandidateID) {
				return false
			}
		case "rough_cut", "fine_cut":
			if request.EditorialCandidateID != "" {
				return false
			}
		default:
			return false
		}
	} else if request.EditorialProposalID != "" || request.EditorialCandidateID != "" {
		return false
	}
	if action != "" || expectedRole != "" {
		if request.ResumeWorkflowID == "" {
			return false
		}
		switch action {
		case "advance", "revise", "retry", "approve":
		default:
			return false
		}
		switch role {
		case "auto":
			switch expectedRole {
			case "analyze", "rough_cut", "direct", "fine_cut", "deliver":
			default:
				return false
			}
		case "shotcraft":
			if expectedRole != "analyze" && expectedRole != "direct" && expectedRole != "fine_cut" {
				return false
			}
		case "rough_cut", "direct", "fine_cut":
			if role != expectedRole || action == "advance" {
				return false
			}
		default:
			return false
		}
	}
	return workspace != nil && workspace.Mode == "edit" && len(request.ResumeWorkflowID) <= 100 &&
		(!request.ExportRequested || role == "deliver" || role == "auto" && expectedRole == "deliver")
}
