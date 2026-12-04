package app

import (
	"encoding/json"
	"errors"
	"math"
	"net"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/net/idna"
	"gorm.io/gorm"
	"infinite-canvas/backend/internal/kernel"
	"infinite-canvas/backend/internal/model"
	"infinite-canvas/backend/internal/outbound"
	"infinite-canvas/backend/internal/repository"
)

type CreativeBrief struct {
	Title        string                   `json:"title"`
	Audience     string                   `json:"audience"`
	Platform     string                   `json:"platform"`
	Hook         string                   `json:"hook"`
	Script       string                   `json:"script"`
	Shots        []CreativeBriefShot      `json:"shots"`
	References   []CreativeBriefReference `json:"references"`
	ResearchNote string                   `json:"researchNote,omitempty"`
}

type CreativeBriefShot struct {
	ID          string  `json:"id"`
	Description string  `json:"description"`
	Duration    float64 `json:"duration"`
	Shooting    string  `json:"shooting"`
	Fallback    string  `json:"fallback"`
}

type CreativeBriefReference struct {
	URL             string   `json:"url"`
	Title           string   `json:"title"`
	Observation     string   `json:"observation"`
	Access          string   `json:"access"`
	ObservedAt      string   `json:"observedAt,omitempty"`
	PublishedAt     string   `json:"publishedAt,omitempty"`
	Platform        string   `json:"platform,omitempty"`
	Discovery       string   `json:"discovery,omitempty"`
	Creator         string   `json:"creator,omitempty"`
	DurationSeconds *float64 `json:"durationSeconds,omitempty"`
	ViewCount       *int64   `json:"viewCount,omitempty"`
	LikeCount       *int64   `json:"likeCount,omitempty"`
}

type CreativeBriefState struct {
	Revision          int64          `json:"revision"`
	Brief             *CreativeBrief `json:"brief"`
	ConfirmedRevision int64          `json:"confirmedRevision"`
	ConfirmedBrief    *CreativeBrief `json:"confirmedBrief"`
}

var creativeShotID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)
var browserNumericHostLabel = regexp.MustCompile(`^(?:[0-9]+|0x[0-9a-f]*)$`)

func (s *Service) EditingCreativeBrief(userID, projectID string) (*CreativeBriefState, error) {
	item, err := s.UserEditingProject(userID, projectID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NotFound("剪辑工程不存在")
	}
	if err != nil {
		return nil, err
	}
	return decodeCreativeBrief(item)
}

// Passing an assistant turn restricts this operation to a draft write, even if
// a caller tries to reuse the service method to confirm the result.
func (s *Service) WriteEditingCreativeBrief(userID, projectID, turnID string, expected int64, draft *CreativeBrief, confirm bool) (*CreativeBriefState, error) {
	if expected < 0 || expected >= math.MaxInt32 || confirm == (draft != nil) || confirm && expected == 0 {
		return nil, kernel.BadAuthRequest("必须提交草稿或确认指定版本")
	}
	var guard func(*gorm.DB) error
	if turnID != "" {
		scope, found, err := s.AssistantTurnScopeForHost(userID, turnID)
		if err != nil {
			return nil, err
		}
		if confirm || !found || !scope.CreativePlanning || scope.CanvasID != projectID {
			return nil, kernel.Forbidden("只有当前工程的策划回合可以保存草稿")
		}
		guard = func(tx *gorm.DB) error {
			if err := s.VerifyOpenAssistantTurnInTx(tx, userID, turnID, projectID); err != nil {
				return kernel.Forbidden("当前策划回合已经结束")
			}
			return nil
		}
	}
	var raw []byte
	if draft != nil {
		if err := validateCreativeBrief(draft); err != nil {
			return nil, err
		}
		var err error
		raw, err = json.Marshal(draft)
		if err != nil {
			return nil, err
		}
	}
	item, err := s.repo.WriteEditingCreativeBrief(userID, projectID, expected, string(raw), confirm, guard)
	if errors.Is(err, repository.ErrCreativeBriefConflict) {
		return nil, CreativeBriefConflict()
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NotFound("剪辑工程不存在")
	}
	if err != nil {
		return nil, err
	}
	return decodeCreativeBrief(item)
}

func CreativeBriefConflict() *AppError {
	return &AppError{Status: 409, Reason: "creative_brief_conflict", Message: "策划已有新版本，请刷新后继续"}
}

func decodeCreativeBrief(item *model.EditingProject) (*CreativeBriefState, error) {
	state := &CreativeBriefState{Revision: item.CreativeBriefRevision, ConfirmedRevision: item.CreativeBriefConfirmedRevision}
	if item.CreativeBriefRevision > 0 {
		if err := json.Unmarshal([]byte(item.CreativeBriefDraft), &state.Brief); err != nil || state.Brief == nil {
			return nil, errors.New("cannot decode saved creative brief draft")
		}
	}
	if item.CreativeBriefConfirmedRevision > 0 {
		if err := json.Unmarshal([]byte(item.CreativeBriefConfirmed), &state.ConfirmedBrief); err != nil || state.ConfirmedBrief == nil {
			return nil, errors.New("cannot decode confirmed creative brief")
		}
	}
	return state, nil
}

func validateCreativeBrief(brief *CreativeBrief) error {
	if !creativeText(brief.Title, 150, true) || !creativeText(brief.Audience, 200, true) || !creativeText(brief.Platform, 80, true) ||
		!creativeText(brief.Hook, 800, true) || !creativeText(brief.Script, 12000, true) || !creativeText(brief.ResearchNote, 2000, false) {
		return kernel.BadAuthRequest("策划标题、受众、平台、开头和文案必填，且不能超过长度限制")
	}
	if len(brief.Shots) < 1 || len(brief.Shots) > 30 || len(brief.References) > 16 {
		return kernel.BadAuthRequest("拍摄单需要 1 至 30 个镜头，最多附带 16 条案例")
	}
	shotIDs := make(map[string]bool, len(brief.Shots))
	for _, shot := range brief.Shots {
		if !creativeShotID.MatchString(shot.ID) || shotIDs[shot.ID] || math.IsNaN(shot.Duration) || math.IsInf(shot.Duration, 0) ||
			shot.Duration < 0.1 || shot.Duration > 180 || !creativeText(shot.Description, 800, true) ||
			!creativeText(shot.Shooting, 800, true) || !creativeText(shot.Fallback, 800, false) {
			return kernel.BadAuthRequest("拍摄镜头需要唯一编号、正数时长、拍摄内容与拍摄提示")
		}
		shotIDs[shot.ID] = true
	}
	if brief.References == nil {
		brief.References = []CreativeBriefReference{}
	}
	sourceURLs := make(map[string]bool, len(brief.References))
	for i := range brief.References {
		source := &brief.References[i]
		canonical := creativeReferenceURL(source.URL)
		if canonical == "" || !creativeText(source.Title, 300, true) || !creativeText(source.Observation, 1500, true) ||
			!creativeDate(source.ObservedAt) || !creativeDate(source.PublishedAt) {
			return kernel.BadAuthRequest("引用案例需要公开地址、标题、观察结果和有效日期")
		}
		switch source.Access {
		case "metadata", "article", "video":
		default:
			return kernel.BadAuthRequest("引用案例的访问证据类型无效")
		}
		if !creativeText(source.Platform, 32, false) || !creativeText(source.Creator, 300, false) ||
			(source.Discovery != "" && source.Discovery != "platform_search" && source.Discovery != "public_web_index" && source.Discovery != "direct_crawl" && source.Discovery != "official_embed") ||
			(source.DurationSeconds != nil && (math.IsNaN(*source.DurationSeconds) || math.IsInf(*source.DurationSeconds, 0) || *source.DurationSeconds < 0)) ||
			(source.ViewCount != nil && *source.ViewCount < 0) ||
			(source.LikeCount != nil && *source.LikeCount < 0) {
			return kernel.BadAuthRequest("引用案例的作品信息无效")
		}
		if sourceURLs[canonical] {
			return kernel.BadAuthRequest("引用案例的地址不能重复")
		}
		source.URL = canonical
		sourceURLs[canonical] = true
	}
	return nil
}

func creativeReferenceURL(raw string) string {
	parsed, err := outbound.ParsePublicURL(raw)
	if err != nil {
		return ""
	}
	host := strings.TrimSuffix(strings.ToLower(parsed.Hostname()), ".")
	if net.ParseIP(host) == nil {
		// Browsers accept unusual IPv4 spellings and Unicode label separators.
		// Keep those and local network names out of clickable archived references.
		ascii, err := idna.Lookup.ToASCII(host)
		label := ascii[strings.LastIndex(ascii, ".")+1:]
		if err != nil || label == ascii || label == "local" || label == "localhost" || label == "internal" || browserNumericHostLabel.MatchString(label) {
			return ""
		}
	}
	query, err := url.ParseQuery(parsed.RawQuery)
	if err != nil {
		return ""
	}
	for key := range query {
		switch strings.ToLower(key) {
		case "access_token", "api_key", "apikey", "authorization", "cookie", "key", "secret", "sessionid", "sig", "signature", "token", "x-amz-credential", "x-amz-signature", "x-goog-signature":
			return ""
		}
	}
	parsed.Fragment = ""
	return parsed.String()
}

func creativeText(value string, max int, required bool) bool {
	return (!required || strings.TrimSpace(value) != "") && utf8.RuneCountInString(value) <= max
}

func creativeDate(value string) bool {
	if value == "" {
		return true
	}
	if _, err := time.Parse(time.RFC3339, value); err == nil {
		return true
	}
	_, err := time.Parse(time.DateOnly, value)
	return err == nil
}
