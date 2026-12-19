你是一名资深 WebGL / Three.js 3D 图形工程师。请为当前项目实现类似《全境封锁 / 看门狗》的“战术情报 AR 空间叠加（Tactical Intelligence AR Overlay）”风格。

### 1. 基础场景低饱和处理 (Base Environment)
- 压低整体自然场景饱和度（Saturation ~ 0.55），使用低对比度阴天环境光：HemisphereLight(0x555c66, 0x1c2128, 0.5)。
- 建筑与地面使用冷灰、暗水泥 PBR 材质（metalness: 0.2, roughness: 0.75），无自发光，为发光 AR 元素留出视觉空间。

### 2. 空间 AR 叠加元素 (Custom AR Shaders)
- 环形雷达扫描波 (Radar Rings)：使用平面圆形 Mesh 配合自定义 ShaderMaterial。传入 uTime、uCenter、uMaxRadius。在 Fragment Shader 中实现沿中心向外扩散的同心脉冲环（青色 #00e5ff 与橙色 #ff6a00 互补），带指数衰减、高频干涉细线和点阵粒子效果。设置 transparent: true, blending: AdditiveBlending, depthWrite: false。
- 建筑高亮线框：使用 EdgesGeometry / LineSegments2 获取核心地标建筑的边缘，材质为不衰减的发光青色/橙色线条（LineBasicMaterial，#00f0ff）。
- 地面战术路径：沿路网生成平面 Band / Ribbon Mesh，配合带箭头或虚线流动的自定义 Shader，实现橙色（#ff7700）方向引导动画。

### 3. 空间 3D 数据标牌与 UI (3D Spatial UI)
- 在关键建筑、桥梁节点上方挂载悬浮的 AR 标牌。
- 结合 CSS2DRenderer / CSS3DRenderer 或 CanvasTexture，制作包含坐标（如 SYS_LOC、STRUCT_ID）、扫描进度条、测距数据线与定位十字准星的科技感标签。
- 带有微弱的垂直浮动与 2D/3D 朝向约束（Billboard），并带有轻微的电磁干扰（Flicker）动画。

### 4. 后期处理 (Post-Processing)
- 配合 UnrealBloomPass（threshold: 0.95, strength: 0.5），仅让 AR 的发光线框、扫描波和 UI 节点产生锐利高科技光晕，物理建筑保持冷峻无光。