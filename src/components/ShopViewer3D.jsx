import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Box, Download, Footprints, Grid, Sun, Eye } from 'lucide-react';
import { buildDemoShopScene } from '../utils/shopSceneBuilder.js';
import { createFirstPersonController } from '../utils/firstPersonController.js';

const CAMERA_PRESETS = {
  overview: { label: 'Best View', pos: [0, 1.55, 4.6], target: [0, 1.35, -1.2] },
  entrance: { label: 'Entrance', pos: [0, 1.5, 3.8], target: [0, 1.35, -2.2] },
  left: { label: 'Left Shelves', pos: [1.1, 1.45, 3.6], target: [-1.4, 1.3, -1.0] },
  right: { label: 'Right Shelves', pos: [-1.1, 1.45, 3.6], target: [1.4, 1.3, -1.0] },
  counter: { label: 'Counter', pos: [-0.6, 1.55, 4.0], target: [1.3, 0.9, 0.6] },
};

const LIGHTING_MODES = {
  warm: { label: 'Warm Store', bg: 0x0b101b, ambient: 0xfff3e0, ambientInt: 1.1, dirInt: 1.2 },
  daylight: { label: 'Daylight', bg: 0x0f172a, ambient: 0xf8fafc, ambientInt: 1.3, dirInt: 1.4 },
  studio: { label: 'Studio', bg: 0x05080f, ambient: 0xc7d2fe, ambientInt: 0.9, dirInt: 1.7 },
};

export default function ShopViewer3D({ jobResult, shopName }) {
  const containerRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const modelRootRef = useRef(null);
  const gridRef = useRef(null);
  const lightsRef = useRef(null);
  const rendererDomRef = useRef(null);
  const fpControllerRef = useRef(null);

  const [activePreset, setActivePreset] = useState('overview');
  const [walkMode, setWalkMode] = useState(false);
  const [lighting, setLighting] = useState('warm');
  const [wireframe, setWireframe] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [viewerError, setViewerError] = useState('');

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(LIGHTING_MODES.warm.bg);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.05,
      100
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(renderer.domElement);
    rendererDomRef.current = renderer.domElement;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.45;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    // Constrain orbit to interior viewing cone so camera never goes behind/outside walls
    controls.minAzimuthAngle = -Math.PI * 0.22;
    controls.maxAzimuthAngle = Math.PI * 0.22;
    controls.minPolarAngle = Math.PI * 0.32;
    controls.maxPolarAngle = Math.PI * 0.58;
    controls.minDistance = 2.0;
    controls.maxDistance = 6.2;
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.update();
    controlsRef.current = controls;

    const ambient = new THREE.AmbientLight(0xfff3e0, 1.1);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(4, 7, 5);
    dirLight.castShadow = true;
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fillLight.position.set(-4, 3, -4);
    scene.add(ambient, dirLight, fillLight);
    lightsRef.current = { ambient, dirLight };

    const grid = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
    grid.position.y = -0.005;
    scene.add(grid);
    gridRef.current = grid;

    const clock = new THREE.Clock();
    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
      if (fpControllerRef.current) {
        fpControllerRef.current.update(dt);
      } else {
        controls.update();
      }
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Load 3D model whenever jobResult changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !jobResult) return;

    let cancelled = false;
    setViewerError('');

    if (modelRootRef.current) {
      scene.remove(modelRootRef.current);
      modelRootRef.current = null;
    }

    (async () => {
      try {
        if (jobResult.mode === 'glb' && jobResult.modelUrl) {
          const loader = new GLTFLoader();
          const gltf = await loader.loadAsync(jobResult.modelUrl);
          if (cancelled) return;

          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const scale = 4.5 / maxDim;

          model.scale.setScalar(scale);
          model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
          scene.add(model);
          modelRootRef.current = model;
        } else if (jobResult.mode === 'local3d' && jobResult.sceneGroup) {
          scene.add(jobResult.sceneGroup);
          modelRootRef.current = jobResult.sceneGroup;
          applyCameraPreset('overview');
        } else if (jobResult.mode === 'demo') {
          const demoRoot = await buildDemoShopScene({
            photoUrls: jobResult.photoUrls || [],
            shopName,
          });
          if (cancelled) return;
          scene.add(demoRoot);
          modelRootRef.current = demoRoot;
        }
      } catch (err) {
        if (!cancelled) setViewerError(err.message || 'Failed to load 3D model');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [jobResult, shopName]);

  // Sync lighting, wireframe, grid, autoRotate
  useEffect(() => {
    const cfg = LIGHTING_MODES[lighting];
    if (sceneRef.current && lightsRef.current && cfg) {
      sceneRef.current.background = new THREE.Color(cfg.bg);
      lightsRef.current.ambient.color.setHex(cfg.ambient);
      lightsRef.current.ambient.intensity = cfg.ambientInt;
      lightsRef.current.dirLight.intensity = cfg.dirInt;
    }
  }, [lighting]);

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid;
  }, [showGrid]);

  useEffect(() => {
    if (!controlsRef.current || !cameraRef.current || !rendererDomRef.current) return;

    if (fpControllerRef.current) {
      fpControllerRef.current.dispose();
      fpControllerRef.current = null;
    }

    if (walkMode && jobResult) {
      controlsRef.current.enabled = false;
      fpControllerRef.current = createFirstPersonController(
        cameraRef.current,
        rendererDomRef.current,
        {
          room: jobResult.room,
          colliders: jobResult.colliders || [],
        }
      );
    } else {
      controlsRef.current.enabled = true;
      applyCameraPreset(activePreset);
    }

    return () => {
      if (fpControllerRef.current) {
        fpControllerRef.current.dispose();
        fpControllerRef.current = null;
      }
    };
  }, [walkMode, jobResult]);

  useEffect(() => {
    if (!modelRootRef.current) return;
    modelRootRef.current.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          m.wireframe = wireframe;
        });
      }
    });
  }, [wireframe, jobResult]);

  const applyCameraPreset = (key) => {
    const preset = CAMERA_PRESETS[key];
    if (!preset || !cameraRef.current || !controlsRef.current) return;
    setActivePreset(key);
    cameraRef.current.position.set(...preset.pos);
    controlsRef.current.target.set(...preset.target);
    controlsRef.current.update();
  };

  const handleExportGlb = async () => {
    if (jobResult?.mode === 'glb' && jobResult.modelUrl) {
      const a = document.createElement('a');
      a.href = jobResult.modelUrl;
      a.download = `${(shopName || 'shop-interior').toLowerCase().replace(/\s+/g, '-')}.glb`;
      a.click();
      return;
    }

    if (!modelRootRef.current) return;
    setExporting(true);
    try {
      const exporter = new GLTFExporter();
      const buffer = await exporter.parseAsync(modelRootRef.current, { binary: true });
      const blob = new Blob([buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(shopName || 'shop-interior').toLowerCase().replace(/\s+/g, '-')}.glb`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="viewer-area">
      <div className="viewer-toolbar">
        <div className="toolbar-group">
          {Object.entries(CAMERA_PRESETS).map(([key, p]) => (
            <button
              key={key}
              type="button"
              className={`pill-btn ${activePreset === key ? 'active' : ''}`}
              onClick={() => applyCameraPreset(key)}
            >
              <Eye size={13} />
              {p.label}
            </button>
          ))}
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="pill-btn"
            onClick={() =>
              setLighting((prev) =>
                prev === 'warm' ? 'daylight' : prev === 'daylight' ? 'studio' : 'warm'
              )
            }
          >
            <Sun size={13} />
            {LIGHTING_MODES[lighting].label}
          </button>

          <button
            type="button"
            className={`pill-btn ${walkMode ? 'active' : ''}`}
            disabled={!jobResult}
            onClick={() => setWalkMode((v) => !v)}
            title="Walk inside the shop in First-Person (WASD / Arrow keys)"
          >
            <Footprints size={13} />
            {walkMode ? 'Exit Walk' : 'Walk Inside'}
          </button>

          <button
            type="button"
            className={`pill-btn ${wireframe ? 'active' : ''}`}
            onClick={() => setWireframe((v) => !v)}
          >
            <Box size={13} />
            Wireframe
          </button>

          <button
            type="button"
            className={`pill-btn ${showGrid ? 'active' : ''}`}
            onClick={() => setShowGrid((v) => !v)}
          >
            <Grid size={13} />
            Grid
          </button>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: 'auto' }}
            disabled={!jobResult || exporting}
            onClick={handleExportGlb}
          >
            <Download size={14} />
            {exporting ? 'Exporting...' : 'Download .GLB'}
          </button>
        </div>
      </div>

      <div className="canvas-wrap" ref={containerRef}>
        {!jobResult && (
          <div className="empty-state">
            <Box size={42} color="#6366f1" />
            <h2>3D Shop Interior Viewport</h2>
            <p>
              Upload 2–3 photos of your shop interior (or click <strong>Load Sample Shop</strong>)
              and generate an interactive 3D model you can inspect and export as <code>.glb</code>.
            </p>
          </div>
        )}

        {viewerError && (
          <div className="empty-state">
            <p style={{ color: '#f87171' }}>{viewerError}</p>
          </div>
        )}

        <div className="viewer-overlay">
          <div className="overlay-chip">
            {walkMode
              ? 'WASD / Arrow Keys to walk inside · Drag to look around'
              : 'Drag to look around inside · Scroll to zoom'}
          </div>
          {jobResult && (
            <div className="overlay-chip">
              Mode:{' '}
              {jobResult.mode === 'glb'
                ? 'Cloud AI (.glb)'
                : jobResult.mode === 'local3d'
                  ? 'Free Local 3D (Three.js + Depth AI)'
                  : 'Interactive Demo Interior'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
