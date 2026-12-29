import * as THREE from 'three';

function createFridge3D(w, h, d, texture) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.38,
    roughness: 0.38,
  });

  // Main insulated cabinet
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(w, h, d * 0.9), bodyMat);
  cabinet.position.z = -d * 0.05;
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  g.add(cabinet);

  // Lower compressor grille
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.9, h * 0.14, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
  );
  grille.position.set(0, -h * 0.42, d * 0.42);
  g.add(grille);

  // Glass door mapped with exact cropped fridge photo
  const doorMat = texture
    ? new THREE.MeshBasicMaterial({ map: texture })
    : new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.2 });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.88, h * 0.8), doorMat);
  door.position.set(0, h * 0.06, d * 0.41);
  g.add(door);

  return g;
}

function createCounter3D(w, h, d) {
  const g = new THREE.Group();
  const sideMat = new THREE.MeshStandardMaterial({
    color: 0xf1ede6,
    roughness: 0.6,
  });
  const frontMat = new THREE.MeshStandardMaterial({
    color: 0x8b6752,
    roughness: 0.55,
  });
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x6b4b38,
    roughness: 0.38,
    metalness: 0.08,
  });

  // Counter body with white side & warm brown front
  const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.92, d), [
    sideMat,
    sideMat,
    sideMat,
    sideMat,
    frontMat,
    sideMat,
  ]);
  base.position.y = -h * 0.04;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  // Clean matching tabletop
  const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, h * 0.07, d + 0.04), topMat);
  top.position.y = h * 0.455;
  top.castShadow = true;
  g.add(top);

  return g;
}

function sampleShelfColors(texture, tiers, cols) {
  const fallbackPalette = [0xef4444, 0xf59e0b, 0x3b82f6, 0x10b981, 0xeab308, 0xf97316];
  const img = texture?.image;
  if (!img || !img.width || !img.height) {
    return (t, c) => fallbackPalette[(t * 3 + c) % fallbackPalette.length];
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data;

  // Pick the most saturated pixel in each (tier, col) cell so we grab real
  // product packaging colors instead of the beige wall behind the shelves.
  return (t, c) => {
    const u0 = Math.max(0, Math.floor((c / cols) * 60));
    const u1 = Math.min(63, Math.ceil(((c + 1) / cols) * 60));
    const v0 = Math.max(0, Math.floor((1 - (t + 1) / tiers) * 60));
    const v1 = Math.min(63, Math.ceil((1 - t / tiers) * 60));

    let bestSat = -1;
    let bestColor = null;
    for (let y = v0; y <= v1; y++) {
      for (let x = u0; x <= u1; x++) {
        const idx = (y * 64 + x) * 4;
        const r = data[idx], g = data[idx + 1], b = data[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;
        if (sat > bestSat) {
          bestSat = sat;
          bestColor = new THREE.Color(r / 255, g / 255, b / 255);
        }
      }
    }
    if (bestColor && bestSat > 24) return bestColor;
    return new THREE.Color(fallbackPalette[(t * 3 + c) % fallbackPalette.length]);
  };
}

function createShelfUnit3D(w, h, d, tiers = 4, texture = null) {
  const g = new THREE.Group();
  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });

  // Vertical wall rails
  const railCount = Math.max(2, Math.min(4, Math.round(w / 0.85) + 1));
  for (let i = 0; i < railCount; i++) {
    const rx = -w * 0.46 + (i / Math.max(1, railCount - 1)) * (w * 0.92);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.035, h, 0.035), bracketMat);
    rail.position.set(rx, 0, -d * 0.46);
    g.add(rail);
  }

  // 3D horizontal shelf planks + color-matched 3D product boxes & bottles
  const cols = Math.max(5, Math.floor(w / 0.24));
  const pickColor = sampleShelfColors(texture, tiers, cols);

  for (let t = 0; t < tiers; t++) {
    const ty = -h * 0.42 + (t / Math.max(1, tiers - 1)) * (h * 0.84);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d * 0.9), plankMat);
    plank.position.set(0, ty, 0);
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);

    // Stocked 3D product boxes & bottles on top of each plank
    if (t < tiers - 1) {
      for (let c = 0; c < cols; c++) {
        if ((c + t) % 4 === 2) continue; // realistic gaps
        const px = -w * 0.42 + (c / Math.max(1, cols - 1)) * (w * 0.84);
        const color = pickColor(t, c);
        const isBottle = (c + t) % 3 === 0;
        const itemH = 0.14 + ((c + t) % 3) * 0.04;
        const geo = isBottle
          ? new THREE.CylinderGeometry(0.042, 0.048, itemH, 12)
          : new THREE.BoxGeometry(0.13, itemH, 0.12);
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05 });
        const item = new THREE.Mesh(geo, mat);
        item.position.set(px, ty + 0.015 + itemH * 0.5, d * 0.08);
        item.castShadow = true;
        g.add(item);
      }
    }
  }

  return g;
}

function createHangingRack3D(w, h, d, texture) {
  const g = new THREE.Group();
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, Math.max(0.06, d)),
    texture
      ? new THREE.MeshBasicMaterial({ map: texture })
      : new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 })
  );
  strip.castShadow = true;
  g.add(strip);
  return g;
}

function createChair3D(w, h, d) {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.7 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.06, 16), frameMat);
  base.position.y = -h * 0.46;
  g.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, h * 0.45, 12), frameMat);
  stem.position.y = -h * 0.22;
  g.add(stem);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.07, d * 0.82), cushionMat);
  seat.position.y = 0;
  g.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, h * 0.46, 0.07), cushionMat);
  back.position.set(0, h * 0.24, -d * 0.36);
  g.add(back);

  return g;
}

function createCeilingFan3D(w, h) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.35 });

  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, h * 0.75, 10), mat);
  rod.position.y = h * 0.12;
  g.add(rod);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 16), mat);
  hub.position.y = -h * 0.24;
  g.add(hub);

  const bladeLen = Math.min(0.65, w * 0.48);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(bladeLen, 0.015, 0.1), mat);
    const angle = (i * Math.PI * 2) / 3;
    blade.position.set(
      Math.cos(angle) * (bladeLen * 0.55),
      -h * 0.24,
      Math.sin(angle) * (bladeLen * 0.55)
    );
    blade.rotation.y = -angle;
    g.add(blade);
  }

  return g;
}

/**
 * Factory creating a fixed, non-stretching 3D object for each detected shop item
 * with photo-cropped textures applied cleanly.
 */
export function createShopObject3D(placement, cropTexture = null) {
  const { w, h, d } = placement.size;
  let objGroup;

  switch (placement.category) {
    case 'fridge':
      objGroup = createFridge3D(w, h, d, cropTexture);
      break;
    case 'counter':
    case 'table':
      objGroup = createCounter3D(w, h, d);
      break;
    case 'shelf_unit':
      objGroup = createShelfUnit3D(w, h, d, placement.shelf_tiers || 4, cropTexture);
      break;
    case 'hanging_rack':
      objGroup = createHangingRack3D(w, h, d, cropTexture);
      break;
    case 'chair':
      objGroup = createChair3D(w, h, d);
      break;
    case 'ceiling_fan':
      objGroup = createCeilingFan3D(w, h);
      break;
    case 'light_panel':
      objGroup = new THREE.Group();
      objGroup.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(w, h, d),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xfff8e7,
            emissiveIntensity: 1.5,
          })
        )
      );
      break;
    default:
      objGroup = new THREE.Group();
      objGroup.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(w, h, d),
          cropTexture
            ? new THREE.MeshBasicMaterial({ map: cropTexture })
            : new THREE.MeshStandardMaterial({ color: placement.dominant_color || '#94a3b8' })
        )
      );
      break;
  }

  objGroup.name = placement.id;
  objGroup.position.set(placement.position.x, placement.position.y, placement.position.z);
  objGroup.rotation.y = placement.rotationY || 0;
  return objGroup;
}
