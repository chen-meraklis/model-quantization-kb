import * as THREE from './vendor/build/three.module.min.js';

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const COLORS = {attention:0xecb85f, ffn:0x64b4d5, residual:0xd5d09a, embedding:0xd98f9f, head:0xa1a5df, memory:0x69cbb7, auxiliary:0xbb91cc, frame:0x6e899a, flow:0x9ebdd0};

function material(color, opacity = 1) {
  return new THREE.MeshStandardMaterial({color, metalness:.32, roughness:.34, transparent:opacity < 1, opacity});
}

function addBox(parent, name, position, scale, mat) {
  const mesh = new THREE.Mesh(boxGeometry, mat);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

function addLine(parent, name, points, color, opacity = .45) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points.map(p => new THREE.Vector3(...p)));
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({color, transparent:true, opacity}));
  line.name = name;
  parent.add(line);
  return line;
}

function cage(parent, id, frame, opacity) {
  const {x,y,w,h} = frame, hw=w/2, hh=h/2;
  for (const z of [-.5,-.34]) {
    addLine(parent, `repeat_${id}`, [[x-hw,y-hh,z],[x+hw,y-hh,z],[x+hw,y+hh,z],[x-hw,y+hh,z],[x-hw,y-hh,z]], COLORS.frame, opacity);
  }
  for (const xx of [x-hw,x+hw]) for (const yy of [y-hh,y+hh]) addLine(parent, `repeat_${id}`, [[xx,yy,-.5],[xx,yy,-.34]], COLORS.frame, opacity);
}

function nodeColor(node) {
  if (node.part === 'attention' || node.part === 'cross') return COLORS.attention;
  if (node.part === 'vision' || node.part === 'engram' || node.part === 'speed') return COLORS.auxiliary;
  return COLORS[node.part] || COLORS.frame;
}

function housing(parent, node) {
  const group = new THREE.Group();
  group.name = `component_${node.id}`;
  group.userData.component_id = node.id;
  parent.add(group);
  const mat = material(nodeColor(node));
  const {x,y,w,h} = node;
  if (node.kind === 'box') {
    const depth = ['attention','cross','ffn','memory','vision','speed','indexer'].includes(node.part) ? 1.2 : .8;
    addBox(group, `body_${node.id}`, [x,y,-.05], [w,h,.14], mat);
    addBox(group, `rim_bottom_${node.id}`, [x,y-h/2,.5], [w,.1,depth], mat);
    addBox(group, `rim_left_${node.id}`, [x-w/2,y,.5], [.09,h,depth], mat);
    addBox(group, `rim_right_${node.id}`, [x+w/2,y,.5], [.09,h,depth], mat);
    for (let i=0;i<3;i++) addBox(group, `circuit_${node.id}`, [x+(i-1)*w*.23,y,.08], [.12,h*.54,.08], mat);
  } else if (node.kind === 'plus') {
    addBox(group, 'plus_h', [x,y,.55], [.34,.045,.15], mat);
    addBox(group, 'plus_v', [x,y,.55], [.045,.34,.15], mat);
  } else if (node.kind === 'position') {
    const ring = Array.from({length:49},(_,i)=>[x+.38*Math.cos(i*Math.PI/24),y+.38*Math.sin(i*Math.PI/24),.55]);
    addLine(group, 'position_ring', ring, nodeColor(node), .8);
  } else {
    addBox(group, `text_${node.id}`, [x,y,.02], [w,h,.1], mat);
  }
  return group;
}

function wire(parent, edge) {
  const points = edge.spatial_path;
  const color = edge.role === 'residual' ? 0xf4cf8b : edge.role === 'conditional' || edge.role === 'draft' ? COLORS.auxiliary : COLORS.flow;
  const line = addLine(parent, `wire_${edge.id}`, points, color, edge.role === 'flow' ? .65 : .4);
  line.userData.initialOpacity = line.material.opacity;
  if (points.length > 1) {
    const end = new THREE.Vector3(...points.at(-1)), prev = new THREE.Vector3(...points.at(-2));
    const direction = end.clone().sub(prev);
    if (direction.lengthSq() > 1e-8) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(.06,.16,8), material(color));
      cone.name = `arrow_${edge.id}`;
      cone.position.copy(end).addScaledVector(direction.normalize(),-.035);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
      parent.add(cone);
    }
  }
}

export function buildArchitecture(source) {
  const graph = structuredClone(source);
  const root = new THREE.Group();
  root.name = graph.root || 'architecture';
  for (const frame of graph.frames || []) cage(root, frame.id, frame, frame.dashed ? .18 : .35);
  for (const node of graph.nodes) housing(root, node);
  for (const edge of graph.edges || []) wire(root, edge);
  root.traverse(object => { if (object.isMesh || object.isLine) object.userData.ownedGeometry = true; });
  return {root, data:graph};
}

export function disposeScene(root, generated) {
  const materials = new Set(), geometries = new Set();
  root.traverse(object => {
    if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach(m => materials.add(m));
    if (generated && object.geometry && object.geometry !== boxGeometry) geometries.add(object.geometry);
  });
  materials.forEach(m => m.dispose());
  geometries.forEach(g => g.dispose());
  root.removeFromParent();
}
