import * as THREE from 'three';

const PROC_W = 256;
const PROC_H = 192;

function toGrayscaleBuffer(img) {
  const canvas = document.createElement('canvas');
  canvas.width = PROC_W;
  canvas.height = PROC_H;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, PROC_W, PROC_H);
  const rgba = ctx.getImageData(0, 0, PROC_W, PROC_H).data;
  const gray = new Float32Array(PROC_W * PROC_H);
  for (let i = 0; i < PROC_W * PROC_H; i++) {
    const p = i * 4;
    gray[i] = (rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114) / 255;
  }
  return gray;
}

/**
 * Extracts well-distributed corner keypoints using local gradient energy
 * across a spatial grid, then computes zero-mean normalized 9x9 patches.
 */
function extractKeypoints(gray, gridCols = 16, gridRows = 12) {
  const margin = 6;
  const cellW = Math.floor((PROC_W - margin * 2) / gridCols);
  const cellH = Math.floor((PROC_H - margin * 2) / gridRows);
  const keypoints = [];

  for (let gy = 0; gy < gridRows; gy++) {
    for (let gx = 0; gx < gridCols; gx++) {
      let bestScore = 0;
      let bestX = -1;
      let bestY = -1;

      const x0 = margin + gx * cellW;
      const y0 = margin + gy * cellH;
      for (let y = y0; y < y0 + cellH; y += 2) {
        for (let x = x0; x < x0 + cellW; x += 2) {
          const idx = y * PROC_W + x;
          const dx = gray[idx + 1] - gray[idx - 1];
          const dy = gray[idx + PROC_W] - gray[idx - PROC_W];
          const dx2 = gray[idx + 2] - gray[idx - 2];
          const dy2 = gray[idx + PROC_W * 2] - gray[idx - PROC_W * 2];
          const score = Math.abs(dx * dy2 - dy * dx2) + (dx * dx + dy * dy) * 0.5;
          if (score > bestScore) {
            bestScore = score;
            bestX = x;
            bestY = y;
          }
        }
      }

      if (bestScore > 0.015 && bestX >= 0) {
        const patch = new Float32Array(81);
        let sum = 0;
        let pIdx = 0;
        for (let py = -4; py <= 4; py++) {
          for (let px = -4; px <= 4; px++) {
            const val = gray[(bestY + py) * PROC_W + (bestX + px)];
            patch[pIdx++] = val;
            sum += val;
          }
        }
        const mean = sum / 81;
        let norm = 0;
        for (let i = 0; i < 81; i++) {
          patch[i] -= mean;
          norm += patch[i] * patch[i];
        }
        norm = Math.sqrt(norm) || 1;
        for (let i = 0; i < 81; i++) patch[i] /= norm;

        keypoints.push({
          u: bestX / PROC_W,
          v: bestY / PROC_H,
          patch,
        });
      }
    }
  }

  return keypoints;
}

function matchKeypoints(kpA, kpB) {
  const matches = [];
  for (let i = 0; i < kpA.length; i++) {
    let bestJ = -1;
    let bestDist = Infinity;
    let secondDist = Infinity;
    const pA = kpA[i].patch;

    for (let j = 0; j < kpB.length; j++) {
      const pB = kpB[j].patch;
      let dot = 0;
      for (let k = 0; k < 81; k++) dot += pA[k] * pB[k];
      const dist = 1 - dot; // 0 = identical, 2 = opposite
      if (dist < bestDist) {
        secondDist = bestDist;
        bestDist = dist;
        bestJ = j;
      } else if (dist < secondDist) {
        secondDist = dist;
      }
    }

    if (bestJ >= 0 && bestDist < 0.25 && bestDist < secondDist * 0.85) {
      matches.push({ a: kpA[i], b: kpB[bestJ], score: 1 - bestDist });
    }
  }
  return matches;
}

/**
 * Unprojects normalized (u, v) + normalized inverse disparity into 3D camera space.
 */
export function unprojectPoint(u, v, disparity, aspect = 4 / 3, fovDeg = 58) {
  // Convert inverse disparity (1=close, 0=far) into realistic shop depth Z (1.3m to 7.2m)
  const zDist = 1.15 / (0.16 + 0.72 * Math.min(1, Math.max(0, disparity)));
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const x = (u - 0.5) * 2 * zDist * tanHalfFov * aspect;
  const y = -(v - 0.5) * 2 * zDist * tanHalfFov;
  const z = -zDist;
  return new THREE.Vector3(x, y, z);
}

function sampleDisparity(depthMap, u, v) {
  const x = Math.min(depthMap.width - 1, Math.max(0, Math.floor(u * (depthMap.width - 1))));
  const y = Math.min(depthMap.height - 1, Math.max(0, Math.floor(v * (depthMap.height - 1))));
  return depthMap.data[y * depthMap.width + x] || 0.3;
}

/**
 * Computes rigid 3D rotation (yaw/pitch/roll) + translation aligning ptsB -> ptsA
 * using SVD-free quaternion/procrustes via 3-point RANSAC + centroid refinement.
 */
function solveRigidTransformRANSAC(ptsA, ptsB) {
  const n = ptsA.length;
  if (n < 3) return null;

  const computeBasisTransform = (p0, p1, p2, q0, q1, q2) => {
    const u1 = new THREE.Vector3().subVectors(p1, p0);
    const u2 = new THREE.Vector3().subVectors(p2, p0);
    if (u1.lengthSq() < 1e-4 || u2.lengthSq() < 1e-4) return null;
    const u3 = new THREE.Vector3().crossVectors(u1, u2);
    if (u3.lengthSq() < 1e-5) return null;
    u1.normalize();
    u3.normalize();
    u2.crossVectors(u3, u1).normalize();

    const v1 = new THREE.Vector3().subVectors(q1, q0);
    const v2 = new THREE.Vector3().subVectors(q2, q0);
    if (v1.lengthSq() < 1e-4 || v2.lengthSq() < 1e-4) return null;
    const v3 = new THREE.Vector3().crossVectors(v1, v2);
    if (v3.lengthSq() < 1e-5) return null;
    v1.normalize();
    v3.normalize();
    v2.crossVectors(v3, v1).normalize();

    const mA = new THREE.Matrix4().makeBasis(u1, u2, u3);
    const mB = new THREE.Matrix4().makeBasis(v1, v2, v3);
    const rot = new THREE.Matrix4().multiplyMatrices(mA, mB.transpose());

    const rotatedQ0 = q0.clone().applyMatrix4(rot);
    const trans = new THREE.Vector3().subVectors(p0, rotatedQ0);
    rot.setPosition(trans);
    return rot;
  };

  let bestMatrix = null;
  let bestInliers = -1;
  const threshold = 0.65;

  const iterations = Math.min(120, n * 4);
  for (let it = 0; it < iterations; it++) {
    const i0 = (it * 7) % n;
    const i1 = (it * 13 + 1) % n;
    const i2 = (it * 29 + 2) % n;
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;

    const mat = computeBasisTransform(
      ptsA[i0], ptsA[i1], ptsA[i2],
      ptsB[i0], ptsB[i1], ptsB[i2]
    );
    if (!mat) continue;

    let inliers = 0;
    for (let k = 0; k < n; k++) {
      const transformed = ptsB[k].clone().applyMatrix4(mat);
      if (transformed.distanceTo(ptsA[k]) < threshold) inliers++;
    }

    if (inliers > bestInliers) {
      bestInliers = inliers;
      bestMatrix = mat;
    }
  }

  return bestMatrix ? { matrix: bestMatrix, inliers: bestInliers } : null;
}

/**
 * Finds overlapping features between anchor image (0) and secondary image (i),
 * and returns a 3D Matrix4 aligning secondary image's 3D depth mesh to anchor space.
 */
export function alignViewToAnchor(anchorImg, anchorDepth, targetImg, targetDepth, viewIndex) {
  const grayA = toGrayscaleBuffer(anchorImg);
  const grayB = toGrayscaleBuffer(targetImg);

  const kpA = extractKeypoints(grayA);
  const kpB = extractKeypoints(grayB);
  const matches = matchKeypoints(kpA, kpB);

  const aspectA = anchorImg.naturalWidth / Math.max(1, anchorImg.naturalHeight);
  const aspectB = targetImg.naturalWidth / Math.max(1, targetImg.naturalHeight);

  if (matches.length >= 6) {
    const ptsA = matches.map((m) =>
      unprojectPoint(m.a.u, m.a.v, sampleDisparity(anchorDepth, m.a.u, m.a.v), aspectA)
    );
    const ptsB = matches.map((m) =>
      unprojectPoint(m.b.u, m.b.v, sampleDisparity(targetDepth, m.b.u, m.b.v), aspectB)
    );

    const ransac = solveRigidTransformRANSAC(ptsA, ptsB);
    if (ransac && ransac.inliers >= 4) {
      return {
        matrix: ransac.matrix,
        matchCount: matches.length,
        inliers: ransac.inliers,
        method: 'feature-ransac',
      };
    }
  }

  // Fallback: estimate horizontal yaw from median U-shift or view index
  let yaw = viewIndex === 1 ? THREE.MathUtils.degToRad(26) : THREE.MathUtils.degToRad(-26);
  if (matches.length >= 2) {
    const avgDu = matches.reduce((s, m) => s + (m.a.u - m.b.u), 0) / matches.length;
    yaw = -avgDu * THREE.MathUtils.degToRad(52);
  }
  const fallbackMatrix = new THREE.Matrix4().makeRotationY(yaw);
  return {
    matrix: fallbackMatrix,
    matchCount: matches.length,
    inliers: matches.length,
    method: 'yaw-fallback',
  };
}
