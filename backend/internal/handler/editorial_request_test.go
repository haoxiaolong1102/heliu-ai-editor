package handler

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestEditorialRequestUsesExistingEditScopeAndExplicitExport(t *testing.T) {
	edit := &editWorkspaceContext{Mode: "edit", ProjectID: "owned", EditID: "current"}
	valid := func(role string, export bool, resume, action, expected string, scope *editWorkspaceContext) bool {
		return validEditorialRequest(editorialRequest{EditorialRole: role, ExportRequested: export, ResumeWorkflowID: resume,
			EditorialAction: action, EditorialExpectedRole: expected}, scope)
	}
	for _, role := range []string{"auto", "shotcraft", "analyze", "rough_cut", "direct", "fine_cut", "deliver"} {
		if !valid(role, false, "", "", "", edit) {
			t.Fatalf("valid role rejected: %s", role)
		}
		if valid(role, false, "", "", "", nil) {
			t.Fatalf("role accepted without edit scope: %s", role)
		}
		if valid(role, true, "", "", "", edit) != (role == "deliver") {
			t.Fatalf("wrong export scope: %s", role)
		}
	}
	if valid("fake", false, "", "", "", edit) || valid("", true, "", "", "", edit) || valid("", false, "workflow_other", "", "", edit) {
		t.Fatal("invalid editorial request accepted")
	}
	if !valid("", false, "", "", "", nil) {
		t.Fatal("ordinary chat changed")
	}
	if !valid("auto", false, "workflow_owned", "advance", "rough_cut", edit) || !valid("auto", true, "workflow_owned", "revise", "deliver", edit) {
		t.Fatal("valid team handoff rejected")
	}
	if valid("auto", false, "", "advance", "rough_cut", edit) || valid("auto", false, "workflow_owned", "advance", "", edit) || valid("auto", true, "workflow_owned", "advance", "rough_cut", edit) {
		t.Fatal("ambiguous handoff or incorrect export scope was accepted")
	}
	if !valid("shotcraft", false, "workflow_owned", "advance", "direct", edit) ||
		valid("shotcraft", false, "workflow_owned", "advance", "rough_cut", edit) ||
		valid("shotcraft", true, "workflow_owned", "advance", "fine_cut", edit) {
		t.Fatal("shotcraft handoff must follow the three roles without export")
	}
}

func TestEditorialReviewApprovalRequiresSpecificProposalAndMatchingCutRole(t *testing.T) {
	edit := &editWorkspaceContext{Mode: "edit"}
	proposal := "proposal_" + strings.Repeat("d", 32)
	for _, tc := range []struct {
		role, action, expectedRole, proposalID string
		valid                                  bool
	}{
		{"auto", "approve", "rough_cut", proposal, true},
		{"shotcraft", "approve", "fine_cut", proposal, true},
		{"fine_cut", "approve", "fine_cut", proposal, true},
		{"rough_cut", "approve", "rough_cut", proposal, true},
		{"rough_cut", "retry", "rough_cut", "", true},
		{"fine_cut", "revise", "fine_cut", "", true},
		{"fine_cut", "advance", "fine_cut", "", false},
		{"rough_cut", "retry", "fine_cut", "", false},
		{"shotcraft", "approve", "rough_cut", proposal, false},
		{"auto", "approve", "direct", proposal, false},
		{"auto", "approve", "deliver", proposal, false},
		{"auto", "approve", "rough_cut", "", false},
		{"auto", "approve", "rough_cut", strings.ToUpper(proposal), false},
		{"auto", "approve", "rough_cut", " " + proposal, false},
		{"auto", "advance", "fine_cut", proposal, false},
		{"auto", "retry", "rough_cut", proposal, false},
		{"auto", "revise", "rough_cut", proposal, false},
	} {
		request := editorialRequest{EditorialRole: tc.role, EditorialAction: tc.action, EditorialExpectedRole: tc.expectedRole,
			EditorialProposalID: tc.proposalID, ResumeWorkflowID: "workflow_owned"}
		if validEditorialRequest(request, edit) != tc.valid {
			t.Errorf("unexpected validity for %+v", request)
		}
	}
	if validEditorialRequest(editorialRequest{EditorialReview: true}, edit) {
		t.Fatal("review mode must be attached to an editing role")
	}
	request := editorialRequest{EditorialRole: "auto", EditorialAction: "approve", EditorialExpectedRole: "rough_cut", EditorialProposalID: proposal}
	if validEditorialRequest(request, edit) {
		t.Fatal("approval without a workflow accepted")
	}
	request.ResumeWorkflowID = "workflow_owned"
	if validEditorialRequest(request, nil) {
		t.Fatal("approval outside an editing scope accepted")
	}
	request.ExportRequested = true
	if validEditorialRequest(request, edit) {
		t.Fatal("approval requested export")
	}
}

func TestEditorialReviewApprovalSurvivesTurnEnvelope(t *testing.T) {
	raw := []byte(`{"editorialRole":"direct","editorialReview":true,"editorialAction":"approve","editorialExpectedRole":"direct","resumeWorkflowId":"workflow_owned","editorialProposalId":"proposal_0123456789abcdef0123456789abcdef","editorialCandidateId":"candidate_0123456789abcdef0123456789abcdef"}`)
	var initial editorialRequest
	if err := json.Unmarshal(raw, &initial); err != nil {
		t.Fatal(err)
	}
	if !initial.EditorialReview || initial.EditorialProposalID == "" || initial.EditorialCandidateID == "" ||
		!validEditorialRequest(initial, &editWorkspaceContext{Mode: "edit"}) {
		t.Fatalf("approval fields did not parse: %+v", initial)
	}
	forwarded, err := withTurnEnvelope(raw, strings.Repeat("a", 32), 4, nil)
	if err != nil {
		t.Fatal(err)
	}
	var admitted editorialRequest
	if err := json.Unmarshal(forwarded, &admitted); err != nil || admitted != initial {
		t.Fatalf("approval fields did not reach the editing host: %+v, %v", admitted, err)
	}
}

func TestDirectorReviewRequiresExactCandidateOnApproval(t *testing.T) {
	edit := &editWorkspaceContext{Mode: "edit"}
	proposal := "proposal_" + strings.Repeat("a", 32)
	candidate := "candidate_" + strings.Repeat("b", 32)
	for _, tc := range []struct {
		role, action, expectedRole, proposalID, candidateID string
		valid                                               bool
	}{
		{"auto", "approve", "direct", proposal, candidate, true},
		{"shotcraft", "approve", "direct", proposal, candidate, true},
		{"direct", "approve", "direct", proposal, candidate, true},
		{"direct", "revise", "direct", "", "", true},
		{"direct", "retry", "direct", "", "", true},
		{"direct", "advance", "direct", "", "", false},
		{"direct", "approve", "direct", proposal, "", false},
		{"direct", "approve", "direct", proposal, strings.ToUpper(candidate), false},
		{"direct", "approve", "direct", "", candidate, false},
		{"direct", "approve", "fine_cut", proposal, candidate, false},
		{"direct", "revise", "direct", "", candidate, false},
		{"auto", "approve", "fine_cut", proposal, candidate, false},
	} {
		request := editorialRequest{EditorialRole: tc.role, EditorialAction: tc.action, EditorialExpectedRole: tc.expectedRole,
			EditorialProposalID: tc.proposalID, EditorialCandidateID: tc.candidateID, ResumeWorkflowID: "workflow_owned"}
		if validEditorialRequest(request, edit) != tc.valid {
			t.Errorf("unexpected validity for %+v", request)
		}
	}
}

func TestEditorialInvalidHTTPRequestsNeverAdmitAModelTurn(t *testing.T) {
	hits := 0
	env := newAssistantTestEnv(t, func(_ *assistantTestEnv) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/chat" {
				hits++
			}
			w.Header().Set("Content-Type", "application/x-ndjson")
			_, _ = w.Write([]byte("{\"type\":\"turn_end\",\"reply\":\"ok\"}\n"))
		})
	})
	for _, fields := range []string{
		`"editorialRole":"fake"`, `"editorialRole":"rough_cut","exportRequested":true`,
		`"editorialRole":"analyze"`, `"resumeWorkflowId":"workflow_other"`, `"exportRequested":true`,
		`"editorialRole":"auto","editorialAction":"advance","editorialExpectedRole":"rough_cut"`,
		`"editorialReview":true`,
		`"editorialRole":"auto","resumeWorkflowId":"workflow_owned","editorialExpectedRole":"rough_cut","editorialAction":"approve"`,
		`"editorialRole":"auto","resumeWorkflowId":"workflow_owned","editorialExpectedRole":"rough_cut","editorialAction":"retry","editorialProposalId":"proposal_0123456789abcdef0123456789abcdef"`,
		`"editorialRole":"auto","resumeWorkflowId":"workflow_owned","editorialExpectedRole":"fine_cut","editorialAction":"approve","editorialProposalId":"proposal_invalid"`,
	} {
		response := env.call(t, http.MethodPost, "/assistant/chat", `{"canvasId":"`+env.canvasID+`","message":"检查",`+fields+`}`)
		if response.Code != 400 || !strings.Contains(response.Body.String(), "invalid_editorial_request") || hits != 0 {
			t.Fatalf("bad role request admitted: %d %s hits=%d", response.Code, response.Body.String(), hits)
		}
	}
	ordinary := env.call(t, http.MethodPost, "/assistant/chat", `{"canvasId":"`+env.canvasID+`","message":"你好"}`)
	if ordinary.Code != 200 || hits != 1 {
		t.Fatalf("ordinary chat broken: %d %s", ordinary.Code, ordinary.Body.String())
	}
}
