# Forma — 3D Shop Interior Studio & AI Shopkeeper Robot

**Forma** converts shop interior photos into an interactive 3D shop walkthrough (with `.glb` export) and includes a voice-enabled **3D AI Shopkeeper Robot** that talks with customers.

> **100% Dockerized — Zero Local Dependencies:**  
> You do **not** need Node.js, Python, or `npm` installed on your laptop. Everything (Vite build, Three.js, Express backend, and static assets) runs inside Docker.

---

## 1. Prerequisites

- **Docker Desktop** (Windows / macOS) or **Docker Engine + Docker Compose** (Linux).
- A modern Chromium browser (**Chrome** or **Edge** recommended for Web Speech API voice input/output and WebGL/WASM).

---

## 2. How to Start & Run (Docker Only)

### Option A — Windows 1-Click Start
1. Make sure **Docker Desktop** is running.
2. Double-click **`start-server.bat`** in the project root.
3. It builds/starts the `forma-3d-studio` container and automatically opens **http://localhost:3001**.

### Option B — Any OS (Windows / macOS / Linux Terminal)
From inside the extracted `Forma` folder:

```bash
# Build and start in background
docker compose up -d --build

# Check container status
docker ps

# View server logs
docker compose logs -f forma

# Stop the container
docker compose down
```

Once started, open **http://localhost:3001** in your browser.

---

## 3. Features & Usage

### Page 1: **3D Shop Studio**
1. Click **Load Sample Shop** (loads sample photos from `./image/`) or upload **1 wide-angle shop interior photo** (or 2–3 angles).
2. Choose an engine (default works **100% free with no API key**):
   - **`First-Person 3D Walkthrough (Free · WASD + 360° Objects)`** *(Default)*:
     - Uses in-browser **Depth-Anything-V2** (`@huggingface/transformers`) + Three.js (`src/utils/showroomBuilder.js`).
     - Places the camera at the shop entrance facing inside, hides exterior grids, and lets you walk inside.
     - **Controls:**
       - `W / A / S / D` or `Arrow Keys`: Walk forward / strafe / backward
       - `Q / E` or **Mouse Drag**: Look left / right / up / down
       - **Mouse Wheel Scroll**: Move forward / backward
       - Toolbar buttons: **Entrance**, **Look Left**, **Look Right**, **Look Back**, **Fullscreen**, **Download .GLB**
   - **`Free Local 3D Orbit`**: Full-mesh orbit inspection using `src/utils/depth3dBuilder.js` + `src/utils/multiViewAligner.js`.
   - **`Demo Layout`**: Procedural 3D shop interior (`src/utils/shopSceneBuilder.js`).
   - **Optional Cloud 3D Engines**: `Fal.ai TRELLIS`, `Meshy AI`, `Tripo3D` (only if you add API keys to `.env`).

### Page 2: **AI Shopkeeper Robot**
- Interactive 3D animated robot (`src/components/RobotAvatar3D.jsx`) with `idle`, `listening`, `thinking`, and `speaking` animations.
- **Voice Input (STT) & Voice Output (TTS)** via browser **Web Speech API** (`SpeechRecognition` + `speechSynthesis`) in `src/components/ShopkeeperChatPage.jsx`.
- **Built-in Local Shopkeeper AI** works out of the box with **no API key** (`server/providers/shopkeeperChat.js`).
- **Optional Free LLM Upgrade:** Add a free-tier `GROQ_API_KEY` (https://console.groq.com) or `GEMINI_API_KEY` (https://aistudio.google.com) to `.env`.

---

## 4. Optional Environment Configuration (`.env`)

Everything works out of the box **without** a `.env` file.  
If you want to add optional free or cloud API keys:

```bash
cp .env.example .env
```

Available variables in `.env.example`:
- `PORT=3001`
- `GROQ_API_KEY=` *(optional, free tier for fast AI Shopkeeper chat)*
- `GEMINI_API_KEY=` *(optional, free tier for AI Shopkeeper chat)*
- `FAL_KEY=` *(optional, Fal.ai TRELLIS 3D)*
- `MESHY_API_KEY=` *(optional, Meshy 3D)*
- `TRIPO_API_KEY=` *(optional, Tripo3D)*

After editing `.env`, recreate the container:
```bash
docker compose up -d --build
```

---

## 5. Project Structure (For Developers & AI Agents)

```text
Forma/
├── Dockerfile                 # Multi-step Node 22 Slim image (builds Vite + runs Express)
├── docker-compose.yml         # Runs forma-3d-studio on port 3001 + mounts ./image & forma_data volume
├── .dockerignore              # Excludes node_modules, dist, data, .env, .git
├── start-server.bat           # Windows 1-click Docker launcher
├── .env.example               # Template for optional API keys
├── package.json               # Dependencies (react, three, @huggingface/transformers, express, multer)
├── vite.config.js             # Vite build config (proxies /api -> localhost:3001 in dev)
├── index.html                 # App entry HTML
├── image/                     # Sample shop interior photos (mounted read-only in Docker)
├── server/
│   ├── index.js               # Express API + static serving of built dist/ on port 3001
│   └── providers/
│       ├── index.js           # 3D provider router (fal / meshy / tripo / demo)
│       ├── fal.js             # Fal.ai TRELLIS multi-view adapter
│       ├── meshy.js           # Meshy multi-image-to-3d adapter
│       ├── tripo.js           # Tripo3D multiview adapter
│       ├── demo.js            # Demo reconstruction job
│       └── shopkeeperChat.js  # AI Shopkeeper chat (Groq / Gemini / built-in local fallback)
└── src/
    ├── main.jsx               # React entry point
    ├── App.jsx                # Top nav (3D Studio / AI Shopkeeper Robot) & upload/job state
    ├── index.css              # Dark studio & chat styles
    ├── components/
    │   ├── ShopViewer3D.jsx   # Three.js viewport (First-Person Walkthrough + Orbit + .GLB export)
    │   ├── RobotAvatar3D.jsx  # Animated 3D Shopkeeper Robot in Three.js
    │   └── ShopkeeperChatPage.jsx # Voice (STT/TTS) & text customer chat UI
    └── utils/
        ├── showroomBuilder.js # Rigid 5-plane projective room + detached 360° objects + colliders
        ├── depth3dBuilder.js  # In-browser Depth-Anything-V2 + Three.js perspective mesh builder
        ├── multiViewAligner.js# Feature matching & RANSAC 3D view alignment
        └── shopSceneBuilder.js# Procedural demo shop interior builder
```

---

## 6. Backend API Endpoints

- `GET /api/health` — Returns configured 3D & chat providers.
- `GET /api/sample-photos` — Lists sample images from `./image/`.
- `POST /api/reconstruct` — Starts a 3D reconstruction job (multipart images or `sampleNames`).
- `GET /api/jobs/:id` — Polls job progress and returns result `.glb` URL or demo payload.
- `POST /api/robot-chat` — Sends `{ shopName, messages }` to the AI Shopkeeper (`groq`, `gemini`, or `local-shopkeeper`).

---

## 7. Note Before Creating a `.zip` to Share

- **Do not include `.env`** in the `.zip` if you added personal API keys (share `.env.example` instead).
- Do not include `node_modules/`, `dist/`, or `data/` — Docker builds everything cleanly inside the container.
