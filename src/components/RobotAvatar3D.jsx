import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export default function RobotAvatar3D({ state = 'idle' }) {
  const containerRef = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      50
    );
    camera.position.set(0, 1.55, 4.1);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 2.5;
    controls.maxDistance = 6.5;
    controls.target.set(0, 1.15, 0);
    controls.update();

    // Lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
    keyLight.position.set(3, 5, 4);
    const rimLight = new THREE.DirectionalLight(0x818cf8, 1.0);
    rimLight.position.set(-3, 3, -3);
    scene.add(keyLight, rimLight);

    // Pedestal
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.05, 0.14, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 })
    );
    pedestal.position.y = 0.07;
    scene.add(pedestal);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x6366f1 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.02, 12, 48), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.14;
    scene.add(ring);

    // Robot root
    const robot = new THREE.Group();
    scene.add(robot);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.35,
      roughness: 0.28,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.5,
      roughness: 0.35,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x6366f1,
      metalness: 0.3,
      roughness: 0.3,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.4,
    });

    // Torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.92, 24), bodyMat);
    torso.position.y = 0.92;
    robot.add(torso);

    // Apron / Shopkeeper badge
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.08), accentMat);
    badge.position.set(0, 0.98, 0.38);
    robot.add(badge);

    const chestCore = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 20), glowMat);
    chestCore.rotation.x = Math.PI / 2;
    chestCore.position.set(0, 0.98, 0.42);
    robot.add(chestCore);

    // Neck
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.18, 16), darkMat);
    neck.position.y = 1.45;
    robot.add(neck);

    // Head group
    const head = new THREE.Group();
    head.position.y = 1.78;
    robot.add(head);

    const headBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.54, 0.58), bodyMat);
    head.add(headBox);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.05), darkMat);
    visor.position.set(0, 0.02, 0.28);
    head.add(visor);

    // Eyes
    const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 16), glowMat);
    leftEye.position.set(-0.15, 0.07, 0.3);
    const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 16), glowMat);
    rightEye.position.set(0.15, 0.07, 0.3);
    head.add(leftEye, rightEye);

    // Mouth equalizer bars (5 bars)
    const mouthBars = [];
    for (let i = -2; i <= 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.03), glowMat);
      bar.position.set(i * 0.075, -0.07, 0.31);
      head.add(bar);
      mouthBars.push(bar);
    }

    // Antenna
    const antennaStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10), darkMat);
    antennaStem.position.set(0, 0.36, 0);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 14), glowMat);
    antennaTip.position.set(0, 0.48, 0);
    head.add(antennaStem, antennaTip);

    // Arms
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.54, 1.24, 0);
    const leftArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.46, 8, 12), bodyMat);
    leftArmMesh.position.y = -0.24;
    leftArm.add(leftArmMesh);
    robot.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.54, 1.24, 0);
    const rightArmMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.46, 8, 12), bodyMat);
    rightArmMesh.position.y = -0.24;
    rightArm.add(rightArmMesh);
    robot.add(rightArm);

    // Subtle floor grid
    const grid = new THREE.GridHelper(10, 20, 0x334155, 0x1e293b);
    scene.add(grid);

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const mode = stateRef.current;

      // Floating idle motion
      robot.position.y = Math.sin(t * 2.1) * 0.04;

      if (mode === 'listening') {
        glowMat.color.setHex(0xf59e0b);
        glowMat.emissive.setHex(0xf59e0b);
        ringMat.color.setHex(0xf59e0b);
        head.rotation.x = 0.08;
        head.rotation.y = Math.sin(t * 1.5) * 0.08;
        rightArm.rotation.z = -0.15;
        leftArm.rotation.z = 0.15;
        mouthBars.forEach((b) => (b.scale.y = 1));
      } else if (mode === 'speaking') {
        glowMat.color.setHex(0x10b981);
        glowMat.emissive.setHex(0x10b981);
        ringMat.color.setHex(0x10b981);
        head.rotation.y = Math.sin(t * 3.5) * 0.14;
        head.rotation.x = Math.sin(t * 5) * 0.06;
        rightArm.rotation.z = -0.35 + Math.sin(t * 6) * 0.22;
        leftArm.rotation.z = 0.15 + Math.cos(t * 4) * 0.08;
        mouthBars.forEach((b, idx) => {
          b.scale.y = 1 + Math.abs(Math.sin(t * 14 + idx * 1.1)) * 3.2;
        });
      } else if (mode === 'thinking') {
        glowMat.color.setHex(0x818cf8);
        glowMat.emissive.setHex(0x818cf8);
        ringMat.color.setHex(0x818cf8);
        head.rotation.y = Math.sin(t * 4) * 0.2;
        head.rotation.x = -0.05;
        mouthBars.forEach((b, idx) => {
          b.scale.y = 1 + Math.sin(t * 6 + idx) * 0.8;
        });
      } else {
        glowMat.color.setHex(0x22d3ee);
        glowMat.emissive.setHex(0x22d3ee);
        ringMat.color.setHex(0x6366f1);
        head.rotation.y = Math.sin(t * 0.9) * 0.12;
        head.rotation.x = Math.sin(t * 1.3) * 0.04;
        rightArm.rotation.z = -0.1 + Math.sin(t * 1.6) * 0.04;
        leftArm.rotation.z = 0.1 - Math.sin(t * 1.6) * 0.04;
        mouthBars.forEach((b) => (b.scale.y = 1));
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
