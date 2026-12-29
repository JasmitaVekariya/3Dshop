import * as THREE from 'three';

/**
 * Builds a realistic 3D shop interior scene in Demo Mode using the uploaded
 * shop photos mapped onto the interior walls, alongside 3D shelves, products,
 * glass-door chiller, billing counter, ceiling fans, and recessed LED lights.
 */
export async function buildDemoShopScene({ photoUrls = [], shopName = 'Shop Interior' }) {
  const root = new THREE.Group();
  root.name = shopName;

  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');

  const textures = await Promise.all(
    photoUrls.slice(0, 4).map(
      (url) =>
        new Promise((resolve) => {
          loader.load(
            url,
            (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              resolve(tex);
            },
            undefined,
            () => resolve(null)
          );
        })
    )
  );

  const width = 5.4;
  const height = 3.1;
  const depth = 6.8;

  // Tiled floor
  const floorGeo = new THREE.PlaneGeometry(width, depth);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    roughness: 0.35,
    metalness: 0.05,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // Subtle floor tile grid lines
  const tileGrid = new THREE.GridHelper(Math.max(width, depth), 12, 0x9e9587, 0xb8b0a2);
  tileGrid.position.y = 0.004;
  tileGrid.scale.set(width / Math.max(width, depth), 1, depth / Math.max(width, depth));
  root.add(tileGrid);

  // Ceiling
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({ color: 0xf1ece1, roughness: 0.85 })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = height;
  root.add(ceiling);

  // Recessed LED ceiling panels
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff8e7,
    emissiveIntensity: 1.4,
  });
  for (const x of [-1.4, 1.4]) {
    for (const z of [-1.8, 0.2, 2.0]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.03, 0.35), ledMat);
      panel.position.set(x, height - 0.015, z);
      root.add(panel);
    }
  }

  // Ceiling fans
  for (const z of [-1.2, 1.2]) {
    const fanGroup = new THREE.Group();
    fanGroup.position.set(0, height - 0.28, z);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.28, 10),
      new THREE.MeshStandardMaterial({ color: 0xd4d4d8 })
    );
    rod.position.y = 0.14;
    fanGroup.add(rod);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.07, 16),
      new THREE.MeshStandardMaterial({ color: 0xe4e4e7 })
    );
    fanGroup.add(hub);

    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.015, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xf4f4f5 })
      );
      const angle = (i * Math.PI * 2) / 3;
      blade.position.set(Math.cos(angle) * 0.3, 0, Math.sin(angle) * 0.3);
      blade.rotation.y = -angle;
      fanGroup.add(blade);
    }
    root.add(fanGroup);
  }

  // Helper to create wall material (uses uploaded shop photo if available)
  const wallBaseColor = 0xe9dec9;
  const makeWallMat = (tex) =>
    tex
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 })
      : new THREE.MeshStandardMaterial({ color: wallBaseColor, roughness: 0.85 });

  // Back wall (photo 0)
  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    makeWallMat(textures[0] || null)
  );
  backWall.position.set(0, height / 2, -depth / 2);
  root.add(backWall);

  // Left wall (photo 1)
  const leftWall = new THREE.Mesh(
    new THREE.PlaneGeometry(depth, height),
    makeWallMat(textures[1] || textures[0] || null)
  );
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-width / 2, height / 2, 0);
  root.add(leftWall);

  // Right wall (photo 2)
  const rightWall = new THREE.Mesh(
    new THREE.PlaneGeometry(depth, height),
    makeWallMat(textures[2] || textures[1] || textures[0] || null)
  );
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(width / 2, height / 2, 0);
  root.add(rightWall);

  // 3D Wall-mounted shelves on left & right walls
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });
  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
  const itemColors = [0xef4444, 0xf59e0b, 0x3b82f6, 0x10b981, 0xeab308, 0xf97316];

  const addShelfUnit = (xPos, sideSign, zCenter) => {
    const unit = new THREE.Group();
    unit.position.set(xPos, 0, zCenter);

    for (const zOff of [-1.2, 0, 1.2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.8, 0.04), bracketMat);
      rail.position.set(sideSign * 0.02, 1.35, zOff);
      unit.add(rail);
    }

    for (const yLevel of [0.75, 1.2, 1.65, 2.1]) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 2.8), shelfMat);
      plank.position.set(sideSign * 0.18, yLevel, 0);
      plank.castShadow = true;
      plank.receiveShadow = true;
      unit.add(plank);

      // Stocked product boxes/jars
      for (let i = -5; i <= 5; i++) {
        if ((i + Math.round(yLevel * 10)) % 3 === 0) continue;
        const color = itemColors[Math.abs(i + Math.round(yLevel * 7)) % itemColors.length];
        const item = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.18 + (Math.abs(i) % 2) * 0.06, 0.16),
          new THREE.MeshStandardMaterial({ color, roughness: 0.5 })
        );
        item.position.set(sideSign * 0.18, yLevel + 0.11, i * 0.23);
        item.castShadow = true;
        unit.add(item);
      }
    }

    root.add(unit);
  };

  addShelfUnit(-width / 2, 1, -0.5);
  addShelfUnit(width / 2, -1, -0.7);

  // Back glass-door beverage fridge
  const fridge = new THREE.Group();
  fridge.position.set(-1.35, 0, -depth / 2 + 0.38);
  const fridgeBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 1.95, 0.65),
    new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.35, roughness: 0.4 })
  );
  fridgeBody.position.y = 0.975;
  fridge.add(fridgeBody);

  const fridgeGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 1.55, 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.15,
      metalness: 0.2,
    })
  );
  fridgeGlass.position.set(0, 1.05, 0.33);
  fridge.add(fridgeGlass);
  root.add(fridge);

  // Billing counter near entrance-right
  const counter = new THREE.Group();
  counter.position.set(1.45, 0, 1.85);
  const counterBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.88, 0.72),
    new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.6 })
  );
  counterBase.position.y = 0.44;
  counterBase.castShadow = true;
  counter.add(counterBase);

  const counterTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.58, 0.05, 0.8),
    new THREE.MeshStandardMaterial({ color: 0x6b4f3b, roughness: 0.45 })
  );
  counterTop.position.y = 0.905;
  counterTop.castShadow = true;
  counter.add(counterTop);

  // Chair behind counter
  const chairSeat = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.06, 0.45),
    new THREE.MeshStandardMaterial({ color: 0x27272a })
  );
  chairSeat.position.set(0, 0.48, -0.58);
  counter.add(chairSeat);

  const chairBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.48, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x27272a })
  );
  chairBack.position.set(0, 0.75, -0.78);
  counter.add(chairBack);

  root.add(counter);

  return root;
}
