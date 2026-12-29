import React, { useEffect, useRef, useState } from 'react';
import { Bot, Boxes, ImagePlus, ScanSearch, Sparkles, Store, Upload, X } from 'lucide-react';
import ShopViewer3D from './components/ShopViewer3D.jsx';
import ShopkeeperChatPage from './components/ShopkeeperChatPage.jsx';
import { buildLocal3DShopScene, estimateDepthMapForUrl } from './utils/depth3dBuilder.js';
import { solve3DPlacements } from './utils/spatialPlacement.js';
import { buildCompositionalShopScene } from './utils/compositionalShopBuilder.js';
import {
  cropObjectTexture,
  drawDetectionOverlay,
  loadImageElement,
  segmentObjectCutout,
} from './utils/textureCropper.js';

const ANGLE_TAGS = ['Angle 1 · Wide', 'Angle 2 · Left', 'Angle 3 · Right', 'Angle 4 · Counter'];

export default function App() {
  const fileInputRef = useRef(null);
  const [activePage, setActivePage] = useState('studio'); // studio | robot
  const [shopName, setShopName] = useState('Corner Kirana Store');
  const [photos, setPhotos] = useState([]); // { id, previewUrl, file?, sampleName? }
  const [provider, setProvider] = useState('local3d');
  const [availableProviders, setAvailableProviders] = useState({
    tripo: false,
    meshy: false,
    fal: false,
    demo: true,
  });
  const [chatProviders, setChatProviders] = useState({
    groq: false,
    gemini: false,
    local: true,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [job, setJob] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisPreview, setAnalysisPreview] = useState(null); // { overlayUrl, room, crops: [] }
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        if (data.providers) setAvailableProviders(data.providers);
        if (data.chatProviders) setChatProviders(data.chatProviders);
      })
      .catch(() => {});
  }, []);

  // Poll active job
  useEffect(() => {
    if (!job || job.status !== 'processing') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${job.id}`);
        if (!res.ok) return;
        const data = await res.json();
        setJob(data);
        if (data.status === 'failed') {
          setError(data.error || '3D reconstruction failed');
        }
      } catch {
        // ignore transient network errors
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [job]);

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) return;
    setError('');
    setPhotos((prev) => {
      const next = [
        ...prev,
        ...incoming.map((file) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          previewUrl: URL.createObjectURL(file),
          file,
        })),
      ];
      return next.slice(0, 6);
    });
  };

  const loadSamplePhotos = async () => {
    setError('');
    try {
      const res = await fetch('/api/sample-photos');
      const data = await res.json();
      const picks = (data.images || []).slice(0, 3);
      if (picks.length < 2) {
        setError('No sample photos found in ./image folder.');
        return;
      }
      setPhotos(
        picks.map((img) => ({
          id: img.name,
          previewUrl: img.url,
          sampleName: img.name,
        }))
      );
    } catch {
      setError('Could not load sample photos from backend.');
    }
  };

  const removePhoto = (id) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
    setAnalysisPreview(null);
  };

  const handleAnalyzeAndCrop = async () => {
    if (photos.length < 1) {
      setError('Please add a shop photo first.');
      return;
    }

    setError('');
    setAnalyzing(true);
    try {
      const target = photos[0];
      let res;
      if (target.file) {
        const form = new FormData();
        form.append('photo', target.file);
        res = await fetch('/api/analyze-shop', { method: 'POST', body: form });
      } else {
        res = await fetch('/api/analyze-shop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sampleName: target.sampleName }),
        });
      }

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Object detection failed');

      const img = await loadImageElement(target.previewUrl);
      const overlayUrl = drawDetectionOverlay(img, data.objects);
      const cropsById = {};
      const crops = data.objects.map((obj) => {
        const cropped = cropObjectTexture(img, obj.box_norm, obj.wall_attachment);
        cropsById[obj.id] = cropped;
        const cutoutUrl =
          obj.modeling_type === 'image_to_3d'
            ? segmentObjectCutout(img, obj.box_norm)
            : null;
        return {
          ...obj,
          cropUrl: cutoutUrl || cropped.dataUrl,
        };
      });

      // Step 3 & Step 4: Solve life-size 3D positions & build parametric 3D shop
      const depthMap = await estimateDepthMapForUrl(target.previewUrl, img);
      const imageAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const { room, placements } = solve3DPlacements(data, depthMap, imageAspect);
      const { root: compGroup, colliders } = buildCompositionalShopScene({
        room,
        placements,
        cropsById,
        shopName: shopName.trim() || 'Shop Interior',
      });

      setAnalysisPreview({
        overlayUrl,
        room,
        crops,
        placements,
      });

      setJob({
        id: 'compositional-3d',
        provider: 'compositional-3d',
        status: 'completed',
        progress: 100,
        message: `Compositional 3D Shop: ${placements.length} fixed 3D objects in ${room.widthMeters}m × ${room.depthMeters}m room`,
        result: {
          mode: 'local3d',
          sceneGroup: compGroup,
          room,
          colliders,
        },
      });
    } catch (err) {
      setError(err.message || 'Failed to detect & crop shop objects');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerate = async () => {
    if (photos.length < 1) {
      setError('Please add at least 1 wide-angle photo of your shop interior.');
      return;
    }

    setError('');

    if (provider === 'local3d') {
      setJob({
        id: 'local3d',
        provider: 'local3d',
        status: 'processing',
        progress: 10,
        message: 'Preparing shop photo for Three.js 3D reconstruction...',
        result: null,
      });

      try {
        const { root, usedFallback, totalMatched, totalInliers } = await buildLocal3DShopScene({
          photoUrls: photos.map((p) => p.previewUrl),
          shopName: shopName.trim() || 'Shop Interior',
          onProgress: (progress, message) => {
            setJob((prev) => ({
              ...prev,
              progress,
              message,
            }));
          },
        });

        setJob({
          id: 'local3d',
          provider: 'local3d',
          status: 'completed',
          progress: 100,
          message:
            photos.length === 1
              ? `Single wide-angle 3D shop ready (${usedFallback ? 'Perspective' : 'Depth-Anything-V2'})`
              : `Aligned ${photos.length} views · ${totalInliers}/${totalMatched} overlapping features (${usedFallback ? 'Perspective' : 'Depth-Anything-V2'})`,
          result: {
            mode: 'local3d',
            sceneGroup: root,
            usedFallback,
          },
        });
      } catch (err) {
        setJob(null);
        setError(err.message || 'Failed to build local 3D model');
      }
      return;
    }

    if (photos.length < 2) {
      setError('Cloud/Demo multi-view engines require at least 2 photos. Use "Free Local 3D" for 1 wide-angle photo.');
      return;
    }

    const form = new FormData();
    form.append('shopName', shopName.trim() || 'Shop Interior');
    form.append('provider', provider);

    const sampleNames = [];
    for (const p of photos) {
      if (p.file) form.append('photos', p.file);
      else if (p.sampleName) sampleNames.push(p.sampleName);
    }
    if (sampleNames.length > 0) {
      form.append('sampleNames', JSON.stringify(sampleNames));
    }

    try {
      const res = await fetch('/api/reconstruct', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to start reconstruction');
        return;
      }
      setJob({
        id: data.jobId,
        provider: data.provider,
        status: data.status,
        progress: 10,
        message: 'Starting 3D reconstruction...',
        result: null,
      });
    } catch {
      setError('Backend server is unreachable. Start it with npm run dev.');
    }
  };

  const hasCloudKey = availableProviders.tripo || availableProviders.meshy || availableProviders.fal;

  return (
    <div className="app-container">
      <header className="top-nav">
        <div className="brand-title">
          <Store size={20} color="#818cf8" />
          <span>Forma</span>
          <span className="brand-badge">3D Shop &amp; AI Assistant</span>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`nav-tab ${activePage === 'studio' ? 'active' : ''}`}
            onClick={() => setActivePage('studio')}
          >
            <Boxes size={15} />
            3D Shop Studio
          </button>
          <button
            type="button"
            className={`nav-tab ${activePage === 'robot' ? 'active' : ''}`}
            onClick={() => setActivePage('robot')}
          >
            <Bot size={15} />
            AI Shopkeeper Robot
          </button>
        </nav>
      </header>

      {activePage === 'robot' ? (
        <ShopkeeperChatPage shopName={shopName} chatProviders={chatProviders} />
      ) : (
        <div className="app-shell">
          <aside className="sidebar">
            <p className="subtitle">
              Upload 1 wide-angle photo (or 2–3 angles) of your shop interior to generate an
              interactive 3D model (<code>.glb</code>).
            </p>

        <div>
          <label className="field-label" htmlFor="shop-name">
            Shop Name
          </label>
          <input
            id="shop-name"
            className="input"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="e.g. Sharma General Store"
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="field-label">Shop Interior Photos ({photos.length}/6)</label>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadSamplePhotos}>
              <ImagePlus size={13} />
              Load Sample Shop
            </button>
          </div>

          <div
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <Upload size={22} color="#818cf8" />
            <div className="dropzone-title">Drop 1 wide-angle photo (or 2–3 angles)</div>
            <p className="dropzone-hint">1 wide-angle shop photo avoids overlapping completely</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => addFiles(e.target.files)}
            />
          </div>
        </div>

        {photos.length > 0 && (
          <div className="thumb-grid">
            {photos.map((p, idx) => (
              <div key={p.id} className="thumb-card">
                <img src={p.previewUrl} alt={`Shop angle ${idx + 1}`} />
                <button
                  type="button"
                  className="thumb-remove"
                  onClick={() => removePhoto(p.id)}
                  title="Remove photo"
                >
                  <X size={12} />
                </button>
                <span className="thumb-tag">{ANGLE_TAGS[idx] || `Angle ${idx + 1}`}</span>
              </div>
            ))}
          </div>
        )}

        <div>
          <label className="field-label" htmlFor="provider">
            3D Reconstruction Engine
          </label>
          <select
            id="provider"
            className="select"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          >
            <option value="local3d">Free Local 3D (Three.js + Depth AI · No API Key)</option>
            <option value="demo">Demo Layout (Procedural Shop Interior)</option>
            <option value="auto">
              Cloud Auto ({hasCloudKey ? 'Cloud AI Ready' : 'Demo Fallback'})
            </option>
            <option value="tripo" disabled={!availableProviders.tripo}>
              Tripo3D Multiview {availableProviders.tripo ? '(Configured)' : '(Add TRIPO_API_KEY)'}
            </option>
            <option value="meshy" disabled={!availableProviders.meshy}>
              Meshy Multi-Image {availableProviders.meshy ? '(Configured)' : '(Add MESHY_API_KEY)'}
            </option>
            <option value="fal" disabled={!availableProviders.fal}>
              Fal.ai TRELLIS {availableProviders.fal ? '(Configured)' : '(Add FAL_KEY)'}
            </option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ flex: 1 }}
            disabled={photos.length < 1 || analyzing || job?.status === 'processing'}
            onClick={handleAnalyzeAndCrop}
          >
            <ScanSearch size={15} />
            {analyzing ? 'Detecting...' : 'Detect & Crop Objects'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={photos.length < 1 || job?.status === 'processing'}
            onClick={handleGenerate}
          >
            <Sparkles size={15} />
            {job?.status === 'processing' ? 'Building...' : 'Generate 3D'}
          </button>
        </div>

        {analysisPreview && (
          <div className="analysis-card">
            <div className="field-label" style={{ marginBottom: 6 }}>
              Detected Objects ({analysisPreview.crops.length}) ·{' '}
              {analysisPreview.room.widthMeters}m × {analysisPreview.room.depthMeters}m
            </div>
            <img
              src={analysisPreview.overlayUrl}
              alt="Detected shop objects"
              className="analysis-overlay-img"
            />
            <div className="crop-grid">
              {analysisPreview.crops.map((c) => (
                <div key={c.id} className="crop-item" title={c.label}>
                  <img src={c.cropUrl} alt={c.label} />
                  <span>{c.category}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="status-box" style={{ borderColor: '#ef4444', color: '#fca5a5' }}>
            {error}
          </div>
        )}

        {job && !error && (
          <div className="status-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
              <span>
                <Boxes size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                {job.provider.toUpperCase()} · {job.status}
              </span>
              <span>{job.progress}%</span>
            </div>
            <div style={{ color: '#94a3b8', marginTop: 4 }}>{job.message}</div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${job.progress}%` }} />
            </div>
          </div>
        )}

        <div className="tips-card">
          <strong>Best 2–3 Photo Tips for Exact Interior 3D:</strong>
          <br />
          1. Stand at the entrance looking straight inside.
          <br />
          2. Capture the left wall shelves &amp; back chiller.
          <br />
          3. Capture the right wall shelves &amp; billing counter.
          {!hasCloudKey && (
            <>
              <br />
              <br />
              <strong>Cloud AI Ready:</strong> Add <code>TRIPO_API_KEY</code>,{' '}
              <code>MESHY_API_KEY</code>, or <code>FAL_KEY</code> in <code>.env</code> for full
              neural mesh reconstruction.
            </>
          )}
        </div>
      </aside>

      <main style={{ minWidth: 0, height: '100%' }}>
        <ShopViewer3D jobResult={job?.result || null} shopName={shopName} />
      </main>
        </div>
      )}
    </div>
  );
}
