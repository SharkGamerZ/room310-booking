/**
 * Dev-only: render room.glb or the lidar scan from a photo's estimated camera pose.
 * URL: render.html?src=room|scan&x=&y=&z=&yaw=&pitch=&roll=&hfov=&w=&h=&run=
 * Frame: three.js x = room x (east), z = room y (south, towards the door), y up.
 * yaw: 0 = facing north (window wall), 90 = west (red wall), 180 = south, 270 = east.
 * pitch: negative = looking down. hfov: horizontal field of view in degrees.
 */
import {
  AmbientLight, BufferGeometry, Color, DirectionalLight, EdgesGeometry, LineBasicMaterial,
  LineSegments, Mesh, OrthographicCamera, Plane, Vector3, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, Scene,
  ShaderMaterial, SRGBColorSpace, WebGLRenderer, LinearSRGBColorSpace, type Material
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const src = q.get('src') ?? 'room';
const W = num('w', 800);
const H = num('h', 600);
const DEG = Math.PI / 180;

async function main() {
  const renderer = new WebGLRenderer({ antialias: q.get('pos') !== '1', preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.localClippingEnabled = true;
  document.body.appendChild(renderer.domElement);
  const scene = new Scene();
  scene.background = new Color(0x202428);
  const hfov = num('hfov', 67);
  const vfov = (2 * Math.atan(Math.tan((hfov * DEG) / 2) * (H / W))) / DEG;
  // ortho=<metres across the width> gives an orthographic camera (top views at scale).
  const ow = num('ortho', 0);
  const cam = ow
    ? new OrthographicCamera(-ow / 2, ow / 2, (ow * H) / W / 2, -(ow * H) / W / 2, 0.05, 50)
    : new PerspectiveCamera(vfov, W / H, 0.05, 50);
  cam.position.set(num('x', 3), num('y', 1.5), num('z', 3));
  cam.rotation.order = 'YXZ';
  cam.rotation.set(num('pitch', 0) * DEG, num('yaw', 0) * DEG, num('roll', 0) * DEG);

  const loader = new GLTFLoader();
  if (src === 'scan') {
    const gltf = await loader.loadAsync('/scan/clean/310-web.glb');
    gltf.scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const old = m.material as MeshBasicMaterial;
      m.material = new MeshBasicMaterial({
        map: old.map,
        side: 2,
        clippingPlanes: q.has('clipy') ? [new Plane(new Vector3(0, -1, 0), num('clipy', 9))] : []
      });
    });
    // Scan frame -> room frame (see report: room x = sx + 3.025, room z = 1.94 + z).
    gltf.scene.position.set(num('sx', 3.025), 0, num('sz', 1.94));
    scene.add(gltf.scene);
  } else {
    const file = q.get('file') ?? '/design-shots/office-photos/2026-12-09/room-snapshot.glb';
    const gltf = await loader.loadAsync(file);
    const edges: LineSegments[] = [];
    gltf.scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const conv = mats.map((mm: Material) => {
        const c = (mm as MeshBasicMaterial).color ?? new Color(0xcccccc);
        return new MeshLambertMaterial({ color: c, side: 2 });
      });
      m.material = Array.isArray(m.material) ? conv : conv[0];
      const e = new LineSegments(
        new EdgesGeometry(m.geometry as BufferGeometry, 35),
        new LineBasicMaterial({ color: 0x101010 })
      );
      m.updateWorldMatrix(true, false);
      e.applyMatrix4(m.matrixWorld);
      edges.push(e);
    });
    scene.add(gltf.scene);
    for (const e of edges) scene.add(e);
    scene.add(new AmbientLight(0xffffff, 1.6));
    const sun = new DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, 5, -3);
    scene.add(sun);
  }
  // pos=1: encode world position as colour (r = x / 6.5, g = y / 3, b = (z + 1) / 6), for 3D picking.
  if (q.get('pos') === '1') {
    renderer.outputColorSpace = LinearSRGBColorSpace;
    scene.background = new Color(0x000000);
    const posMat = new ShaderMaterial({
      side: 2,
      clipping: true,
      vertexShader: 'varying vec3 wp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); wp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 wp; void main(){ gl_FragColor = vec4(wp.x/6.5, wp.y/3.0, (wp.z+1.0)/6.0, 1.0); }'
    });
    scene.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) m.material = posMat;
      if ((o as LineSegments).isLineSegments) o.visible = false;
    });
    renderer.toneMapping = 0;
  }
  renderer.render(scene, cam);
  (window as unknown as { __ready: boolean }).__ready = true;
}

main().catch((e) => {
  (window as unknown as { __error: string }).__error = String(e?.stack ?? e);
});
