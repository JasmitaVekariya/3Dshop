import * as THREE from 'three';

/**
 * First-Person Customer Walkthrough controller:
 * - WASD / Arrow keys to walk from entrance to the back of the shop
 * - Click & drag (or pointer lock) to look around
 * - Collision checks against room walls and floor-standing object colliders
 */
export function createFirstPersonController(camera, domElement, { room, colliders = [] }) {
  const W = room?.widthMeters || 5.2;
  const D = room?.depthMeters || 7.2;
  const eyeHeight = 1.58;
  const playerRadius = 0.32;

  const keys = { forward: false, backward: false, left: false, right: false };
  let yaw = 0;
  let pitch = -0.04;
  let dragging = false;
  let prevX = 0;
  let prevY = 0;

  // Start at shop entrance looking straight inside
  camera.position.set(0, eyeHeight, D * 0.5 - 0.45);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch, yaw, 0);

  const onKeyDown = (e) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = true;
        break;
    }
  };

  const onKeyUp = (e) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = false;
        break;
    }
  };

  const onMouseDown = (e) => {
    dragging = true;
    prevX = e.clientX;
    prevY = e.clientY;
  };

  const onMouseUp = () => {
    dragging = false;
  };

  const onMouseMove = (e) => {
    if (!dragging && document.pointerLockElement !== domElement) return;
    const dx = document.pointerLockElement === domElement ? e.movementX : e.clientX - prevX;
    const dy = document.pointerLockElement === domElement ? e.movementY : e.clientY - prevY;
    prevX = e.clientX;
    prevY = e.clientY;

    yaw -= dx * 0.0032;
    pitch = Math.max(-Math.PI * 0.38, Math.min(Math.PI * 0.38, pitch - dy * 0.0032));
    camera.rotation.set(pitch, yaw, 0);
  };

  const isBlocked = (nx, nz) => {
    if (
      nx < -W * 0.5 + playerRadius ||
      nx > W * 0.5 - playerRadius ||
      nz < -D * 0.5 + playerRadius ||
      nz > D * 0.5 + 0.6
    ) {
      return true;
    }
    for (const c of colliders) {
      if (
        nx > c.minX - playerRadius &&
        nx < c.maxX + playerRadius &&
        nz > c.minZ - playerRadius &&
        nz < c.maxZ + playerRadius
      ) {
        return true;
      }
    }
    return false;
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  domElement.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);

  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();

  const update = (dt) => {
    const speed = 2.4 * Math.min(0.1, dt);
    const moveZ = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0);
    const moveX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (moveZ === 0 && moveX === 0) return;

    forwardVec.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

    const stepX = (forwardVec.x * moveZ + rightVec.x * moveX) * speed;
    const stepZ = (forwardVec.z * moveZ + rightVec.z * moveX) * speed;

    const nextX = camera.position.x + stepX;
    if (!isBlocked(nextX, camera.position.z)) {
      camera.position.x = nextX;
    }

    const nextZ = camera.position.z + stepZ;
    if (!isBlocked(camera.position.x, nextZ)) {
      camera.position.z = nextZ;
    }

    camera.position.y = eyeHeight;
  };

  const dispose = () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    domElement.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('mousemove', onMouseMove);
    camera.rotation.set(0, 0, 0);
  };

  return { update, dispose };
}
