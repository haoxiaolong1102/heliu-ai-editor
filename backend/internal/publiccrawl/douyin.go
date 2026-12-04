package publiccrawl

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

const (
	douyinHost  = "www.douyin.com"
	douyinAPI   = "open.douyin.com"
	douyinEmbed = "/api/douyin/v1/video/get_iframe_by_video"
)

var douyinWorkPath = regexp.MustCompile(`^/video/([0-9]{19})/?$`)

func douyinWorkID(raw string) string {
	if len(raw) > 2048 {
		return ""
	}
	value, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || value.Scheme != "https" || !strings.EqualFold(value.Host, douyinHost) ||
		value.User != nil || value.RawPath != "" {
		return ""
	}
	match := douyinWorkPath.FindStringSubmatch(value.Path)
	if len(match) != 2 {
		return ""
	}
	return match[1]
}

// The documented embed endpoint verifies a known work's title and public
// status. It does not return account or engagement fields.
func lookupDouyin(ctx context.Context, urls []string, query string, client *http.Client) (Result, error) {
	if len(urls) == 0 {
		return lookupDouyinRecent(ctx, query, client)
	}
	works := make([]string, 0, len(urls))
	for _, raw := range urls {
		id := douyinWorkID(raw)
		if id == "" {
			return Result{}, ErrInvalidInput
		}
		if !slices.Contains(works, id) {
			works = append(works, id)
		}
	}

	result := Result{
		Provider:  "douyin_open_platform",
		Sources:   []Source{},
		Coverage:  []Coverage{{Platform: "douyin", Status: "unavailable", Via: "official_embed"}},
		Citation:  "抖音开放平台核验公开作品原始标题和链接；该接口不提供作者、互动量或视频内容。",
		Untrusted: true,
	}
	coverage := &result.Coverage[0]
	deadline, cancel := context.WithTimeout(ctx, 16*time.Second)
	defer cancel()
	transport := &http.Client{
		Timeout:   client.Timeout,
		Transport: client.Transport,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	for _, id := range works {
		if deadline.Err() != nil {
			break
		}
		title, stop := lookupDouyinTitle(deadline, transport, id)
		if title != "" {
			result.Sources = append(result.Sources, Source{
				Title: title, URL: "https://" + douyinHost + "/video/" + id,
				Platform: "douyin", Discovery: "official_embed",
			})
		}
		if stop {
			break
		}
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	coverage.Returned = len(result.Sources)
	switch {
	case coverage.Returned == len(works):
		coverage.Status = "ok"
	case coverage.Returned > 0:
		coverage.Status = "partial"
		coverage.Reason = fmt.Sprintf("其余 %d 条链接未能核验公开标题。", len(works)-coverage.Returned)
	default:
		coverage.Reason = "抖音开放平台未返回可核验的公开作品标题。"
	}
	return result, nil
}

func lookupDouyinTitle(ctx context.Context, client *http.Client, id string) (title string, stop bool) {
	endpoint := url.URL{
		Scheme: "https", Host: douyinAPI, Path: douyinEmbed,
		RawQuery: url.Values{"video_id": {id}}.Encode(),
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint.String(), nil)
	if err != nil {
		return "", true
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", userAgent)
	response, err := client.Do(request)
	if err != nil {
		return "", false
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusTooManyRequests, http.StatusForbidden, http.StatusUnauthorized:
		return "", true
	case http.StatusOK:
	default:
		return "", false
	}

	const limit = 32 << 10
	body, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || len(body) > limit {
		return "", false
	}
	var output struct {
		ErrNo *int `json:"err_no"`
		Data  struct {
			Title string `json:"video_title"`
		} `json:"data"`
	}
	if json.Unmarshal(body, &output) != nil || output.ErrNo == nil || *output.ErrNo != 0 {
		return "", false
	}
	return cleanText(output.Data.Title, 180), false
}
