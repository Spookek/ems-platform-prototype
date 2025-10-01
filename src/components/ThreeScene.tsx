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
  const [showAQS, setShowAQS] = useState(true);
  const [showDPM, setShowDPM] = useState(true);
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
    // Track dynamic cleanup callbacks (e.g., event listeners added after async loads)
    const cleanupCallbacks: Array<() => void> = [];
    // Tooltip DOM for sensor hover labels
    const tip = document.createElement('div');
    tip.style.position = 'fixed';
    tip.style.zIndex = '60';
    tip.style.pointerEvents = 'none';
    tip.style.padding = '6px 8px';
    tip.style.borderRadius = '8px';
    tip.style.background = 'rgba(0,0,0,0.75)';
    tip.style.border = '1px solid rgba(255,255,255,0.1)';
    tip.style.color = '#fff';
    tip.style.fontSize = '12px';
    tip.style.fontFamily = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial";
    tip.style.display = 'none';
    container.appendChild(tip);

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

    // Broadcast camera orientation/target so overlays can follow view changes
    const dispatchCameraOrient = () => {
      try {
        const detail = {
          position: camera.position.toArray() as [number, number, number],
          target: (controls as any).target
            ? (controls as any).target.toArray()
            : ([0, 0, 0] as [number, number, number]),
          fov: camera.fov,
        };
        window.dispatchEvent(new CustomEvent("ems-camera-orient", { detail }));
      } catch {}
    };
    controls.addEventListener("change", dispatchCameraOrient);
    cleanupCallbacks.push(() =>
      controls.removeEventListener("change", dispatchCameraOrient)
    );
    // Initial sync
    dispatchCameraOrient();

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

  // Global loading manager to report progress to the UI
  const manager = new THREE.LoadingManager();
  try {
    manager.onStart = () => {
      window.dispatchEvent(new CustomEvent('ems-loading-start'));
    };
    manager.onProgress = (_url, itemsLoaded, itemsTotal) => {
      window.dispatchEvent(new CustomEvent('ems-loading-progress', {
        detail: { loaded: itemsLoaded, total: itemsTotal, ratio: itemsTotal ? itemsLoaded / itemsTotal : 0 }
      }));
    };
    manager.onLoad = () => {
      window.dispatchEvent(new CustomEvent('ems-loading-done'));
    };
  } catch {}
  const loader = new GLTFLoader(manager);
  const texLoader = new THREE.TextureLoader(manager);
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

  // (moved cleanupCallbacks declaration earlier to avoid TDZ)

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
            if (!node.name) return;
            const nm = node.name;
            if (!(nm.startsWith(namePrefix) || nm.includes(namePrefix))) return;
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
              // Reusable material for line objects if EnergyMeterLine nodes are line segments
              const energyLineMat = new THREE.LineBasicMaterial({ color: 0x2962ff, transparent: true });
              // Assign to all primitives under nodes whose name contains "EnergyMeterLine" (case-insensitive)
              const assignMat = (root: THREE.Object3D) => {
                root.traverse((node) => {
                  if (!node.name) return;
                  const nm = node.name.toLowerCase();
                  if (!nm.includes('energymeterline')) return;
                  node.traverse((obj) => {
                    const anyObj = obj as any;
                    if (anyObj.isMesh) {
                      anyObj.material = energyMat!;
                    } else if (anyObj.isLine || anyObj.isLineSegments) {
                      anyObj.material = energyLineMat;
                    }
                    anyObj.visible = true;
                    anyObj.renderOrder = 998;
                  });
                });
              };
              assignMat(floorsGroup);
              // Delay-apply overlays a few times to ensure cloned/async nodes are ready
              const applyOverlays = () => {
                try {
                  setSensorsAlwaysOnTop('DigitalPowerMeter', true, 0x2962ff);
                  setSensorsAlwaysOnTop('EnergyMeterLine', true, 0x2962ff);
                } catch {}
              };
              const timers: number[] = [] as any;
              const schedule = (ms: number) => {
                // @ts-ignore Node/DOM timer typing
                const id = setTimeout(applyOverlays, ms);
                // @ts-ignore
                timers.push(id);
              };
              schedule(0);
              schedule(200);
              schedule(800);
              schedule(1600);
              cleanupCallbacks.push(() => timers.forEach((t) => clearTimeout(t as any)));
              // Debug count
              let count = 0;
              floorsGroup.traverse((n) => {
                if (n.name && n.name.toLowerCase().includes('energymeterline')) count++;
              });
              console.log(`[ems] EnergyMeterLine nodes found: ${count}`);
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

        // Collect AQS/DPM/Line nodes for highlighting and hover
        const dpmNodes: THREE.Object3D[] = [];
        const lineNodes: THREE.Object3D[] = [];
        const aqsNodes: THREE.Object3D[] = [];
        floorsGroup.traverse((n) => {
          const nm = (n.name || '').toLowerCase();
          if (nm.includes('digitalpowermeter')) dpmNodes.push(n);
          if (nm.includes('energymeterline')) lineNodes.push(n);
          if (nm.includes('airqualitysensor')) aqsNodes.push(n);
        });

        // Hover detection for sensors/meters with floating label
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2();
        const roomByFloor = ['Lobby', 'Lab', 'Meeting A', 'OpenOffice', 'Executive Office'];
        try {
          const modelZones = roomByFloor.map((name, i) => ({ name, floor: i + 1 }));
          window.dispatchEvent(new CustomEvent('ems-zones-model', { detail: { zones: modelZones } }));
        } catch {}
        function getFloorIndex(node: THREE.Object3D | null): number {
          let cur: THREE.Object3D | null = node;
          while (cur && cur.parent) {
            if (cur.parent === floorsGroup) {
              return Math.max(0, floorsGroup.children.indexOf(cur));
            }
            cur = cur.parent;
          }
          return -1;
        }
        function getSensorRoot(obj: THREE.Object3D): { root: THREE.Object3D | null; kind: 'AQS'|'DPM'|null } {
          let cur: THREE.Object3D | null = obj;
          while (cur) {
            if (aqsNodes.includes(cur)) return { root: cur, kind: 'AQS' };
            if (dpmNodes.includes(cur)) return { root: cur, kind: 'DPM' };
            cur = cur.parent as THREE.Object3D | null;
          }
          return { root: null, kind: null };
        }
        function onPointerMove(e: MouseEvent) {
          const rect = container.getBoundingClientRect();
          mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(mouse, camera);
          const targets = ([] as THREE.Object3D[]).concat(aqsNodes, dpmNodes);
          const hits = raycaster.intersectObjects(targets, true);
          if (hits.length === 0) {
            tip.style.display = 'none';
            return;
          }
          // Find the first hit whose ancestor matches our root lists
          let picked: THREE.Intersection | null = null;
          for (const h of hits) {
            const sr = getSensorRoot(h.object);
            if (sr.root) { picked = h; break; }
          }
          if (!picked) {
            tip.style.display = 'none';
            return;
          }
          const sr = getSensorRoot(picked.object);
          const floorIdx = getFloorIndex(sr.root);
          const floorName = floorIdx >= 0 && floorIdx < roomByFloor.length ? roomByFloor[floorIdx] : `F${floorIdx+1}`;
          let typeLabel = 'Sensor';
          if (sr.kind === 'AQS') typeLabel = 'AirQualitySensor';
          if (sr.kind === 'DPM') {
            const nm = (sr.root?.name || '').toLowerCase();
            if (nm.includes('digitalpowermetera')) typeLabel = 'DigitalPowerMeterA';
            else if (nm.includes('digitalpowermeterb')) typeLabel = 'DigitalPowerMeterB';
            else typeLabel = 'DigitalPowerMeter';
          }
          const clickHint = sr.kind === 'DPM' ? ' (Click to see details)' : '';
          tip.textContent = `${typeLabel} in ${floorName}${clickHint}`;
          tip.style.left = `${e.clientX + 12}px`;
          tip.style.top = `${e.clientY + 12}px`;
          tip.style.display = 'block';
        }
        function onPointerLeave() { tip.style.display = 'none'; }
        renderer.domElement.addEventListener('mousemove', onPointerMove);
        renderer.domElement.addEventListener('mouseleave', onPointerLeave);
        cleanupCallbacks.push(() => {
          renderer.domElement.removeEventListener('mousemove', onPointerMove);
          renderer.domElement.removeEventListener('mouseleave', onPointerLeave);
          try { if (tip && tip.parentNode) tip.parentNode.removeChild(tip); } catch {}
        });

        // Click handler: show DigitalPowerMeter info popup
        let meterPopup: HTMLDivElement | null = null;
        const closeMeterPopup = () => {
          if (meterPopup && meterPopup.parentNode) meterPopup.parentNode.removeChild(meterPopup);
          meterPopup = null;
        };
        const onClick = (e: MouseEvent) => {
          const rect = container.getBoundingClientRect();
          mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(mouse, camera);
          const hits = raycaster.intersectObjects(dpmNodes, true);
          if (!hits.length) { closeMeterPopup(); return; }
          let root: THREE.Object3D | null = null;
          for (const h of hits) {
            let cur: THREE.Object3D | null = h.object;
            while (cur) {
              if (dpmNodes.includes(cur)) { root = cur; break; }
              cur = cur.parent as THREE.Object3D | null;
            }
            if (root) break;
          }
          if (!root) return;
          const floorIdx = getFloorIndex(root);
          const floor = floorIdx >= 0 ? floorIdx + 1 : 1;
          const nm = (root.name || '').toLowerCase();
          const meter: 'A'|'B' | undefined = nm.includes('digitalpowermetera') ? 'A' : nm.includes('digitalpowermeterb') ? 'B' : undefined;

          // Build popup
          if (!meterPopup) meterPopup = document.createElement('div');
          meterPopup.style.position = 'fixed';
          meterPopup.style.zIndex = '2200';
          meterPopup.style.background = 'rgba(2,6,23,0.92)';
          meterPopup.style.backdropFilter = 'blur(8px)';
          (meterPopup.style as any).WebkitBackdropFilter = 'blur(8px)';
          meterPopup.style.border = '1px solid rgba(255,255,255,0.08)';
          meterPopup.style.borderRadius = '10px';
          meterPopup.style.boxShadow = '0 12px 40px rgba(0,0,0,0.6)';
          meterPopup.style.padding = '12px';
          meterPopup.style.minWidth = '260px';
          meterPopup.style.color = '#e5e7eb';
          meterPopup.style.fontFamily = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial";
          meterPopup.innerHTML = '';
          const x = e.clientX + 12;
          const y = e.clientY + 12;
          meterPopup.style.left = `${Math.min(window.innerWidth - 300, x)}px`;
          meterPopup.style.top = `${Math.min(window.innerHeight - 180, y)}px`;
          const header = document.createElement('div');
          header.style.display = 'flex';
          header.style.justifyContent = 'space-between';
          header.style.alignItems = 'center';
          const title = document.createElement('div');
          title.textContent = `Digital Power Meter ${meter ?? ''}`.trim();
          title.style.fontWeight = '700';
          const closeBtn = document.createElement('button');
          closeBtn.textContent = '×';
          closeBtn.setAttribute('aria-label', 'Close');
          closeBtn.style.width = '28px';
          closeBtn.style.height = '28px';
          closeBtn.style.borderRadius = '999px';
          closeBtn.style.border = '1px solid rgba(255,255,255,0.2)';
          closeBtn.style.background = 'transparent';
          closeBtn.style.color = '#e5e7eb';
          closeBtn.style.cursor = 'pointer';
          closeBtn.onclick = closeMeterPopup;
          header.appendChild(title);
          header.appendChild(closeBtn);
          const body = document.createElement('div');
          body.style.marginTop = '8px';
          body.style.fontSize = '13px';
          const l1 = document.createElement('div'); l1.textContent = `Floor: F${floor}`;
          const l2 = document.createElement('div'); l2.textContent = `Status: Loading…`;
          const l3 = document.createElement('div'); l3.textContent = `Now: — kW (—/hr)`;
          body.appendChild(l1); body.appendChild(l2); body.appendChild(l3);
          meterPopup.appendChild(header);
          meterPopup.appendChild(body);
          (document.body || container).appendChild(meterPopup);

          // One-time reply listener
          const once = (ev: Event) => {
            const detail = (ev as CustomEvent).detail as any;
            if (!detail) return;
            if (detail.floor !== floor) return;
            if (meter && detail.meter && detail.meter !== meter) return;
            const kw = typeof detail.kw === 'number' ? detail.kw : undefined;
            const costHr = typeof detail.costPerHour === 'number' ? detail.costPerHour : undefined;
            const status = detail.status || (kw && kw > 2 ? 'Overload' : 'Normal');
            l2.textContent = `Status: ${status}`;
            if (kw !== undefined && costHr !== undefined) l3.textContent = `Now: ${kw.toFixed(2)} kW (${detail.currency || 'S$'}${costHr.toFixed(2)}/hr)`;
            window.removeEventListener('ems-reply-dpm', once as EventListener);
          };
          window.addEventListener('ems-reply-dpm', once as EventListener);
          // Ask Overlay for meter data
          window.dispatchEvent(new CustomEvent('ems-query-dpm', { detail: { floor, meter } }));
        };
        renderer.domElement.addEventListener('click', onClick);
        cleanupCallbacks.push(() => { try { renderer.domElement.removeEventListener('click', onClick); } catch {}; closeMeterPopup(); });

        const highlighted = new Set<number>();
        function highlightNode(root: THREE.Object3D, color: number) {
          root.traverse((obj) => {
            const anyObj = obj as any;
            const matsRaw = anyObj.material as THREE.Material | THREE.Material[] | undefined;
            const mats = Array.isArray(matsRaw) ? matsRaw : matsRaw ? [matsRaw] : [];
            if (!anyObj || mats.length === 0) return;
            if (!anyObj.userData) anyObj.userData = {};
            // Clone materials for this object to avoid changing shared materials on other objects
            if (!anyObj.userData._origMaterials) {
              anyObj.userData._origMaterials = mats;
              const cloned = mats.map((m: any) => m?.clone ? m.clone() : m);
              anyObj.userData._highlightMaterials = cloned;
              anyObj.material = Array.isArray(matsRaw) ? cloned : cloned[0];
            }
            const useMats = anyObj.userData._highlightMaterials as any[];
            useMats.forEach((anyM: any) => {
              if (anyM && anyM.color && anyM.color.isColor) anyM.color.set(color);
              if (anyM && anyM.emissive && anyM.emissive.isColor) anyM.emissive.set(color);
              // Keep sensors/lines visible through geometry during highlight
              if (typeof anyM.depthTest === 'boolean') anyM.depthTest = false;
              if (typeof anyM.depthWrite === 'boolean') anyM.depthWrite = false;
              if (typeof anyM.transparent === 'boolean') anyM.transparent = true;
              if (typeof anyM.opacity === 'number') anyM.opacity = Math.min(1, anyM.opacity ?? 1);
              if (anyM) anyM.needsUpdate = true;
            });
            anyObj.visible = true;
            anyObj.renderOrder = 999;
          });
        }

        function restoreNode(root: THREE.Object3D) {
          root.traverse((obj) => {
            const anyObj = obj as any;
            const matsRaw = anyObj.material as THREE.Material | THREE.Material[] | undefined;
            const mats = Array.isArray(matsRaw) ? matsRaw : matsRaw ? [matsRaw] : [];
            if (anyObj && anyObj.userData && anyObj.userData._origMaterials) {
              // dispose highlight clones
              const clones = anyObj.userData._highlightMaterials as any[] | undefined;
              if (clones) clones.forEach((c) => { try { c.dispose && c.dispose(); } catch {} });
              anyObj.material = Array.isArray(anyObj.userData._origMaterials)
                ? anyObj.userData._origMaterials
                : anyObj.userData._origMaterials[0];
              delete anyObj.userData._origMaterials;
              delete anyObj.userData._highlightMaterials;
            }
            // Do not clobber renderOrder here; keep whatever the overlay helper set (e.g., 999 for always-on-top)
          });
        }

        // Highlight a specific DPM (and the matching EnergyMeterLine A/B) by id or by (floor,meter)
        function onHighlightDpm(e: Event) {
          const detail = (e as CustomEvent).detail as { id?: number; color?: number; floor?: number; meter?: 'A'|'B' } | undefined;
          const color = detail?.color ?? 0xff0000;
          let node: THREE.Object3D | undefined;
          let line: THREE.Object3D | undefined;
          if (detail?.floor && detail?.meter) {
            const floorIdx = Math.max(0, (detail.floor - 1));
            const floorNode = floorsGroup.children[floorIdx];
            if (floorNode) {
              // pick meter by exact name under this floor
              node = (floorNode as THREE.Object3D).getObjectByName(`DigitalPowerMeter${detail.meter}`) ?? undefined;
              // pick the matching energy line A/B under this floor
              line = (floorNode as THREE.Object3D).getObjectByName(`EnergyMeterLine${detail.meter}`) ?? undefined;
              if (!line) {
                // fallback: case-insensitive search
                const target = `energymeterline${String(detail.meter).toLowerCase()}`;
                floorNode.traverse((obj) => {
                  if (line) return;
                  if ((obj.name || '').toLowerCase() === target) line = obj;
                });
              }
            }
          }
          if (!node) {
            // fallback to id mapping
            const id = detail?.id ?? 1;
            if (dpmNodes.length === 0) return;
            const idx = Math.max(0, (id - 1) % dpmNodes.length);
            node = dpmNodes[idx];
            // try to infer A/B and floor from the DPM node
            const nm = (node?.name || '').toLowerCase();
            const letter: 'A'|'B' | null = nm.includes('digitalpowermetera') ? 'A' : nm.includes('digitalpowermeterb') ? 'B' : null;
            // climb to floor child to search for matching line
            let cur: THREE.Object3D | null = node ?? null;
            while (cur && cur.parent && cur.parent !== floorsGroup) cur = cur.parent as THREE.Object3D;
            if (cur && cur.parent === floorsGroup) {
              if (letter) {
                line = cur.getObjectByName(`EnergyMeterLine${letter}`) ?? undefined;
                if (!line) {
                  const target = `energymeterline${letter.toLowerCase()}`;
                  cur.traverse((obj) => {
                    if (line) return;
                    if ((obj.name || '').toLowerCase() === target) line = obj;
                  });
                }
              }
            }
            if (!line) {
              // final fallback: keep previous heuristic
              line = lineNodes[idx % Math.max(1, lineNodes.length)];
            }
          }
          if (node) try { highlightNode(node, color); } catch {}
          if (line) try { highlightNode(line, color); } catch {}
        }
        window.addEventListener('ems-highlight-dpm', onHighlightDpm as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-highlight-dpm', onHighlightDpm as EventListener));

        function onClearHighlightDpm(e: Event) {
          const detail = (e as CustomEvent).detail as { id?: number } | undefined;
          const id = detail?.id ?? 1;
          if (!highlighted.has(id)) return;
          const idx = Math.max(0, (id - 1) % Math.max(1, dpmNodes.length));
          const node = dpmNodes[idx];
          try { restoreNode(node); } catch {}
          const line = lineNodes[idx % Math.max(1, lineNodes.length)];
          if (line) try { restoreNode(line); } catch {}
          highlighted.delete(id);
        }
        window.addEventListener('ems-clear-highlight-dpm', onClearHighlightDpm as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-clear-highlight-dpm', onClearHighlightDpm as EventListener));

        // Return specific DPM to default materials (id-based), regardless of tracked state
        function onReturnDefaultDpm(e: Event) {
          const detail = (e as CustomEvent).detail as { id?: number; floor?: number; meter?: 'A'|'B' } | undefined;
          let node: THREE.Object3D | undefined;
          let line: THREE.Object3D | undefined;
          if (detail?.floor && detail?.meter) {
            const floorIdx = Math.max(0, (detail.floor - 1));
            const floorNode = floorsGroup.children[floorIdx];
            if (floorNode) {
              node = (floorNode as THREE.Object3D).getObjectByName(`DigitalPowerMeter${detail.meter}`) ?? undefined;
              line = (floorNode as THREE.Object3D).getObjectByName(`EnergyMeterLine${detail.meter}`) ?? undefined;
              if (!line) {
                const target = `energymeterline${String(detail.meter).toLowerCase()}`;
                floorNode.traverse((obj) => {
                  if (line) return;
                  if ((obj.name || '').toLowerCase() === target) line = obj;
                });
              }
            }
          }
          if (!node) {
            const id = detail?.id ?? 1;
            const idx = Math.max(0, (id - 1) % Math.max(1, dpmNodes.length));
            node = dpmNodes[idx];
            // Infer matching line from A/B and floor context
            const nm = (node?.name || '').toLowerCase();
            const letter: 'A'|'B' | null = nm.includes('digitalpowermetera') ? 'A' : nm.includes('digitalpowermeterb') ? 'B' : null;
            let cur: THREE.Object3D | null = node ?? null;
            while (cur && cur.parent && cur.parent !== floorsGroup) cur = cur.parent as THREE.Object3D;
            if (cur && cur.parent === floorsGroup && letter) {
              line = cur.getObjectByName(`EnergyMeterLine${letter}`) ?? undefined;
              if (!line) {
                const target = `energymeterline${letter.toLowerCase()}`;
                cur.traverse((obj) => {
                  if (line) return;
                  if ((obj.name || '').toLowerCase() === target) line = obj;
                });
              }
            }
            if (!line) line = lineNodes[idx % Math.max(1, lineNodes.length)];
          }
          if (node) try { restoreNode(node); } catch {}
          if (line) try { restoreNode(line); } catch {}
        }
        window.addEventListener('ems-return-default-dpm', onReturnDefaultDpm as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-return-default-dpm', onReturnDefaultDpm as EventListener));

        // Highlight an AirQualitySensor by id or by floor
        function onHighlightAqs(e: Event) {
          const detail = (e as CustomEvent).detail as { id?: number; floor?: number; color?: number } | undefined;
          const color = detail?.color ?? 0xf59e0b; // warning orange by default
          const targets: THREE.Object3D[] = [];
          if (detail?.floor) {
            const floorIdx = Math.max(0, detail.floor - 1);
            const floorNode = floorsGroup.children[floorIdx];
            if (floorNode) {
              floorNode.traverse((obj) => {
                const nm = (obj.name || '').toLowerCase();
                if (nm.includes('airqualitysensor')) targets.push(obj);
              });
            }
          }
          if (targets.length === 0) {
            // fallback to id mapping across all AQS nodes
            const id = detail?.id ?? 1;
            if (aqsNodes.length === 0) return;
            const idx = Math.max(0, (id - 1) % aqsNodes.length);
            targets.push(aqsNodes[idx]);
          }
          targets.forEach((n) => { try { highlightNode(n, color); } catch {} });
        }
        window.addEventListener('ems-highlight-aqs', onHighlightAqs as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-highlight-aqs', onHighlightAqs as EventListener));

        // Restore AQS materials (by id or floor)
        function onReturnDefaultAqs(e: Event) {
          const detail = (e as CustomEvent).detail as { id?: number; floor?: number } | undefined;
          const targets: THREE.Object3D[] = [];
          if (detail?.floor) {
            const floorIdx = Math.max(0, detail.floor - 1);
            const floorNode = floorsGroup.children[floorIdx];
            if (floorNode) {
              floorNode.traverse((obj) => {
                const nm = (obj.name || '').toLowerCase();
                if (nm.includes('airqualitysensor')) targets.push(obj);
              });
            }
          }
          if (targets.length === 0) {
            const id = detail?.id ?? 1;
            if (aqsNodes.length === 0) return;
            const idx = Math.max(0, (id - 1) % aqsNodes.length);
            targets.push(aqsNodes[idx]);
          }
          targets.forEach((n) => { try { restoreNode(n); } catch {} });
        }
        window.addEventListener('ems-return-default-aqs', onReturnDefaultAqs as EventListener);
        cleanupCallbacks.push(() => window.removeEventListener('ems-return-default-aqs', onReturnDefaultAqs as EventListener));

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
  // Ensure above any in-app overlays (FixedTopPlane uses zIndex 1000)
  backdrop.style.zIndex = '2000';
  backdrop.style.backdropFilter = 'blur(8px)';
  (backdrop.style as any).WebkitBackdropFilter = 'blur(8px)';

  const modal = document.createElement('div');
  modal.style.background = 'rgba(15,23,42,0.85)';
  modal.style.backdropFilter = 'blur(8px)';
  (modal.style as any).WebkitBackdropFilter = 'blur(8px)';
  modal.style.borderRadius = '12px';
  modal.style.padding = '16px';
  modal.style.minWidth = '360px';
  modal.style.maxWidth = '86vw';
  modal.style.maxHeight = '86vh';
  modal.style.overflowY = 'auto';
  modal.style.overflowX = 'hidden';
  modal.style.boxShadow = '0 20px 60px rgba(0,0,0,0.6)';
  modal.style.color = '#ffffff';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  // Apply the same custom scrollbar styling as OverlayPanel
  (modal as any).className = ((modal as any).className || '') + ' ems-scroll';

    const title = document.createElement('div');
    title.textContent = 'Assets';
  title.style.fontWeight = '700';
  title.style.fontSize = '18px';
  title.style.marginBottom = '12px';
  title.style.color = '#fff';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.style.marginLeft = '12px';
  closeBtn.style.width = '32px';
  closeBtn.style.height = '32px';
  closeBtn.style.padding = '0';
  closeBtn.style.display = 'inline-flex';
  closeBtn.style.alignItems = 'center';
  closeBtn.style.justifyContent = 'center';
  closeBtn.style.fontSize = '18px';
  closeBtn.style.lineHeight = '1';
  closeBtn.style.background = 'transparent';
  closeBtn.style.border = '1px solid rgba(255,255,255,0.25)';
  closeBtn.style.color = '#fff';
  closeBtn.style.borderRadius = '999px';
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
  content.style.display = 'grid';
  content.style.gridTemplateColumns = 'repeat(auto-fit, minmax(240px, 1fr))';
  content.style.gap = '12px';

  modal.appendChild(header);
    modal.appendChild(content);
    backdrop.appendChild(modal);
    // Append to body to escape any local stacking contexts
    (document.body || container).appendChild(backdrop);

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
        const card = document.createElement('div');
        card.style.border = '1px solid rgba(255,255,255,0.08)';
        card.style.borderRadius = '10px';
        card.style.padding = '10px 12px';
        card.style.background = 'rgba(255,255,255,0.03)';

        const fTitle = document.createElement('div');
        fTitle.textContent = `Floor F${f.floor} • ${f.items.length} assets`;
        fTitle.style.fontWeight = '600';
        fTitle.style.marginBottom = '8px';
        fTitle.style.color = '#e2e8f0';
        card.appendChild(fTitle);

        if (f.items.length === 0) {
          const none = document.createElement('div');
          none.textContent = 'No assets found';
          none.style.color = '#94a3b8';
          none.style.fontStyle = 'italic';
          card.appendChild(none);
        } else {
          const ul = document.createElement('ul');
          ul.style.margin = '0';
          ul.style.padding = '0';
          ul.style.listStyle = 'none';
          ul.style.display = 'flex';
          ul.style.flexDirection = 'column';
          ul.style.gap = '6px';
          f.items.forEach((it) => {
            const li = document.createElement('li');
            li.style.display = 'flex';
            li.style.alignItems = 'center';
            li.style.justifyContent = 'space-between';
            li.style.gap = '10px';

            const name = document.createElement('span');
            name.textContent = it;
            name.style.color = '#e5e7eb';

            const status = document.createElement('span');
            status.textContent = 'Active';
            status.style.color = '#10b981';
            status.style.background = 'rgba(16,185,129,0.15)';
            status.style.border = '1px solid rgba(16,185,129,0.3)';
            status.style.borderRadius = '999px';
            status.style.padding = '2px 8px';
            status.style.fontSize = '11px';
            status.style.lineHeight = '16px';

            li.appendChild(name);
            li.appendChild(status);
            ul.appendChild(li);
          });
          card.appendChild(ul);
        }
        content.appendChild(card);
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
      {/* Sensor visibility UI hidden; control via events (ems-toggle-aqs / ems-toggle-dpm) */}
    </>
  );
}
