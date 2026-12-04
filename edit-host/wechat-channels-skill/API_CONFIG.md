# 🔑 怎么配置 API Key

用这个工具需要两个「钥匙」，去对应网站免费申请就行，5 分钟搞定。

> 🔒 **密钥不放在 `scripts/config.json` 里**（那是公开配置，只存地址类信息）。
> 密钥放在私有凭据文件：`~/.config/wechat-single-video/credentials.json`
> 也可以直接用环境变量 `TIKHUB_API_KEY` / `DASHSCOPE_API_KEY` 覆盖。
> （旧版本路径 `~/.config/boss-workshop/wechat-single-video/credentials.json` 仍会兼容读取）

---

## 📋 环境要求

| 依赖 | 版本 | 说明 |
|------|------|------|
| Node.js | **18+** | 脚本使用 fetch / Blob / AbortSignal |
| curl | 自带 | macOS / Linux / Win10+ 均有 |
| git | 任意 | 首次自动安装解密服务时需要 |
| FFmpeg | 自动处理 | 优先使用系统版本，缺失时安装到两个视频号 Skill 共用的用户级目录 |

---

## 首次安装运行依赖

首次解压后在 Skill 根目录运行：

```bash
node scripts/setup.mjs
```

安装器优先使用 `FFMPEG_PATH` 或系统 PATH 中已有的 FFmpeg；缺失时安装到 `~/.local/share/wechat-channel-tools/ffmpeg/`，供两个视频号 Skill 共用。随后完成共享解密服务和 Playwright Chromium 的安装与验证。不会自动写入 Homebrew、系统目录或 shell 配置。

---

## 钥匙 1：视频号搜索（TikHub）

这个钥匙用来在视频号里搜索视频，获取下载地址。

### 怎么申请

1. 打开 👉 [这个邀请链接](https://user.tikhub.io/register?ref=S6u7Gung) 注册（通过这个链接注册，充值会多送 2 美元额度）
2. 用邮箱注册一个账号
3. 登录后，点右上角头像 →「个人中心」
4. 找到「API 密钥」那一栏，复制那一长串字符
5. 打开（没有就新建）`~/.config/wechat-single-video/credentials.json`，填入：

```json
{
  "tikhub_api_key": "你复制的TikHub密钥",
  "dashscope_api_key": "你复制的DashScope密钥"
}
```

6. 保存后执行 `chmod 600 ~/.config/wechat-single-video/credentials.json`（脚本会检查权限）

✅ 新用户有免费额度，够用很久。

---

## 钥匙 2：语音转文字（阿里云 DashScope）

这个钥匙用来把视频里的声音转成文字。

### 怎么申请

1. 打开 👉 [dashscope.aliyun.com](https://dashscope.aliyun.com)
2. 用支付宝/淘宝扫码登录
3. 进入控制台后，点左侧「模型服务」→「API-KEY 管理」
4. 点「创建 API-KEY」，随便起个名字，确认
5. 把生成的 `sk-` 开头的那串字符复制下来
6. 同样填进上面的 `credentials.json`（`dashscope_api_key` 字段）

✅ 新用户每月有免费转写额度。

---

## 附加：视频解密（自动安装）

视频号下载的视频是加密的，第一次使用时会自动从官方 GitHub 仓库下载已审核版本，安装依赖和 Chromium，并做真实启动检查；不需要手动操作或额外确认。默认安装到：

```text
~/.local/share/wechat-channel-tools/WeChat-Channels-Video-File-Decryption/api-service
```

批量抓取 Skill 与本 Skill 共用该目录。已有的 `~/.wechat-decrypt-service/api-service` 或 `~/wechat-decrypt-service/api-service` 会自动复用，不会重复安装。自定义位置可设置 `WECHAT_DECRYPT_SERVICE_DIR`；旧版 `config.json` 中已经自定义的 `decrypt.service_dir` 仍兼容读取。

排障命令：

```bash
node scripts/setup-decrypt-service.mjs --plan
node scripts/setup-decrypt-service.mjs --check
```

> ⚠️ 解密是强制步骤，不可跳过（v2.4.0 起）。如果解密失败，脚本会警告并继续用未解密文件转写。

---

## 测试一下

配置完后跑这个命令试试：

```
node scripts/search-videos.mjs "AI"
```

能正常返回搜索结果 JSON 就说明配置成功了！搜索结果的 `export_id` 用于下一步下载：

```
node scripts/download-video.mjs --export-id "export/UzFfBgAAxxx"
```

可选参数：`--no-cover`（跳过封面）、`--no-transcribe`（跳过转写）。

---

## 遇到问题？

| 现象 | 大概率是 |
|------|----------|
| 提示「缺少必要凭据」 | `credentials.json` 没建好，或权限不是 600 |
| 提示「API Key 错误」 | key 没复制全，或者多了空格 |
| TikHub 用不了 | 去 TikHub 个人中心看看额度是不是用完了 |
| 搜索结果为空 | 换个更常用的关键词试试 |
| 下载的视频打不开 | 正常，视频号视频需要解密（脚本会自动解密） |
| 共享 FFmpeg 安装失败 | 确认网络可访问 npm/GitHub，重新运行 `node scripts/setup.mjs`；也可用 `FFMPEG_PATH` 指定现有二进制 |
