# 漫游武汉 · WUHAN 3D

> 基于真实多源公开地理空间数据与 Three.js (WebGL2) 分块流式渲染的电影级 3D 城市交互漫游 Web 应用，完整还原中国武汉「两江交汇、三镇鼎立、龟蛇锁大江、百湖润城」的城市空间格局。

---

## 核心特性

1. **统一局部 ENU 米制坐标系（零抖动）**
   - 全部 WGS84 矢量与栅格数据投影至以武汉两江核心 `(114.3000° E, 30.5500° N)` 为原点的局部横轴墨卡托米制坐标系（`+X` 东、`+Y` 高程向上、`+Z` 南），彻底消除 WebGL Float32 大坐标抖动。
2. **多源 GIS 融合与自主语义分析管线 (`pipeline/`)**
   - 自动拉取免登录公开源：**Geofabrik 湖北 OSM**、**AWS Copernicus GLO-30 DEM**、**ESA WorldCover 10m**、**AWS Earth Search Sentinel-2 L2A** 与 **Meta/WRI CHMv2 冠层高度**，支持断点续传、本地缓存与优雅降级。
   - **分级水体压平与特色堤岸**：精准压平长江、汉江、东湖、沙湖、楚河、月湖、墨水湖、南湖水位，塑形武汉江滩阶梯亲水驳岸/芦苇滩涂/防洪堤剖面，还原东湖湖中道/磨山道/郊野道穿湖长堤、白石拱桥与九女墩/湖心亭等湖心岛屿。
   - **山地建筑防悬空机制**：逐栋采样建筑轮廓全部顶点 DEM 高程，自动生成向下嵌入山坡的石砌挡土台基（Foundation Plinth），保证蛇山、龟山、珞珈山、磨山、洪山坡地建筑绝无悬空。
   - **自主片区识别与显著度评分 (`urban_analyzer.py`)**：自动划分 7 类建筑风貌片区（两江四岸摩天商务带、汉口历史风貌区、武昌古城、高校人文区、东湖生态低密区、光谷科创区、现代居住区），并结合显著度评分驱动 Tier 0 ～ Tier 3 四级差异化建模。
3. **黄鹤楼领衔的 15 组 Tier 0 核心地标 + 9 座跨江桥梁精模**
   - **黄鹤楼及蛇山公园轴线**采用程序化建模。五层主楼由逐层收分的八角回廊、格扇门窗、朱柱、斗拱和抱厦构成。瓦面、屋脊、滴水和檐口灯带共用翼角曲线，夜间格窗透出暖光。三级石台带四面阶梯和栏杆，周边保留白云阁、胜像宝塔、千禧吉祥钟亭与牌坊。
   - 同步精雕武汉长江大桥（双层钢桁架+经典双塔桥头堡）、龟山电视塔、晴川阁、鹦鹉洲国际橘红三塔悬索大桥、武汉绿地中心（475.6 m 流线三瓣退台）、江汉关大楼、巴公房子、琴台大剧院、东湖磨山楚天台、武汉大学老斋舍/樱顶老图/牌坊、辛亥革命红楼、湖北省博物馆、光谷广场星河雕塑与东湖凌波门栈桥。
   - 支持在 `web/public/models/<landmark_id>.glb` 放置自定义 GLB 模型无缝替换内置精模。
4. **PBR 材质、生态植被、动态水体与四季天气**
   - 10 套 `1024×1024` 程序化 PBR 立面图集 + 每 `1km` 瓦片 `1024×1024` 融合高分地表贴图（保留操场红跑道、足球场、车道标线与江滩层次）。
   - **EZ-Tree 15 种内置树种生态林系 (`@dgreenheck/ez-tree`)**：将 EZ-Tree 官方 15 套树种/灌木预设映射至武汉 4 类生态分区——山林密林（`Pine Large/Medium/Small`、`Oak Large/Medium`、`Bush 1`）、湖堤滨江林带（`Aspen Large/Medium`、`Ash Medium`、`Bush 2`）、武大/磨山樱花林（`Oak Small` 与 `Bush 3` 樱花化着色）及城市公园与法桐林荫道（`Oak Medium`、`Ash Large/Small`、`Aspen Small`），并同步用于黄鹤楼蛇山古松；前端采用全局 `InstancedMesh` 池化渲染、防实例化坍塌的 GPU 微风顶点摆动及远景多瓣聚合树冠 LOD1，兼容四季色彩与雨雪积雪着色器。
   - **大面积风格化草地与景观绿篱 (`three-stylized / WeedsJS`)**：参考 `three-stylized` 与 `WeedsJS` 方案，以 1 个全局 `InstancedMesh` 渲染多叶片弯曲渐变草丛（多频风浪、根部 AO 到叶尖暖光过渡、春季野花点缀、四季/雨雪联动与远距平滑淡出），另以 1 个全局 `InstancedMesh` 沿黄鹤楼/红楼/省博/琴台广场、东湖绿道、江滩公园及林荫道生成多瓣修剪景观绿篱（`绿篱`）。
   - 春夏秋冬各有树冠疏密、叶色、草地、水色与光照变化。降水粒子参与深度测试，湿润、反光和积雪按材质与朝向计算。
   - 自定义 GLSL 动态水面 Shader（双层波纹、Fresnel 天空反射、日落金色波光带、入夜霓虹倒影）+ 长江轮渡、知音号与东湖画舫动态尾波。
   - 晴日 / 落日 / 入夜（两江四岸灯光秀）三态平滑过渡 + `PMREM` IBL 环境反射 + `PCFSoftShadowMap` + `UnrealBloomPass` + `ACESFilmicToneMapping`。
5. **暗黑磨砂玻璃 UI 与交互式「游览地图」**
   - 内置 51 个武汉精选机位、7 组定制线条 SVG 地标快捷 Dock、`360° 环视`、`高空俯瞰`、`自动漫游`、实时旋转指南针、DEM 防穿地抛物线飞行相机，以及支持搜索、8 大片区筛选与**点击地图任意空白处自由取景**的 2D 交互游览地图。

---

## 目录结构

```text
wuhan-3D/
├── config/wuhan.json           # 武汉地理参数、水系/湖堤/山体/风貌区、核心地标与 51 个精选机位配置
├── data_raw/                   # 自动下载缓存的公开 GIS 原始数据
│   └── external/               # 即插即用外部高精度学术数据集挂载目录
├── data_cache/                 # OSM 矢量抽取与城市分析中间产物
├── pipeline/                   # 离线 Python GIS 数据融合与 1km 分块管线
│   ├── geo_utils.py            # WGS84 <-> 武汉 ENU 精确投影
│   ├── fetch_data.py           # 多源公开数据断点拉取 + external/ 自动识别
│   ├── terrain_hydro.py        # 保峰 DEM 平滑、分级水体压平、江滩堤岸与东湖长堤塑形
│   ├── urban_analyzer.py       # 重点区域自动分割 & 地标显著度评分
│   ├── building_processor.py   # 多源高度融合、防悬空石砌台基与风貌/屋顶分配
│   ├── hill_forest.py          # 蛇山与龟山沿山脊补植，避开道路、建筑和水域
│   ├── vegetation_processor.py # 4 类生态分区植被生成（严格剔除建筑/道路/水体/球场）
│   ├── ground_texture.py       # 每 Chunk 1024×1024 复合高分地表贴图烘焙
│   ├── chunk_exporter.py       # 1000m×1000m 流式分块、全局 DEM 与 2D 游览地图导出
│   ├── verify_data.py          # 数据质量自动化自检脚本
│   └── run_pipeline.py         # 管线总控 CLI
├── web/                        # Vite + TypeScript + Three.js (WebGL2) 前端应用
│   ├── public/data/            # 管线生成的分块数据、地表贴图与 manifest.json
│   ├── public/models/          # 可选外部地标 .glb 精模替换目录
│   └── src/
│       ├── engine/             # 渲染引擎、大气、材质库、水面 Shader、分块流式管理、地标与相机
│       └── ui/                 # 磨砂玻璃 HUD、交互式 2D 游览地图与弹窗
└── scripts/
    ├── verify_visual.py        # Playwright 城市机位与游览地图验收
    └── verify_climate.py       # 四季、雨雪、时段组合与响应式控件验收
```

---

## GitHub 与 Cloudflare Pages 发布

仓库包含已经生成的 `web/public/data/`。发布现有城市时跳过 Python 管线，直接在 `web/` 下使用 Node.js 22.22.1 执行以下命令。

```bash
cd web
npm ci
npm test
npm run build
npm run check:dist
npm run preview
```

将项目推送到 GitHub 后，在 Cloudflare Pages 连接该仓库，选择以下设置。

| 设置 | 值 |
| --- | --- |
| 生产分支 | `main` |
| 根目录 | `web` |
| 构建命令 | `npm test && npm run build && npm run check:dist` |
| 输出目录 | `dist` |
| Node.js 版本 | `22.22.1`，见 `web/.node-version` |

- 提交源码、锁文件、构建脚本及完整的 `web/public/`。原始数据、虚拟环境、视频、截图、依赖和构建产物由根目录的 `.gitignore` 排除。公开发布前确认数据与图片的再分发许可及署名。
- `web/build/city-assets.mjs` 在构建时提取 ez-tree 原图，将城市文件写入 `dist/city/<内容哈希>/`。更新数据时同步提交清单和分块，重新构建后整套城市资源会使用新地址。可选 GLB 需在构建前放入 `web/public/models/`。
- `web/public/_headers` 为带版本的城市文件和 Vite 资源配置一年缓存，入口 HTML 每次重新验证。开发服务仍读取 `public/data/`。本地预览只核对功能，上线后再检查实际 HTTP 缓存响应头。
- `npm run check:dist` 检查部署文件数量、大小、地表贴图、分块数据、道路遮罩和树木纹理。升级 ez-tree 后如图片格式改变，需要同步调整提取逻辑。

## 快速开始

### 1. 环境安装

**Python 离线数据管线环境（Python 3.10+）**：

```bash
cd /home/shilei/study/wuhan-3D
python3 -m venv .venv
source .venv/bin/activate
pip install osmium pyogrio shapely rasterio pyproj numpy scipy Pillow requests playwright
```

**前端渲染引擎环境（Node.js 22.22.1）**：

```bash
cd /home/shilei/study/wuhan-3D/web
npm ci
```

### 2. 运行离线 GIS 数据管线

**快速开发闭环模式 (`--profile dev`)**（涵盖两江核心、龟蛇两山、黄鹤楼、汉口历史区、东湖全貌、武大与光谷广场）：

```bash
cd /home/shilei/study/wuhan-3D
.venv/bin/python -m pipeline.run_pipeline --profile dev
```

**全区完整构建模式 (`--profile full`)**（约 `29 km × 21 km`，覆盖南湖、墨水湖、青山江滩、杨泗港大桥与二七大桥等全部主城范围）：

```bash
.venv/bin/python -m pipeline.run_pipeline --profile full
```

若原始数据已缓存在 `data_raw/`，可加 `--skip-download` 直接离线重建；运行结束会自动执行 `pipeline/verify_data.py` 校验几何完整性、水体压平与防悬空基座。

### 3. 启动前端 3D 应用

```bash
cd /home/shilei/study/wuhan-3D/web
npm run dev
```

浏览器访问 `http://localhost:5173/`（或局域网/WSL2 地址 `http://<本机IP>:5173/`，Vite 默认监听 `0.0.0.0:5173`）即可体验。生产构建命令：

```bash
cd /home/shilei/study/wuhan-3D/web
npm run build && npm run preview
```

---

## 季节与天气

右上角的时段、天气、季节可以独立切换。初始场景为春季、白昼、晴朗。切换机位、进入自动漫游或重新加载分块会沿用当前选择。

| 地点 | 建议操作 | 可观察的变化 |
| --- | --- | --- |
| 武汉大学老斋舍与樱顶 | 在晴朗白昼依次切换四季 | 春天粉樱、夏天浓绿树冠、秋天金黄与红叶、冬天裸枝和常绿树 |
| 黄鹤楼、长江大桥 | 从降雨切换为降雪 | 雨中路面和桥面出现湿亮斑块，墙面变暗。雪主要覆盖屋顶和树冠，道路保留较深的通行带 |
| 东湖绿道 | 贴近水面切换雨雪，再切换入夜 | 降雨增加波动与雨滴涟漪，降雪时水色转冷、岸边泛白，入夜后保留倒影 |

已有分块可直接使用。地表烘焙会同时生成 `web/public/data/road_masks.json`，其中每个有路网的分块对应一张 512×512 单色遮罩。开发服务保留合并文件。生产构建将遮罩拆成原始 PNG，雨雪或赛博朋克效果启用时按近中景分块请求。旧数据缺少此文件时仍有地表湿润与积雪，重新运行离线管线即可补全道路细节。降水效果随选择渐变，水位、积雪厚度和融雪不做物理模拟。

可通过浏览器控制台组合场景。第二个参数传入 `true` 可跳过过渡。

```js
const city = window.__WUHAN3D__;
city.setMood('night');       // sunny | sunset | night
city.setWeather('rain');     // clear | rain | snow
city.setSeason('autumn');    // spring | summer | autumn | winter
```

---

## 外部高精度学术数据集挂载指南（可选增强）

管线支持开箱即用，同时也为高精度学术数据集预留了即插即用目录 `data_raw/external/`。将任意文件放入后重新运行 `pipeline.run_pipeline` 即可自动识别融合：

| 数据集 | 放入路径与命名规则 | 作用 |
| :--- | :--- | :--- |
| **3D-GloBFP** | `data_raw/external/*globfp*.gpkg` (或 `.parquet/.geojson/.shp`) | 补充全球三维建筑平面轮廓与单体高度 |
| **CNBH-10m** | `data_raw/external/*cnbh*.tif` | 10 m 分辨率中国建筑高度栅格交叉校正 |
| **GHS-BUILT-H** | `data_raw/external/*ghs*.tif` | 区域平均建筑高度异常校验 |
| **UGS-1m** | `data_raw/external/*ugs*.tif` | 1 m 精细城市绿地分布增强植被覆盖 |
| **实拍建筑立面** | `data_raw/external/facades/*.jpg` (或 `.png/.webp`) | 自动复制并替换前端现代办公/住宅/红砖立面纹理 |
| **自定义地标 GLB** | `web/public/models/<landmark_id>.glb` | 前端启动时自动探测并无缝替换对应内置精模（如 `yellow_crane_tower.glb`） |

---

## 自动化视觉验收（Playwright）

在启动前端本地服务（`npm run dev` 或 `npm run preview`）后，运行：

```bash
cd /home/shilei/study/wuhan-3D
.venv/bin/python scripts/verify_visual.py http://127.0.0.1:5173/
```

脚本将自动截取全部 8 大验收场景（共 10 张高分图）保存至 `verify_shots/`，并自动校验游览地图自由取景、Draw Calls 与零控制台报错。

启动本地服务后，运行四季和天气的专项检查。

```bash
.venv/bin/python scripts/verify_climate.py http://127.0.0.1:5173/
```

脚本将武大四季、黄鹤楼雨雪、东湖夜雨和东湖雪景共 8 张截图保存到 `verify_shots/climate/`，同时检查树形、天气切换、道路遮罩加载、控件状态、不同屏幕宽度下的布局和浏览器报错。
