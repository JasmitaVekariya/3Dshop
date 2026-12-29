import * as THREE from 'three';

export function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

/**
 * Crops [ymin, xmin, ymax, xmax] (0..1) from `img`.
 * For angled left/right wall attachments, applies vertical strip perspective
 * rectification so angled shelves/counters straighten into rectangular textures.
 */
export function cropObjectTexture(img, boxNorm, wallAttachment = 'back') {
  const [ymin, xmin, ymax, xmax] = boxNorm;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const sx = Math.max(0, Math.floor(xmin * srcW));
  const sy = Math.max(0, Math.floor(ymin * srcH));
  const sw = Math.max(8, Math.floor((xmax - xmin) * srcW));
  const sh = Math.max(8, Math.floor((ymax - ymin) * srcH));

  const outW = Math.min(512, Math.max(128, sw));
  const outH = Math.min(512, Math.max(128, sh));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');

  if (wallAttachment === 'left' || wallAttachment === 'right') {
    // Strip-based vertical rectification: counters perspective foreshortening
    // on side walls where the near edge is taller than the far edge.
    const strips = 48;
    const taper = 0.14;
    for (let i = 0; i < strips; i++) {
      const t = i / strips;
      const dx = Math.floor(t * outW);
      const dw = Math.ceil(outW / strips) + 1;
      const srcSliceX = sx + t * sw;
      const srcSliceW = Math.max(1, sw / strips);

      const scaleFactor =
        wallAttachment === 'left'
          ? 1 - taper * (1 - t)
          : 1 - taper * t;
      const sliceH = sh * scaleFactor;
      const sliceY = sy + (sh - sliceH) * 0.5;

      ctx.drawImage(img, srcSliceX, sliceY, srcSliceW, sliceH, dx, 0, dw, outH);
    }
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outW,
    height: outH,
    texture,
  };
}

/**
 * Isolates an irregular object (chair, ceiling fan) by removing border-matched
 * background pixels with soft alpha feathering.
 */
export function segmentObjectCutout(img, boxNorm) {
  const [ymin, xmin, ymax, xmax] = boxNorm;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const sx = Math.max(0, Math.floor(xmin * srcW));
  const sy = Math.max(0, Math.floor(ymin * srcH));
  const sw = Math.max(16, Math.floor((xmax - xmin) * srcW));
  const sh = Math.max(16, Math.floor((ymax - ymin) * srcH));

  const outW = Math.min(384, sw);
  const outH = Math.min(384, sh);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const imgData = ctx.getImageData(0, 0, outW, outH);
  const d = imgData.data;

  // Sample average border color as background reference
  let br = 0, bg = 0, bb = 0, count = 0;
  for (let x = 0; x < outW; x++) {
    for (const y of [0, 1, outH - 2, outH - 1]) {
      const idx = (y * outW + x) * 4;
      br += d[idx];
      bg += d[idx + 1];
      bb += d[idx + 2];
      count++;
    }
  }
  br /= count;
  bg /= count;
  bb /= count;

  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    if (dist < 28) {
      d[i + 3] = 0;
    } else if (dist < 48) {
      d[i + 3] = Math.round(((dist - 28) / 20) * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Draws detected Gemini bounding boxes & labels onto a preview image dataUrl.
 */
export function drawDetectionOverlay(img, objects = []) {
  const w = Math.min(960, img.naturalWidth || img.width);
  const scale = w / (img.naturalWidth || img.width);
  const h = Math.round((img.naturalHeight || img.height) * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);

  objects.forEach((obj) => {
    const [ymin, xmin, ymax, xmax] = obj.box_norm || [0, 0, 0, 0];
    const x = xmin * w;
    const y = ymin * h;
    const bw = (xmax - xmin) * w;
    const bh = (ymax - ymin) * h;

    const color = obj.modeling_type === 'image_to_3d' ? '#f59e0b' : '#22d3ee';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, bw, bh);

    const tag = `${obj.category} (${obj.wall_attachment})`;
    ctx.font = 'bold 12px Inter, sans-serif';
    const textW = ctx.measureText(tag).width + 10;
    ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
    ctx.fillRect(x, Math.max(0, y - 20), textW, 20);
    ctx.fillStyle = color;
    ctx.fillText(tag, x + 5, Math.max(14, y - 6));
  });

  return canvas.toDataURL('image/jpeg', 0.9);
}
