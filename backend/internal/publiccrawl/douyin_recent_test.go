package publiccrawl

import (
	"context"
	"net/http"
	"slices"
	"testing"
)

func TestDouyinRecentListingFindsNativePetCandidates(t *testing.T) {
	var requested []string
	client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
		requested = append(requested, request.URL.Path)
		if request.URL.Host != douyinHost || request.URL.RawQuery != "" ||
			request.Header.Get("Cookie") != "" || request.Header.Get("Authorization") != "" {
			t.Fatalf("unexpected directory request: %s", request.URL.String())
		}
		switch request.URL.Path {
		case "/robots.txt":
			return response(request, "User-agent: *\nAllow: /\n"), nil
		case "/htmlmap/newvideo_0_1":
			return response(request, `<a href="https://www.douyin.com/video/7672196218181484617?share=strip">中华田园犬的开饭日常</a>
				<a href="https://www.douyin.com/video/7676846150762187364">小狗创业故事 #原创动画</a>
				<a href="https://example.test/video/7676846150762187364">中华田园犬日常</a>
				<a href="https://www.douyin.com/video/7673834816031401295">我下班后的日常</a>`), nil
		case "/htmlmap/newvideo_0_2":
			return response(request, `<a href="/video/7672196218181484617">中华田园犬重复卡片</a>
				<a href="/video/7675594816031401295">柯基出去散步 #萌宠日常记录</a>`), nil
		case "/htmlmap/newvideo_1_2":
			return response(request, `<a href="/video/7710150743882542026">精彩的日常</a>`), nil
		default:
			t.Fatalf("unexpected URL: %s", request.URL.String())
			return nil, nil
		}
	})}
	got, err := crawl(context.Background(), Input{Platform: "douyin", Query: "小狗宠物日常"}, client)
	want := append([]string{"/robots.txt"}, douyinRecentPaths...)
	if err != nil || !slices.Equal(requested, want) || got.Provider != "douyin_recent_listing" ||
		len(got.Coverage) != 1 || got.Coverage[0].Status != "partial" || len(got.Sources) != 2 {
		t.Fatalf("unexpected result: requested=%v result=%+v err=%v", requested, got, err)
	}
	for _, source := range got.Sources {
		if source.Discovery != douyinRecentDiscovery || source.Creator != "" || source.LikeCount != nil ||
			source.ViewCount != nil || source.DurationSeconds != nil || source.PublishedDate != "" {
			t.Fatalf("directory introduced unsupported evidence: %+v", source)
		}
	}
	if got.Sources[0].URL != "https://www.douyin.com/video/7672196218181484617" &&
		got.Sources[1].URL != "https://www.douyin.com/video/7672196218181484617" {
		t.Fatalf("canonical work missing: %+v", got.Sources)
	}
}

func TestDouyinRecentListingHonorsRobotsAndAccessRestriction(t *testing.T) {
	for _, test := range []struct {
		name       string
		robots     string
		status     int
		wantVisits int
	}{
		{name: "disallowed", robots: "User-agent: *\nDisallow: /htmlmap/\n", wantVisits: 1},
		{name: "rate limited", robots: "User-agent: *\nAllow: /\n", status: 429, wantVisits: 2},
	} {
		t.Run(test.name, func(t *testing.T) {
			visited := 0
			client := &http.Client{Transport: testRoundTripper(func(request *http.Request) (*http.Response, error) {
				visited++
				if request.URL.Path == "/robots.txt" {
					return response(request, test.robots), nil
				}
				if test.status == 0 {
					t.Fatalf("disallowed robots path requested: %s", request.URL.Path)
				}
				resp := response(request, "请求受限")
				resp.StatusCode = test.status
				return resp, nil
			})}
			got, err := crawl(context.Background(), Input{Platform: "douyin", Query: "小狗日常"}, client)
			if err != nil || visited != test.wantVisits || len(got.Sources) != 0 ||
				len(got.Coverage) != 1 || got.Coverage[0].Status != "unavailable" {
				t.Fatalf("did not stop on policy: requested=%d result=%+v err=%v", visited, got, err)
			}
		})
	}
}

func TestDouyinRecentPetSamplingSkipsUnrelatedHandlesAndFiction(t *testing.T) {
	for _, title := range []string{"摘橘子 #猫七七 #夫妻日常", "托特女包推荐 #艾米兔女包 #日常",
		"小胖兔兔的一天，全片由即梦 AI 制作 #兔兔 #日常", "门店违规整改 #宠物狗 #责令整改"} {
		if rank := rankDouyinRecent("宠物日常", title); rank != 0 {
			t.Fatalf("unrelated title had positive rank %d: %s", rank, title)
		}
	}
	if rank := rankDouyinRecent("宠物日常", "羊驼自己回来了 #萌宠日常记录"); rank <= 0 {
		t.Fatalf("pet candidate was missed: %d", rank)
	}
}
