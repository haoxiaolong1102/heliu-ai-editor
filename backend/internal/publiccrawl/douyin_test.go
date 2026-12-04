package publiccrawl

import (
	"context"
	"net/http"
	"testing"
)

func TestDouyinEmbedVerifiesOnlyKnownWorkTitles(t *testing.T) {
	const work = "https://www.douyin.com/video/7672196218181484617"
	var requests int
	client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
		requests++
		if request.URL.Host != douyinAPI || request.URL.Path != douyinEmbed ||
			request.URL.RawQuery != "video_id=7672196218181484617" || request.Method != http.MethodGet ||
			request.Header.Get("Cookie") != "" || request.Header.Get("Authorization") != "" {
			t.Fatalf("unexpected request: %v", request.URL)
		}
		return response(request, `{"err_no":0,"data":{"video_title":" 小狗\n下班等人 ","iframe_code":"omit this","statistics":{"digg_count":999}}}`), nil
	})}
	found, err := crawl(context.Background(), Input{URLs: []string{work + "?share_token=remove", work}}, client)
	if err != nil || requests != 1 || len(found.Sources) != 1 || found.Coverage[0].Status != "ok" {
		t.Fatalf("did not verify link: requests=%d result=%+v err=%v", requests, found, err)
	}
	source := found.Sources[0]
	if source.URL != work || source.Title != "小狗 下班等人" || source.Creator != "" ||
		source.Discovery != "official_embed" || source.LikeCount != nil {
		t.Fatalf("unexpected source: %+v", source)
	}

	_, err = crawl(context.Background(), Input{URLs: []string{work, "https://www.bilibili.com/video/BV1Az421R7Sw"}}, client)
	if err != ErrInvalidInput || requests != 1 {
		t.Fatalf("mixed platform lookup unexpectedly issued a request: %v", err)
	}
}

func TestDouyinEmbedStopsOnSourceAccessRestriction(t *testing.T) {
	var requests int
	client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
		requests++
		blocked := response(request, "limited")
		blocked.StatusCode = http.StatusTooManyRequests
		return blocked, nil
	})}
	got, err := crawl(context.Background(), Input{Platform: "douyin", URLs: []string{
		"https://www.douyin.com/video/7672196218181484617",
		"https://www.douyin.com/video/7676846150762187364",
	}}, client)
	if err != nil || requests != 1 || len(got.Sources) != 0 || got.Coverage[0].Status != "unavailable" {
		t.Fatalf("did not stop on access restriction: requests=%d result=%+v err=%v", requests, got, err)
	}
}
