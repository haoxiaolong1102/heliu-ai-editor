package publiccrawl

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gocolly/colly/v2"
)

const douyinRecentDiscovery = "official_recent_listing"

var (
	douyinRecentPaths          = []string{"/htmlmap/newvideo_0_1", "/htmlmap/newvideo_0_2", "/htmlmap/newvideo_1_2"}
	errDouyinRecentUnavailable = errors.New("抖音公开最新视频目录暂未返回可读取的作品链接")
	douyinPetTitleTerms        = []string{
		"宠物", "萌宠", "养宠", "猫咪", "猫猫", "小猫", "养猫", "家猫", "狸花猫", "流浪猫",
		"小狗", "狗狗", "狗子", "土狗", "养狗", "遛狗", "毛孩子", "犬", "金毛", "边牧", "柯基", "拉布拉多",
		"仓鼠", "羊驼", "鹦鹉", "兔兔", "小兔", "龙猫", "刺猬",
	}
)

func lookupDouyinRecent(ctx context.Context, query string, client *http.Client) (Result, error) {
	sources, err := discoverDouyinRecent(ctx, query, client)
	coverage := Coverage{Platform: "douyin", Via: douyinRecentDiscovery, Returned: len(sources), Status: "partial"}
	switch {
	case errors.Is(err, errDouyinRecentUnavailable):
		coverage.Status = "unavailable"
		coverage.Reason = errDouyinRecentUnavailable.Error()
	case err != nil:
		return Result{}, err
	case len(sources) == 0:
		coverage.Status = "empty"
		coverage.Reason = "抖音公开最新视频目录本次采样未找到相关作品。"
	default:
		coverage.Reason = "这些是抖音站内公开目录的候选作品，作者、互动和作品内容尚未核验。"
	}
	if sources == nil {
		sources = []Source{}
	}
	return Result{
		Provider: "douyin_recent_listing", Sources: sources, Coverage: []Coverage{coverage}, Untrusted: true,
		Citation: "候选链接和标题均来自抖音站内最新作品目录。有限采样不代表全站热度或账号推荐。",
	}, nil
}

func discoverDouyinRecent(ctx context.Context, query string, client *http.Client) ([]Source, error) {
	query = strings.TrimSpace(query)
	if query == "" || utf8.RuneCountInString(query) > 100 || strings.Contains(query, "://") {
		return nil, ErrInvalidInput
	}
	deadline, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	transport := &douyinRecentTransport{upstream: client.Transport, ctx: deadline}
	collector := colly.NewCollector(colly.StdlibContext(deadline), colly.UserAgent(userAgent), colly.AllowedDomains(douyinHost),
		colly.MaxRequests(uint32(len(douyinRecentPaths))), colly.MaxBodySize(2<<20))
	collector.IgnoreRobotsTxt = false
	collector.SetClient(&http.Client{
		Transport: transport,
		Timeout:   client.Timeout,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	})

	type listingMatch struct {
		source Source
		score  int
	}
	var matches []listingMatch
	listed := make(map[string]struct{})
	collector.OnHTML("a[href]", func(element *colly.HTMLElement) {
		id := douyinWorkID(element.Request.AbsoluteURL(element.Attr("href")))
		title := cleanText(element.Text, 180)
		if id == "" || title == "" {
			return
		}
		if _, seen := listed[id]; seen {
			return
		}
		listed[id] = struct{}{}
		if score := rankDouyinRecent(query, title); score > 0 {
			matches = append(matches, listingMatch{score: score, source: Source{
				URL: "https://" + douyinHost + "/video/" + id, Title: title,
				Platform: "douyin", Discovery: douyinRecentDiscovery,
			}})
		}
	})
	for _, path := range douyinRecentPaths {
		if deadline.Err() != nil || transport.stopped {
			break
		}
		if err := collector.Visit("https://" + douyinHost + path); errors.Is(err, colly.ErrRobotsTxtBlocked) {
			break
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(listed) == 0 {
		return nil, errDouyinRecentUnavailable
	}
	slices.SortStableFunc(matches, func(a, b listingMatch) int { return b.score - a.score })
	sources := make([]Source, 0, min(maxWorks, len(matches)))
	for _, item := range matches[:min(maxWorks, len(matches))] {
		sources = append(sources, item.source)
	}
	return sources, nil
}

// These titles describe candidates only. Media/metrics are never inferred
// from the directory. Exclude explicitly labeled fictional videos.
func rankDouyinRecent(query, title string) int {
	title = strings.ToLower(title)
	for _, label := range []string{"原创动画", "ai仿真人", "ai生成", "ai制作", "ai 创作", "ai 制作", "ai创作", "ai短剧", "热门短剧", "#短剧"} {
		if strings.Contains(title, label) {
			return 0
		}
	}
	query = strings.ToLower(query)
	if strings.Contains(query, "宠物") || strings.Contains(query, "萌宠") || strings.Contains(query, "pet") {
		animal := false
		for _, term := range douyinPetTitleTerms {
			if strings.Contains(title, term) {
				animal = true
				break
			}
		}
		if !animal {
			return 0
		}
	}
	score := rankTopic(query, title)
	if strings.Contains(title, "萌宠") && (strings.Contains(query, "萌宠") || strings.Contains(query, "宠物")) {
		score += 2
	}
	if score > 0 && strings.Contains(query, "日常") {
		for _, label := range []string{"责令整改", "评论区领", "新客优惠"} {
			if strings.Contains(title, label) {
				return 0
			}
		}
		for _, label := range []string{"假装", "摆拍", "萌宠好物", "直播间"} {
			if strings.Contains(title, label) {
				return max(1, score/2)
			}
		}
	}
	return score
}

type douyinRecentTransport struct {
	upstream http.RoundTripper
	ctx      context.Context
	stopped  bool
}

func (t *douyinRecentTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	u := req.URL
	robots := u.Path == "/robots.txt"
	if req.Method != http.MethodGet || u.Scheme != "https" || u.Host != douyinHost || u.User != nil ||
		u.RawPath != "" || u.RawQuery != "" || (!robots && !slices.Contains(douyinRecentPaths, u.Path)) {
		return nil, ErrInvalidInput
	}
	upstream := t.upstream
	if upstream == nil {
		upstream = http.DefaultTransport
	}
	// Colly's robots check makes its own request outside the visit context.
	if robots {
		req = req.WithContext(t.ctx)
	}
	resp, err := upstream.RoundTrip(req)
	if err != nil {
		t.stopped = robots
		return nil, err
	}
	if !robots {
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
			t.stopped = true
		}
		return resp, nil
	}
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return resp, nil
	}
	const robotsLimit = 128 << 10
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, robotsLimit+1))
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || readErr != nil || len(body) > robotsLimit ||
		bytes.HasPrefix(bytes.TrimSpace(body), []byte("<")) {
		t.stopped = true
		return nil, errRobotsUnavailable
	}
	resp.Body = io.NopCloser(bytes.NewReader(body))
	return resp, nil
}
