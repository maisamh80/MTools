import {app} from '../../scripts/app.js';

export function h3FlagSnapshot(graph,requested=0){
 const seen=new Set();function visit(g){if(!g||seen.has(g))return [];seen.add(g);return (g._nodes||[]).flatMap(n=>[n,...(n.subgraph?visit(n.subgraph):[])]);}
 const nodes=visit(graph).filter(n=>n.type==='CSGlideCastCS'&&(!requested||String(n.id)===String(requested)));
 if(nodes.length!==1)throw Error('برای خواندن حالت تولید، یک استودیو لازم است؛ در تنظیمات پیشرفته شناسهٔ استودیو را مشخص کنید.');
 const n=nodes[0],up=!!n.properties?.gcast_upscale;
 return JSON.stringify({node_id:String(n.id),upscale:up,derope:!!n.properties?.gcast_derope&&!up});
}

app.registerExtension({name:'MTools.H3PassFlags',async beforeRegisterNodeDef(type,def){
 if(def.name!=='MToolsH3PassFlags')return;
 const create=type.prototype.onNodeCreated;
 type.prototype.onNodeCreated=function(){create?.apply(this,arguments);this.title='H3 Studio Pass Flags';const configure=this.onConfigure;this.onConfigure=function(){configure?.apply(this,arguments);this.title='H3 Studio Pass Flags';};
  const state=this.widgets?.find(w=>w.name==='h3_flags');if(!state)return;
  state.hidden=true;state.type='converted-widget';state.computeSize=()=>[0,-4];state.computeLayoutSize=()=>({minHeight:0,maxHeight:0,minWidth:0});
  state.serializeValue=()=>{state.value=h3FlagSnapshot(app.graph,Number(this.widgets?.find(w=>w.name==='studio_node_id')?.value||0));return state.value;};
  if(state.element)state.element.style.display='none';
 };
}});
