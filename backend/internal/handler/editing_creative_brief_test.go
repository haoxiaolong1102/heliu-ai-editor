package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/agentops"
	"infinite-canvas/backend/internal/app"
	"infinite-canvas/backend/internal/database"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/repository"
)

func TestCreativeBriefChatAdmitsMintedUISessionWithoutBootstrapHeader(t *testing.T) {
	env := newAssistantTestEnv(t, func(*assistantTestEnv) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.NotFound(w, r)
		})
	})
	owner, err := env.service.LocalWorkspaceOwner()
	if err != nil {
		t.Fatal(err)
	}
	project, err := env.service.CreateEditingProject(owner.ID, "Action", "action-planning-chat")
	if err != nil {
		t.Fatal(err)
	}
	// A registered client chooses its label, so matching the identity string alone
	// must not grant it the same planning capabilities as a minted UI session.
	client, token, err := env.clients.Register("ui-session", agentops.ClientReadWrite)
	if err != nil {
		t.Fatal(err)
	}
	ui := newUISessionStore()
	trust := func(request *http.Request) bool {
		return request.Header.Get("X-Desktop-Token") == "launch" && request.Header.Get("X-Beeftv-UI-Bootstrap") == "bootstrap"
	}
	router := gin.New()
	router.Use(RuntimeDependenciesMiddleware(RuntimeDependencies{DesktopTrust: trust, AssistantHost: env.assistantHost}))
	api := router.Group("/api")
	RegisterAgentUISessionRoutes(api, env.service, ui, trust)
	RegisterAgentProxyRoutes(api, env.service, env.clients, ui, env.assistantHost)
	env.router = router
	issued := env.callWithHeaders(t, http.MethodPost, "/assistant/ui-session", "", map[string]string{
		"X-Desktop-Token": "launch", "X-Beeftv-UI-Bootstrap": "bootstrap",
	})
	if issued.Code != http.StatusOK {
		t.Fatalf("desktop failed to mint UI session: %d %s", issued.Code, issued.Body)
	}
	uiToken, _ := decodeEnvelope(t, issued)["token"].(string)
	context := `"canvasId":"` + project.ID + `","message":"帮 Action 想一条","workspaceContext":{"mode":"edit","projectId":"` + project.ID + `","editId":"edit_action","revision":0}`
	for _, field := range []string{`"creativePlanning":true`, `"creativeBriefRevision":1`} {
		body := "{" + context + "," + field + "}"
		accepted := env.callWithHeaders(t, http.MethodPost, "/assistant/chat", body, map[string]string{
			"X-Desktop-Token": "launch", "X-Beeftv-Ui-Session": uiToken,
		})
		// A missing test edit host deliberately fails after passing the UI principal check.
		if accepted.Code != http.StatusBadRequest || !strings.Contains(accepted.Body.String(), "invalid_edit_context") {
			t.Fatalf("UI stream did not reach edit context validation: %d %s", accepted.Code, accepted.Body)
		}
		denied := env.callWithHeaders(t, http.MethodPost, "/assistant/chat", body, map[string]string{
			"X-Beeftv-Client": client.ID, "Authorization": "Bearer " + token,
			"X-Desktop-Token": "launch", "X-Beeftv-Ui-Session": uiToken,
		})
		if denied.Code != http.StatusForbidden {
			t.Fatalf("registered client reached planning: %d %s", denied.Code, denied.Body)
		}
	}
}

func TestCreativeBriefPreservesConfirmedVersionAndScopesAgentWrites(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dir := t.TempDir()
	config := database.Config{Driver: "sqlite", DSN: filepath.Join(dir, "workspace.db")}
	db, err := database.Open(config)
	if err != nil {
		t.Fatal(err)
	}
	if err := database.MigrateLocalSchema(db); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.Workspace{ID: "local", Name: "local"}).Error; err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	t.Cleanup(func() { _ = sqlDB.Close() })
	svc := app.NewLocal(repository.New(db), dir)
	owner, err := svc.LocalWorkspaceOwner()
	if err != nil {
		t.Fatal(err)
	}
	const projectID = "cut_action"
	for _, project := range []model.EditingProject{
		{ID: projectID, UserID: owner.ID, Title: "Action"},
		{ID: "cut_other", UserID: owner.ID, Title: "另一个工程"},
		{ID: "cut_foreign", UserID: "foreign", Title: "另一个用户"},
	} {
		if err := db.Create(&project).Error; err != nil {
			t.Fatal(err)
		}
	}
	planningTurn := strings.Repeat("a", 32)
	ordinaryTurn := strings.Repeat("b", 32)
	if _, err := svc.BeginAssistantTurn(owner.ID, projectID, planningTurn, app.AssistantTurnInput{CreativePlanning: true}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.BeginAssistantTurn(owner.ID, projectID, ordinaryTurn, app.AssistantTurnInput{}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("BEEFTV_AGENT_HOST_TOKEN", "planning-test")
	newRouter := func(service *app.Service) *gin.Engine {
		r := gin.New()
		r.Use(RuntimeDependenciesMiddleware(RuntimeDependencies{DesktopTrust: func(request *http.Request) bool {
			return request.Header.Get("X-Beeftv-UI-Bootstrap") == "trusted"
		}}))
		RegisterEditProjectRoutes(r.Group("/api"), service, nil)
		RegisterAssistantCreatorRoutes(r.Group("/api"), service, nil)
		RegisterAssistantWorkspaceRoutes(r.Group("/api"), service, nil)
		return r
	}
	router := newRouter(svc)
	const path = "/editing-projects/cut_action/creative-brief"
	const draftPath = "/assistant/projects/cut_action/creative-brief/draft"
	const crawlPath = "/assistant/projects/cut_action/web/crawl"
	request := func(method, path, body, turn string, trusted bool, wantStatus int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://127.0.0.1:18090/api"+path, strings.NewReader(body))
		req.RemoteAddr = "127.0.0.1:12345"
		if trusted {
			req.Header.Set("X-Beeftv-UI-Bootstrap", "trusted")
		}
		if turn != "" {
			req.Header.Set(assistantHostTokenHeader, "planning-test")
			req.Header.Set(assistantTurnHeader, turn)
		}
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != wantStatus {
			t.Fatalf("%s %s: got %d want %d, %s", method, path, res.Code, wantStatus, res.Body)
		}
		return res
	}
	read := func(res *httptest.ResponseRecorder) app.CreativeBriefState {
		t.Helper()
		var envelope struct{ Data app.CreativeBriefState }
		if err := json.Unmarshal(res.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		return envelope.Data
	}
	brief := app.CreativeBrief{
		Title: "Action 的雨天", Audience: "养狗人", Platform: "抖音", Hook: "一把伞够两个人吗？", Script: "今天，Action 主动来等门。",
		Shots: []app.CreativeBriefShot{
			{ID: "start", Description: "窗上的雨", Duration: 2, Shooting: "贴近玻璃"},
			{ID: "climax", Description: "门外等伞", Duration: 5, Shooting: "低机位"},
		},
		References: []app.CreativeBriefReference{{URL: "https://www.bilibili.com/video/BV1yUDWBvEz1/", Title: "公开测试引用", Access: "metadata", Platform: "bilibili", Discovery: "direct_crawl", Observation: "仅核对标题", ObservedAt: "2026-11-21"}},
	}
	write := func(revision int64) string {
		t.Helper()
		raw, err := json.Marshal(creativeBriefWrite{ExpectedRevision: &revision, Brief: &brief})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	request(http.MethodGet, path, "", "", false, http.StatusForbidden)
	request(http.MethodGet, "/editing-projects/cut_foreign/creative-brief", "", "", true, http.StatusNotFound)
	initial := read(request(http.MethodGet, path, "", "", true, http.StatusOK))
	if initial.Revision != 0 || initial.Brief != nil || initial.ConfirmedBrief != nil {
		t.Fatalf("new project started with a brief: %+v", initial)
	}
	request(http.MethodPost, draftPath, write(0), ordinaryTurn, false, http.StatusForbidden)
	request(http.MethodPost, crawlPath, `{"query":"宠物"}`, ordinaryTurn, false, http.StatusForbidden)
	request(http.MethodPost, crawlPath, `{"query":"宠物"}`, "", true, http.StatusForbidden)
	request(http.MethodPost, crawlPath, `{"urls":["http://127.0.0.1"]}`, planningTurn, false, http.StatusBadRequest)
	request(http.MethodPost, strings.ReplaceAll(crawlPath, projectID, "cut_other"), `{"query":"宠物"}`, planningTurn, false, http.StatusForbidden)
	request(http.MethodPost, strings.ReplaceAll(draftPath, projectID, "cut_other"), write(0), planningTurn, false, http.StatusForbidden)
	request(http.MethodPost, draftPath, write(0), "", true, http.StatusForbidden)
	request(http.MethodPost, draftPath, write(0), planningTurn, false, http.StatusOK)
	request(http.MethodPost, draftPath, write(0), planningTurn, false, http.StatusOK)
	request(http.MethodPost, draftPath, `{"expectedRevision":1,"confirm":true}`, planningTurn, false, http.StatusForbidden)
	request(http.MethodPut, path, `{"expectedRevision":1,"confirm":true}`, planningTurn, true, http.StatusForbidden)
	request(http.MethodPut, path, `{"expectedRevision":1,"confirm":true}`, "", true, http.StatusOK)
	brief.Shots[1].Description = "室内闻雨伞"
	request(http.MethodPost, draftPath, write(1), planningTurn, false, http.StatusOK)
	if err := svc.FinalizeAssistantTurn(planningTurn); err != nil {
		t.Fatal(err)
	}
	request(http.MethodPost, draftPath, write(2), planningTurn, false, http.StatusForbidden)
	request(http.MethodPost, crawlPath, `{"query":"宠物"}`, planningTurn, false, http.StatusForbidden)
	if res := request(http.MethodPut, path, `{"expectedRevision":1,"confirm":true}`, "", true, http.StatusConflict); !strings.Contains(res.Body.String(), "creative_brief_conflict") {
		t.Fatal(res.Body)
	}
	for _, unsafe := range []string{"https://192.168.0.20/something", "https://0x7f.1/action", "https://home.local/action", "https://example.org/action?access_token=opaque"} {
		brief.References[0].URL = unsafe
		request(http.MethodPut, path, write(2), "", true, http.StatusBadRequest)
	}

	reopenedDB, err := database.Open(config)
	if err != nil {
		t.Fatal(err)
	}
	reopenedSQL, _ := reopenedDB.DB()
	t.Cleanup(func() { _ = reopenedSQL.Close() })
	router = newRouter(app.NewLocal(repository.New(reopenedDB), dir))
	reopened := read(request(http.MethodGet, path, "", "", true, http.StatusOK))
	if reopened.Revision != 2 || reopened.ConfirmedRevision != 1 || reopened.Brief.Shots[1].Description != "室内闻雨伞" ||
		reopened.ConfirmedBrief.Shots[1].Description != "门外等伞" || reopened.Brief.Shots[0] != reopened.ConfirmedBrief.Shots[0] {
		t.Fatalf("lost confirmed brief or edited shot on reopen: %+v", reopened)
	}
	confirmed := read(request(http.MethodPut, path, `{"expectedRevision":2,"confirm":true}`, "", true, http.StatusOK))
	if confirmed.ConfirmedRevision != 2 || confirmed.ConfirmedBrief.Shots[1].Description != "室内闻雨伞" {
		t.Fatalf("confirmed wrong revision: %+v", confirmed)
	}
}
