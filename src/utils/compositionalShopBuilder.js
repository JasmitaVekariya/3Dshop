import * as THREE from 'three';
import { createRoomShell } from './objects/createRoomShell.js';
import { createShopObject3D } from './objects/createShopObjects.js';

/**
 * Step 4 + Step 6: Assembles the complete compositional 3D shop scene from
 * the clean architectural room shell and fixed parametric 3D objects.
 * Returns { root, colliders } for rendering, .GLB export, and walkthrough collision.
 */
export function buildCompositionalShopScene({ room, placements, cropsById = {}, shopName = 'Shop Interior' }) {
  const root = new THREE.Group();
  root.name = shopName;

  root.add(createRoomShell(room));

  const colliders = [];
  placements.forEach((p) => {
    const cropTex = cropsById[p.id]?.texture || null;
    const obj3d = createShopObject3D(p, cropTex);
    root.add(obj3d);

    // Collect floor-level colliders (skip ceiling fans & lights)
    if (p.wall_attachment !== 'ceiling' && p.category !== 'ceiling_fan' && p.category !== 'light_panel') {
      const box = new THREE.Box3().setFromObject(obj3d);
      colliders.push({
        id: p.id,
        category: p.category,
        minX: box.min.x,
        maxX: box.max.x,
        minZ: box.min.z,
        maxZ: box.max.z,
      });
    }
  });

  return { root, colliders, room };
}
