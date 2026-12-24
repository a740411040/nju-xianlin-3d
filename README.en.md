<div align="center">
<p><a href="README.md">简体中文</a> · English</p>
<img src="screenshots/south-gate.png" alt="South gate in the Xianlin Campus 3D scene" width="100%">
<h1>Nanjing University Xianlin Campus 3D</h1>
<p><strong>From a campus panorama to a freely explorable journey through Xianlin.</strong></p>
<p>Three.js · OpenStreetMap · Vite</p>
<p><a href="#getting-started">Getting started</a> · <a href="#explore">Explore</a> · <a href="#controls">Controls</a> · <a href="#project-structure">Project structure</a></p>
</div>

> This is an interactive browser-based 3D campus experience. Screenshots are rendered by the project; buildings, interiors and surroundings include simplified or illustrative elements. Routes are for exploration, not a substitute for real-world maps or navigation.

## A glimpse of Xianlin

Start with an aerial view, then explore roads, squares and the lakeside at ground level. Places, routes, time and weather offer different ways to see the campus.

![Aerial view of the campus](screenshots/aerial.png)
<p align="center"><sub>Aerial view · Project render</sub></p>

![Lakeside view](screenshots/lake.png)
<p align="center"><sub>Lakeside · Project render</sub></p>

## explore

| Experience | What you can do |
| --- | --- |
| Views | Switch among aerial, walking, cycling and flying views. |
| Places and routes | Find places, view cards, jump nearby or generate a route. |
| Interiors | Enter supported illustrative interiors and return outdoors. |
| Environment | Adjust time, weather and quality; toggle labels and ambient sound. |
| Save and export | Save a screenshot or export a campus GLB from the tools panel. |

## Getting started

Requirements: Node.js (20 or newer recommended), npm and a modern WebGL-capable browser. Installing dependencies for the first time requires a network connection.

### Development

```bash
git clone https://github.com/a740411040/nju-xianlin-3d.git
cd nju-xianlin-3d
npm ci
npm run dev
```

Open the local address printed in the terminal. The default development address is `http://localhost:5178/`; if the port is occupied, use the address shown. Press `Ctrl+C` in the terminal to stop the server.

### Build and preview

```bash
npm run build
npm run preview
```

The build output is in `dist/`. Use the preview address printed in the terminal. Do not open the source `index.html` directly; access the project through the development or preview server.

On Windows, after building and installing Python, you can also double-click `启动南大仙林3D.bat` to serve `dist/` locally. If the build files are missing, run `npm run build` first.

## Controls

Use the view buttons to switch between aerial, walking, cycling and flying modes. Drag the scene to adjust the view. Follow the on-screen hints for controls in the current mode.

Click a landmark or find a place in the places panel to view its card and jump nearby. Select a start and destination to generate a route. Supported locations can be entered as illustrative interiors and exited back outdoors. The tools panel provides environment, quality, screenshot and export options.

## Project structure

| Path | Purpose |
| --- | --- |
| `src/` | Scene, interaction and interface modules |
| `public/` | Static assets used by the page |
| `data/raw/` | Scene-related source data |
| `scripts/` | Data processing, launch and verification scripts |
| `screenshots/` | Project images used in the README |
| `index.html`, `package.json` | Page entry, dependencies and build scripts |

## Data and credits

This project uses OpenStreetMap data. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under the ODbL. Please follow the attribution and licence requirements when using or distributing the data.

## Tips

The first load may take some time. If the scene is not smooth, lower the quality in the tools panel or check whether hardware acceleration is enabled in your browser. Issues and suggestions are welcome in the repository's Issues.
