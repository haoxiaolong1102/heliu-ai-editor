// Package publiccrawl reads public work pages with a locally embedded Colly collector.
package publiccrawl

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gocolly/colly/v2"

	"infinite-canvas/backend/internal/outbound"
)

const (
	bilibiliHost = "www.bilibili.com"
	bilibiliBase = "https://" + bilibiliHost
	animalPage   = bilibiliBase + "/c/animal/"
	userAgent    = "MengyangPublicResearch/1.0"
	maxWorks     = 6
	maxBody      = 1 << 20
)

var (
	ErrInvalidInput      = errors.New("请输入简短的宠物主题，或 1–6 个同一平台的公开作品链接")
	errRobotsUnavailable = errors.New("无法读取站点 robots.txt")
	workPath             = regexp.MustCompile(`^/video/(BV[A-Za-z0-9]{10}|av[0-9]{1,16})/?$`)
	initialState         = regexp.MustCompile(`window\.__INITIAL_STATE__\s*=\s*`)
	animalTerms          = []string{"猫", "狗", "犬", "宠物", "小宠", "兔", "仓鼠", "鹦鹉", "龙猫", "刺猬", "柯基", "边牧", "金毛", "小泰迪", "柴犬", "布偶", "英短", "二哈", "哈士奇"}
	queryTerms           = []string{"中华田园犬", "田园犬", "小土狗", "小狗", "幼犬", "狗", "犬", "猫", "兔", "仓鼠", "鹦鹉", "边牧", "金毛", "柯基", "开饭", "喂食", "吃饭", "遛狗", "散步", "日常", "陪伴", "救助", "训练", "Vlog"}
)

type Input struct {
	Platform string   `json:"platform,omitempty"`
	URLs     []string `json:"urls,omitempty"`
	Query    string   `json:"query,omitempty"`
	Desktop  bool     `json:"-"`
}

type Source struct {
	Title           string `json:"title"`
	URL             string `json:"url"`
	Platform        string `json:"platform"`
	Discovery       string `json:"discovery"`
	Creator         string `json:"creator,omitempty"`
	Excerpt         string `json:"excerpt,omitempty"`
	PublishedDate   string `json:"publishedDate,omitempty"`
	DurationSeconds *int64 `json:"durationSeconds,omitempty"`
	ViewCount       *int64 `json:"viewCount,omitempty"`
	LikeCount       *int64 `json:"likeCount,omitempty"`
}

type Coverage struct {
	Platform string `json:"platform"`
	Status   string `json:"status"`
	Returned int    `json:"returned"`
	Via      string `json:"via"`
	Reason   string `json:"reason,omitempty"`
}

type Result struct {
	Provider  string     `json:"provider"`
	Sources   []Source   `json:"sources"`
	Coverage  []Coverage `json:"coverage"`
	Citation  string     `json:"citation"`
	Untrusted bool       `json:"untrusted"`
}

type candidate struct {
	url   string
	score int
}

type workMetadata struct {
	BVID     string `json:"bvid"`
	AID      int64  `json:"aid"`
	Title    string `json:"title"`
	Desc     string `json:"desc"`
	Duration *int64 `json:"duration"`
	Pubdate  int64  `json:"pubdate"`
	Owner    struct {
		Name string `json:"name"`
	} `json:"owner"`
	Stat struct {
		View *int64 `json:"view"`
		Like *int64 `json:"like"`
	} `json:"stat"`
}

// Crawl reads public work data within the selected platform's supported routes.
func Crawl(ctx context.Context, input Input) (Result, error) {
	client := outbound.PublicHTTPClient(6 * time.Second)
	if input.Desktop {
		client = outbound.DesktopPublicHTTPClient(6 * time.Second)
	}
	return crawl(ctx, input, client)
}

func crawl(ctx context.Context, input Input, client *http.Client) (Result, error) {
	query := strings.TrimSpace(input.Query)
	if len(input.URLs) > maxWorks || utf8.RuneCountInString(query) > 100 ||
		(len(input.URLs) == 0 && query == "") || strings.Contains(query, "://") {
		return Result{}, ErrInvalidInput
	}
	platform := input.Platform
	if platform == "" {
		platform = "bilibili"
		if len(input.URLs) > 0 && douyinWorkID(input.URLs[0]) != "" {
			platform = "douyin"
		}
	}
	switch platform {
	case "bilibili":
		return crawlBilibili(ctx, input.URLs, query, client)
	case "douyin":
		return lookupDouyin(ctx, input.URLs, query, client)
	default:
		return Result{}, ErrInvalidInput
	}
}

func crawlBilibili(ctx context.Context, urls []string, query string, client *http.Client) (Result, error) {
	works := make([]string, 0, maxWorks)
	for _, raw := range urls {
		link := canonicalWork(raw)
		if link == "" {
			return Result{}, ErrInvalidInput
		}
		if !slices.Contains(works, link) {
			works = append(works, link)
		}
	}

	crawlCtx, cancel := context.WithTimeout(ctx, 16*time.Second)
	defer cancel()
	collector := colly.NewCollector(colly.StdlibContext(crawlCtx), colly.UserAgent(userAgent),
		colly.AllowedDomains(bilibiliHost), colly.MaxBodySize(maxBody), colly.MaxRequests(maxWorks+1))
	collector.IgnoreRobotsTxt = false
	collector.SetClient(&http.Client{
		Timeout:   client.Timeout,
		Transport: crawlTransport{upstream: client.Transport, ctx: crawlCtx},
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	})
	if err := collector.Limit(&colly.LimitRule{DomainGlob: bilibiliHost, Parallelism: 1, Delay: 350 * time.Millisecond}); err != nil {
		return Result{}, err
	}

	result := Result{Provider: "colly", Sources: []Source{}, Untrusted: true,
		Citation: "直接读取 B 站公开作品页的标题及可见数据。播放、点赞只表示公开互动；未观看作品，无法判断具体画面、声音或完播率。"}
	coverage := Coverage{Platform: "bilibili", Via: "direct_crawl"}
	cards := map[string]candidate{}
	var ordered []candidate
	collector.OnHTML("a[href]", func(element *colly.HTMLElement) {
		if element.Request.URL.String() != animalPage || element.DOM.HasClass("bili-cover-card") {
			return
		}
		link := canonicalWork(element.Request.AbsoluteURL(element.Attr("href")))
		title := cleanText(element.Text, 180)
		if _, already := cards[link]; link == "" || title == "" || already {
			return
		}
		entry := candidate{url: link, score: rankTopic(query, title)}
		cards[link] = entry
		ordered = append(ordered, entry)
	})
	collector.OnResponse(func(response *colly.Response) {
		link := response.Request.URL.String()
		if canonicalWork(link) == "" {
			return
		}
		if source, ok := readWork(link, response.Body); ok {
			result.Sources = append(result.Sources, source)
		}
	})

	failures := 0
	robotsBlocked := false
	robotsUnavailable := false
	visit := func(link string) bool {
		if crawlCtx.Err() != nil || robotsUnavailable {
			return false
		}
		err := collector.Visit(link)
		robotsBlocked = robotsBlocked || errors.Is(err, colly.ErrRobotsTxtBlocked)
		robotsUnavailable = errors.Is(err, errRobotsUnavailable)
		return err == nil
	}
	if len(works) == 0 {
		if !visit(animalPage) || len(ordered) == 0 {
			coverage.Status = "unavailable"
			coverage.Reason = "B 站动物圈这次没有返回可采集的公开作品卡片。"
		} else {
			slices.SortStableFunc(ordered, func(left, right candidate) int { return right.score - left.score })
			for _, entry := range ordered {
				if entry.score <= 0 || len(works) >= maxWorks {
					break
				}
				works = append(works, entry.url)
			}
			if len(works) == 0 {
				coverage.Status = "empty"
				coverage.Reason = "B 站动物圈当前作品卡片没有匹配这个主题。"
			}
		}
	}
	for _, link := range works {
		before := len(result.Sources)
		if !visit(link) || len(result.Sources) == before {
			failures++
		}
	}
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	coverage.Returned = len(result.Sources)
	switch {
	case robotsBlocked && coverage.Returned == 0:
		coverage.Status = "unavailable"
		coverage.Reason = "站点 robots.txt 限制了这些页面的采集。"
	case robotsUnavailable:
		coverage.Status = "unavailable"
		coverage.Reason = "站点 robots.txt 暂时无法读取，本次没有采集作品页。"
	case coverage.Returned > 0 && failures > 0:
		coverage.Status = "partial"
		coverage.Reason = fmt.Sprintf("%d 个作品页未返回可提取的公开作品资料。", failures)
	case coverage.Returned > 0:
		coverage.Status = "ok"
	case len(works) > 0:
		coverage.Status = "unavailable"
		coverage.Reason = "作品页暂未返回可提取的公开作品资料，可能是网页限制或动态加载。"
	}
	result.Coverage = []Coverage{coverage}
	return result, nil
}

// Colly fetches robots.txt outside its ordinary context binding, so attach the
// overall deadline there too and pass it through the same URL/size policy.
type crawlTransport struct {
	upstream http.RoundTripper
	ctx      context.Context
}

func (t crawlTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	path := request.URL.Path
	if request.Method != http.MethodGet || !canonicalHost(request.URL) || request.URL.RawQuery != "" ||
		(path != "/robots.txt" && path != "/c/animal/" && !workPath.MatchString(path)) {
		return nil, ErrInvalidInput
	}
	if path == "/robots.txt" {
		request = request.WithContext(t.ctx)
	}
	upstream := t.upstream
	if upstream == nil {
		upstream = http.DefaultTransport
	}
	response, err := upstream.RoundTrip(request)
	if err != nil {
		if path == "/robots.txt" {
			return nil, errRobotsUnavailable
		}
		return nil, err
	}
	if path != "/robots.txt" {
		return response, nil
	}
	switch response.StatusCode {
	case http.StatusNotFound, http.StatusGone:
		return response, nil
	case http.StatusOK:
	default:
		response.Body.Close()
		return nil, errRobotsUnavailable
	}
	const robotsLimit = 128 << 10
	body, readErr := io.ReadAll(io.LimitReader(response.Body, robotsLimit+1))
	response.Body.Close()
	if readErr != nil || len(body) > robotsLimit || bytes.HasPrefix(bytes.TrimSpace(body), []byte("<")) {
		return nil, errRobotsUnavailable
	}
	response.Body = io.NopCloser(bytes.NewReader(body))
	return response, nil
}

func canonicalHost(value *url.URL) bool {
	return value != nil && value.User == nil && value.Scheme == "https" &&
		strings.EqualFold(value.Host, bilibiliHost) && value.RawPath == ""
}

func canonicalWork(raw string) string {
	if len(raw) > 2048 {
		return ""
	}
	value, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || !canonicalHost(value) {
		return ""
	}
	match := workPath.FindStringSubmatch(value.Path)
	if len(match) != 2 {
		return ""
	}
	return bilibiliBase + "/video/" + match[1] + "/"
}

func readWork(link string, body []byte) (Source, bool) {
	offset := initialState.FindIndex(body)
	if offset == nil {
		return Source{}, false
	}
	var data struct {
		VideoData workMetadata `json:"videoData"`
	}
	if err := json.NewDecoder(bytes.NewReader(body[offset[1]:])).Decode(&data); err != nil {
		return Source{}, false
	}
	work := data.VideoData
	title := cleanText(work.Title, 180)
	canonical := canonicalWork(bilibiliBase + "/video/" + work.BVID)
	avLink := fmt.Sprintf("%s/video/av%d/", bilibiliBase, work.AID)
	if title == "" || canonical == "" || (canonical != link && (work.AID <= 0 || avLink != link)) {
		return Source{}, false
	}
	source := Source{Title: title, URL: canonical, Platform: "bilibili", Discovery: "direct_crawl",
		Creator: cleanText(work.Owner.Name, 100), Excerpt: cleanText(work.Desc, 250),
		DurationSeconds: positiveNumber(work.Duration, 24*60*60),
		ViewCount:       positiveNumber(work.Stat.View, 1_000_000_000_000),
		LikeCount:       positiveNumber(work.Stat.Like, 1_000_000_000_000)}
	if work.Pubdate > 1_100_000_000 && work.Pubdate <= time.Now().Add(24*time.Hour).Unix() {
		source.PublishedDate = time.Unix(work.Pubdate, 0).In(time.FixedZone("CST", 8*60*60)).Format("2006-01-02")
	}
	return source, true
}

func positiveNumber(value *int64, max int64) *int64 {
	if value != nil && *value >= 0 && *value <= max {
		return value
	}
	return nil
}

func cleanText(text string, max int) string {
	compact := strings.Join(strings.Fields(strings.Map(func(value rune) rune {
		if unicode.IsControl(value) || unicode.Is(unicode.Cf, value) {
			return ' '
		}
		return value
	}, text)), " ")
	runes := []rune(compact)
	if len(runes) > max {
		return string(runes[:max])
	}
	return compact
}

func rankTopic(query, title string) int {
	query, title = strings.ToLower(query), strings.ToLower(title)
	score := 0
	if query != "" && strings.Contains(title, query) {
		score += 15
	}
	for _, term := range queryTerms {
		term = strings.ToLower(term)
		if strings.Contains(query, term) && strings.Contains(title, term) {
			score += utf8.RuneCountInString(term)
		}
	}
	queryDog := strings.ContainsAny(query, "狗犬") || strings.Contains(query, "dog")
	queryCat := strings.Contains(query, "猫") || strings.Contains(query, "cat")
	titleDog := strings.ContainsAny(title, "狗犬") ||
		strings.Contains(title, "边牧") || strings.Contains(title, "柯基") || strings.Contains(title, "金毛")
	titleCat := strings.Contains(title, "猫") || strings.Contains(title, "布偶") || strings.Contains(title, "英短")
	if queryDog || queryCat {
		if queryDog && titleDog || queryCat && titleCat {
			return score + 7
		}
		return 0
	}
	if strings.Contains(query, "宠物") || strings.Contains(query, "萌宠") || strings.Contains(query, "pet") {
		for _, term := range animalTerms {
			if strings.Contains(title, term) {
				return score + 2
			}
		}
	}
	return score
}
