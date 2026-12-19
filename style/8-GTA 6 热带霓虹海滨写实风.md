你是一名资深 WebGL / Three.js 3D 图形工程师。请为当前 Three.js 城市项目实现《GTA 6》（罪恶都市 / 雷奥奈达）风格的“热带霓虹海滨写实（Tropical Sunset & Neon Coastal）”视觉效果。

### 1. 亚热带落日天光与湿热空气透视 (Subtropical Golden-Pink Sky & Haze)
- 天空采用标志性的迈阿密黄金时刻至粉紫黄昏过渡：使用自定义天空盒 Shader 或 THREE.Sky 改造渐变色（天顶深紫蓝 #1b234a -> 中空粉紫 #9e4770 -> 地平线暖桃橘金 #ff8c5a），并渲染低角度暖金太阳与柔和晕光。
- 主光源配置低角度高暖度 DirectionalLight(0xff9e5e, 1.8) 开启柔和阴影（PCFSoftShadowMap），在建筑与路面拉出修长暖色侧逆光；搭配冷紫粉色环境补光 HemisphereLight(0x8862a8, 0x2a1f2d, 0.65)。
- 湿热海滨雾霾：设置暖紫粉调指数雾 FogExp2(0x6b4b63, 0.00085)，并通过高度衰减使远景天际线与跨海大桥柔和地融进地平线晚霞的氤氲湿气中。

### 2. 海滨建筑、Art Deco 霓虹与写实路面 (Coastal PBR & Art Deco Neon)
- 建筑材质：保留高度写实的现代玻璃幕墙（高反射晚霞天空）与滨海 Art Deco 浅粉/米白粉刷墙面（roughness: 0.55 ~ 0.7，略带海风侵蚀做旧感）。
- 克制而复古的霓虹装饰：沿沿海酒店外立面轮廓、檐口和招牌布设细长高亮霓虹灯管（粉红 #ff3ca6、蒂芙尼青 #00f5d4、暖珊瑚橙 #ff7b29），emissiveIntensity 设为 2.2 ~ 3.5，与赛博朋克的凌乱全息形成明显区分，强调干净的复古线条感。
- 滨海公路与人行道：略带微颗粒反光的写实沥青（roughness: 0.35 ~ 0.6），局部保留阵雨后的微湿地渍高光，路面标线与减速带清晰锐利。

### 3. 动态热带海面与风动棕榈树 (Tropical Ocean & Swaying Palms)
- 海岸水体：使用 THREE.Water 或自定义波浪法线 Shader，基色为深蓝绿至浅滩碧绿渐变（#0a4d68 -> #05bfdb），表面重点映射天空的暖金与粉紫波光（Specular Sun Glitter）。
- 标志性棕榈树：沿海岸大道和中央隔离带使用 InstancedMesh 批量布置高低错落的椰子树/棕榈树，在 vertexShader 中通过 onBeforeCompile 注入基于高度和时间的风动摇曳偏移（sin(uTime * 1.8 + worldPos.x * 0.2)），在落日逆光下形成极强的热带剪影氛围。

### 4. 高密度滨海车流与城市烟火气 (Lively Coastal Traffic)
- 沿海主干道与跨海大桥通过 InstancedMesh 部署高密度现代车辆（跑车、敞篷车、SUV），车身采用 MeshPhysicalMaterial（clearcoat: 1.0, clearcoatRoughness: 0.08）反射晚霞与路边霓虹。
- 为车辆配置清晰的双点式暖白前大灯与高饱和正红尾灯，配合沿街温暖路灯，在黄昏暗部营造热闹真实的城市生活感；近海可加入少量缓慢移动的游艇与微弱尾迹。

### 5. 现代电影级调色与后期管线 (Filmic Post-Processing)
- 开启 ACESFilmicToneMapping，toneMappingExposure 设为 1.0 ~ 1.1，保持高动态范围与明快通透的色彩张力。
- 使用 HalfFloatType 帧缓冲配合克制的 UnrealBloomPass（threshold: 1.05, strength: 0.55, radius: 0.5），仅让落日余晖边缘、海面太阳反光点、Art Deco 霓虹灯管与车灯柔和泛光。
- 调色风格（Color Grading）：轻度提升整体色彩饱和度（~1.12），暗部注入极微弱的冷蓝紫，中亮部偏向暖金与蜜桃粉；叠加轻微太阳眩光（Lens Flare）与细腻胶片颗粒（Film Grain），呈现 RAGE 引擎般的次时代主机实机质感。