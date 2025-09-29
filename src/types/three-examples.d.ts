declare module "three/examples/jsm/controls/OrbitControls" {
  import { Camera, EventDispatcher, MOUSE, TOUCH, Vector3 } from "three";
  export class OrbitControls extends EventDispatcher {
    constructor(object: Camera, domElement?: HTMLElement);
    object: Camera;
    domElement: HTMLElement;
    enabled: boolean;
    target: Vector3;
    minDistance: number;
    maxDistance: number;
    enableDamping: boolean;
    dampingFactor: number;
    update(): void;
    dispose(): void;
    // ... other props, kept minimal
  }
  export { MOUSE, TOUCH };
}

declare module "three/examples/jsm/loaders/GLTFLoader" {
  import { AnimationClip, Group, Loader, LoadingManager, Object3D } from "three";
  export interface GLTF {
    animations: AnimationClip[];
    scene: Group;
    scenes: Group[];
    cameras: any[];
    asset: { version: string; generator?: string };
    parser: any;
    userData: any;
  }
  export class GLTFLoader extends Loader {
    constructor(manager?: LoadingManager);
    load(
      url: string,
      onLoad: (gltf: GLTF) => void,
      onProgress?: (event: ProgressEvent<EventTarget>) => void,
      onError?: (event: ErrorEvent) => void
    ): void;
    loadAsync(url: string, onProgress?: (event: ProgressEvent<EventTarget>) => void): Promise<GLTF>;
    setCrossOrigin(value: string): this;
    setWithCredentials(value: boolean): this;
    setDRACOLoader(loader: any): this;
    setKTX2Loader(loader: any): this;
    setMeshoptDecoder(value: any): this;
  }
}
