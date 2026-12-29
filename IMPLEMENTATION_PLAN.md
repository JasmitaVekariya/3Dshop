# Forma — Compositional 3D Shop Reconstruction & First-Person Walkthrough Plan

## Goal
Convert **1 wide-angle shop interior photo** into a **clean, solid, walkable 3D shop model (`.glb`)** where:
- Walls, floor, ceiling, shelves, counters, fridges, and products are **real, fixed 3D objects** (no stretched triangles, no warped relief sheets, no overlapping seams).
- Every object uses **perspective-corrected textures cropped from the original photo** so it looks like the exact same shop.
- A customer can **walk inside the 3D shop in First-Person (`WASD` + mouse look)** from the entrance all the way to the back wall and fridge with proper collision boundaries.

---

## Target Pipeline Architecture

```text
User uploads shop photo
         ↓
1. AI Object Detection (Gemini 2.0 Flash Free Tier)
   └─ Detects walls/room, shelves, counters, fridges, chairs, fans, products
         ↓
2. Object Segmentation & Cropping (Canvas / Alpha Masking)
   └─ Isolates each object & removes background for clean crops/3D generation
         ↓
3. Depth Anything V2 (In-Browser ONNX)
   └─ Estimates room depth (width, height, length) + per-object (x, y, z) & (w, h, d)
         ↓
4. Hybrid 3D Scene Reconstruction
   ├─ Three.js Parametric Modeling        ├─ Image-to-3D AI (Free HF Spaces / TripoSR)
   │  • Walls, tiled floor, ceiling       │  • Chairs, ceiling fans
   │  • Shelves, brackets, counters       │  • Irregular products / organic items
   │  • Fridges, tables, boxes, bottles   │
         ↓                                         ↓
5. Original Photo Texturing (Homography / Perspective-Unwarped Crops)
   └─ Maps exact shop photo pixels cleanly onto 3D faces with zero stretching
         ↓
6. Complete 3D Shop Scene Assembly + .GLB Export
   └─ Fixed-size, grounded 3D objects + collision boxes
         ↓
7. First-Person Customer Walkthrough
   └─ Walk from entrance to back fridge (WASD / Arrow keys + Mouse Look + Collision)
```

---

## Free API & Tech Stack

| Layer | Recommended Free Option | Notes |
| :--- | :--- | :--- |
| **AI Object Detection** | **Google Gemini 2.0 Flash** (`GEMINI_API_KEY` from Google AI Studio) | Free tier, native `[ymin, xmin, ymax, xmax]` 2D bounding boxes + JSON output |
| **Depth Estimation** | **Depth-Anything-V2-Small** (`@huggingface/transformers`) | Already running 100% free in the browser |
| **Object Segmentation** | **HTML5 Canvas + Alpha/Edge Masking** (or **Transformers.js SAM / RMBG-1.4**) | Isolates irregular objects (chairs, fans) cleanly |
| **Parametric 3D Modeling** | **Three.js** | Builds crisp walls, floors, shelves, counters, fridges, boxes, bottles |
| **Complex Object 3D** | **Free HuggingFace Space (TripoSR / InstantMesh)** or Three.js fallback | Generates `.glb` for chairs, ceiling fans, irregular objects |
| **Walkthrough & Export** | **Three.js `PointerLockControls` + `GLTFExporter`** | First-person customer movement + `.glb` download |

---

## Step-by-Step Implementation Plan

### Step 1: AI Shop Scene Analyzer (`/api/analyze-shop`)
- **Files:** `server/providers/shopAnalyzer.js`, `server/index.js`
- **What we build:**
  - Backend endpoint `POST /api/analyze-shop` that sends the uploaded shop photo to **Gemini 2.0 Flash** (`GEMINI_API_KEY`).
  - Prompt returns strict JSON:
    - `room`: estimated `aspectRatio`, `floorColor`, `wallColor`, `ceilingColor`, `depthEstimateMeters`
    - `objects[]`: each with `id`, `category` (`fridge` | `counter` | `shelf_unit` | `product_group` | `chair` | `ceiling_fan` | `light_panel`), `label`, `box_2d: [ymin, xmin, ymax, xmax]`, `wall_attachment` (`left` | `right` | `back` | `floor` | `ceiling`), and `modeling_type` (`parametric` | `image_to_3d`).
- **Verification:** Upload a sample shop photo and inspect the returned JSON bounding boxes.

---

### Step 2: Perspective-Unwarped Photo Cropper & Segmentation
- **Files:** `src/utils/textureCropper.js`
- **What we build:**
  - Crops each detected `box_2d` from the original high-res photo.
  - For angled wall objects (left shelves, right shelves, counter side), applies **perspective quad unwarping (homography)** on an HTML5 Canvas so angled shelves/counters become straight rectangular textures (eliminating stretching).
  - For irregular objects (`chair`, `ceiling_fan`), applies background removal / alpha masking before Image-to-3D.
- **Verification:** Preview extracted flat textures for the fridge, counter, and shelves.

---

### Step 3: 2D Box + Depth Anything V2 → Exact 3D Placement Solver
- **Files:** `src/utils/spatialPlacement.js`
- **What we build:**
  - Runs **Depth-Anything-V2** once on the shop photo to get the room depth map.
  - Estimates the **room dimensions** (`roomWidth`, `roomHeight`, `roomDepth` — e.g., `5.2m × 3.1m × 7.0m`).
  - Samples depth inside each object's `box_2d` and snaps it cleanly to its `wall_attachment` (`left`, `right`, `back`, `floor`, `ceiling`) so **nothing floats** and **every object has fixed real-world `(x, y, z)` and `(width, height, depth)`**.
- **Verification:** Render wireframe bounding boxes in Three.js to confirm every fridge, shelf, counter, and fan sits in the exact right 3D spot.

---

### Step 4: Parametric Three.js 3D Object Factory (Zero Stretching)
- **Files:** `src/utils/objects/createRoomShell.js`, `src/utils/objects/createShopObjects.js`
- **What we build:**
  - **Clean Room Shell:** Smooth painted walls, tiled floor (with sampled shop colors + subtle tile grid), and ceiling with emissive LED panels.
  - **Parametric 3D Objects** (fixed geometry + photo-cropped textures):
    - `createFridge3D`: Metallic frame, interior shelves, glowing glass door mapped with the cropped fridge photo.
    - `createCounter3D`: Solid base, overhanging tabletop, front/top textures from photo.
    - `createShelfUnit3D`: Vertical wall brackets + horizontal planks + 3D product boxes/bottles placed on each shelf tier using the cropped product textures.
- **Verification:** Inspect each generated 3D object from all angles — zero triangle stretching, solid backs and sides.

---

### Step 5: Hybrid Image-to-3D for Irregular Objects (Chairs, Ceiling Fans)
- **Files:** `server/providers/objectTo3d.js`
- **What we build:**
  - For objects tagged `modeling_type: "image_to_3d"` (e.g., `chair`, `ceiling_fan`), sends the segmented crop to a free Image-to-3D endpoint (HuggingFace Gradio Space for TripoSR / TRELLIS, with a clean procedural Three.js fallback if offline/rate-limited).
  - Normalizes the returned `.glb` to the exact `(w, h, d)` bounding box and places it at `(x, y, z)` inside the scene.
- **Verification:** Confirm ceiling fans and counter chairs appear as full 3D meshes in the right positions.

---

### Step 6: Unified Scene Assembly & `.GLB` Export
- **Files:** `src/utils/compositionalShopBuilder.js`
- **What we build:**
  - Combines the Room Shell + Parametric 3D Objects + Image-to-3D Objects into one unified `THREE.Group` with fixed transforms and bounding-box collision data (`colliders[]`).
  - Integrates with **Download `.GLB`** (`GLTFExporter`) so the entire multi-object shop exports as a single standard `.glb` file.
- **Verification:** Export `.glb` and verify all objects stay fixed and solid.

---

### Step 7: First-Person Customer Walkthrough Mode
- **Files:** `src/components/ShopViewer3D.jsx`, `src/utils/firstPersonController.js`
- **What we build:**
  - Add a **Walk Inside (First-Person)** toggle in the viewer toolbar alongside Orbit mode.
  - Uses `PointerLockControls` + `WASD` / Arrow keys at human eye height (`1.6m`).
  - Adds **wall & object collision detection** (`colliders[]`) so the customer starts at the shop entrance, walks down the center aisle all the way to the back wall/fridge, and cannot walk through shelves, counters, or walls.
- **Verification:** Click **Walk Inside**, walk from the entrance to the back fridge, turn around to inspect shelves and counter, and confirm smooth collision and crisp 3D textures.
