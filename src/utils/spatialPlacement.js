import * as THREE from 'three';

function sampleMedianDepth(depthMap, boxNorm) {
  const [ymin, xmin, ymax, xmax] = boxNorm;
  const x0 = Math.max(0, Math.floor(xmin * depthMap.width));
  const x1 = Math.min(depthMap.width - 1, Math.ceil(xmax * depthMap.width));
  const y0 = Math.max(0, Math.floor(ymin * depthMap.height));
  const y1 = Math.min(depthMap.height - 1, Math.ceil(ymax * depthMap.height));

  const samples = [];
  for (let y = y0; y <= y1; y += 2) {
    for (let x = x0; x <= x1; x += 2) {
      samples.push(depthMap.data[y * depthMap.width + x]);
    }
  }
  if (samples.length === 0) return 0.5;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length * 0.5)];
}

const DEFAULT_DEPTHS = {
  fridge: 0.78,
  counter: 0.82,
  shelf_unit: 0.42,
  product_group: 0.35,
  chair: 0.58,
  ceiling_fan: 1.15,
  hanging_rack: 0.18,
  table: 0.8,
};

/**
 * Converts Gemini 2D bounding boxes + Depth-Anything-V2 depth map into
 * life-size 3D coordinates (x, y, z) and dimensions (w, h, d) using true
 * perspective camera projection (size scales with distance from entrance).
 */
export function solve3DPlacements(analysis, depthMap, imageAspect = 4 / 3) {
  const room = analysis.room || {
    widthMeters: 5.2,
    heightMeters: 3.1,
    depthMeters: 7.2,
    wallColorHex: '#e6dcc8',
    floorColorHex: '#cfc8bc',
    ceilingColorHex: '#ece6da',
  };

  const W = room.widthMeters;
  const H = room.heightMeters;
  const D = room.depthMeters;
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(56 * 0.5));

  const placements = (analysis.objects || [])
    .filter((obj) => obj.category !== 'light_panel')
    .map((obj) => {
      const [ymin, xmin, ymax, xmax] = obj.box_norm;
      const cxNorm = (xmin + xmax) * 0.5;
      const cyNorm = (ymin + ymax) * 0.5;
      const spanX = Math.max(0.05, xmax - xmin);
      const spanY = Math.max(0.05, ymax - ymin);

      // disparity 1 = close to entrance (+D/2), 0 = far near back wall (-D/2)
      const disp = sampleMedianDepth(depthMap, obj.box_norm);
      const zInRoom = -D * 0.5 + 0.45 + disp * (D - 1.1);
      const zClamped = Math.min(D * 0.5 - 0.5, Math.max(-D * 0.5 + 0.45, zInRoom));

      // Distance from entrance camera (at z = +D/2 + 0.8)
      const distFromCam = Math.max(1.8, D * 0.5 + 0.8 - zClamped);

      // True perspective unprojected width & height at distFromCam
      let w = spanX * 2 * distFromCam * tanHalfFov * imageAspect;
      let h = spanY * 2 * distFromCam * tanHalfFov;
      let d = DEFAULT_DEPTHS[obj.category] || 0.5;

      let x = (cxNorm - 0.5) * 2 * distFromCam * tanHalfFov * imageAspect;
      let y = (1 - cyNorm) * H;
      let z = zClamped;
      let rotationY = 0;

      const attach = obj.wall_attachment || 'floor';

      if (attach === 'left' || attach === 'right') {
        if (obj.category === 'hanging_rack') {
          w = Math.min(0.48, Math.max(0.32, spanX * D * 0.8));
          h = Math.min(1.15, Math.max(0.8, spanY * H * 1.1));
          d = 0.08;
        } else {
          // Side-wall shelves span along Z rather than X
          const zNear = -D * 0.5 + 0.4 + Math.min(1, disp + 0.22) * (D - 0.9);
          const zFar = -D * 0.5 + 0.4 + Math.max(0, disp - 0.22) * (D - 0.9);
          w = Math.min(D * 0.62, Math.max(2.6, Math.abs(zNear - zFar) + spanX * D * 0.65));
          h = Math.min(H * 0.72, Math.max(1.55, spanY * H * 1.4));
          d = DEFAULT_DEPTHS[obj.category] || 0.4;
        }

        x = attach === 'left' ? -W * 0.5 + d * 0.5 + 0.02 : W * 0.5 - d * 0.5 - 0.02;
        if (obj.category === 'hanging_rack') {
          // Keep hanging rack near the front entrance wall, in front of shelves
          z = D * 0.5 - 1.05;
        } else {
          z = Math.min(D * 0.5 - w * 0.5 - 1.35, Math.max(-D * 0.5 + w * 0.5 + 0.35, zClamped));
        }
        y = Math.min(H - h * 0.5 - 0.25, Math.max(h * 0.5 + 0.3, (1 - cyNorm) * H));
        rotationY = attach === 'left' ? Math.PI / 2 : -Math.PI / 2;
      } else if (attach === 'back') {
        w = obj.category === 'fridge' ? Math.min(1.15, Math.max(0.9, w)) : Math.min(W * 0.85, Math.max(0.75, w));
        h = obj.category === 'fridge' ? Math.min(2.25, Math.max(1.95, h)) : Math.min(H * 0.85, Math.max(0.9, h));
        z = -D * 0.5 + d * 0.5 + 0.03;
        x = Math.min(W * 0.5 - w * 0.5 - 0.15, Math.max(-W * 0.5 + w * 0.5 + 0.15, x));
        y = obj.category === 'fridge' ? h * 0.5 : Math.min(H - h * 0.5 - 0.15, Math.max(h * 0.5 + 0.15, y));
        rotationY = 0;
      } else if (attach === 'ceiling') {
        w = Math.min(1.4, Math.max(0.9, w));
        h = 0.34;
        d = w;
        y = H - h * 0.5 - 0.02;
        x = Math.min(W * 0.35, Math.max(-W * 0.35, x));
        rotationY = 0;
      } else {
        // Floor-standing (counter, chair, table, fridge)
        if (obj.category === 'fridge') {
          w = Math.min(1.15, Math.max(0.9, w));
          h = Math.min(2.25, Math.max(1.95, h));
          z = Math.min(D * 0.5 - d * 0.5 - 0.35, Math.max(-D * 0.5 + d * 0.5 + 0.25, zClamped));
        } else if (obj.category === 'counter' || obj.category === 'table') {
          w = 1.55;
          h = 0.9;
          d = 0.72;
          x = Math.min(W * 0.5 - w * 0.5 - 0.08, Math.max(-W * 0.5 + w * 0.5 + 0.08, x));
          z = D * 0.5 - 1.55;
        } else if (obj.category === 'chair') {
          w = 0.56;
          h = 1.08;
          d = 0.54;
          x = Math.min(W * 0.5 - w * 0.5 - 0.25, Math.max(-W * 0.5 + w * 0.5 + 0.25, x));
          z = D * 0.5 - 2.25;
        } else {
          z = Math.min(D * 0.5 - d * 0.5 - 0.35, Math.max(-D * 0.5 + d * 0.5 + 0.25, zClamped));
        }
        y = h * 0.5;
      }

      return {
        ...obj,
        position: { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), z: Number(z.toFixed(2)) },
        size: { w: Number(w.toFixed(2)), h: Number(h.toFixed(2)), d: Number(d.toFixed(2)) },
        rotationY,
      };
    });

  return { room, placements };
}
