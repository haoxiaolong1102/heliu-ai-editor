package publiccrawl

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
)

type testRoundTripper func(*http.Request) (*http.Response, error)

func (roundTrip testRoundTripper) RoundTrip(request *http.Request) (*http.Response, error) {
	return roundTrip(request)
}

func TestCrawlFollowsAnimalCardsToWorkPages(t *testing.T) {
	var visited []string
	client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
		visited = append(visited, request.URL.Path)
		if request.Header.Get("User-Agent") != userAgent || request.URL.RawQuery != "" || request.Header.Get("Cookie") != "" {
			t.Fatalf("unexpected request policy: %+v", request)
		}
		switch request.URL.Path {
		case "/robots.txt":
			return response(request, "User-agent: *\nAllow: /\n"), nil
		case "/c/animal/":
			return response(request, `<a class="bili-cover-card" href="/video/BV1YM4bz9Evs/">[cover]</a>
				<a href="/video/BV1YM4bz9Evs/?spm_id_from=123">农村土狗，快乐的一天</a>
				<a href="/video/BV1Az421R7Sw/">中华田园犬日常</a>
				<a href="/video/BV1yUDWBvEz1/">猫咪日常</a>
				<a href="https://localhost/video/BV1yUDWBvEz1/">小狗开饭</a>`), nil
		case "/video/BV1Az421R7Sw/", "/video/BV1YM4bz9Evs/":
			id := strings.Split(request.URL.Path, "/")[2]
			return response(request, fmt.Sprintf(`<script>window.__INITIAL_STATE__ = {"videoData":{"bvid":%q,"title":"农村土狗，快乐的一天","desc":"一起看它度过普通的一天","duration":268,"pubdate":1760460800,"owner":{"name":"田园犬蚯蚓"},"stat":{"view":341741,"like":32478}}};(function() {})()</script>`, id)), nil
		default:
			t.Fatalf("unexpected URL: %s", request.URL.String())
			return nil, nil
		}
	})}
	got, err := crawl(context.Background(), Input{Query: "中华田园犬日常"}, client)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"/robots.txt", "/c/animal/", "/video/BV1Az421R7Sw/", "/video/BV1YM4bz9Evs/"}
	if !slices.Equal(visited, want) || len(got.Sources) != 2 || got.Coverage[0].Status != "ok" {
		t.Fatalf("unexpected crawl: requests=%v, result=%+v", visited, got)
	}
	source := got.Sources[0]
	if got.Provider != "colly" || source.Discovery != "direct_crawl" || source.Creator != "田园犬蚯蚓" ||
		source.URL != "https://www.bilibili.com/video/BV1Az421R7Sw/" || source.ViewCount == nil || *source.ViewCount != 341741 {
		t.Fatalf("unexpected source: %+v", source)
	}
}

func TestCrawlBlocksDisallowedPathsAndExternalOrigins(t *testing.T) {
	requests := 0
	client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
		requests++
		if request.URL.Path != "/robots.txt" {
			t.Fatalf("unexpected request: %s", request.URL.String())
		}
		return response(request, "User-agent: *\nDisallow: /video/\n"), nil
	})}
	got, err := crawl(context.Background(), Input{URLs: []string{"https://www.bilibili.com/video/BV1Az421R7Sw/"}}, client)
	if err != nil || requests != 1 || got.Coverage[0].Status != "unavailable" || len(got.Sources) != 0 {
		t.Fatalf("did not honor robots.txt: requests=%d, result=%+v, err=%v", requests, got, err)
	}
	for _, bad := range []string{
		"https://127.0.0.1/robots.txt",
		"https://www.bilibili.com:1234/video/BV1Az421R7Sw",
		"https://www.bilibili.com@192.0.2.1/video/BV1Az421R7Sw",
		"https://search.bilibili.com/video/BV1Az421R7Sw",
		"https://www.bilibili.com/c/animal/",
	} {
		_, err = crawl(context.Background(), Input{URLs: []string{bad}}, client)
		if err != ErrInvalidInput {
			t.Fatalf("accepted %q: %v", bad, err)
		}
	}
}

func TestCrawlDoesNotContinueAfterRobotsAccessFailure(t *testing.T) {
	for _, code := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests, http.StatusServiceUnavailable} {
		t.Run(http.StatusText(code), func(t *testing.T) {
			requests := 0
			client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
				requests++
				if request.URL.Path != "/robots.txt" {
					t.Fatalf("unexpected request: %s", request.URL.String())
				}
				blocked := response(request, "station not available")
				blocked.StatusCode = code
				return blocked, nil
			})}
			got, err := crawl(context.Background(), Input{URLs: []string{
				"https://www.bilibili.com/video/BV1Az421R7Sw/",
				"https://www.bilibili.com/video/BV1YM4bz9Evs/",
			}}, client)
			if err != nil || requests != 1 || got.Coverage[0].Status != "unavailable" || !strings.Contains(got.Coverage[0].Reason, "robots.txt") {
				t.Fatalf("did not stop after robots.txt status %d: requests=%d, result=%+v, err=%v", code, requests, got, err)
			}
		})
	}
}

func response(request *http.Request, body string) *http.Response {
	return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)),
		Header: http.Header{"Content-Type": {"text/html; charset=utf-8"}}, Request: request}
}
