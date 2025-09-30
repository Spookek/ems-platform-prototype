"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";

// Tweakable: controls how far the camera frames the target on load.
// 1.0 fits the object snugly; <1.0 moves closer; >1.0 moves farther.
const INITIAL_FRAME_DISTANCE_FACTOR = 2;

export default function ThreeScene(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // UI state for sensor overlays
  const [showAQS, setShowAQS] = useState(false);
  const [showDPM, setShowDPM] = useState(false);
  // UI data: sensors grouped per floor for listing
  const [floorSensors, setFloorSensors] = useState<Array<{ floor: number; items: string[] }>>([]);

  useEffect(() => {
    if (!containerRef.current) return;

    const container = containerRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f4f6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    // color space for correct texture rendering
    // @ts-ignore - present in three r160+
    renderer.outputColorSpace = (THREE as any).SRGBColorSpace ?? (THREE as any).LinearSRGBColorSpace ?? renderer.outputColorSpace;
    container.appendChild(renderer.domElement);

  // Clock for time-based animations (e.g., UV scrolling)
  const clock = new THREE.Clock();

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.01,
      1000
    );
    camera.position.set(10, 8, 12);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  // default lock pan (UI toggles this) — pan disabled so right-drag doesn't move the target by default
  (controls as any).enablePan = false;
  // allow zooming much closer to the subject
  controls.minDistance = 0.5;
  controls.maxDistance = 80;

    // Lights
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    hemi.position.set(0, 50, 0);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xffffff, 0.8);
    dir.position.set(10, 20, 10);
    dir.castShadow = true;
    dir.shadow.camera.left = -20;
    dir.shadow.camera.right = 20;
    dir.shadow.camera.top = 20;
    dir.shadow.camera.bottom = -20;
    dir.shadow.mapSize.set(2048, 2048);
    scene.add(dir);

    // (ground plane removed as requested)

    // Load GLB models from public/models
    const siteGroup = new THREE.Group();
    scene.add(siteGroup);

  const loader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  // Energy line resources
  let energyTex: THREE.Texture | null = null;
  let energyMat: THREE.MeshBasicMaterial | null = null;

  // Screen-space cutout state (single source of truth)
  let viewportWidth = container.clientWidth;
  let viewportHeight = container.clientHeight;
  const targetCenterWorld = new THREE.Vector3(NaN, NaN, NaN);
  let cutRadiusPx = 480; // UI-controlled base radius in px (default)
  let targetRefDepth = 1; // reference |viewZ| captured when target is set; used to scale radius with distance
  let cutGapView = 1; // gap along view dir starting at target towards camera (prevents cutting right at the model)

  // Track dynamic cleanup callbacks (e.g., event listeners added after async loads)
  const cleanupCallbacks: Array<() => void> = [];

  // Listen early for cutout radius changes to avoid missing initial UI dispatch
  function onCutRadiusEarly(e: Event) {
    const detail = (e as CustomEvent).detail as { value: number } | undefined;
    if (!detail) return;
    cutRadiusPx = Math.max(1, detail.value);
  }
  window.addEventListener('ems-set-cut-radius', onCutRadiusEarly as EventListener);
  cleanupCallbacks.push(() => window.removeEventListener('ems-set-cut-radius', onCutRadiusEarly as EventListener));

    const setShadowFlags = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if ((mesh as any).isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          // ensure sRGB on texture maps if present
          const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          mats.forEach((m) => {
            const anyM = m as any;
            if (anyM.map) {
              // @ts-ignore
              anyM.map.colorSpace = (THREE as any).SRGBColorSpace ?? anyM.map.colorSpace;
            }
            if (anyM.emissiveMap) {
              // @ts-ignore
              anyM.emissiveMap.colorSpace = (THREE as any).SRGBColorSpace ?? anyM.emissiveMap.colorSpace;
            }
          });
        }
      });
    };

    // Materials patched for screen-space cutout to easily update uniforms later
    const screenCutMaterials: any[] = [];

    // Patch city materials to cut out a screen-space circle centered at the target's projection
    const patchCityForScreenCutout = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if ((mesh as any).isMesh) {
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          mats.forEach((m) => {
            const anyM = m as any;
            if (!anyM.userData) anyM.userData = {};
            if (anyM.userData._screenCutoutPatched) return;
            anyM.userData._screenCutoutPatched = true;
            anyM.onBeforeCompile = (shader: any) => {
              // uniforms for screen-space cutout
              shader.uniforms.uTargetNDC = { value: new THREE.Vector2(0, 0) };
              shader.uniforms.uTargetViewZ = { value: -1.0 };
              shader.uniforms.uRadiusNDC = { value: 0.1 }; // in NDC Y units
              shader.uniforms.uAspectXY = { value: viewportWidth / Math.max(1, viewportHeight) };
              shader.uniforms.uGapView = { value: cutGapView };

              // pass clip position and view space z
              shader.vertexShader = `varying vec4 vClipPos;\n varying float vViewZ;\n` + shader.vertexShader.replace(
                'void main() {',
                'void main() {\n  vec4 viewPos = viewMatrix * modelMatrix * vec4(position, 1.0);\n  vViewZ = viewPos.z;\n  vClipPos = projectionMatrix * viewPos;'
              );

              // inject discard in fragment shader
              let fs = `varying vec4 vClipPos;\n varying float vViewZ;\n uniform vec2 uTargetNDC;\n uniform float uTargetViewZ;\n uniform float uRadiusNDC;\n uniform float uAspectXY;\n uniform float uGapView;\n` + shader.fragmentShader;
              const inject = `\n  vec2 ndc = vClipPos.xy / vClipPos.w;\n  vec2 delta = ndc - uTargetNDC;\n  delta.x *= uAspectXY;\n  float d = length(delta);\n  // Discard only for fragments between camera and target, starting after a gap from the target, never beyond target\n  if (d < uRadiusNDC && vViewZ <= 0.0 && vViewZ >= (uTargetViewZ + uGapView)) discard;\n`;
              if (fs.includes('vec4 diffuseColor = vec4( diffuse, opacity );')) {
                fs = fs.replace(
                  'vec4 diffuseColor = vec4( diffuse, opacity );',
                  'vec4 diffuseColor = vec4( diffuse, opacity );' + inject
                );
              } else if (fs.includes('#include <dithering_fragment>')) {
                fs = fs.replace(
                  '#include <dithering_fragment>',
                  inject + '\n#include <dithering_fragment>'
                );
              }
              shader.fragmentShader = fs;
              anyM.userData._screenCutoutUniforms = shader.uniforms;
            };
            anyM.needsUpdate = true;
            screenCutMaterials.push(anyM);
          });
        }
      });
    };

    // Apply a multiply-overlay grey tint to all city materials, preserving textures
    const applyMultiplyGreyOverlay = (root: THREE.Object3D, hex: number) => {
      const overlay = new THREE.Color(hex);
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if ((mesh as any).isMesh) {
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          mats.forEach((m) => {
            const anyM = m as any;
            if (anyM.color && anyM.color.isColor) {
              // Multiply existing base color by the overlay grey; if a map exists, final color = map * color
              anyM.color.multiply(overlay);
              anyM.needsUpdate = true;
            }
          });
        }
      });
    };

    // Adjust opacity across a loaded object's materials
    const setObjectOpacity = (root: THREE.Object3D, opacity: number) => {
      const o = Math.max(0, Math.min(1, opacity));
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if ((mesh as any).isMesh) {
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          mats.forEach((m) => {
            const anyM = m as any;
            if (typeof anyM.opacity === "number") {
              anyM.opacity = o;
              anyM.transparent = o < 1;
              // optional tweak to reduce sorting artifacts for near-opaque
              anyM.depthWrite = o >= 0.99;
              anyM.needsUpdate = true;
            }
          });
        }
      });
    };

    const loadModel = async (url: string) => {
      const gltf = await loader.loadAsync(url);
      const root = gltf.scene || gltf.scenes[0];
      root.position.set(0, 0, 0); // aligned per user's prep
      setShadowFlags(root);
      return root;
    };

    // Frame camera to object
    const frameToObject = (obj: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(obj);
      if (!isFinite(box.min.x) || !isFinite(box.max.x)) return;
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxDim = Math.max(size.x, size.y, size.z);
      const fitHeightDistance = maxDim / (2 * Math.tan((Math.PI * camera.fov) / 360));
    const fitWidthDistance = fitHeightDistance / camera.aspect;
  const distance = INITIAL_FRAME_DISTANCE_FACTOR * Math.max(fitHeightDistance, fitWidthDistance);

      const dir = new THREE.Vector3(1, 0.7, 1).normalize();
      camera.position.copy(center).addScaledVector(dir, distance);
      camera.near = Math.max(0.1, distance / 100);
      camera.far = distance * 10 + maxDim;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.update();
    };

    // kick off loads
    Promise.all([
      loadModel("/models/city.glb"),
      loadModel("/models/individual_floors.glb"),
      loadModel("/models/roof.glb"),
    ])
      .then(([city, floors, roof]) => {
        city.name = "city";
        floors.name = "individual_floors";
        roof.name = "roof";
        // Optional: Keep original colors (remove overlay) or leave as-is if you prefer a tint
        // applyMultiplyGreyOverlay(city, 0xffffff);
        // Ensure initial opacity is 1 (fully opaque) until adjusted via UI
        setObjectOpacity(city, 1);

        // Debug: check for specific named nodes in the individual_floors model
        const debugNames = [
          "AirQualitySensorA",
          "AirQualitySensorB",
          "DigitalPowerMeterA",
          "DigitalPowerMeterB",
          "EnergyMeterLineA",
          "EnergyMeterLineB",
        ];
        debugNames.forEach((n) => {
          const obj = floors.getObjectByName(n);
          console.log(`[ems][individual_floors] lookup ${n}:`, obj ? "FOUND" : "not found", obj);
        });

        // Helper: toggle sensors always-on-top (visible through walls/floors)
        // Applies to all objects whose names start with the provided prefix across all stacked floors
        const originalMaterialStatesSensors: WeakMap<THREE.Material, any> = new WeakMap();
        const setSensorsAlwaysOnTop = (
          namePrefix: 'AirQualitySensor' | 'DigitalPowerMeter' | 'EnergyMeterLine',
          on: boolean,
          colorHex?: number
        ) => {
          // Traverse all instances inside floorsGroup
          floorsGroup.traverse((node) => {
            if (!node.name || !node.name.startsWith(namePrefix)) return;
            node.traverse((obj) => {
              const anyObj = obj as any;
              const isRenderable = anyObj.isMesh || anyObj.isLine || anyObj.isLineSegments || anyObj.isPoints;
              if (!isRenderable) return;
              const matsRaw = anyObj.material as THREE.Material | THREE.Material[] | undefined;
              const mats = Array.isArray(matsRaw) ? matsRaw : matsRaw ? [matsRaw] : [];
              mats.forEach((m) => {
                const anyM = m as any;
                if (on) {
                  if (!originalMaterialStatesSensors.has(anyM)) {
                    originalMaterialStatesSensors.set(anyM, {
                      depthTest: anyM.depthTest,
                      depthWrite: anyM.depthWrite,
                      transparent: anyM.transparent,
                      opacity: typeof anyM.opacity === 'number' ? anyM.opacity : null,
                      color: anyM.color && anyM.color.isColor ? anyM.color.clone() : null,
                      emissive: anyM.emissive && anyM.emissive.isColor ? anyM.emissive.clone() : null,
                    });
                  }
                  anyM.depthTest = false; // draw on top
                  anyM.depthWrite = false;
                  anyM.transparent = true;
                  if (typeof anyM.opacity === 'number') anyM.opacity = Math.min(1, anyM.opacity ?? 1);
                  // optional highlight color
                  if (colorHex != null) {
                    if (anyM.color && anyM.color.isColor) anyM.color.set(colorHex);
                    if (anyM.emissive && anyM.emissive.isColor) anyM.emissive.set(colorHex);
                  }
                  anyM.needsUpdate = true;
                  // Ensure object draws very late
                  anyObj.renderOrder = 999;
                } else {
                  const orig = originalMaterialStatesSensors.get(anyM);
                  if (orig) {
                    anyM.depthTest = orig.depthTest;
                    anyM.depthWrite = orig.depthWrite;
                    anyM.transparent = orig.transparent;
                    if (orig.opacity !== null && typeof anyM.opacity === 'number') anyM.opacity = orig.opacity;
                    if (orig.color && anyM.color && anyM.color.isColor) anyM.color.copy(orig.color);
                    if (orig.emissive && anyM.emissive && anyM.emissive.isColor) anyM.emissive.copy(orig.emissive);
                    anyM.needsUpdate = true;
                  }
                  anyObj.renderOrder = 0;
                }
              });
            });
          });
        };

  // create a group with 5 stacked floor instances to make a 5-story building
  const floorsGroup = new THREE.Group();
  // compute height of a single floor (use bounding box)
  const singleBox = new THREE.Box3().setFromObject(floors);
  const singleSize = new THREE.Vector3();
  singleBox.getSize(singleSize);
  const floorHeight = Math.max(0.1, singleSize.y || 1);

  for (let i = 0; i < 5; i++) {
  const inst = i === 0 ? floors : (floors.clone(true) as THREE.Object3D);
  // mutate the existing position vector rather than reassigning the read-only property
  inst.position.y = (inst.position.y || 0) + i * floorHeight;
    // ensure shadow flags for clones
    setShadowFlags(inst);
    floorsGroup.add(inst);
  }

  // align roof to sit on top of the stacked floors
  const floorsGroupBox = new THREE.Box3().setFromObject(floorsGroup);
  const topY = floorsGroupBox.max.y;
  const roofBox = new THREE.Box3().setFromObject(roof);
  const roofMinY = roofBox.min.y;
  // move roof so its base matches topY
  // move roof so its base matches topY by mutating the existing position vector
  roof.position.y += (topY - roofMinY);
  setShadowFlags(roof);

  siteGroup.add(city, floorsGroup, roof);
  // once added, frame the camera to the topmost (5th) floor of the stacked floors
  try {
    const topIdx = Math.max(0, floorsGroup.children.length - 1);
    const topFloor = floorsGroup.children[topIdx] ?? floorsGroup;
    frameToObject(topFloor);
  } catch (e) {
    // fallback to framing the whole group
    frameToObject(floorsGroup);
  }

  // Listen for floor selection events from UI
  function onShowFloor(e: Event) {
    const detail = (e as CustomEvent).detail as { floor: number | 'all' } | undefined;
    if (!detail) return;
    const floor = detail.floor;
    // floorsGroup children are stacked in order 0..4
    floorsGroup.children.forEach((child, idx) => {
      if (floor === 'all') {
        child.visible = true;
      } else {
        child.visible = idx === (floor - 1);
      }
    });
    // hide roof when viewing a single floor; show when viewing all
    try {
      (roof as any).visible = floor === 'all';
    } catch {}
    // update target to the selected floor's center (or full group center)
    let targetObj: THREE.Object3D = floorsGroup;
    if (floor !== 'all') {
      const idx = (floor as number) - 1;
      targetObj = floorsGroup.children[idx] ?? floorsGroup;
    }
    const box = new THREE.Box3().setFromObject(targetObj);
    const center = new THREE.Vector3();
    box.getCenter(center);
    controls.target.copy(center);
    controls.update();
  }
  window.addEventListener('ems-show-floor', onShowFloor as EventListener);
  cleanupCallbacks.push(() => window.removeEventListener('ems-show-floor', onShowFloor as EventListener));

  // Build sensor listing per floor
  try {
    const knownNames: Array<{ key: string; label: string }> = [
      { key: 'AirQualitySensorA', label: 'Air Quality Sensor A' },
      { key: 'AirQualitySensorB', label: 'Air Quality Sensor B' },
      { key: 'DigitalPowerMeterA', label: 'Digital Power Meter A' },
      { key: 'DigitalPowerMeterB', label: 'Digital Power Meter B' },
    ];
    const grouped: Array<{ floor: number; items: string[] }> = [];
    floorsGroup.children.forEach((child, idx) => {
      const items: string[] = [];
      knownNames.forEach(({ key, label }) => {
        const found = (child as THREE.Object3D).getObjectByName(key);
        if (found) items.push(label);
      });
      grouped.push({ floor: idx + 1, items });
    });
    setFloorSensors(grouped);
  } catch {}
        // then pivot the orbit controls around the individual floors model
        try {
          const floorsBox = new THREE.Box3().setFromObject(floors);
          const floorsCenter = new THREE.Vector3();
          floorsBox.getCenter(floorsCenter);
          controls.target.copy(floorsCenter);
          controls.update();

          // Set target for screen-space cutout and patch city materials
          targetCenterWorld.copy(floorsCenter);
          patchCityForScreenCutout(city);

          // Determine a reasonable gap from the target along view dir (prevents cutting right at the target)
          const size = new THREE.Vector3();
          floorsBox.getSize(size);
          cutGapView = 0.71 * Math.max(size.x, size.z); // leave a small space before starting the cut
          // Capture reference depth at this moment to scale radius with distance
          const viewPosAtSet = targetCenterWorld.clone().applyMatrix4(camera.matrixWorldInverse);
          targetRefDepth = Math.max(1e-3, Math.abs(viewPosAtSet.z));
          // Push initial gap uniform
          screenCutMaterials.forEach((m) => {
            const uniforms = m?.userData?._screenCutoutUniforms;
            if (uniforms && uniforms.uGapView) uniforms.uGapView.value = cutGapView;
          });

          // (cut radius listener registered early above)

          // Listen for pan lock toggle from UI
          function onPanLock(e: Event) {
            const detail = (e as CustomEvent).detail as { locked: boolean } | undefined;
            if (!detail) return;
            // enablePan should be the inverse of locked
            (controls as any).enablePan = !detail.locked;
          }
          window.addEventListener('ems-set-pan-locked', onPanLock as EventListener);
          (cleanupFns => cleanupFns.push(() => window.removeEventListener('ems-set-pan-locked', onPanLock as EventListener)))(cleanupCallbacks);
        } catch (e) {
          // eslint-disable-next-line no-console
          console.warn("Could not set pivot to individual_floors center:", e);
        }

        // Load texture and assign a dedicated material to EnergyMeterLine meshes
        try {
          const tex = texLoader.load(
            "/models/texture/energy_direction.jpg",
            (loaded) => {
              // Configure texture for smooth repeating and correct color space
              loaded.wrapS = THREE.RepeatWrapping;
              loaded.wrapT = THREE.RepeatWrapping;
              loaded.repeat.set(2, 1); // repeat along U to emphasize flow; tweak as needed
              // @ts-ignore - three r160+ uses SRGBColorSpace
              loaded.colorSpace = (THREE as any).SRGBColorSpace ?? loaded.colorSpace;
              loaded.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() ?? 1);
              energyTex = loaded;
              // Create or reuse a simple unlit material so the texture is vivid regardless of lighting
              energyMat = new THREE.MeshBasicMaterial({
                map: loaded,
                color: 0xffffff,
                transparent: true,
                side: THREE.DoubleSide,
              });
              // Assign to all meshes under EnergyMeterLine*
              const assignMat = (root: THREE.Object3D) => {
                root.traverse((node) => {
                  if (!node.name || !node.name.startsWith('EnergyMeterLine')) return;
                  node.traverse((obj) => {
                    const anyObj = obj as any;
                    if (!anyObj.isMesh) return;
                    anyObj.material = energyMat!;
                  });
                });
              };
              assignMat(floorsGroup);
            }
          );
          // ensure disposal on cleanup
          cleanupCallbacks.push(() => {
            try { tex.dispose(); } catch {}
            try { energyMat?.dispose(); } catch {}
          });
        } catch {}

        // React to UI toggles after floorsGroup exists
        try {
          // Initial apply in case toggles are already on
          setSensorsAlwaysOnTop('AirQualitySensor', showAQS, 0x00c853);
          // Merge: DigitalPowerMeter + EnergyMeterLine share blue color
          setSensorsAlwaysOnTop('DigitalPowerMeter', showDPM, 0x2962ff);
          setSensorsAlwaysOnTop('EnergyMeterLine', showDPM, 0x2962ff);
        } catch {}

        // Subscribe to changes from React state via DOM CustomEvents so we don't close over stale refs
        const onToggleAQS = (e: Event) => {
          const detail = (e as CustomEvent).detail as { on: boolean } | undefined;
          setSensorsAlwaysOnTop('AirQualitySensor', !!detail?.on, 0x00c853);
        };
        const onToggleDPM = (e: Event) => {
          const detail = (e as CustomEvent).detail as { on: boolean } | undefined;
          // Apply to both categories with blue color
          setSensorsAlwaysOnTop('DigitalPowerMeter', !!detail?.on, 0x2962ff);
          setSensorsAlwaysOnTop('EnergyMeterLine', !!detail?.on, 0x2962ff);
        };
        window.addEventListener('ems-toggle-aqs', onToggleAQS as EventListener);
        window.addEventListener('ems-toggle-dpm', onToggleDPM as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-toggle-aqs', onToggleAQS as EventListener));
        cleanupCallbacks.push(() => window.removeEventListener('ems-toggle-dpm', onToggleDPM as EventListener));

        // Listen for city opacity change events
        function onCityOpacity(e: Event) {
          const detail = (e as CustomEvent).detail as { value: number } | undefined;
          if (!detail) return;
          setObjectOpacity(city, detail.value);
        }
        window.addEventListener("ems-set-city-opacity", onCityOpacity as EventListener);

        // Listen for city white toggle events
        // We'll store original material colors/maps so we can restore on toggle
        const originalMaterialStates: WeakMap<THREE.Material, any> = new WeakMap();
        const setCityWhite = (on: boolean) => {
          city.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if ((mesh as any).isMesh) {
              const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
              const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
              mats.forEach((m) => {
                const anyM = m as any;
                if (!originalMaterialStates.has(anyM)) {
                  // store original fields we will modify
                  originalMaterialStates.set(anyM, {
                    color: anyM.color ? anyM.color.clone() : null,
                    map: anyM.map ?? null,
                    emissive: anyM.emissive ? anyM.emissive.clone() : null,
                    envMap: anyM.envMap ?? null,
                    metalness: typeof anyM.metalness === 'number' ? anyM.metalness : null,
                    roughness: typeof anyM.roughness === 'number' ? anyM.roughness : null,
                  });
                }
                if (on) {
                  // Apply flat white: remove textures (keep normal/emissive subtlety optionally)
                  if (anyM.color && anyM.color.isColor) anyM.color.set(0xffffff);
                  if (anyM.map) anyM.map = null;
                  if (anyM.emissive && anyM.emissive.isColor) anyM.emissive.set(0x000000);
                  if (typeof anyM.metalness === 'number') anyM.metalness = 0.0;
                  if (typeof anyM.roughness === 'number') anyM.roughness = 1.0;
                  anyM.needsUpdate = true;
                } else {
                  // restore
                  const orig = originalMaterialStates.get(anyM);
                  if (orig) {
                    if (orig.color && anyM.color && anyM.color.isColor) anyM.color.copy(orig.color);
                    if (orig.map !== undefined) anyM.map = orig.map;
                    if (orig.emissive && anyM.emissive && anyM.emissive.isColor) anyM.emissive.copy(orig.emissive);
                    if (orig.envMap !== undefined) anyM.envMap = orig.envMap;
                    if (orig.metalness !== null && typeof anyM.metalness === 'number') anyM.metalness = orig.metalness;
                    if (orig.roughness !== null && typeof anyM.roughness === 'number') anyM.roughness = orig.roughness;
                    anyM.needsUpdate = true;
                  }
                }
              });
            }
          });
        };

        function onCityWhiteEvent(e: Event) {
          const detail = (e as CustomEvent).detail as { on: boolean } | undefined;
          if (!detail) return;
          setCityWhite(!!detail.on);
        }
        window.addEventListener("ems-set-city-white", onCityWhiteEvent as EventListener);
        // attach cleanup
        (cleanupFns => cleanupFns.push(() => window.removeEventListener('ems-set-city-white', onCityWhiteEvent as EventListener)))(cleanupCallbacks);
        // Apply default on load: ensure white style by default
        try { setCityWhite(true); } catch {}
        // Attach cleanup for this listener
        (cleanupFns => cleanupFns.push(() => window.removeEventListener("ems-set-city-opacity", onCityOpacity as EventListener)))(cleanupCallbacks);
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error("Failed to load models:", err);
      });

    // (grid helper removed as requested)

    // Resize handling
    function resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // update screen-space state
      viewportWidth = w;
      viewportHeight = h;
      const aspectXY = viewportWidth / Math.max(1, viewportHeight);
      screenCutMaterials.forEach((m) => {
        const uniforms = m?.userData?._screenCutoutUniforms;
        if (uniforms && uniforms.uAspectXY) uniforms.uAspectXY.value = aspectXY;
      });
    }

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Animate
    const animate = () => {
      controls.update();
      const dt = clock.getDelta();
      // Scroll EnergyMeterLine texture along U for directional flow
      if (energyTex) {
        const scrollSpeedU = 0.4; // UV units per second
        energyTex.offset.x = (energyTex.offset.x + dt * scrollSpeedU) % 1;
        energyTex.needsUpdate = true;
      }
      // Update screen-space cutout uniforms if we have a target
      if (!Number.isNaN(targetCenterWorld.x)) {
        // compute NDC of target center and its view-space Z
        const ndc = targetCenterWorld.clone().project(camera);
        const viewPos = targetCenterWorld.clone().applyMatrix4(camera.matrixWorldInverse);
        const aspectXY = viewportWidth / Math.max(1, viewportHeight);
        // Scale the radius by how close the camera is to the target: larger when closer, smaller when farther
        const depthNow = Math.max(1e-3, Math.abs(viewPos.z));
        const closenessScale = targetRefDepth / depthNow;
        const radiusNDC = ((cutRadiusPx * 2) / Math.max(1, viewportHeight)) * closenessScale;
        screenCutMaterials.forEach((m) => {
          const uniforms = m?.userData?._screenCutoutUniforms;
          if (!uniforms) return;
          if (uniforms.uTargetNDC) uniforms.uTargetNDC.value.set(ndc.x, ndc.y);
          if (uniforms.uTargetViewZ) uniforms.uTargetViewZ.value = viewPos.z;
          if (uniforms.uRadiusNDC) uniforms.uRadiusNDC.value = radiusNDC;
          if (uniforms.uAspectXY) uniforms.uAspectXY.value = aspectXY;
          if (uniforms.uGapView) uniforms.uGapView.value = cutGapView;
        });
      }
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    };

    animate();

    // cleanup
    return () => {
      ro.disconnect();
      renderer.dispose();
      // remove canvas
      if (renderer.domElement && renderer.domElement.parentNode)
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      // async-added listeners
      cleanupCallbacks.forEach((fn) => {
        try { fn(); } catch { /* noop */ }
      });
    };
  }, []);

  // Bridge React state -> three.js handlers via DOM CustomEvents
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('ems-toggle-aqs', { detail: { on: showAQS } }));
  }, [showAQS]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('ems-toggle-dpm', { detail: { on: showDPM } }));
  }, [showDPM]);

  // Assets popup: listen for toggle event and show a centered modal with floorSensors
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    // create modal elements
  const backdrop = document.createElement('div');
  backdrop.style.position = 'fixed';
  backdrop.style.inset = '0';
  backdrop.style.background = 'rgba(0,0,0,0.7)';
  backdrop.style.display = 'none';
  backdrop.style.alignItems = 'center';
  backdrop.style.justifyContent = 'center';
  backdrop.style.zIndex = '100';
  backdrop.style.backdropFilter = 'blur(8px)';
  (backdrop.style as any).WebkitBackdropFilter = 'blur(8px)';

  const modal = document.createElement('div');
  modal.style.background = 'rgba(0,0,0,0.7)';
  modal.style.backdropFilter = 'blur(8px)';
  (modal.style as any).WebkitBackdropFilter = 'blur(8px)';
  modal.style.borderRadius = '12px';
  modal.style.padding = '18px';
  modal.style.minWidth = '320px';
  modal.style.maxWidth = '80vw';
  modal.style.maxHeight = '80vh';
  modal.style.overflow = 'auto';
  modal.style.boxShadow = '0 20px 60px rgba(0,0,0,0.6)';
  modal.style.color = '#ffffff';

    const title = document.createElement('div');
    title.textContent = 'Assets';
  title.style.fontWeight = '700';
  title.style.marginBottom = '12px';
  title.style.color = '#fff';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.marginLeft = '12px';
  closeBtn.style.padding = '6px 10px';
  closeBtn.style.background = 'transparent';
  closeBtn.style.border = '1px solid rgba(255,255,255,0.12)';
  closeBtn.style.color = '#fff';
  closeBtn.style.borderRadius = '6px';
  closeBtn.style.cursor = 'pointer';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.appendChild(title);
    header.appendChild(closeBtn);

  const content = document.createElement('div');
  content.style.fontSize = '13px';
  content.style.color = '#ffffff';

  modal.appendChild(header);
    modal.appendChild(content);
    backdrop.appendChild(modal);
    container.appendChild(backdrop);

    function renderContent() {
      // clear
      content.innerHTML = '';
      if (floorSensors.length === 0) {
        const d = document.createElement('div');
        d.textContent = 'Loading…';
        d.style.color = '#6b7280';
        content.appendChild(d);
        return;
      }
      floorSensors.forEach((f) => {
        const fTitle = document.createElement('div');
        fTitle.textContent = `F${f.floor}`;
        fTitle.style.fontWeight = '600';
        fTitle.style.marginTop = '8px';
        content.appendChild(fTitle);
        if (f.items.length === 0) {
          const none = document.createElement('div');
          none.textContent = 'No assets found';
          none.style.color = '#6b7280';
          none.style.marginLeft = '8px';
          content.appendChild(none);
        } else {
          const ul = document.createElement('ul');
          ul.style.margin = '6px 0 0 16px';
          f.items.forEach((it) => {
            const li = document.createElement('li');
            li.textContent = it;
            ul.appendChild(li);
          });
          content.appendChild(ul);
        }
      });
    }

    function show() {
      renderContent();
      backdrop.style.display = 'flex';
      // trap focus optionally
    }
    function hide() {
      backdrop.style.display = 'none';
    }

    function onToggle() {
      if (backdrop.style.display === 'none' || backdrop.style.display === '') show();
      else hide();
    }

    function onBackdropClick(e: MouseEvent) {
      if (e.target === backdrop) hide();
    }
    backdrop.addEventListener('click', onBackdropClick);
    closeBtn.addEventListener('click', hide);

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') hide();
    }
    window.addEventListener('keydown', onKey);

    window.addEventListener('ems-toggle-assets', onToggle as EventListener);

    // cleanup
    return () => {
      backdrop.removeEventListener('click', onBackdropClick);
      closeBtn.removeEventListener('click', hide);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('ems-toggle-assets', onToggle as EventListener);
      try { if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); } catch {}
    };
  }, [floorSensors]);

  return (
    <>
  <div ref={containerRef} style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0 }} />
      {/* Left-side sensor list removed (Assets modal used instead) */}
      {/* Bottom-right overlay controls */}
      <div
        style={{
          position: 'fixed',
          right: 12,
          bottom: 12,
          zIndex: 10,
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          border: '1px solid rgba(255,255,255,0.06)',
          borderRadius: 8,
          padding: '10px 12px',
          boxShadow: '0 6px 30px rgba(2,6,23,0.5)',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
          fontSize: 13,
          color: '#ffffff',
          userSelect: 'none',
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 6, color: '#fff' }}>Sensor visibility</div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, cursor: 'pointer', color: '#fff' }}>
          <input style={{ accentColor: '#fff' }} type="checkbox" checked={showAQS} onChange={(e) => setShowAQS(e.target.checked)} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, background: '#00c853', borderRadius: 2, display: 'inline-block' }} />
            AirQualitySensor
          </span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#fff' }}>
          <input style={{ accentColor: '#fff' }} type="checkbox" checked={showDPM} onChange={(e) => setShowDPM(e.target.checked)} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, background: '#2962ff', borderRadius: 2, display: 'inline-block' }} />
            DigitalPowerMeter & EnergyMeterLine
          </span>
        </label>
      </div>
    </>
  );
}
