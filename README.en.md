<div align="center">

<img src="docs/screenshots/heliu-logo.png" width="92" alt="Heliu AI Editor" />

# Heliu AI Editor

[简体中文](README.md) · **English** · [Heliu at heliuai.com](https://heliuai.com/en?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor)

**Turn a screen recording, a voice track and a handful of pickups into a finished video.** The AI director can suggest a sequence. You choose the cuts on a multitrack timeline.

**[Download for macOS](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)** · [Watch the v2.0 demo (MP4)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/download/v2.0.0/Heliu-AI-Editor-v2.0.0-Intro-1080p60.mp4) · [Report an issue](https://github.com/haoxiaolong1102/heliu-ai-editor/issues)

Apple silicon (arm64) · Local-first editing · Remotion 4 × FredTalk 2.5 · [MIT](LICENSE)

</div>

<p align="center">
  <img src="docs/screenshots/heliu-v2-nle.png" width="100%" alt="Preview, media, captions and multitrack timeline in Heliu AI Editor" />
</p>

## Make a 30-second product demo

Say you have a two-minute screen recording, a voice-over and three close-ups. Start with the payoff, then show how to get there. This workflow also works for tutorials, release notes and short explainers.

1. **Import your clips.** Start a project and drop in your footage and voice track. Keep the originals and practice on copies.
2. **Choose an opening.** Drag the result to the front of the timeline. For an assisted edit, configure a model under **连接 AI** (Connect AI) and try the brief below.
3. **Review the rough cut.** Confirm the aspect ratio, motion style, music and outtakes. Listen across edit points, check product names and numbers, and make sure captions leave important controls visible.
4. **Choose a handoff.** Render an MP4 to publish, or export a Jianying draft or Remotion project for another editor. Test a short section first to check media paths, fonts and playback on their machine.

> Make a 30-second landscape demo. Show the result in the first three seconds, then keep just the two essential steps. Cut waiting time and false starts. Keep my original voice and add brief labels for the buttons. Let me review the rough cut before export.

<p align="center">
  <img src="docs/screenshots/heliu-v2-home.png" width="100%" alt="Home screen and project entry points" />
</p>

## Install on Mac

[GitHub Releases](https://github.com/haoxiaolong1102/heliu-ai-editor/releases) provides a disk image for Apple silicon. On v2.1.0, the release asset labeled **合流剪辑工作台_macOS_安装包.dmg** may download as [_macOS_.dmg](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/download/v2.1.0/_macOS_.dmg). There is no Windows or Intel Mac installer for this release.

Open the DMG and drag **合流剪辑工作台** into Applications. If macOS cannot verify the developer, check where you downloaded the file and read [Apple’s guidance on opening apps safely](https://support.apple.com/en-us/102445). Stop if the file looks damaged or its origin is unclear.

<details>
<summary>Check the SHA-256 digest of the v2.1.0 disk image</summary>

Run the following in the download directory. Substitute the actual file name if needed.

```sh
shasum -a 256 "_macOS_.dmg"
```

GitHub lists the following digest for the v2.1.0 DMG only. Check the corresponding release for other versions.

```text
f81407f1bfcdd42cd8cf0cdeb92f810c2cac0c80398154f8d5871ce33abd401a
```

</details>

## Pick the tools you need

| Goal | Workflow |
| --- | --- |
| Sort unordered clips | Ask the director to sample frames, suggest a sequence and flag outtakes for review. |
| Tidy a distant voice recording | Compare the `studio-close` noise and reverb treatment with the original track before applying loudness normalization. |
| Explain a step visually | Use Apple Vision to help position titles away from faces. Capture a webpage you have permission to use, then add a callout on V2. |
| Keep motion graphics editable | Pick a FredTalk 2.5, EVA or Renoise style, or author a TSX overlay with React 19 and Remotion 4. |
| Deliver the edit | Export 1080p or 4K MP4, a Jianying (剪映) draft, Remotion React source, SRT captions or a project archive. Resolution and preview performance depend on the input media, hardware and effects. |

<details>
<summary>Explore the 14 specialist roles and the motion engine</summary>

- **The editing director** reviews the plan and coordinates skills. You can customize skill preferences or restore defaults.
- **Eight editing roles** cover rendering, dialogue cleanup, subtitles, highlights, reference analysis, bilingual localization, music and short-film direction.
- **Two motion styles** cover full-length FredTalk 2.5 production and Renoise effects.
- **Three optional extensions** cover Seedance video generation, storyboard images and WeChat Channels search.

The v2.1.0 release lists eight FredTalk scenes (OP05, 109-02, 102-03, HD02, EX08, 109-05, a translucent black capsule and a floating white card). The renderer uses VP9 for transparent overlays. On macOS, previews can use HEVC with Alpha and VideoToolbox precomposition.

</details>

## What stays on your Mac?

The timeline, media processing and project storage run locally. Whisper transcription can run on your Mac once its runtime and model are available. Back up any footage, projects and exports you need before deleting a project. Cleanup may also remove its associated proxies, caches and session history.

- **AI-assisted edits.** Connect a configured Codex CLI or a provider such as OpenAI, Claude, Gemini or DeepSeek. A CLI running on your Mac can still send model requests to an external service.
- **Generated images and video.** Plan a shot with storyboard and camera prompts. Direct generation through services such as Seedance requires the corresponding provider setup and quota.
- **Web and media tools.** Page capture and online search contact external sites. WeChat Channels search can use TikHub. Work only with media you have permission to use.

Check provider charges, data handling and media permissions before connecting. Keep keys, private footage, databases and unredacted logs out of public issues. Keep development APIs bound to your local machine.

<p align="center">
  <img src="docs/screenshots/heliu-v2-extensions.png" width="100%" alt="Motion styles and optional external services" />
</p>

## Need a tool or a second pair of eyes?

Find a transcoder or subtitle tool for your device in the [Heliu toolkit](https://heliuai.com/en/toolkit?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor). For feedback, share a short public-safe clip in the [Heliu community](https://heliuai.com/en/community?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor) and ask, “After watching just the first five seconds, what do you think this product helps you do?”

## Develop from source

The desktop client combines React, Vite and TypeScript with Go and Wails. Media and assistant runtimes live in `edit-host/` and `agent-host/`. Start in the repository root on an Apple silicon Mac with Go 1.25, Bun, Node.js and macOS development tools installed.

```sh
(cd web && bun install --frozen-lockfile && bun run build:desktop)
(cd edit-host && bun install --frozen-lockfile && node --test test/*.test.mjs)
(cd backend/cmd/desktop && go run github.com/wailsapp/wails/v2/cmd/wails@v2.16.0 build -platform darwin/arm64 -m -nosyncgomod)
```

These commands build the frontend, run media tests and compile the desktop client. A full distribution also requires the media runtime, models and additional dependencies. See the [repository layout](docs/repository-layout.md), [desktop development notes](docs/desktop-local-development.md) and [Wails configuration](backend/cmd/desktop/wails.json). Some upstream documentation still refers to Seal. Check this repository’s releases for available installers.

## License and credits

Project code is available under the [MIT license](LICENSE). Third-party software, assets and services retain their own licenses and terms. See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Thanks to [Seal](https://github.com/wenlei-xu/Seal), [BeefTV](https://github.com/glanderness/BeefTV) and [Infinite Canvas](https://github.com/basketikun/infinite-canvas) for the desktop workspace and canvas foundations. Additional credits go to [jiamu-wechat-channels-downloader-skill](https://github.com/Jiamu-AI/jiamu-wechat-channels-downloader-skill), `xycut-huabu`, `renoise-kit`, `seedance2.0-prompt-skill` and the Source Han Sans, Source Han Serif, LXGW WenKai and Smiley Sans font communities.
