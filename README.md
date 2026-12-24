<div align="center">
<p>简体中文 · <a href="README.en.md">English</a></p>
<img src="screenshots/south-gate.png" alt="仙林校区 3D 场景中的南大门" width="100%">
<h1>南京大学仙林校区 3D</h1>
<p><strong>从一张校园全景，走进一段可以自由探索的仙林之旅。</strong></p>
<p>Three.js · OpenStreetMap · Vite</p>
<p><a href="#快速开始">快速开始</a> · <a href="#探索校园">探索校园</a> · <a href="#操作指南">操作指南</a> · <a href="#项目结构">项目结构</a></p>
</div>

> 本项目是浏览器中的交互式校园 3D 展示。截图均来自项目渲染画面；建筑、室内及校外环境包含简化或示意内容，路线仅供体验参考，不替代实地地图与导航。


## 一眼仙林

从鸟瞰掌握校园的空间布局，再切换到地面视角，沿道路、广场和湖畔慢慢探索。地点卡片、路线、时间与天气设置让同一座校园有不同的观看方式。

![仙林校区鸟瞰渲染画面](screenshots/aerial.png)
<p align="center"><sub>校园鸟瞰 · 项目实时渲染截图</sub></p>

![仙林校区湖畔渲染画面](screenshots/lake.png)
<p align="center"><sub>湖畔视角 · 项目实时渲染截图</sub></p>

## 探索校园

| 体验 | 可以做什么 |
| --- | --- |
| 鸟瞰与漫游 | 在全景、步行、骑行和飞行视角之间切换，观察校园与周边 |
| 地点与路线 | 查找校园地点，查看地点卡片，跳转到附近或生成路线 |
| 室内探索 | 从支持进入的地点进入示意室内，再返回室外 |
| 环境与画面 | 调整时间、天气和画质，切换地标标注与环境音 |
| 保存与导出 | 保存当前视角截图，或从工具面板导出校园 GLB |

## 快速开始

需要 Node.js（建议 20 或更新版本）、npm，以及支持 WebGL 的现代浏览器。首次安装依赖需要网络连接。

### 开发模式

```bash
git clone https://github.com/a740411040/nju-xianlin-3d.git
cd nju-xianlin-3d
npm ci
npm run dev
```

在浏览器打开终端给出的本地地址。开发服务器默认使用 `http://localhost:5178/`；若端口已占用，以终端实际输出为准。停止服务可在终端按 `Ctrl+C`。

### 构建与预览

```bash
npm run build
npm run preview
```

构建产物位于 `dist/`。预览地址请以终端输出为准；不要直接双击源目录中的 `index.html`，请通过开发或预览服务器访问。

Windows 用户也可在完成构建、安装 Python 后双击 `启动南大仙林3D.bat`。该启动项通过本机服务打开 `dist/`；若提示找不到构建文件，先执行 `npm run build`。

## 操作指南

打开页面后，使用界面中的视角按钮切换鸟瞰、步行、骑行或飞行。拖动场景调整视线；具体按键和当前模式提示以页面为准。

点击地标或在地点面板中查找地点，可查看卡片并跳转到附近；选择起终点可生成路线。支持室内的地点可进入示意空间并返回室外。工具面板提供环境、画质、截图和导出选项。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `src/` | 场景、交互与界面模块 |
| `public/` | 页面使用的静态资源 |
| `data/raw/` | 场景相关原始数据 |
| `scripts/` | 数据处理、启动与验证脚本 |
| `screenshots/` | README 使用的项目截图 |
| `index.html`、`package.json` | 页面入口与依赖、构建脚本 |

## 数据与致谢

项目使用 OpenStreetMap 数据，感谢其贡献者。地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，按 ODbL 授权；使用或再分发数据时请遵循相应条款。

## 体验提示

首次加载可能需要一些时间。若画面不流畅，可在工具面板降低画质，或检查浏览器是否启用了硬件加速。欢迎通过仓库 Issues 反馈问题与建议。
