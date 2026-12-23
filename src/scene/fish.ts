import * as THREE from 'three';

const bodyGeo = new THREE.SphereGeometry(1, 16, 10);
const tailGeo = new THREE.ConeGeometry(0.16, 0.32, 3);

/**
 * A low-poly fish facing +x: an ellipsoid body with a tail fin at the back. The cone's narrow tip
 * joins the body and its wide base is the fin. children[1] is the tail, which swimming code wags.
 */
export function makeFish(material: THREE.Material): THREE.Group {
  const f = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, material);
  body.scale.set(0.55, 0.16, 0.16);
  f.add(body);
  const tail = new THREE.Mesh(tailGeo, material);
  tail.rotation.z = -Math.PI / 2; // tip toward the body (+x), fin toward the back
  tail.scale.set(1, 1, 0.3);
  tail.position.x = -0.66;
  f.add(tail);
  f.rotation.order = 'YXZ';
  return f;
}
