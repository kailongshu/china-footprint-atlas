# 记录我的中国行 · China Footprint Atlas

> 零服务器、完全基于 GitHub Pages + GitHub API 的中国旅行足迹地图、双模式旅行轨迹与引力相册。支持电脑与手机随时点亮城市、批量上传 WebP 照片并实时互通。

* **在线演示**：https://kailongshu.github.io/china-footprint-atlas/
* **一键搭建自己的网站**：点击仓库右上角绿色按钮 **`Use this template` → `Create a new repository`**

---

## 核心特性

* **离线内置中国地图与 371 城坐标**：内置 34 省官方 GeoJSON、规范「南海诸岛」迷你同步视窗与全国 371 座城市坐标，支持汉字/全拼/拼音首字母模糊搜索（如搜 `cs` 直达长沙）。
* **通透毛玻璃与 4K 摄影背景**：半透明琉璃地图 + 可一键收起/展开的左右毛玻璃面板，全屏沉浸浏览。
* **城市封面 + 批量上传 + 照片标签分类**：
  * 每个城市支持设置顶部 16:10 宽幅封面图，下方展示其余照片；
  * 支持单批最多 **50 张** 并发 WebP 压缩（自动校正手机竖拍 EXIF 方向）+ 6 路并发上传，单次原子提交到仓库；
  * 照片支持多标签分类（内置 `#风景` `#美食` `#夜景` `#建筑` `#人文` `#街拍` `#自然` `#日落` 与自定义标签）及按标签筛选。
* **双模式旅行轨迹**：地图流光曲线 + 左侧 S 型蛇形时间轴 + 全屏横向「图文全景」封面时间轴。
* **全屏「✦ 引力相册」**：黄金螺旋+泊松排斥自然散落，拍立得与无边框混排，纯 GPU `translate3d` 物理引擎（引力聚拢 / 自由漂浮 / 按城市或照片标签筛选 / 弹簧聚焦浏览）。
* **访客只读 / 主人编辑双态**：所有人打开网址均可免费浏览，仅持有你专属 GitHub Token 的设备可编辑与上传。

---

## 3 步免费搭建你自己的旅行足迹网站（无需写代码、无需服务器）

### 第 1 步：从模板创建你自己的仓库
1. 点击本仓库右上角绿色按钮 **`Use this template` → `Create a new repository`**。
2. **务必勾选 `Include all branches`**（会把已打包好的通用 `gh-pages` 分支一并复制过去，免去构建等待）。
3. 仓库名随便填（例如 `my-china-travel`），可见性选择 **Public**（免费版 GitHub Pages 需要公开仓库），点 **Create repository**。

### 第 2 步：开启 GitHub Pages
1. 进入你新建的仓库 → **Settings → Pages**。
2. 在 **Build and deployment → Branch** 中选择 **`gh-pages`** 分支、目录选 **`/ (root)`**，点击 **Save**。
3. 等约 30～60 秒，页面顶部就会生成你的专属网址：
   `https://<你的用户名>.github.io/<你的仓库名>/`

> 网页会自动识别当前域名与仓库名，**无需修改任何配置文件**！

### 第 3 步：生成专属 Token 并解锁上传（每台设备只填一次）
1. 打开 [GitHub Fine-grained Token 生成页](https://github.com/settings/personal-access-tokens/new)：
   * **Token name**：随便起名（如 `travel-map`）
   * **Repository access**：选 **Only select repositories**，只勾选你刚建的足迹仓库
   * **Permissions → Repository permissions → Contents**：改为 **Read and write**
   * 点击底部 **Generate token** 并复制
2. 在手机（推荐 Chrome / Edge 浏览器支持相册一次多选）或电脑打开你的网址，点击右上角 **小锁图标（访客态）**，粘贴 Token 验证。
3. 之后电脑与手机使用同一个 Token 即可 **0 秒实时互通**，上传的照片和记录会自动保存到你仓库 `main` 分支的 `travel-data/` 目录中。

---

## 二次开发 / 本地运行（可选）

本项目同时内置了 **纯 GitHub 模式** 与 **Python FastAPI + SQLite 本地/Docker 后端模式**：

```bash
# 1. 启动前端（本地默认连接 FastAPI；或在 frontend/.env 中配置 VITE_STORAGE_MODE=github 直连你的仓库）
cd frontend
npm install
npm run dev

# 2. （可选）启动 FastAPI 后端
cd backend
python -m venv .venv
# Windows: .\.venv\Scripts\Activate.ps1 | macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python seed.py              # 可选：写入 5 城示例数据
uvicorn app.main:app --reload --port 8000
```

如需自定义背景图，直接替换 `frontend/public/bg/misurina-4k.webp`（并在 `frontend/src/App.tsx` 中保持路径一致），再使用 `docs/github-pages-workflow.yml`（移至 `.github/workflows/deploy.yml`）或本地重新构建推送至 `gh-pages` 分支即可。

---

## 致谢与版权声明

* 本项目代码基于 [MIT License](./LICENSE) 开源。
* 默认 4K 风景背景图取材并超采样自 Wikimedia Commons 摄影作品 [Lake Misurina - Sunrise Pink Cloud.jpg](https://commons.wikimedia.org/wiki/File:Lake_Misurina_-_Sunrise_Pink_Cloud.jpg)，遵循 **CC BY-SA 2.0** 许可协议。
* 中国省级行政区边界与地级市坐标数据来源于阿里云 DataV GeoAtlas 公开行政区划数据。
