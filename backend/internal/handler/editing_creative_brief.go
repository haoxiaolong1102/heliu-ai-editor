package handler

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"infinite-canvas/backend/internal/app"
)

type creativeBriefWrite struct {
	ExpectedRevision *int64             `json:"expectedRevision"`
	Brief            *app.CreativeBrief `json:"brief"`
	Confirm          bool               `json:"confirm"`
}

func registerEditingCreativeBriefRoutes(api gin.IRouter, svc *app.Service, owner func(*gin.Context) (string, bool)) {
	const path = "/editing-projects/:projectId/creative-brief"
	api.GET(path, func(c *gin.Context) {
		user, allowed := owner(c)
		if !allowed {
			return
		}
		state, err := svc.EditingCreativeBrief(user, c.Param("projectId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, state)
	})
	api.PUT(path, func(c *gin.Context) {
		user, allowed := owner(c)
		if !allowed {
			return
		}
		if c.GetHeader(assistantHostTokenHeader) != "" || c.GetHeader(assistantTurnHeader) != "" {
			failService(c, app.Forbidden("请在剪辑界面保存或确认策划"))
			return
		}
		input, valid := readCreativeBriefWrite(c)
		if valid {
			writeCreativeBrief(c, svc, user, "", input)
		}
	})
}

func registerAssistantCreativeBriefRoute(group *gin.RouterGroup, svc *app.Service) {
	group.POST("/creative-brief/draft", func(c *gin.Context) {
		user, scope, allowed := creatorScope(c, svc)
		if !allowed {
			return
		}
		turn := strings.TrimSpace(c.GetHeader(assistantTurnHeader))
		if scope == nil || !scope.CreativePlanning || turn == "" || !strings.HasPrefix(c.Param("projectId"), "cut_") {
			failService(c, app.Forbidden("只有当前工程的策划回合可以保存草稿"))
			return
		}
		input, valid := readCreativeBriefWrite(c)
		if valid {
			writeCreativeBrief(c, svc, user, turn, input)
		}
	})
}

func readCreativeBriefWrite(c *gin.Context) (creativeBriefWrite, bool) {
	var input creativeBriefWrite
	decoder := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil || input.ExpectedRevision == nil || decoder.Decode(new(any)) != io.EOF {
		failService(c, app.BadAuthRequest("策划内容或版本无效"))
		return input, false
	}
	return input, true
}

func writeCreativeBrief(c *gin.Context, svc *app.Service, user, turn string, input creativeBriefWrite) {
	state, err := svc.WriteEditingCreativeBrief(user, c.Param("projectId"), turn, *input.ExpectedRevision, input.Brief, input.Confirm)
	if err != nil {
		failService(c, err)
		return
	}
	ok(c, state)
}
