package transcription

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const LocalCLIEnv = "BEEFTV_WHISPER_CLI"
const LocalModelEnv = "BEEFTV_WHISPER_MODEL"

func localPaths() (string, string) {
	cli, model := strings.TrimSpace(os.Getenv(LocalCLIEnv)), strings.TrimSpace(os.Getenv(LocalModelEnv))
	entry := strings.TrimSpace(os.Getenv("BEEFTV_EDIT_HOST_ENTRY"))
	root := ""
	if entry != "" {
		root = filepath.Join(filepath.Dir(entry), "media", "asr")
	} else if executable, err := os.Executable(); err == nil {
		root = filepath.Join(filepath.Dir(executable), "edit-host", "media", "asr")
	}
	if cli == "" {
		name := "whisper-cli"
		if runtime.GOOS == "windows" {
			name += ".exe"
		}
		cli = filepath.Join(root, "bin", name)
	}
	if model == "" {
		candidates := []string{"ggml-large-v3-turbo.bin", "ggml-medium.bin", "ggml-small.bin", "ggml-base.bin"}
		model = filepath.Join(root, "models", "ggml-base.bin")
		for _, candidate := range candidates {
			candidatePath := filepath.Join(root, "models", candidate)
			if info, err := os.Stat(candidatePath); err == nil && info.Mode().IsRegular() && info.Size() > 0 {
				model = candidatePath
				break
			}
		}
	}
	return cli, model
}

func dtwPresetForModel(modelPath string) string {
	lower := strings.ToLower(filepath.Base(modelPath))
	switch {
	case strings.Contains(lower, "large-v3-turbo"):
		return "large.v3.turbo"
	case strings.Contains(lower, "large-v3"):
		return "large.v3"
	case strings.Contains(lower, "medium"):
		return "medium"
	case strings.Contains(lower, "small"):
		return "small"
	default:
		return "base"
	}
}

func LocalAvailable() bool {
	cli, model := localPaths()
	for _, file := range []string{cli, model} {
		if !filepath.IsAbs(file) {
			return false
		}
		info, err := os.Stat(file)
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return false
		}
	}
	return true
}

// Native tools receive only runtime/media settings, never configured model keys.
func localEnvironment() []string {
	allowed := map[string]bool{"PATH": true, "PATHEXT": true, "SYSTEMROOT": true, "WINDIR": true, "TEMP": true, "TMP": true, "USERPROFILE": true, "HOME": true, "LOCALAPPDATA": true, "APPDATA": true}
	out := []string{}
	for _, value := range os.Environ() {
		parts := strings.SplitN(value, "=", 2)
		if allowed[strings.ToUpper(parts[0])] {
			out = append(out, value)
		}
	}
	return out
}

type tailWriter struct{ bytes []byte }

func (w *tailWriter) Write(value []byte) (int, error) {
	w.bytes = append(w.bytes, value...)
	if len(w.bytes) > 8192 {
		w.bytes = append([]byte(nil), w.bytes[len(w.bytes)-8192:]...)
	}
	return len(value), nil
}

func transcribeLocal(ctx context.Context, wavPath, language string) ([]Segment, string, error) {
	if !LocalAvailable() {
		return nil, "", fmt.Errorf("本地识别模型未安装；请准备 Whisper Base 运行包，或设置 %s 连接已有服务", BaseURLEnv)
	}
	if language == "" {
		language = "auto"
	}
	if !regexp.MustCompile(`^[a-z]{2,3}$|^auto$`).MatchString(language) {
		return nil, "", fmt.Errorf("语音识别语言无效")
	}
	cli, model := localPaths()
	output := filepath.Join(filepath.Dir(wavPath), "recognition")
	ctx, cancel := context.WithTimeout(ctx, 20*time.Minute)
	defer cancel()
	args := []string{
		"-m", model,
		"-f", wavPath,
		"-l", language,
		"-ojf",
		"-dtw", dtwPresetForModel(model),
		"-t", "4",
		"-sns",
		"-mc", "0",
		"-et", "2.4",
		"-of", output,
	}
	if runtime.GOOS != "darwin" {
		args = append(args, "-ng")
	}
	if language == "zh" || language == "auto" {
		args = append(args,
			"--prompt", "简体中文口播",
		)
	}
	cmd := exec.CommandContext(ctx, cli, args...)
	cmd.Env = localEnvironment()
	hideWindow(cmd)
	cmd.Dir = filepath.Dir(wavPath)
	log := &tailWriter{}
	cmd.Stdout = log
	cmd.Stderr = log
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, "", ctx.Err()
		}
		return nil, "", fmt.Errorf("本地语音识别失败：%s", strings.TrimSpace(string(log.bytes)))
	}
	file, err := os.Open(output + ".json")
	if err != nil {
		return nil, "", fmt.Errorf("本地识别结果未保存：%w", err)
	}
	defer file.Close()
	bytes, err := io.ReadAll(io.LimitReader(file, 8<<20+1))
	if err != nil || len(bytes) > 8<<20 {
		return nil, "", fmt.Errorf("本地识别结果过大或无法读取")
	}
	segments, detected, err := DecodeLocalJSON(bytes)
	if err != nil {
		return nil, "", err
	}
	return segments, detected, nil
}

// Token timestamps are approximate model alignment, not verified word boundaries.
func DecodeLocalJSON(bytes []byte) ([]Segment, string, error) {
	type offsets struct {
		From int64 `json:"from"`
		To   int64 `json:"to"`
	}
	var payload struct {
		Result struct {
			Language string `json:"language"`
		} `json:"result"`
		Transcription []struct {
			Text    string  `json:"text"`
			Offsets offsets `json:"offsets"`
			Tokens  []struct {
				Text        string  `json:"text"`
				Offsets     offsets `json:"offsets"`
				Probability float64 `json:"p"`
			} `json:"tokens"`
		} `json:"transcription"`
	}
	if err := json.Unmarshal(bytes, &payload); err != nil {
		return nil, "", fmt.Errorf("本地识别结果无法解析：%w", err)
	}
	segments := []Segment{}
	hadInvalid := false
	for _, item := range payload.Transcription {
		text := strings.TrimSpace(item.Text)
		if text == "" || (strings.HasPrefix(text, "[") && strings.HasSuffix(text, "]")) {
			continue
		}
		startMs, endMs := item.Offsets.From, item.Offsets.To
		if startMs < 0 || endMs <= startMs {
			// whisper-cli occasionally emits 0-ms boundary cues on long audio; try token bounds first, otherwise skip.
			var minTok, maxTok int64 = -1, -1
			for _, tok := range item.Tokens {
				if strings.TrimSpace(tok.Text) == "" || strings.HasPrefix(tok.Text, "[_") || tok.Offsets.From < 0 || tok.Offsets.To <= tok.Offsets.From {
					continue
				}
				if minTok < 0 || tok.Offsets.From < minTok {
					minTok = tok.Offsets.From
				}
				if tok.Offsets.To > maxTok {
					maxTok = tok.Offsets.To
				}
			}
			if minTok >= 0 && maxTok > minTok {
				startMs, endMs = minTok, maxTok
			} else {
				hadInvalid = true
				continue
			}
		}
		segment := Segment{StartMs: startMs, EndMs: endMs, Text: text}
		for _, token := range item.Tokens {
			if strings.TrimSpace(token.Text) == "" || strings.HasPrefix(token.Text, "[_") || token.Offsets.To <= token.Offsets.From || token.Offsets.From < segment.StartMs || token.Offsets.To > segment.EndMs {
				continue
			}
			segment.Tokens = append(segment.Tokens, Token{StartMs: token.Offsets.From, EndMs: token.Offsets.To, Text: token.Text, Probability: token.Probability})
		}
		segments = append(segments, segment)
	}
	if len(segments) == 0 && hadInvalid {
		return nil, "", fmt.Errorf("本地识别返回无效时间戳")
	}
	return segments, payload.Result.Language, nil
}
