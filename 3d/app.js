import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {attentionSpec, accessCell, positionalValue, toyLogits, softmax} from './presentation.mjs';
import {MODELS, getModel, DEFAULTS} from './models/registry.js';
import {blueprintFor, prepareGraph} from './models/blueprints.js';
import {legendHTML, quantInfoFor} from './quant.js';
import {NODE_LABELS, zhLabel} from './i18n.js';
import {chapters, duration as storyDuration, storyPosition, StoryClock, setComparison, setQuantTour} from './story.mjs';
import {buildCameraPaths, sampleCameraPath} from './camera-path.mjs';
import {buildArchitecture, disposeScene} from './scene.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const motionAllowed = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = {era:0, time:0, playing:motionAllowed, pace:1, n:4096, ready:false, selected:null, quant:false, single:false, autoSingle:true, loading:0, error:false};
const story = {active:false, clock:new StoryClock(), paths:null, blend:null, cueKey:null, chapterButtons:[], resumeAfterDialog:false, playIcon:null};
const palette = {idle:0x365164, purple:0xc093dd, blue:0x70adf0, red:0xef7d80};
const icons = {play:'<path d="m8 5 11 7-11 7z"/>', pause:'<path d="M9 5v14M15 5v14"/>', replay:'<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>'};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
const wrap = $('#scene-wrap'), labelsEl = $('#labels');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({canvas:$('#scene'), alpha:true, antialias:true, powerPreference:'high-performance'});
} catch (error) {
  $('#loading').textContent = '无法初始化 WebGL。请启用硬件加速后刷新页面。';
  state.error = true;
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.setClearColor(0x0b131e,0);
const guideSVG = document.createElementNS('http://www.w3.org/2000/svg','svg');
guideSVG.classList.add('label-guides');
guideSVG.setAttribute('aria-hidden','true');
labelsEl.prepend(guideSVG);
const dummy = new THREE.Object3D(), color = new THREE.Color();
let width=1, height=1, cubeGeometry, tokenGeometry, transition=null, syncing=false;
const glbTemplates = new Map(), spatialStore = new Map();
let detailPromise, spatialPromise;
const loader = new GLTFLoader();

function loadDetail() {
  if (!detailPromise) {
    const promise = loader.loadAsync('./assets/detail_units.glb?v=20261202').then(gltf => {
      cubeGeometry = gltf.scene.getObjectByName('cache_unit').geometry;
      tokenGeometry = gltf.scene.getObjectByName('token_unit').geometry;
    });
    detailPromise = promise;
    promise.catch(() => { if (detailPromise === promise) detailPromise = null; });
  }
  return detailPromise;
}
function loadSpatial() {
  if (!spatialPromise) {
    const promise = fetch('./assets/spatial-data.json?v=20261202').then(response => {
      if (!response.ok) throw new Error(`结构数据 HTTP ${response.status}`);
      return response.json();
    }).then(data => { data.forEach((graph,index) => spatialStore.set(index,graph)); return data; });
    spatialPromise = promise;
    promise.catch(() => { if (spatialPromise === promise) spatialPromise = null; });
  }
  return spatialPromise;
}
function loadGlb(name) {
  if (!glbTemplates.has(name)) {
    const promise = loader.loadAsync(`./assets/${name}.glb?v=20261202`).then(gltf => gltf.scene);
    glbTemplates.set(name,promise);
    promise.catch(() => { if (glbTemplates.get(name) === promise) glbTemplates.delete(name); });
  }
  return glbTemplates.get(name);
}

// 窄屏默认单模型；用户点过「对照 / 单模型」后以用户选择为准，不再随宽度强制切换。
const isSingle = () => !story.active && (state.autoSingle ? width < 980 : state.single);
const clock = value => `${Math.floor(value/60)}:${String(value%60).padStart(2,'0')}`;
const nodeName = node => zhLabel(node.label) || NODE_LABELS.get(node.id) || (node.part === 'position' ? '位置编码' : node.id);
const viewport = view => ({x:isSingle()?0:view.side*width/2, w:isSingle()?width:width/2, show:!isSingle()||view.side===state.era});
const views = [0,1].map(side => {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xc9e4ff,0x35424e,2.4));
  const light = new THREE.DirectionalLight(0xfff0d7,3.5); light.position.set(-9,17,16); scene.add(light);
  const rim = new THREE.DirectionalLight(0x7aadf3,2); rim.position.set(9,11,-8); scene.add(rim);
  const camera = new THREE.PerspectiveCamera(36,1,.05,500);
  const surface = document.createElement('div');
  surface.style.cssText = 'position:absolute;top:0;bottom:0;touch-action:none';
  wrap.insertBefore(surface,labelsEl);
  const controls = new OrbitControls(camera,surface);
  controls.enableDamping=true; controls.dampingFactor=.08; controls.minDistance=3.5; controls.maxDistance=120; controls.zoomToCursor=true; controls.zoomSpeed=.8; controls.maxPolarAngle=Math.PI*.88;
  const world = new THREE.Group(); scene.add(world);
  const grid = new THREE.GridHelper(80,80,0x29475e,0x1c3143); grid.position.y=-1.1; grid.material.transparent=true; grid.material.opacity=.25; scene.add(grid);
  const view = {side,scene,camera,controls,surface,world,root:null,components:[],labels:[],selected:null,request:0,requestedId:null,error:false};
  surface.addEventListener('pointerdown',event => {view.down=[event.clientX,event.clientY]; transition=null;});
  surface.addEventListener('pointerup',event => {if(view.down&&Math.hypot(event.clientX-view.down[0],event.clientY-view.down[1])<5) selectAt(view,event.clientX,event.clientY);});
  surface.addEventListener('wheel',event => {
    const rect=wrap.getBoundingClientRect(), vp=viewport(view);
    view.zoomPoint={x:(event.clientX-rect.left-vp.x)/vp.w*2-1,y:-(event.clientY-rect.top)/height*2+1};
    views[1-side].zoomPoint={...view.zoomPoint};
  },{passive:true,capture:true});
  controls.addEventListener('start',() => {interruptStory(); transition=null; state.selected=null; views.forEach(v => {v.selected=null;v.hot=null;}); $('#selection').hidden=true;});
  controls.addEventListener('change',() => {
    if(syncing||transition||state.selected||!state.ready) return;
    syncing=true;
    const other=views[1-side], offset=camera.position.clone().sub(controls.target);
    other.controls.target.copy(controls.target); other.camera.position.copy(other.controls.target).add(offset); other.controls.update(); syncing=false;
  });
  return view;
});
labelsEl.addEventListener('wheel',event => {
  const rect=wrap.getBoundingClientRect(), side=isSingle()?state.era:(event.clientX-rect.left<width/2?0:1);
  event.preventDefault();
  views[side].surface.dispatchEvent(new WheelEvent('wheel',{clientX:event.clientX,clientY:event.clientY,deltaX:event.deltaX,deltaY:event.deltaY,deltaMode:event.deltaMode,ctrlKey:event.ctrlKey,cancelable:true}));
},{passive:false});

function graphCenter(graph) {
  const b=graph.bounds||[0,20,0,20];
  return new THREE.Vector3((b[0]+b[1])/2,(b[2]+b[3])/2,0);
}
function overviewDistance(graph,aspect) {
  const b=graph.bounds||[0,20,0,20], span=Math.max(12,b[3]-b[2]+3,b[1]-b[0]+4);
  return Math.max(26,span/(2*Math.tan(Math.PI/10)*Math.max(.35,aspect))*.78);
}
function syncViewport() {
  document.body.classList.toggle('single-view',isSingle());
  document.body.classList.toggle('story-single',story.active&&isSingle());
  document.body.dataset.storyEra=String(state.era);
  for(const view of views) {
    const vp=viewport(view);
    view.surface.style.left=vp.x+'px'; view.surface.style.width=vp.w+'px'; view.surface.style.display=vp.show?'':'none';
    view.camera.aspect=vp.w/height; view.camera.updateProjectionMatrix();
  }
  $$('.model-tab').forEach(button => {const active=+button.dataset.era===state.era;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
  const button=$('#layout-toggle'), on=isSingle();
  button.setAttribute('aria-pressed',String(on));
  button.querySelector('span').textContent=on?'单模型':'对照';
  button.setAttribute('aria-label',on?'当前仅显示一个模型，点击恢复双模型对照':'当前为双模型对照，点击仅显示一个模型');
  button.disabled=story.active;
}
function resize() {
  width=wrap.clientWidth; height=wrap.clientHeight;
  if(!width||!height) return;
  renderer.setSize(width,height,false); syncViewport();
  if(!state.ready) return;
  if(story.active) {story.paths=buildCameraPaths(views.map(v=>v.data),isSingle()?width*2:width,height);updateStoryCamera(performance.now());}
  else if(state.selected) moveToComponents(views.map(v=>v.selected),state.era,false);
  else home(false);
}
new ResizeObserver(resize).observe(wrap);

function cameraTo(targets,offsets,animate=true) {
  animate=animate&&motionAllowed;
  const list=Array.isArray(offsets)?offsets:views.map(()=>offsets);
  const starts=views.map(v=>({p:v.camera.position.clone(),t:v.controls.target.clone()}));
  transition=animate?{time:performance.now(),starts,targets,offsets:list}:null;
  if(!animate) {
    syncing=true;
    views.forEach((view,index)=>{view.controls.target.copy(targets[index]);view.camera.position.copy(targets[index]).add(list[index]);view.controls.update();});
    syncing=false;
  }
}
function home(animate=true) {
  state.selected=null; $('#selection').hidden=true;
  views.forEach(view=>{view.selected=null;view.hot=null;view.zoomPoint=null;});
  const aspect=(isSingle()?width:width/2)/height;
  cameraTo(views.map(v=>v.data?graphCenter(v.data):new THREE.Vector3(0,8,0)),views.map(v=>{const d=v.data?overviewDistance(v.data,aspect):28;return new THREE.Vector3(d*.58,d*.3,d);}),animate);
}
function addLabel(view,text,point,className,action) {
  const element=document.createElement(action?'button':'div');
  element.className='label '+className; element.textContent=text;
  if(action) {element.type='button';element.onclick=action;}
  labelsEl.append(element);
  const label={view,el:element,point:new THREE.Vector3(...point),opacity:1};
  view.labels.push(label); return label;
}
function instances(parent,count) {
  const mat=new THREE.MeshStandardMaterial({color:0xffffff,metalness:.26,roughness:.33,transparent:true});
  const mesh=new THREE.InstancedMesh(cubeGeometry,mat,count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled=false; parent.add(mesh);
  return mesh;
}
function setInstance(mesh,index,position,scale,tint) {
  dummy.position.set(...position); dummy.scale.set(...scale); dummy.rotation.set(0,0,0); dummy.updateMatrix();
  mesh.setMatrixAt(index,dummy.matrix); mesh.setColorAt(index,color.setHex(tint));
}
function finishInstances(mesh) {mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
function line(parent,points,tint,opacity=.4) {
  const object=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(...p))),new THREE.LineBasicMaterial({color:tint,transparent:true,opacity}));
  parent.add(object); return object;
}
function makeInterior(view,node) {
  const group=new THREE.Group(); group.position.set(node.x,node.y,.5); group.userData.component_id=node.id; view.world.add(group);
  const detail={node,group,objects:[],zoom:0,opacity:1,metric:null,label:null};
  const tint=view.model.accent, count=v=>Math.max(1,Math.min(128,v));
  if(['attention','cross'].includes(node.part)) {
    detail.cells=instances(group,256); detail.objects.push(detail.cells);
    detail.heads=instances(group,count(view.model.facts.heads||8));
    const heads=count(view.model.facts.heads||8);
    for(let i=0;i<heads;i++)setInstance(detail.heads,i,[(i%8-3.5)*.3,1.65+Math.floor(i/8)*.13,.2],[.2,.07,.28],tint);
    finishInstances(detail.heads); detail.objects.push(detail.heads);
    line(group,[[-1.5,-1.5,.1],[-1.5,2.6,.1]],tint,.25); line(group,[[1.5,-1.5,.1],[1.5,2.6,.1]],tint,.25);
  } else if(node.part==='ffn') {
    const experts=node.dense?32:count(view.model.facts.routedExperts||32);
    detail.sharedCount=node.dense?0:(view.model.facts.sharedExperts||0);
    detail.experts=instances(group,experts+detail.sharedCount); detail.expertCount=experts;
    detail.objects.push(detail.experts);
  } else if(node.part==='residual'||node.part==='embedding') {
    detail.vector=instances(group,node.part==='embedding'?64:count((view.model.facts.residualStreams||1)*8));detail.objects.push(detail.vector);
  } else if(node.part==='memory'||node.part==='hidden') {
    detail.banks=instances(group,node.id==='global_kv'?4:6);detail.objects.push(detail.banks);
  } else if(node.part==='vision') {
    detail.patches=instances(group,81);detail.objects.push(detail.patches);
  } else if(node.part==='engram') {
    detail.slots=instances(group,48);detail.objects.push(detail.slots);
  } else if(node.part==='speed') {
    detail.drafts=instances(group,5);detail.objects.push(detail.drafts);
  } else if(node.part==='indexer') {
    detail.pool=instances(group,64);detail.objects.push(detail.pool);
  } else if(node.part==='head') {
    detail.distribution=instances(group,16);detail.objects.push(detail.distribution);
  } else if(node.part==='position') {
    for(let i=0;i<4;i++)line(group,Array.from({length:65},(_,j)=>[(j/64-.5)*2.8,positionalValue(j/64*64,i)*.5,(i-1.5)*.15]),palette.purple,.5);
  } else {
    detail.generic=instances(group,12);detail.objects.push(detail.generic);
  }
  detail.shell=[];
  view.root.traverse(object=>{if(object.userData.component_id===node.id)object.traverse(child=>{if(child.isMesh)detail.shell.push(child);});});
  // 位置编码块在结构数据里另有文字标签（*_position_label），这里留空避免重复；其余空标签节点按 id 查中文名。
  const labelText=zhLabel(node.label)||NODE_LABELS.get(node.id)||'';
  detail.label=addLabel(view,labelText,[node.x,node.y,1.65],'component',labelText?()=>focus(view,node):null);
  detail.label.node=node; detail.label.el.dataset.component=node.id;
  detail.metric=addLabel(view,'',[node.x,node.y+2.6,2.7],'metric side-'+view.side);detail.metric.opacity=0;detail.metric.owner=detail;
  detail.label.el.style.setProperty('--q-ink',quantInfoFor(node).ink);
  if(node.kind==='box') {
    const path=document.createElementNS(guideSVG.namespaceURI,'path');guideSVG.append(path);detail.label.guide=path;detail.label.el.classList.add('callout');
    detail.label.el.onpointerenter=()=>path.classList.add('active');detail.label.el.onpointerleave=()=>path.classList.remove('active');
  }
  view.components.push(detail); return detail;
}
function fillView(view,root,data,generated,model) {
  view.root=root;view.data=data;view.model=model;view.generated=generated;view.components=[];view.labels=[];
  view.world.add(root);
  root.traverse(object=>{
    if(!object.isMesh&&!object.isLine)return;
    if(/^(wire_|arrow_|repeat_)/.test(object.name))object.userData.initialOpacity=object.name.startsWith('repeat_')?.2:(object.material.opacity||1);
    if(object.material) {
      object.material=object.material.clone();object.material.transparent=true;
      if(object.name.startsWith('repeat_'))object.material.opacity=.2;
      if(object.material.color)object.userData.baseColor=object.material.color.getHex();
    }
  });
  for(const node of data.nodes) {
    if(node.part&&(node.kind==='box'||node.kind==='position'||node.part==='head'||['kv_label','residual_input'].includes(node.id)))makeInterior(view,node);
    else if(node.label)addLabel(view,node.id.endsWith('position_label')?'位置编码':zhLabel(node.label),[node.x,node.y,1.5],node.part?'component':'small',node.part?()=>focus(view,node):null);
  }
  for(const frame of data.frames||[])addLabel(view,frame.label,[frame.tx,frame.ty,-.2],'small');
  view.flow=new THREE.InstancedMesh(tokenGeometry,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,toneMapped:false}),1024);
  view.flow.frustumCulled=false;view.flow.renderOrder=4;view.scene.add(view.flow);
  paintQuant(view);
}
function clearView(view) {
  for(const label of view.labels){label.el.remove();label.guide?.remove();}
  if(view.flow){view.flow.material.dispose();view.flow.removeFromParent();view.flow=null;}
  if(view.root)disposeScene(view.root,view.generated);
  view.root=null;view.data=null;view.components=[];view.labels=[];view.selected=null;view.hot=null;
}
async function applyModel(view,id) {
  const model=getModel(id), request=++view.request;
  view.requestedId=id; view.error=false;
  state.loading++; $('#retry').hidden=true;
  if(!state.ready){$('#loading').hidden=false;$('#loading').textContent=`正在加载 ${model.short}…`;}
  try {
    await loadDetail();
    let root,data,generated=false;
    if(model.scene?.type==='glb') {
      const [template,graphs]=await Promise.all([loadGlb(model.scene.asset),loadSpatial()]);
      root=template.clone(true);data=structuredClone(graphs[model.scene.graphIndex]);
    } else {
      const blueprint=blueprintFor(id);if(!blueprint)throw new Error(`缺少 ${id} 的结构蓝图`);
      data=prepareGraph(blueprint);({root}=buildArchitecture(data));generated=true;
    }
    if(request!==view.request){if(generated)disposeScene(root,true);return;}
    clearView(view);fillView(view,root,data,generated,model);view.error=false;updateChrome();home(true);
  } catch(error) {
    if(request!==view.request)return;
    console.error(error);view.error=true;showError(`${model.short} 加载失败，请检查网络或本地静态服务后重试。`);
  } finally {
    state.loading--;
    if(!state.loading&&views.every(v=>!v.error)){state.error=false;$('#loading').hidden=true;state.ready=true;$('#story-toggle').disabled=false;resize();updatePlay();}
  }
}
function showError(message) {state.error=true;state.ready=false;$('#loading').hidden=false;$('#loading').textContent=message;$('#retry').hidden=false;}
function paintQuant(view) {
  if(!view.root)return;
  view.root.traverse(object=>{
    if(!object.isMesh||object.userData.baseColor===undefined)return;
    let owner=object;while(owner&&!owner.userData.component_id)owner=owner.parent;
    const node=owner?view.data.nodes.find(n=>n.id===owner.userData.component_id):null;
    object.material.color.setHex(state.quant&&node?quantInfoFor(node).color:object.userData.baseColor);
  });
  for(const detail of view.components) detail.label.el.style.setProperty('--q-ink',state.quant?quantInfoFor(detail.node).ink:'var(--label)');
}
function componentFor(view,node) {
  return view.data.nodes.find(candidate=>candidate.id===node.id&&candidate.part)||view.data.nodes.find(candidate=>candidate.part===node.part&&candidate.branch===node.branch&&candidate.kind==='box')||view.data.nodes.find(candidate=>candidate.part===node.part)||null;
}
function moveToComponents(nodes,side,animate=true) {
  state.era=side;syncViewport();state.selected=nodes[side]?{side,id:nodes[side].id}:null;
  views.forEach((view,index)=>{view.selected=nodes[index]||null;view.zoomPoint=null;});
  const aspect=(isSingle()?width:width/2)/height;
  const targets=views.map(view=>view.selected?new THREE.Vector3(view.selected.x,view.selected.y+.4,1.3):graphCenter(view.data));
  const offsets=views.map(view=>{
    if(!view.selected)return new THREE.Vector3(28,14,40);
    const d=Math.max(9,2.4/(Math.tan(Math.PI/10)*aspect));return new THREE.Vector3(d*.12,d*.09,d);
  });
  cameraTo(targets,offsets,animate);
  const node=nodes[side];$('#selection-name').textContent=node?`${node.branch?zhLabel(node.branch)+' · ':''}${nodeName(node)}`:'';$('#selection').hidden=!node;
}
function focus(view,node) {
  interruptStory();
  const other=views[1-view.side], match=componentFor(other,node),nodes=[];nodes[view.side]=node;nodes[1-view.side]=match;
  moveToComponents(nodes,view.side);
}
function selectAt(view,x,y) {
  const rect=wrap.getBoundingClientRect(),vp=viewport(view),ray=new THREE.Raycaster();
  ray.setFromCamera({x:(x-rect.left-vp.x)/vp.w*2-1,y:-(y-rect.top)/height*2+1},view.camera);
  for(const hit of ray.intersectObject(view.root,true)) {
    let object=hit.object;while(object&&!object.userData.component_id)object=object.parent;
    const node=object?view.data.nodes.find(candidate=>candidate.id===object.userData.component_id):null;
    if(node?.part){focus(view,node);return;}
  }
}
function smooth(a,b,x){x=THREE.MathUtils.clamp((x-a)/(b-a),0,1);return x*x*(3-2*x);}
function pointOn(path,t){const x=(((t%1)+1)%1)*(path.length-1),i=Math.min(path.length-2,Math.floor(x)),u=x-i;return path[i].map((value,index)=>value+(path[i+1][index]-value)*u);}
function flow(view) {
  let index=0;const grouping=Math.round(3+Math.log2(state.n/256)/2);
  for(const [edgeIndex,edge] of view.data.edges.entries()) {
    if(edge.role==='position'||!edge.spatial_path?.length)continue;
    const tint=edge.role==='draft'?palette.blue:edge.role==='conditional'?palette.purple:view.model.accent;
    for(let j=0;j<grouping&&index<1024;j++) {
      dummy.position.set(...pointOn(edge.spatial_path,(state.time*.2+j/grouping+edgeIndex*.11)%1));dummy.rotation.set(0,index*.52,0);dummy.scale.setScalar(edge.role==='flow'?.105:.075);dummy.updateMatrix();
      view.flow.setMatrixAt(index,dummy.matrix);view.flow.setColorAt(index,color.setHex(tint));index++;
    }
  }
  view.flow.count=index;finishInstances(view.flow);
}
function metricFor(view,node) {
  const f=view.model.facts;
  if(node.part==='attention'||node.part==='cross')return `${f.heads||8} heads<small>${zhLabel(node.label)||'注意力'}</small>`;
  if(node.part==='ffn')return f.routedExperts?`${f.activeExperts} / ${f.routedExperts}<small>路由专家${f.sharedExperts?` + ${f.sharedExperts} 个共享`:''}</small>`:`${(f.expertHidden||2048).toLocaleString('en-US')}<small>稠密前馈网络</small>`;
  if(node.part==='embedding')return `${(f.hidden||512).toLocaleString('en-US')}<small>每 token 维度</small>`;
  if(node.part==='residual')return `${f.residualStreams||1} 条残差流<small>残差路径</small>`;
  if(node.part==='memory'||node.part==='hidden') {
    const bytes=state.n*(f.cacheBytes||0);
    return bytes?`${bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':(bytes/1e6).toFixed(1)+' MB'}<small>${state.n.toLocaleString('en-US')} token 时的示意缓存</small>`:'KV<small>缓存布局</small>';
  }
  if(node.part==='vision')return 'ViT<small>图像块编码器</small>';
  if(node.part==='engram')return `${f.layers||0} 层<small>可学习查表记忆</small>`;
  if(node.part==='speed')return 'MTP<small>草稿位置</small>';
  if(node.part==='indexer')return `${f.topk||f.candidatePool||0}<small>选中条目</small>`;
  if(node.part==='head')return `${(f.vocab||0).toLocaleString('en-US')}<small>词表条目</small>`;
  if(node.part==='position')return 'RoPE / 正弦<small>位置编码</small>';
  return nodeName(node);
}
function tickInterior(view,detail) {
  const {node,group}=detail,tint=state.quant?quantInfoFor(node).color:view.model.accent,step=Math.floor(state.time*.65),pos=new THREE.Vector3(node.x,node.y,.7);
  const pixels=Math.max(node.w||2.6,2.6)*height/(2*Math.tan(view.camera.fov*Math.PI/360)*view.camera.position.distanceTo(pos));
  const weight=story.active?(view.storyWeights?.get(node.id)??0):0;
  const raw=story.active?weight:view.selected?.id===node.id?1:smooth(112,235,pixels),hot=view.hot===detail;
  detail.zoom=THREE.MathUtils.lerp(detail.zoom,story.active?raw:hot?raw:0,.1);
  const zoom=detail.zoom,fade=story.active?1-(view.storyFocus??0)*(1-weight)*.985:hot?1:1-(view.hot?.zoom??0)*.87;
  detail.opacity=fade;group.visible=fade>.06;group.scale.setScalar(.72+zoom*.12);group.position.z=.5+zoom*1.3;
  detail.label.opacity=(1-smooth(.1,.6,zoom))*fade;detail.metric.opacity=smooth(.52,.86,zoom)*fade;
  for(const object of detail.objects)object.material.opacity=(.6+.4*zoom)*fade;
  for(const mesh of detail.shell){mesh.material.opacity=(mesh.userData.initialOpacity??1)*fade*(1-zoom*.92);mesh.material.depthWrite=mesh.material.opacity>.5;}
  if(detail.cells) {
    const spec=view.model.id==='deepseek'?attentionSpec(node.layer||0,state.n,view.model.facts):null;
    if(spec&&detail.accessKey!==`${state.n}:${step}`){detail.accessKey=`${state.n}:${step}`;detail.access=Array.from({length:256},(_,i)=>accessCell(spec,Math.floor(i/16),i%16,step));}
    for(let i=0;i<256;i++) {
      const row=Math.floor(i/16),column=i%16,active=spec?detail.access[i]:node.branch!=='decoder'||node.part==='cross'||column<=row;
      setInstance(detail.cells,i,[(column-7.5)*.18,(7.5-row)*.18,.12],[.15,.15,active?.15:.055],active?(spec&&!spec.hasGlobal?palette.purple:tint):palette.idle);
    }
    finishInstances(detail.cells);
  } else if(detail.experts) {
    const routed=!node.dense&&view.model.facts.routedExperts>0,active=Array.from({length:view.model.facts.activeExperts||1},(_,i)=>(step*53+i*61+17)%detail.expertCount);
    for(let i=0;i<detail.expertCount+detail.sharedCount;i++) {
      const isShared=i>=detail.expertCount,on=!routed||isShared||active.includes(i);
      const sharedIndex=i-detail.expertCount,sharedWidth=2.6/Math.max(1,detail.sharedCount),sharedX=(sharedIndex-(detail.sharedCount-1)/2)*(sharedWidth+.08);
      setInstance(detail.experts,i,isShared?[sharedX,-1.7,.15]:[(i%8-3.5)*.32,(3.5-Math.floor(i/8))*.28,.15],isShared?[sharedWidth,.12,.22]:[.23,.2,on?.25:.08],on?tint:palette.idle);
    }
    finishInstances(detail.experts);
  } else if(detail.vector) {
    for(let i=0;i<detail.vector.count;i++)setInstance(detail.vector,i,[(i%8-3.5)*.3,(Math.floor(i/8)-3.5)*.18,.15],[.2,.12,.26],node.part==='embedding'?palette.purple:tint);
    finishInstances(detail.vector);
  } else if(detail.banks) {
    for(let i=0;i<detail.banks.count;i++)setInstance(detail.banks,i,[(i-(detail.banks.count-1)/2)*.48,0,.2],[.3,2.8,.8],tint);
    finishInstances(detail.banks);
  } else if(detail.patches) {
    for(let i=0;i<81;i++)setInstance(detail.patches,i,[(i%9-4)*.27,(Math.floor(i/9)-4)*.27,.2],[.19,.19,.16],palette.purple);
    finishInstances(detail.patches);
  } else if(detail.slots||detail.pool) {
    const mesh=detail.slots||detail.pool;
    for(let i=0;i<mesh.count;i++)setInstance(mesh,i,[(i%8-3.5)*.32,(3.5-Math.floor(i/8))*.32,.15],[.22,.22,.18],i%3?palette.purple:palette.blue);
    finishInstances(mesh);
  } else if(detail.drafts) {
    const t=(state.time*.3)%1;
    for(let i=0;i<5;i++)setInstance(detail.drafts,i,[(i-2)*.6,t<.6?1.1-t*3:-1.2,.5],[.36,.3,.4],i<3?tint:palette.red);
    finishInstances(detail.drafts);
  } else if(detail.distribution) {
    const logits=toyLogits(step),probabilities=softmax(logits);
    for(let i=0;i<16;i++){const h=Math.max(.03,probabilities[i]*4);setInstance(detail.distribution,i,[(i-7.5)*.18,-1+h/2,.2],[.12,h,.24],tint);}
    finishInstances(detail.distribution);
  } else if(detail.generic) {
    for(let i=0;i<12;i++)setInstance(detail.generic,i,[(i%4-1.5)*.5,(Math.floor(i/4)-1)*.5,.15],[.3,.3,.3],tint);
    finishInstances(detail.generic);
  }
  detail.metric.el.innerHTML=state.quant?quantInfoFor(node).html:metricFor(view,node,step);
}
function findHot(view) {
  if(story.active)return;
  if(view.selected){view.hot=view.components.find(detail=>detail.node.id===view.selected.id)||null;return;}
  let best=null,bestScore=-1;
  for(const detail of view.components) {
    const node=detail.node,projected=new THREE.Vector3(node.x,node.y,.7).project(view.camera);
    if(projected.z<0||projected.z>1||Math.abs(projected.x)>1.15||Math.abs(projected.y)>.9)continue;
    const pixels=Math.max(node.w||2.6,2.6)*height/(2*Math.tan(view.camera.fov*Math.PI/360)*view.camera.position.distanceTo(new THREE.Vector3(node.x,node.y,.7)));
    if(pixels>125&&pixels>bestScore){best=detail;bestScore=pixels;}
  }
  view.hot=best;
}
function updateLabels() {
  const callouts=[];
  for(const view of views)for(const label of view.labels) {
    const vp=viewport(view),point=label.point.clone().project(view.camera),metric=label.owner?.metric===label;
    const x=metric?vp.x+vp.w/2:(point.x*.5+.5)*vp.w+vp.x,y=metric?(story.active?(width<600?150:95):38):(-point.y*.5+.5)*height;
    const visible=vp.show&&label.opacity>.035&&point.z>0&&point.z<1&&x>vp.x+4&&x<vp.x+vp.w-4&&y>4&&y<height-40&&(!story.active||label.owner===view.hot);
    label.el.style.display=visible?'':'none';label.el.style.opacity=label.opacity;
    if(label.guide){label.guide.style.display='none';if(visible){const n=label.node;callouts.push({label,vp,x,y,node:n});continue;}}
    label.el.style.left=THREE.MathUtils.clamp(x,vp.x+label.el.offsetWidth/2+6,vp.x+vp.w-label.el.offsetWidth/2-6)+'px';label.el.style.top=y+'px';
  }
  // 底部只在量化图例显示时才需要留出空间
  const legend=$('#quant-legend');
  const bottomLimit=height-(legend&&!legend.hidden?legend.offsetHeight+22:6);
  for(const view of views) {
    const vp=viewport(view),items=callouts.filter(item=>item.label.view===view);
    for(const side of [-1,1]) {
      const lane=items.filter(item=>item.node.x<graphCenter(view.data).x?(side<0):(side>0)).sort((a,b)=>a.y-b.y);
      if(!lane.length)continue;
      const left=Math.min(...lane.map(item=>item.x)),right=Math.max(...lane.map(item=>item.x));
      const widthLabel=Math.max(72,Math.min(130,side<0?left-vp.x-24:vp.x+vp.w-right-24));
      const edge=side<0?Math.max(vp.x+widthLabel+8,left-18):Math.min(vp.x+vp.w-widthLabel-8,right+18);
      for(const item of lane)item.y0=item.y;
      // 空间不够时先把行距从 6 压到 2，仍放不下才隐藏，避免把标签压到底部控制栏上
      const stack=gap=>{
        for(const item of lane)item.y=item.y0;
        let top=20;const hidden=[];
        for(const item of lane){
          const h=item.label.el.offsetHeight,y=Math.max(item.y,top+h/2+gap);
          if(y+h/2>bottomLimit){hidden.push(item);continue;}
          item.y=y;top=y+h/2;
        }
        return hidden;
      };
      let hidden=stack(6);
      if(hidden.length)hidden=stack(2);
      for(const item of lane) {
        const el=item.label.el;
        if(hidden.includes(item)){el.style.display='none';el.dataset.avoided='';item.label.guide.style.display='none';continue;}
        delete el.dataset.avoided;
        el.style.width=widthLabel+'px';el.dataset.side=side<0?'left':'right';el.style.left=edge+'px';el.style.top=item.y+'px';
        item.label.guide.style.display='';item.label.guide.style.opacity=item.label.opacity;
        const anchor=side<0?item.x-12:item.x+12,end=edge-side*5;
        item.label.guide.setAttribute('d',`M ${anchor} ${item.y} L ${end} ${item.y}`);
      }
    }
  }
  // 泳道标签优先：自由标签与已定位的标签相交时上下挪开，挪不开就隐藏，避免文字互相压盖。
  const placed=[];
  for(const view of views)for(const label of view.labels){
    if(label.el.style.display==='none'||label.el.dataset.side)continue;
    const w=label.el.offsetWidth,h=label.el.offsetHeight;
    if(!w||!h)continue;
    placed.push({label,x:(parseFloat(label.el.style.left)||0)-w/2,y:(parseFloat(label.el.style.top)||0)-h/2,w,h});
  }
  const lanes=[];
  for(const view of views)for(const label of view.labels){
    if(label.el.style.display==='none'||!label.el.dataset.side)continue;
    const w=label.el.offsetWidth,h=label.el.offsetHeight;
    if(!w||!h)continue;
    const left=parseFloat(label.el.style.left)||0;
    lanes.push({x:label.el.dataset.side==='left'?left-w:left,y:(parseFloat(label.el.style.top)||0)-h/2,w,h});
  }
  const hits=(box,y)=>lanes.some(lane=>box.x<lane.x+lane.w+4&&box.x+box.w+4>lane.x&&y<lane.y+lane.h+3&&y+box.h+3>lane.y)
    ||placed.some(other=>other!==box&&box.x<other.x+other.w+4&&box.x+other.w+4>other.x&&y<other.y+other.h+3&&y+box.h+3>other.y);
  for(const box of placed){
    let chosen=null;
    for(const step of [0,-1,1,-2,2,-3,3,-4,4]){
      const y=box.y+step*(box.h+6);
      if(y<4||y+box.h>bottomLimit)continue;
      if(hits(box,y))continue;
      chosen=y;break;
    }
    if(chosen===null){box.label.el.style.display='none';box.label.el.dataset.avoided='';continue;}
    delete box.label.el.dataset.avoided;
    box.y=chosen;box.label.el.style.top=(chosen+box.h/2)+'px';
  }
}
function syncDuration() {
  const total=Math.ceil(storyDuration);
  $('#story-duration').textContent=clock(total);
  if(!story.active)$('#story-time').textContent=`0:00 / ${clock(total)}`;
}
function updateStoryModels() {
  views.forEach((view,index)=>{const el=$(`[data-story-model="${index}"]`);el.replaceChildren();const small=document.createElement('small');small.textContent=view.model.year;el.append(small,document.createTextNode(view.model.short));});
}
function rebuildChapters() {
  const nav=$('#story-chapters');nav.replaceChildren();story.chapterButtons=[];
  chapters.forEach((chapter,index)=>{const button=document.createElement('button');button.type='button';button.title=chapter.name;button.setAttribute('aria-label',`第 ${index+1} 节：${chapter.name}`);button.onclick=()=>seekStory(chapter.start);nav.append(button);story.chapterButtons.push(button);});
}
function storyModel(view) {
  return view.model?{...view.model,nodes:view.data?.nodes||[]}:view.model;
}
function updateChrome() {
  const [left,right]=views.map(view=>view.model);if(!left||!right)return;
  const solo=isSingle()?views[state.era].model:null,heading=solo?`${solo.short} · 单模型剖面`:`${left.short} × ${right.short} · 架构对照`;
  $('#app-title').textContent=heading;document.title=`${heading} · 模型量化知识库`;
  document.documentElement.style.setProperty('--old','#'+new THREE.Color(left.accent).getHexString());document.documentElement.style.setProperty('--new','#'+new THREE.Color(right.accent).getHexString());
  views.forEach((view,index)=>{const pick=$(`.model-pick[data-era="${index}"]`);pick.querySelector('.year').textContent=view.model.year;pick.querySelector('strong').textContent=view.model.name;pick.querySelector('.count').textContent=view.model.tagline;pick.querySelector('select').value=view.model.id;});
  updateStoryModels();setComparison(storyModel(views[0]),storyModel(views[1]));rebuildChapters();refreshSources();syncDuration();
  if(story.active){story.paths=buildCameraPaths(views.map(v=>v.data),isSingle()?width*2:width,height);}
}
function bindPickers() {
  $$('.model-pick').forEach(pick=>{
    const index=+pick.dataset.era,select=pick.querySelector('select');
    select.innerHTML=MODELS.map(model=>`<option value="${model.id}">${model.year} · ${model.short}</option>`).join('');
    pick.querySelector('.model-tab').onclick=()=>{interruptStory();state.era=index;syncViewport();updateChrome();};
    select.onchange=()=>{if(story.active)stopStory();applyModel(views[index],select.value);};
  });
}
function applyStoryCue(position) {
  const {cue,chapter,index,cueIndex}=position;story.cueKey=`${index}:${cueIndex}`;
  document.body.dataset.storyChapter=chapter.id;document.body.dataset.storyCue=String(cueIndex);
  $('#story-kicker').textContent=`${index+1} / ${chapters.length} · ${chapter.name}`;$('#story-title').textContent=cue.title||chapter.title;$('#story-caption').textContent=cue.caption;
}
function updateStoryCamera(now) {
  if(!story.paths)return;
  const blend=story.blend?Math.min(1,(now-story.blend.start)/1400):1,ease=blend*blend*(3-2*blend);syncing=true;
  views.forEach((view,index)=>{
    const pose=sampleCameraPath(story.paths[index],story.clock.time),target=new THREE.Vector3(...pose.target),position=target.clone().add(new THREE.Vector3(...pose.offset));
    if(story.blend){view.controls.target.lerpVectors(story.blend.starts[index].target,target,ease);view.camera.position.lerpVectors(story.blend.starts[index].position,position,ease);}else{view.controls.target.copy(target);view.camera.position.copy(position);}
    view.camera.lookAt(view.controls.target);const mix=smooth(.08,.92,pose.progress);view.storyWeights=new Map();
    if(pose.from)view.storyWeights.set(pose.from,pose.from===pose.to?1:1-mix);if(pose.to)view.storyWeights.set(pose.to,pose.from===pose.to?1:mix);
    view.storyFocus=Math.max(0,...view.storyWeights.values());const id=pose.from===pose.to?pose.from:mix<.5?pose.from:pose.to;
    view.selected=view.data.nodes.find(node=>node.id===id)||null;view.hot=view.components.find(detail=>detail.node.id===id)||null;
  });
  syncing=false;if(blend===1)story.blend=null;
}
function updateStoryTransport(position=storyPosition(story.clock.time)) {
  const iconName=position.complete?'replay':story.clock.playing?'pause':'play';
  const label=position.complete?'重新播放导览':story.clock.playing?'暂停导览':'继续导览';
  if(story.playIcon!==iconName){story.playIcon=iconName;$('#story-play').innerHTML=icon(iconName);$('#story-play').setAttribute('aria-label',label);$('#story-play').title=label;}
  $('#story-previous').disabled=story.clock.time===0;$('#story-next').disabled=position.complete;
  const seconds=Math.floor(position.time),total=Math.ceil(storyDuration);
  $('#story-time').textContent=`${clock(seconds)} / ${clock(total)}`;
  story.chapterButtons.forEach((button,index)=>{const chapter=chapters[index];button.style.setProperty('--progress',Math.max(0,Math.min(1,(position.time-chapter.start)/chapter.duration)));if(index===position.index)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
}
function startStory() {
  if(!state.ready)return;story.active=true;story.cueKey=null;story.blend=null;transition=null;
  views.forEach(view=>{view.controls.enabled=false;view.surface.style.pointerEvents='none';});
  document.body.classList.add('is-story');$('#explore-controls').hidden=true;$('#story-panel').hidden=false;
  $('#story-toggle').setAttribute('aria-pressed','true');$('#story-duration').hidden=true;
  story.clock.seek(0,performance.now());story.clock.play(performance.now());resize();applyStoryCue(storyPosition(0));updateStoryTransport();
}
function stopStory() {
  if(!story.active){home();return;}story.clock.pause(performance.now());story.active=false;story.blend=null;
  views.forEach(view=>{view.controls.enabled=true;view.surface.style.pointerEvents='';view.storyWeights=null;});
  document.body.classList.remove('is-story');$('#story-panel').hidden=true;$('#explore-controls').hidden=false;$('#story-toggle').setAttribute('aria-pressed','false');$('#story-duration').hidden=false;resize();home();
}
function pauseStory(){if(!story.active)return;story.clock.pause(performance.now());updateStoryTransport();}
function interruptStory(){if(story.active)pauseStory();}
function toggleStoryPlayback(){if(!story.active)return;if(story.clock.playing)pauseStory();else{const replay=story.clock.time>=storyDuration;if(replay)story.blend={start:performance.now(),starts:views.map(v=>({target:v.controls.target.clone(),position:v.camera.position.clone()}))};story.clock.play(performance.now());if(replay)applyStoryCue(storyPosition(0));updateStoryTransport();}}
function seekStory(time){story.blend={start:performance.now(),starts:views.map(v=>({target:v.controls.target.clone(),position:v.camera.position.clone()}))};const position=story.clock.seek(time,performance.now());applyStoryCue(position);updateStoryTransport(position);}
function nextChapter(){const position=storyPosition(story.clock.time);seekStory(chapters[position.index+1]?.start??storyDuration);}
function previousChapter(){const position=storyPosition(story.clock.time);seekStory(position.local>2?position.chapter.start:chapters[Math.max(0,position.index-1)].start);}
function updatePlay(){const label=state.playing?'暂停 token 流动':'播放 token 流动';$('#play').innerHTML=icon(state.playing?'pause':'play');$('#play').setAttribute('aria-label',label);$('#play').title=label;}
function refreshSources() {
  const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  $('#source-content').innerHTML='<p>结构按公开配置与技术报告绘制；重复层表示结构相同、权重不同。token 流动与内部动画仅作示意，不代表真实推理时序。量化颜色表示教学方案，不代表检查点实际精度。</p>'+views.map(view=>`<h3>${escape(view.model.name)}</h3><p>${escape(view.model.summary||'')}</p>${(view.model.sources||[]).map(source=>`<p><a href="${escape(source.url)}" target="_blank" rel="noopener">${escape(source.title)} ↗</a><br>${escape(source.note||'')}</p>`).join('')}${(view.model.notes||[]).map(note=>`<p>${escape(note)}</p>`).join('')}`).join('')+'<h3>三维实现来源</h3><p>本项目以 Peter Gostev 的 transformer-architecture（MIT）为基线，模型目录、程序化场景与中文界面由本仓库维护。完整许可见 THIRD_PARTY_NOTICES.md。</p>';
}
function keyboardPan(dx,dy,fine) {
  if(!state.ready)return;interruptStory();transition=null;state.selected=null;views.forEach(v=>v.selected=null);$('#selection').hidden=true;
  const step=views[0].camera.position.distanceTo(views[0].controls.target)*(fine?.007:.03);syncing=true;
  for(const view of views){const right=new THREE.Vector3().setFromMatrixColumn(view.camera.matrix,0),up=new THREE.Vector3().setFromMatrixColumn(view.camera.matrix,1),delta=right.multiplyScalar(dx*step).add(up.multiplyScalar(dy*step));view.camera.position.add(delta);view.controls.target.add(delta);view.controls.update();}syncing=false;
}
function keyboardZoom(direction,fine) {
  if(!state.ready)return;interruptStory();transition=null;const scale=1+(direction>0?-1:1)*(fine?.02:.07);syncing=true;
  for(const view of views){const offset=view.camera.position.clone().sub(view.controls.target);offset.setLength(THREE.MathUtils.clamp(offset.length()*scale,3.5,120));view.camera.position.copy(view.controls.target).add(offset);view.controls.update();}syncing=false;
}
function format(n){return n===1048576?'1M':n>=1024&&n%1024===0?(n/1024)+'K':n.toLocaleString('en-US');}
function setTheme(theme) {
  document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;
  try{localStorage.setItem('mqkb-theme',theme);}catch{}
  $$('[data-theme-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themeChoice===theme)));
  $('meta[name="theme-color"]').content=theme==='dark'?'#0b131e':'#efe8dc';
}
bindPickers();setTheme(document.documentElement.dataset.theme);
$$('[data-theme-choice]').forEach(button=>button.onclick=()=>setTheme(button.dataset.themeChoice));
$('#story-exit').onclick=stopStory;$('#story-toggle').onclick=()=>story.active?stopStory():startStory();$('#story-play').onclick=toggleStoryPlayback;$('#story-previous').onclick=previousChapter;$('#story-next').onclick=nextChapter;
$('#home').onclick=$('#selection').onclick=()=>story.active?stopStory():home();
$('#play').onclick=()=>{state.playing=!state.playing;updatePlay();};
$('#context').oninput=event=>{state.n=2**+event.target.value;$('#context-value').textContent=format(state.n)+' tokens';};
$('#pace').onchange=event=>state.pace=+event.target.value;
$('#layout-toggle').onclick=()=>{state.single=!isSingle();state.autoSingle=false;syncViewport();resize();updateChrome();};
$('#quant-toggle').onclick=()=>{
  state.quant=!state.quant;document.body.classList.toggle('quant-mode',state.quant);$('#quant-toggle').setAttribute('aria-pressed',String(state.quant));$('#quant-legend').hidden=!state.quant;
  views.forEach(paintQuant);setQuantTour(state.quant);updateChrome();if(story.active){story.blend={start:performance.now(),starts:views.map(v=>({target:v.controls.target.clone(),position:v.camera.position.clone()}))};story.clock.seek(0,performance.now());story.clock.play(performance.now());story.paths=buildCameraPaths(views.map(v=>v.data),isSingle()?width*2:width,height);applyStoryCue(storyPosition(0));updateStoryTransport();}
};
$('#quant-legend').innerHTML=legendHTML();
$('#sources').onclick=()=>{story.resumeAfterDialog=story.active&&story.clock.playing;if(story.resumeAfterDialog)pauseStory();$('#source-dialog').showModal();};
$('#close-sources').onclick=()=>$('#source-dialog').close();
$('#source-dialog').addEventListener('close',()=>{if(story.resumeAfterDialog&&story.active){story.clock.play(performance.now());updateStoryTransport();}story.resumeAfterDialog=false;});
$('#retry').onclick=()=>{state.error=false;$('#retry').hidden=true;Promise.all(views.map((view,index)=>applyModel(view,view.requestedId||view.model?.id||DEFAULTS[index])));};
document.addEventListener('keydown',event=>{
  if($('#source-dialog').open)return;
  if(event.key==='Escape'){story.active?stopStory():home();return;}
  if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;
  const pan={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
  if(story.active){if(event.code==='Space'){event.preventDefault();toggleStoryPlayback();}else if(event.key==='ArrowRight'){event.preventDefault();nextChapter();}else if(event.key==='ArrowLeft'){event.preventDefault();previousChapter();}else if(event.key==='Home'){event.preventDefault();seekStory(0);}else if(event.key==='End'){event.preventDefault();seekStory(storyDuration);}return;}
  if(pan[event.key]){event.preventDefault();keyboardPan(...pan[event.key],event.shiftKey);}else if(['+','=','-','_'].includes(event.key)){event.preventDefault();keyboardZoom(['+','='].includes(event.key)?1:-1,event.shiftKey);}else if(event.code==='Space'&&document.activeElement.tagName!=='BUTTON'){event.preventDefault();state.playing=!state.playing;updatePlay();}
});
document.addEventListener('visibilitychange',()=>story.clock.resetVisibility());
updatePlay();syncDuration();
Promise.all(views.map((view,index)=>applyModel(view,DEFAULTS[index]))).catch(()=>{});
let before=performance.now();
function frame(now) {
  const dt=Math.max(0,Math.min(.08,(now-before)/1000));before=now;
  if(state.ready) {
    if(story.active){const position=story.clock.tick(now,!document.hidden);if(story.cueKey!==`${position.index}:${position.cueIndex}`)applyStoryCue(position);updateStoryCamera(now);updateStoryTransport(position);}
    if((story.active?story.clock.playing:state.playing)&&!document.hidden)state.time+=dt*(story.active?1:state.pace);
    if(transition){const t=Math.min(1,(now-transition.time)/1000),s=t*t*(3-2*t);syncing=true;views.forEach((view,index)=>{view.controls.target.lerpVectors(transition.starts[index].t,transition.targets[index],s);view.camera.position.lerpVectors(transition.starts[index].p,transition.targets[index].clone().add(transition.offsets[index]),s);view.controls.update();});syncing=false;if(t===1)transition=null;}
    for(const view of views){findHot(view);flow(view);view.components.forEach(detail=>tickInterior(view,detail));const fade=1-(story.active?(view.storyFocus??0)*.93:(view.hot?.zoom??0)*.72);view.root.traverse(object=>{if(/^(wire_|arrow_|repeat_)/.test(object.name)&&object.userData.initialOpacity!==undefined)object.material.opacity=object.userData.initialOpacity*fade;});view.flow.material.opacity=fade;if(!story.active)view.controls.update();}
    const active=views[state.era].hot;$('#selection').hidden=story.active||!(active&&active.zoom>.55);if(active)$('#selection-name').textContent=`${active.node.branch?zhLabel(active.node.branch)+' · ':''}${nodeName(active.node)}`;
    updateLabels();renderer.setScissorTest(false);renderer.clear();renderer.setScissorTest(true);
    for(const view of views){const vp=viewport(view);if(!vp.show)continue;renderer.setViewport(vp.x,0,vp.w,height);renderer.setScissor(vp.x,0,vp.w,height);renderer.render(view.scene,view.camera);}renderer.setScissorTest(false);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
