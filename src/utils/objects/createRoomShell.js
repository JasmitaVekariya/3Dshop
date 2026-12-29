import * as THREE from 'three';

function createTileFloorTexture(baseHex = '#cfc8bc') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle ceramic tile sheen & grout lines
  const tiles = 4;
  const step = size / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = ((x + y) % 2 === 0 ? 6 : -6);
      ctx.fillStyle = `rgba(255,255,255,${shade > 0 ? 0.04 : 0})`;
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
      ctx.strokeStyle = 'rgba(90, 82, 70, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * step, y * step, step, step);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  tex.anisotropy = 8;
  return tex;
}

function createPlasterWallTexture(baseHex = '#e6dcc8') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical light gradient for realistic indoor bounce lighting
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255,255,255,0.08)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(40,30,20,0.1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a clean, realistic architectural room shell (glossy tiled floor,
 * smooth gradient walls with baseboard skirting, ceiling, and recessed LEDs).
 */
export function createRoomShell(room) {
  const group = new THREE.Group();
  group.name = 'RoomShell';

  const W = room.widthMeters || 5.2;
  const H = room.heightMeters || 3.1;
  const D = room.depthMeters || 7.2;

  const floorTex = createTileFloorTexture(room.floorColorHex || '#cfc8bc');
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.28,
    metalness: 0.12,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const wallTex = createPlasterWallTexture(room.wallColorHex || '#e6dcc8');
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  backWall.position.set(0, H / 2, -D / 2);
  backWall.receiveShadow = true;
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-W / 2, H / 2, 0);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(W / 2, H / 2, 0);
  rightWall.receiveShadow = true;
  group.add(rightWall);

  // Baseboard skirting
  const skirtMat = new THREE.MeshStandardMaterial({ color: '#8c8273', roughness: 0.5 });
  const skirtH = 0.13;
  const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(W, skirtH, 0.03), skirtMat);
  backSkirt.position.set(0, skirtH / 2, -D / 2 + 0.015);
  const leftSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.03, skirtH, D), skirtMat);
  leftSkirt.position.set(-W / 2 + 0.015, skirtH / 2, 0);
  const rightSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.03, skirtH, D), skirtMat);
  rightSkirt.position.set(W / 2 - 0.015, skirtH / 2, 0);
  group.add(backSkirt, leftSkirt, rightSkirt);

  // Ceiling
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({
      color: room.ceilingColorHex || '#ece6da',
      roughness: 0.9,
      side: THREE.DoubleSide,
    })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  group.add(ceiling);

  // 6 Recessed ceiling LED panels
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8e7,
    emissiveIntensity: 1.4,
  });
  for (const lx of [-W * 0.25, W * 0.25]) {
    for (const lz of [-D * 0.28, 0, D * 0.28]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.3), ledMat);
      panel.position.set(lx, H - 0.01, lz);
      group.add(panel);
    }
  }

  const frontLight = new THREE.PointLight(0xfff6e5, 1.4, D * 2.5, 1.2);
  frontLight.position.set(0, H - 0.4, D * 0.25);
  const backLight = new THREE.PointLight(0xfff6e5, 1.4, D * 2.5, 1.2);
  backLight.position.set(0, H - 0.4, -D * 0.25);
  group.add(frontLight, backLight);

  return group;
}
