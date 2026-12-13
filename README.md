# 美剧跟读 English Shadowing

用美剧视频和英文字幕练英语跟读：点一句播一句，可循环、变速、留跟读停顿、隐藏字幕听写、录音和原声对比。

## 下载安装

到本仓库的 **Releases** 页面下载最新版本：

- **Windows**：`English-Shadowing-Setup-x.y.z.exe`，双击安装。安装包没有数字签名，如果 Windows 弹出“已保护你的电脑”，点“更多信息 → 仍要运行”。
- **安卓**：`English-Shadowing-N.apk`，下载到手机后点开安装（第一次需要允许浏览器或文件管理器“安装未知应用”）。

## 视频格式

| 情况 | Windows 版 | 安卓版 |
|---|---|---|
| MKV / MP4，H.264 视频 + AAC 音轨 | 直接播放 | 直接播放 |
| AC3 / E-AC3 / DTS 音轨 | 自动转成 AAC（一集约十几秒，只转一次） | 在手机上自动转成 AAC（一集约 1–4 分钟，只转一次，转好后会保存） |
| 多条音轨 | 自动选英语音轨 | 自动选英语音轨 |
| MKV 内嵌的英文文字字幕 | 自动提取 | 自动提取 |
| 同目录同名 .srt | 自动载入 | 手动选择 |
| HEVC / H.265 视频 | 播不了时自动转成 H.264（较慢，只转一次） | 取决于手机硬件，多数新手机可以 |
| AVI（XviD 等） | 自动转码 | 不支持 |

图片字幕（PGS / VobSub）不能提取成文字，需要另外下载 .srt。

## 开发

```bash
npm install
npm start              # 运行 Windows/桌面版（Electron）
npm run dist:win       # 打 Windows 安装包
npm run android:prepare && cd android && ./gradlew assembleDebug   # 打 APK
```

推送到 `main` 分支后，GitHub Actions 会自动打包两个平台并发布到 Releases。

- `www/` 界面（两个平台共用）
- `electron/` Windows 版，用自带的 ffmpeg 处理视频
- `www/media-wasm.js` 安卓版，用 ffmpeg.wasm 在手机上转换音轨
