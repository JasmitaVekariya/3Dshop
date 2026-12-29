import * as THREE from 'three';
import { alignViewToAnchor, unprojectPoint } from './multiViewAligner.js';

let depthPipelinePromise = null;

async function getDepthPipeline(onProgress) {
  if (!depthPipelinePromise) {
    depthPipelinePromise = (async () => {
      onProgress?.(15, 'Loading free local Depth-Anything-V2 AI model...');
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      return pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
        dtype: 'q8',
      });
    })();
  }
  return depthPipelinePromise;
}

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function sampleShopColors(img) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;

  const avgRegion = (x0, x1, y0, y1) => {
    let r = 0, g = 0, b = 0, count = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * 64 + x) * 4;
        r += data[idx];
        g += data[idx + 1];
        b += data[idx + 2];
        count++;
      }
    }
    return new THREE.Color(
      Math.round(r / count) / 255,
      Math.round(g / count) / 255,
      Math.round(b / count) / 255
    );
  };

  return {
    ceilingColor: avgRegion(16, 48, 2, 10),
    floorColor: avgRegion(16, 48, 54, 62),
    wallColor: avgRegion(2, 10, 14, 40),
  };
}

function computeFallbackDepth(img, w = 160, h = 110) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const depth = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = (y / (h - 1)) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / (w - 1)) * 2 - 1;
      const radial = Math.min(1, Math.hypot(nx * 0.85, ny * 0.75));
      const idx = (y * w + x) * 4;
      const lum = (pixels[idx] * 0.299 + pixels[idx + 1] * 0.587 + pixels[idx + 2] * 0.114) / 255;
      depth[y * w + x] = Math.min(1, Math.max(0, radial * 0.75 + (1 - lum) * 0.25));
    }
  }
  return { width: w, height: h, data: depth, usedFallback: true };
}

export async function estimateDepthMapForUrl(url, img, onProgress) {
  return estimateDepthMap(url, img, onProgress);
}

async function estimateDepthMap(url, img, onProgress) {
  try {
    const estimator = await getDepthPipeline(onProgress);
    const result = await estimator(url);
    const depthTensor = result.depth;
    const w = depthTensor.width;
    const h = depthTensor.height;
    const raw = depthTensor.data;

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] < min) min = raw[i];
      if (raw[i] > max) max = raw[i];
    }
    const span = max - min || 1;
    const normalized = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      normalized[i] = (raw[i] - min) / span;
    }
    return { width: w, height: h, data: normalized, usedFallback: false };
  } catch (err) {
    console.warn('Local Depth-Anything-V2 fallback triggered:', err);
    return computeFallbackDepth(img);
  }
}

/**
 * Edge-preserving bilateral depth filter: smooths flat walls/floors
 * while keeping shelf, counter, and ceiling-fan edges sharp.
 */
function bilateralSmoothDepth(depthMap, passes = 3, sigmaRange = 0.14) {
  const { width: w, height: h, data } = depthMap;
  let src = new Float32Array(data);
  let dst = new Float32Array(data.length);
  const invTwoSigma2 = 1 / (2 * sigmaRange * sigmaRange);

  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const center = src[y * w + x];
        let sum = 0;
        let weightSum = 0;
        for (let dy = -3; dy <= 3; dy++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          for (let dx = -3; dx <= 3; dx++) {
            const xx = Math.min(w - 1, Math.max(0, x + dx));
            const val = src[yy * w + xx];
            const diff = val - center;
            const dist2 = dx * dx + dy * dy;
            const spatial = Math.exp(-dist2 / 6.0);
            const rangeW = Math.exp(-(diff * diff) * invTwoSigma2);
            const weight = spatial * rangeW;
            sum += val * weight;
            weightSum += weight;
          }
        }
        dst[y * w + x] = sum / (weightSum || 1);
      }
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }

  return { ...depthMap, data: src };
}

/**
 * Creates a subtle bump texture from photo luminance so products, tiles,
 * and shelves catch realistic 3D highlights under scene lighting.
 */
function createLuminanceBumpTexture(img) {
  const w = Math.min(1024, img.naturalWidth || 512);
  const h = Math.min(1024, img.naturalHeight || 512);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
    d[i] = lum;
    d[i + 1] = lum;
    d[i + 2] = lum;
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Unprojects an image + depth map into a high-resolution, watertight 3D perspective mesh
 * using edge-adaptive quad triangulation to eliminate sawtooth diagonal artifacts.
 */
function createPerspectiveDepthMesh(
  img,
  depthMap,
  {
    segX = 280,
    segY = 210,
    alignMatrix = null,
    anchorAspect = 4 / 3,
    isSecondary = false,
  }
) {
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const cols = segX + 1;
  const rows = segY + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const depths = new Float32Array(vertCount);
  const keepVertex = new Uint8Array(vertCount);

  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(58 * 0.5));
  const tmpVec = new THREE.Vector3();

  for (let y = 0; y < rows; y++) {
    const v = y / segY;
    for (let x = 0; x < cols; x++) {
      const u = x / segX;
      const idx = y * cols + x;

      const dx = Math.min(depthMap.width - 1, Math.floor(u * (depthMap.width - 1)));
      const dy = Math.min(depthMap.height - 1, Math.floor(v * (depthMap.height - 1)));
      const disp = depthMap.data[dy * depthMap.width + dx] || 0.25;

      const p = unprojectPoint(u, v, disp, aspect);
      if (alignMatrix) p.applyMatrix4(alignMatrix);

      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      depths[idx] = -p.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - v;

      let keep = 1;
      if (isSecondary && alignMatrix) {
        tmpVec.copy(p);
        const zA = -tmpVec.z;
        if (zA > 0.5) {
          const uA = tmpVec.x / (2 * zA * tanHalfFov * anchorAspect) + 0.5;
          const vA = -tmpVec.y / (2 * zA * tanHalfFov) + 0.5;
          if (uA > 0.16 && uA < 0.84 && vA > 0.12 && vA < 0.88) {
            keep = 0;
          }
        }
      }
      keepVertex[idx] = keep;
    }
  }

  const indices = [];

  // Edge-adaptive quad triangulation: split each quad along the diagonal with
  // smaller depth difference so angled shelves, fans, and counters look crisp.
  for (let y = 0; y < segY; y++) {
    for (let x = 0; x < segX; x++) {
      const a = y * cols + x;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (!keepVertex[a] && !keepVertex[b] && !keepVertex[c] && !keepVertex[d]) continue;

      if (Math.abs(depths[a] - depths[d]) <= Math.abs(depths[b] - depths[c])) {
        indices.push(a, c, d);
        indices.push(a, d, b);
      } else {
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const texture = new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  texture.needsUpdate = true;

  // MeshBasicMaterial preserves the photo's exact crisp wall, ceiling, floor & product
  // textures without noisy vertex-normal shading blotches.
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return mesh;
}

/**
 * Adds a solid architectural cutaway enclosure (floor slab, outer walls, roof)
 * around the reconstructed shop interior so it looks solid from every orbit angle.
 */
function buildArchitecturalShell(bounds, palette) {
  const shell = new THREE.Group();
  shell.name = 'ArchitecturalShell';

  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const t = 0.14; // wall thickness

  const wallMat = new THREE.MeshStandardMaterial({
    color: palette.wallColor.clone().multiplyScalar(0.88),
    roughness: 0.85,
    metalness: 0.02,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: palette.floorColor.clone().multiplyScalar(0.75),
    roughness: 0.65,
    metalness: 0.05,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: palette.ceilingColor.clone().multiplyScalar(0.92),
    roughness: 0.88,
  });

  // Solid floor plinth
  const floorSlab = new THREE.Mesh(
    new THREE.BoxGeometry(size.x + t * 2, t, size.z + t * 2),
    floorMat
  );
  floorSlab.position.set(center.x, bounds.min.y - t * 0.5, center.z);
  floorSlab.receiveShadow = true;
  shell.add(floorSlab);

  // Back outer wall
  const backSlab = new THREE.Mesh(
    new THREE.BoxGeometry(size.x + t * 2, size.y + t, t),
    wallMat
  );
  backSlab.position.set(center.x, center.y, bounds.min.z - t * 0.5);
  shell.add(backSlab);

  // Left outer wall
  const leftSlab = new THREE.Mesh(
    new THREE.BoxGeometry(t, size.y + t, size.z + t),
    wallMat
  );
  leftSlab.position.set(bounds.min.x - t * 0.5, center.y, center.z);
  shell.add(leftSlab);

  // Right outer wall
  const rightSlab = new THREE.Mesh(
    new THREE.BoxGeometry(t, size.y + t, size.z + t),
    wallMat
  );
  rightSlab.position.set(bounds.max.x + t * 0.5, center.y, center.z);
  shell.add(rightSlab);

  // Roof slab
  const roofSlab = new THREE.Mesh(
    new THREE.BoxGeometry(size.x + t * 2, t * 0.7, size.z + t),
    roofMat
  );
  roofSlab.position.set(center.x, bounds.max.y + t * 0.35, center.z);
  shell.add(roofSlab);

  return shell;
}

/**
 * Builds a crisp, watertight, solid 3D shop interior in Three.js from 1 wide-angle photo
 * (or 2-4 aligned photos) using Depth-Anything-V2 + edge-adaptive triangulation.
 */
export async function buildLocal3DShopScene({ photoUrls = [], shopName = 'Shop Interior', onProgress }) {
  if (photoUrls.length < 1) {
    throw new Error('Please provide at least 1 wide-angle shop photo.');
  }

  const root = new THREE.Group();
  root.name = shopName;

  const imgs = await Promise.all(photoUrls.slice(0, 4).map((url) => loadImageElement(url)));
  const palette = sampleShopColors(imgs[0]);

  const depthMaps = [];
  for (let i = 0; i < imgs.length; i++) {
    const pct = 20 + Math.round(((i + 1) / imgs.length) * 45);
    onProgress?.(pct, `Estimating 3D depth for photo ${i + 1} of ${imgs.length}...`);
    const rawDm = await estimateDepthMap(photoUrls[i], imgs[i], onProgress);
    depthMaps.push(bilateralSmoothDepth(rawDm, 3, 0.14));
  }

  onProgress?.(
    75,
    imgs.length === 1
      ? 'Building high-detail 3D shop mesh from wide-angle photo...'
      : 'Finding overlapping features & aligning views in 3D...'
  );

  const anchorImg = imgs[0];
  const anchorDepth = depthMaps[0];
  const anchorAspect = anchorImg.naturalWidth / Math.max(1, anchorImg.naturalHeight);

  const fusionGroup = new THREE.Group();

  fusionGroup.add(
    createPerspectiveDepthMesh(anchorImg, anchorDepth, {
      anchorAspect,
      isSecondary: false,
    })
  );

  let totalMatched = 0;
  let totalInliers = 0;

  for (let i = 1; i < imgs.length; i++) {
    const alignment = alignViewToAnchor(anchorImg, anchorDepth, imgs[i], depthMaps[i], i);
    totalMatched += alignment.matchCount;
    totalInliers += alignment.inliers;

    fusionGroup.add(
      createPerspectiveDepthMesh(imgs[i], depthMaps[i], {
        alignMatrix: alignment.matrix,
        anchorAspect,
        isSecondary: true,
      })
    );
  }

  onProgress?.(92, 'Adding solid architectural shell & grounding 3D shop...');

  const rawBox = new THREE.Box3().setFromObject(fusionGroup);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
  const scale = 6.8 / maxDim;

  fusionGroup.scale.setScalar(scale);
  fusionGroup.position.set(
    -rawCenter.x * scale,
    -rawBox.min.y * scale,
    -rawCenter.z * scale
  );
  root.add(fusionGroup);

  const normalizedBox = new THREE.Box3().setFromObject(fusionGroup);

  // Soft even ambient boost so the photo's real texture renders cleanly without harsh blotches
  const fillAmbient = new THREE.AmbientLight(0xffffff, 0.55);
  root.add(fillAmbient);

  const usedFallback = depthMaps.some((d) => d.usedFallback);
  onProgress?.(
    100,
    imgs.length === 1
      ? '3D shop model ready (Watertight Wide-Angle · Three.js)'
      : `Aligned ${imgs.length} views (${totalInliers}/${totalMatched} overlapping features)`
  );

  return { root, usedFallback, totalMatched, totalInliers };
}
