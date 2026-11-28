// 一段连续的架构对照导览。每个节拍都是一个有出处的可视化点。
export let chapters = [
  {id:'workload',name:'任务',title:'整体架构',duration:6,cues:[
    {at:0,overview:true,targets:[null,null],caption:'原始 Transformer：6 层编码器 + 6 层解码器。V4.1：20 层因果编码器 + 20 层解码器。'},
    {at:3,targets:['encoder_attention','encoder_full'],title:'编码器注意力',caption:'原始版本是双向注意力；V4.1 编码器改为因果注意力。'}
  ]},
  {id:'attention',name:'注意力',title:'解码器注意力',duration:10,cues:[
    {at:0,targets:['decoder_attention','decoder_full'],caption:'原始版本是稠密因果注意力；V4.1 采用稀疏全局注意力加局部窗口。'},
    {at:4,targets:['decoder_attention','candidate_pool'],title:'全局检索',caption:'V4.1 最多选取 512 条全局条目；原始版本没有检索索引。'},
    {at:7,targets:['decoder_attention','decoder_full'],title:'局部注意力',caption:'V4.1 保留 128 token 的局部窗口；原始版本关注此前全部目标位置。'}
  ]},
  {id:'reuse',name:'复用',title:'注意力记忆',duration:9,cues:[
    {at:0,targets:['decoder_cross','decoder_full'],title:'Full 层',caption:'原始版本每层独立投影 K/V；V4.1 Full 层生成新的全局 K/V 与索引。'},
    {at:3,targets:['decoder_cross','decoder_reuse_first_node'],title:'Reuse 层',caption:'原始版本逐层保留 K/V；V4.1 Reuse 层共享全局 K/V 与检索索引。'},
    {at:6,targets:['decoder_cross','decoder_reindex'],title:'Reindex 层',caption:'V4.1 Reindex 层复用全局 K/V，但会重新计算检索索引。'}
  ]},
  {id:'experts',name:'专家',title:'前馈层',duration:8,cues:[
    {at:0,targets:['encoder_ffn','encoder_moe_full'],caption:'原始版本是 2,048 宽的稠密层；V4.1 是 384 个路由专家加 1 个共享专家。'},
    {at:4,targets:['encoder_ffn','encoder_moe_full'],closer:true,title:'专家激活',caption:'原始版本整层稠密计算；V4.1 每个 token 只激活 6 个路由专家 + 1 个共享专家。'}
  ]},
  {id:'residuals',name:'残差',title:'残差连接',duration:5,cues:[
    {at:0,targets:['encoder_norm1','embedding'],caption:'原始版本是一条残差流 + Add & Norm；V4.1 是四条残差流，配合 Single-Pass mHC。'}
  ]},
  {id:'engram',name:'记忆',title:'Engram 记忆',duration:8,cues:[
    {at:0,targets:[null,'engram'],caption:'仅 V4.1：两个可学习的查表模块，合计 196B 参数。'},
    {at:4,targets:[null,'kv_label'],title:'全局 KV Cache',caption:'全局 KV 保存当前上下文；Engram 保存的是学到的参数，两者性质不同。'}
  ]},
  {id:'vision',name:'视觉',title:'视觉编码器',duration:7,cues:[
    {at:0,targets:[null,'vision_encoder'],caption:'原始版本只有文本输入；V4.1 增加了处理图像块的 32 层视觉编码器。'},
    {at:3,targets:[null,'vision_embedding'],title:'视觉投影器',caption:'V4.1 先做 3×3 空间合并，再用两层投影器映射到语言模型。'}
  ]},
  {id:'drafting',name:'输出',title:'下一 token 输出',duration:7,cues:[
    {at:0,targets:['softmax','target_head'],caption:'两套架构最终都输出下一 token 的概率分布。'},
    {at:3,targets:['softmax','dspark'],title:'DSpark 草稿',caption:'原始版本串行解码；V4.1 一次给出五个位置的草稿，再由主干验证。'}
  ]}
];
function compile(source){
  const list=source.map(ch=>({...ch,cues:ch.cues.map(c=>({...c}))}));
  let offset=0;
  for(const chapter of list){chapter.start=offset;offset+=chapter.duration;}
  return {chapters:list,duration:offset,cues:list.flatMap((chapter,index)=>chapter.cues.map((cue,cueIndex)=>({...cue,time:chapter.start+cue.at,chapterIndex:index,cueIndex})))};
}
const originalTour=compile(chapters);
chapters=originalTour.chapters;
export let duration=originalTour.duration;
export let cues=originalTour.cues;

function pairCaption(a,b,key){
  const line=m=>`${m.short}：${m.beatsZh?.[key]||m.beats?.[key]||m.tagline||''}`;
  return `${line(a)} ${line(b)}`;
}
function pairTargets(a,b,role){return [a.roles?.[role]||null,b.roles?.[role]||null]}
function genericTour(a,b){
  return compile([
    {id:'workload',name:'任务',title:'整体架构',duration:6,cues:[
      {at:0,overview:true,targets:[null,null],caption:pairCaption(a,b,'stack')},
      {at:3,targets:pairTargets(a,b,'attn'),title:'token 混合',caption:pairCaption(a,b,'attn')},
    ]},
    {id:'attention',name:'注意力',title:'注意力',duration:8,cues:[
      {at:0,targets:pairTargets(a,b,'sparse'),caption:pairCaption(a,b,'sparse')},
      {at:4,targets:pairTargets(a,b,'index'),title:'索引器 / 检索',caption:pairCaption(a,b,'sparse')},
    ]},
    {id:'experts',name:'专家',title:'前馈层',duration:8,cues:[
      {at:0,targets:pairTargets(a,b,'moe'),caption:pairCaption(a,b,'moe')},
      {at:4,targets:pairTargets(a,b,'moe'),closer:true,title:'专家激活',caption:pairCaption(a,b,'moe')},
    ]},
    {id:'residuals',name:'残差',title:'残差连接',duration:5,cues:[
      {at:0,targets:pairTargets(a,b,'residual'),caption:pairCaption(a,b,'residual')},
    ]},
    {id:'memory',name:'记忆',title:'额外记忆',duration:7,cues:[
      {at:0,targets:pairTargets(a,b,'memory'),caption:pairCaption(a,b,'memory')},
    ]},
    {id:'vision',name:'视觉',title:'视觉',duration:7,cues:[
      {at:0,targets:pairTargets(a,b,'vision'),caption:pairCaption(a,b,'vision')},
      {at:3,targets:pairTargets(a,b,'projector'),title:'投影器',caption:pairCaption(a,b,'vision')},
    ]},
    {id:'reuse',name:'深度',title:'层间布局',duration:6,cues:[
      {at:0,overview:true,targets:[null,null],caption:pairCaption(a,b,'stack')},
    ]},
    {id:'drafting',name:'输出',title:'下一 token 输出',duration:7,cues:[
      {at:0,targets:pairTargets(a,b,'head'),caption:pairCaption(a,b,'output')},
      {at:3,targets:pairTargets(a,b,'draft'),title:'草稿',caption:pairCaption(a,b,'output')},
    ]},
  ]);
}

// 量化导览：不比较两套模型，而是沿一次前向指出每类张量的落点。
function quantTargets(a,b,key,fallback='attn'){
  const pick=m=>m.roles?.[key]||m.roles?.[fallback]||null;
  return [pick(a),pick(b)];
}
function quantTour(a,b){
  const orders=[a,b].map(m=>m.roles?.attn||null);
  return compile([
    {id:'quant-map',name:'落点',title:'量化落点',duration:8,cues:[
      {at:0,overview:true,targets:[null,null],caption:'同一套 block 里，只有矩阵乘值得量化：橙色线性层、紫色专家、青色注意力、蓝色 KV Cache，其余留在 BF16。'},
      {at:4,targets:orders,title:'投影层',caption:'QKV/O 投影是 W8A8 的主要对象；对标准 softmax 注意力，QKᵀ 与 PV 还能再降到 FP8；线性注意力则仅量化投影层。'},
    ]},
    {id:'quant-attention',name:'注意力',title:'注意力与缓存',duration:9,cues:[
      {at:0,targets:quantTargets(a,b,'attn'),caption:'FP8 让标准注意力的矩阵乘算力减半，误差靠动态缩放吸收；它不取代 KV Cache 的位宽选择。'},
      {at:4,targets:quantTargets(a,b,'memory','attn'),title:'KV Cache',caption:'KV Cache 随上下文线性增长，是长文本显存的主要来源；先压缩再降位宽，两层收益可以叠加。'},
    ]},
    {id:'quant-experts',name:'专家',title:'专家层',duration:8,cues:[
      {at:0,targets:quantTargets(a,b,'moe'),caption:'MoE 专家权重占参数总量的九成以上，W4A8 将权重压缩至 1/4，显存收益最为显著。'},
      {at:4,targets:quantTargets(a,b,'moe'),closer:true,title:'校准重点',caption:'误差集中在本步被激活的少数专家上；group 缩放与逐通道校准比全局一个 scale 更稳。'},
    ]},
    {id:'quant-output',name:'数值',title:'输出与浮点保留',duration:8,cues:[
      {at:0,targets:quantTargets(a,b,'head'),caption:'LM Head 对尾部概率敏感：权重降到 INT8，logits 与 softmax 回到浮点，避免采样分布被抹平。'},
      {at:4,targets:quantTargets(a,b,'residual','attn'),caption:'归一化、残差与位置编码保持 BF16；它们算力占比低，却能阻断误差沿长链路累积。'},
    ]},
  ]);
}

let quantMode=false;
export function setQuantTour(on){quantMode=!!on;}
export function setComparison(left,right){
  const pack=quantMode?quantTour(left,right):(left?.id==='original'&&right?.id==='deepseek')?originalTour:genericTour(left,right);
  chapters=pack.chapters;duration=pack.duration;cues=pack.cues;
  return pack;
}

export function storyPosition(seconds){
  const time=Math.max(0,Math.min(duration,seconds));
  const index=chapters.findLastIndex(c=>time>=c.start);
  const chapter=chapters[index],local=Math.min(chapter.duration,time-chapter.start);
  const cueIndex=chapter.cues.findLastIndex(c=>local>=c.at);
  return {time,index,chapter,local,cueIndex,cue:chapter.cues[cueIndex],complete:time===duration};
}

export class StoryClock {
  constructor(){this.time=0;this.playing=false;this.last=null;}
  tick(now,visible=true){
    if(this.playing&&visible&&this.last!==null)this.time=Math.min(duration,this.time+Math.max(0,now-this.last)/1000);
    this.last=now;
    if(this.time>=duration)this.playing=false;
    return storyPosition(this.time);
  }
  play(now){if(this.time>=duration)this.time=0;this.playing=true;this.last=now;}
  pause(now){this.tick(now);this.playing=false;this.last=null;}
  seek(time,now){this.time=Math.max(0,Math.min(duration,time));this.last=now;if(this.time>=duration)this.playing=false;return storyPosition(this.time);}
  resetVisibility(){this.last=null;}
}
