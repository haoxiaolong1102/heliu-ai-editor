package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/app"
	"infinite-canvas/backend/internal/editruntime"
	httptransport "infinite-canvas/backend/internal/transport/http"
)

func RegisterEditProjectRoutes(api gin.IRouter, svc *app.Service, host *editruntime.Host) {
	registerStandaloneEditingProjects(api, svc)
	owned := func(c *gin.Context) bool {
		if !isLoopbackRequest(c.Request) {
			c.JSON(403, gin.H{"code": 403, "reason": "forbidden", "msg": "编辑入口只接受本机界面请求"})
			return false
		}
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return false
		}
		c.Set("agentUserId", user.ID)
		if _, err := svc.UserAssistantProject(user.ID, c.Param("canvasId")); err != nil {
			c.JSON(404, gin.H{"code": 404, "reason": "project_not_found", "msg": "工程不存在或不属于当前工作区"})
			return false
		}
		hostCall := isAssistantHostRequest(c, svc)
		if c.GetHeader("X-Beeftv-Client") != "" || !hostCall {
			if !requireTrustedDesktopWritePrincipal(c, "剪辑入口需要受信任的桌面界面") {
				return false
			}
		}
		if c.GetHeader(assistantHostTokenHeader) != "" && !hostCall {
			c.JSON(403, gin.H{"code": 403, "reason": "invalid_host_token", "msg": "助手宿主凭据无效"})
			return false
		}
		if turnID := c.GetHeader(assistantTurnHeader); turnID != "" || hostCall {
			if !hostCall {
				c.JSON(403, gin.H{"code": 403, "reason": "turn_identity_required", "msg": "轮次身份只能由内置助手出示"})
				return false
			}
			scope, active, err := svc.AssistantTurnScopeForHost(user.ID, turnID)
			if err != nil || !active || scope.CanvasID != c.Param("canvasId") {
				c.JSON(403, gin.H{"code": 403, "reason": "turn_scope_mismatch", "msg": "助手轮次与当前项目不匹配"})
				return false
			}
			if editID := c.Param("editId"); editID != "" &&
				((scope.EditID != "" && scope.EditID != editID) ||
					(scope.EditID == "" && strings.HasPrefix(editID, "edit_tl_"))) {
				c.JSON(403, gin.H{"code": 403, "reason": "turn_edit_mismatch", "msg": "助手轮次只允许访问发起时选中的时间线"})
				return false
			}
			c.Set("boundAssistantEditId", scope.EditID)
		}
		return true
	}
	call := func(c *gin.Context, method, route string, body []byte) {
		if host == nil {
			c.JSON(503, gin.H{"code": 503, "reason": "edit_host_unavailable", "msg": "编辑运行端未安装"})
			return
		}
		data, status, err := host.Call(c.Request.Context(), method, route, body)
		if err != nil {
			c.JSON(status, gin.H{"code": status, "reason": "edit_host_unavailable", "msg": err.Error()})
			return
		}
		c.Data(status, "application/json", data)
	}
	api.GET("/edit-projects/wechat-channels/status", func(c *gin.Context) {
		if !isLoopbackRequest(c.Request) {
			c.JSON(403, gin.H{"code": 403, "reason": "forbidden", "msg": "仅接受本机界面请求"})
			return
		}
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		if !requireTrustedDesktopWritePrincipal(c, "读取视频号配置需要受信任的桌面界面") {
			return
		}
		call(c, http.MethodGet, "/wechat-channels/status", nil)
	})
	api.POST("/edit-projects/wechat-channels/credentials", func(c *gin.Context) {
		if !isLoopbackRequest(c.Request) {
			c.JSON(403, gin.H{"code": 403, "reason": "forbidden", "msg": "仅接受本机界面请求"})
			return
		}
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		if !requireTrustedDesktopWritePrincipal(c, "保存视频号密钥需要受信任的桌面界面") {
			return
		}
		body, err := io.ReadAll(io.LimitReader(c.Request.Body, (16<<10)+1))
		if err != nil || len(body) > 16<<10 {
			c.JSON(413, gin.H{"code": 413, "msg": "请求过大"})
			return
		}
		call(c, http.MethodPost, "/wechat-channels/credentials", body)
	})
	api.POST("/edit-projects/:canvasId/open", func(c *gin.Context) {
		if !owned(c) {
			return
		}
		if isAssistantHostRequest(c, svc) {
			c.JSON(403, gin.H{"code": 403, "reason": "trusted_ui_required", "msg": "打开时间线需要桌面界面"})
			return
		}
		var payload struct {
			ParentOrigin string `json:"parentOrigin"`
			Theme        string `json:"theme"`
			TimelineID   string `json:"timelineId"`
			Native       bool   `json:"native"`
		}
		if c.ShouldBindJSON(&payload) != nil {
			c.JSON(400, gin.H{"code": 400, "msg": "缺少编辑页来源"})
			return
		}
		isWailsOrigin := func(v string) bool {
			return v == "wails://wails" || v == "wails://wails/" || v == "wails://" || v == "wails:" || v == "wails://wails.localhost" || v == "wails://wails.localhost/" || v == "null"
		}
		if httptransport.DesktopAuthenticated(c.Request) && (payload.ParentOrigin == "" || isWailsOrigin(payload.ParentOrigin)) {
			payload.ParentOrigin = "wails://wails"
		}
		if origin := c.GetHeader("Origin"); origin != "" && payload.ParentOrigin != origin {
			if !(httptransport.DesktopAuthenticated(c.Request) && payload.ParentOrigin == "wails://wails" && isWailsOrigin(origin)) {
				c.JSON(403, gin.H{"code": 403, "msg": "编辑页来源不匹配"})
				return
			}
		}
		if payload.Theme != "light" {
			payload.Theme = "dark"
		}
		body, _ := json.Marshal(gin.H{"projectId": c.Param("canvasId"), "parentOrigin": payload.ParentOrigin, "theme": payload.Theme, "timelineId": payload.TimelineID, "native": payload.Native})
		call(c, http.MethodPost, "/open", body)
	})
	timeline := func(action string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if !owned(c) {
				return
			}
			if isAssistantHostRequest(c, svc) {
				c.JSON(403, gin.H{"code": 403, "reason": "trusted_ui_required", "msg": "管理时间线需要桌面界面"})
				return
			}
			var input struct {
				Title       *string `json:"title"`
				OperationID string  `json:"operationId"`
			}
			if c.Request.Method == http.MethodPost || c.Request.Method == http.MethodPatch {
				c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10)
				if c.ShouldBindJSON(&input) != nil {
					c.JSON(400, gin.H{"code": 400, "msg": "时间线请求无效"})
					return
				}
			}
			payload := gin.H{"projectId": c.Param("canvasId"), "timelineId": c.Param("timelineId"), "action": action, "operationId": input.OperationID}
			if input.Title != nil {
				payload["title"] = *input.Title
			}
			body, _ := json.Marshal(payload)
			call(c, http.MethodPost, "/timelines", body)
		}
	}
	api.GET("/edit-projects/:canvasId/timelines", timeline("list"))
	api.POST("/edit-projects/:canvasId/timelines", timeline("create"))
	api.PATCH("/edit-projects/:canvasId/timelines/:timelineId", timeline("rename"))
	api.DELETE("/edit-projects/:canvasId/timelines/:timelineId", timeline("archive"))
	api.POST("/edit-projects/:canvasId/production", func(c *gin.Context) {
		if !owned(c) {
			return
		}
		payload := gin.H{"projectId": c.Param("canvasId")}
		if isAssistantHostRequest(c, svc) {
			if editID := c.GetString("boundAssistantEditId"); editID != "" {
				payload["editId"] = editID
			} else {
				payload["timelineId"] = "main"
			}
		}
		body, _ := json.Marshal(payload)
		call(c, http.MethodPost, "/production/open", body)
	})
	api.Any("/edit-projects/:canvasId/edits/:editId/*action", func(c *gin.Context) {
		if !owned(c) {
			return
		}
		action := c.Param("action")
		candidatePath, candidatePathOK := strings.CutPrefix(action, "/hyperframes/candidates/")
		candidateID, previewSuffix := strings.CutSuffix(candidatePath, "/preview")
		previewFile := (c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead) &&
			candidatePathOK && previewSuffix && hyperframesCandidateIDPattern.MatchString(candidateID)
		if previewFile && isAssistantHostRequest(c, svc) {
			c.JSON(403, gin.H{"code": 403, "reason": "forbidden", "msg": "候选小样播放需要受信任的桌面界面"})
			return
		}
		if action == "/hyperframes/preview" && c.Request.Method == http.MethodPost && !isAssistantHostRequest(c, svc) {
			c.JSON(403, gin.H{"code": 403, "reason": "turn_identity_required", "msg": "生成候选小样需要当前工程的助手轮次"})
			return
		}
		if host == nil {
			c.JSON(503, gin.H{"code": 503, "reason": "edit_host_unavailable", "msg": "编辑运行端未安装"})
			return
		}
		if previewFile {
			route := "/edits/" + url.PathEscape(c.Param("editId")) + action + "?projectId=" + url.QueryEscape(c.Param("canvasId"))
			response, err := host.OpenPlayback(c.Request.Context(), c.Request.Method, route, c.GetHeader("Range"))
			if err != nil {
				c.JSON(503, gin.H{"code": 503, "reason": "edit_host_unavailable", "msg": err.Error()})
				return
			}
			defer response.Body.Close()
			headers := map[string]string{"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
			for _, name := range []string{"Accept-Ranges", "Content-Range"} {
				if value := response.Header.Get(name); value != "" {
					headers[name] = value
				}
			}
			c.DataFromReader(response.StatusCode, response.ContentLength, response.Header.Get("Content-Type"), response.Body, headers)
			return
		}
		if action == "/inspect-import" && c.Request.Method == http.MethodPost {
			if isAssistantHostRequest(c, svc) {
				c.JSON(403, gin.H{"code": 403, "reason": "trusted_ui_required", "msg": "导入文件需要本机桌面界面"})
				return
			}
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4<<10)
			var input struct {
				ResourceID string `json:"resourceId"`
			}
			if c.ShouldBindJSON(&input) != nil || input.ResourceID == "" {
				c.JSON(400, gin.H{"code": 400, "msg": "缺少要识别的素材"})
				return
			}
			data, status, err := svc.InspectEditingImport(c.Request.Context(), c.GetString("agentUserId"), c.Param("canvasId"), c.Param("editId"), input.ResourceID, host)
			if err != nil {
				c.JSON(status, gin.H{"code": status, "reason": "media_inspect_failed", "msg": err.Error()})
				return
			}
			c.Data(status, "application/json", data)
			return
		}
		if action == "/assets/import-local" {
			c.JSON(403, gin.H{"code": 403, "reason": "forbidden", "msg": "原生素材复制只允许内置剪辑引擎调用"})
			return
		}
		if c.Request.Method == http.MethodPost && (c.Param("action") == "/assets/import" || c.Param("action") == "/hypit/assets/import") {
			var payload app.ImportEditingAssetRequest
			if c.ShouldBindJSON(&payload) != nil {
				c.JSON(400, gin.H{"code": 400, "msg": "素材导入请求无效"})
				return
			}
			importer := svc.ImportEditingAsset
			if c.Param("action") == "/hypit/assets/import" {
				importer = svc.ImportHypitAsset
			}
			data, status, err := importer(c.Request.Context(), c.GetString("agentUserId"), c.Param("canvasId"), c.Param("editId"), payload, host)
			if err != nil {
				c.JSON(status, gin.H{"code": status, "reason": "asset_import_failed", "msg": err.Error()})
				return
			}
			c.Data(status, "application/json", data)
			return
		}
		if c.Request.Method == http.MethodPost && c.Param("action") == "/transcribe" {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
			var input app.AssistantEditMediaRequest
			if c.ShouldBindJSON(&input) != nil || input.File == "" {
				fail(c, 400, app.BadAuthRequest("转写请求无效"))
				return
			}
			policy, available := loadRuntimePolicy(c, svc)
			if !available || !enforceRateLimit(c, "timeline-ts:"+c.GetString("agentUserId"), policy.Request.TaskCreatePerMinute, time.Minute) {
				return
			}
			task, media, err := svc.AssistantTranscribeEditMedia(c.Request.Context(), c.GetString("agentUserId"), c.Param("canvasId"), c.Param("editId"), input, host)
			if err != nil {
				failService(c, err)
				return
			}
			ok(c, gin.H{"taskId": task.ID, "status": task.Status, "stage": task.Stage, "progress": task.Progress, "media": media})
			return
		}
		if c.Request.Method == http.MethodGet && strings.HasPrefix(c.Param("action"), "/exports/") && strings.HasSuffix(c.Param("action"), "/file") {
			route := "/edits/" + url.PathEscape(c.Param("editId")) + c.Param("action") + "?projectId=" + url.QueryEscape(c.Param("canvasId"))
			response, err := host.OpenStream(c.Request.Context(), http.MethodGet, route, nil, nil)
			if err != nil {
				c.JSON(503, gin.H{"code": 503, "msg": err.Error()})
				return
			}
			defer response.Body.Close()
			c.DataFromReader(response.StatusCode, response.ContentLength, response.Header.Get("Content-Type"), response.Body, map[string]string{"Cache-Control": "no-store"})
			return
		}
		// The runtime verifies edit -> canvas ownership again before dispatching any action.
		body, err := io.ReadAll(io.LimitReader(c.Request.Body, (32<<20)+1))
		if err != nil || len(body) > 32<<20 {
			c.JSON(413, gin.H{"code": 413, "msg": "编辑请求过大"})
			return
		}
		if c.Param("action") == "/promote" {
			var input map[string]json.RawMessage
			if json.Unmarshal(body, &input) != nil || input == nil {
				c.JSON(400, gin.H{"code": 400, "msg": "候选提交无效"})
				return
			}
			if _, override := input["expectedRevision"]; override && c.GetHeader(assistantTurnHeader) != "" {
				c.JSON(403, gin.H{"code": 403, "reason": "candidate_review_required", "msg": "已变化的工程请在制作任务中选择加入"})
				return
			}
			if _, replace := input["replaceTimeline"]; replace && !isAssistantHostRequest(c, svc) {
				c.JSON(403, gin.H{"code": 403, "reason": "candidate_review_required", "msg": "请从导演的待审版本确认应用整条 Vlog"})
				return
			}
			actor := "person"
			if c.GetHeader(assistantTurnHeader) != "" {
				actor = "agent"
			}
			input["actor"], _ = json.Marshal(actor)
			body, _ = json.Marshal(input)
		}
		route := "/edits/" + url.PathEscape(c.Param("editId")) + c.Param("action") + "?projectId=" + url.QueryEscape(c.Param("canvasId"))
		call(c, c.Request.Method, route, body)
	})
}
