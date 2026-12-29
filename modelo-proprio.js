"use strict";
// Motor do modelo próprio da KOSA (extraído de modelo.html, mesma inferência int8).
window.ModeloProprio=(function(){
"use strict";
// Inferência do Transformer próprio da KOSA no navegador (pesos int8).
const PAD=0,BOS=1,EOS=2,USUARIO=3,KOSA=4;
let CFG=null, T={}, merges=[], rank=new Map(), vocabBytes=[];
let historico=[],info=null,carregado=null;

function b64bytes(s){const bin=atob(s);const out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}

async function carregar(){
  const partes=await Promise.all(["modelo/pesos1.b64","modelo/pesos2.b64","modelo/pesos3.b64","modelo/pesos4.b64"].map(async u=>{
    const r=await fetch(u); if(!r.ok) throw new Error(u+" "+r.status);
    return b64bytes((await r.text()).trim());}));
  const blob=new Uint8Array(partes.reduce((s,p)=>s+p.length,0));
  let pos=0; for(const p of partes){blob.set(p,pos);pos+=p.length;}
  const hlen=new DataView(blob.buffer).getUint32(0,true);
  const header=JSON.parse(new TextDecoder().decode(blob.subarray(4,4+hlen)));
  CFG=header.config; merges=header.merges;
  merges.forEach((m,i)=>rank.set(m[0]*100000+m[1],i));
  vocabBytes=[];
  for(let i=0;i<5;i++)vocabBytes.push(new Uint8Array(0));
  for(let i=0;i<256;i++)vocabBytes.push(new Uint8Array([i]));
  merges.forEach(m=>{const x=vocabBytes[m[0]],y=vocabBytes[m[1]];
    const v=new Uint8Array(x.length+y.length);v.set(x);v.set(y,x.length);vocabBytes.push(v);});
  let off=4+hlen;
  for(const t of header.tensores){
    const n=t.shape.reduce((x,y)=>x*y,1);
    if(t.tipo==="i8"){T[t.nome]={shape:t.shape,esc:t.escalas,
      dados:new Int8Array(blob.buffer,blob.byteOffset+off,n)};off+=n;}
    else{T[t.nome]={shape:t.shape,
      dados:new Float32Array(blob.buffer.slice(blob.byteOffset+off,blob.byteOffset+off+n*4))};off+=n*4;}
  }
  info={sessao:header.sessao,passo:header.passo,nota:header.nota};
}

// ---- tokenizer BPE (mesmo do treino) ----
const PADRAO=/ ?[A-Za-zÀ-ÖØ-öø-ÿ]+| ?[0-9]+| ?[^\sA-Za-zÀ-ÖØ-öø-ÿ0-9]+|\s+/g;
const cacheChunk=new Map();
function encodeChunk(chunk){
  if(cacheChunk.has(chunk))return cacheChunk.get(chunk);
  let ids=[...new TextEncoder().encode(chunk)].map(b=>5+b);
  while(ids.length>=2){
    let best=1e18,pos=-1;
    for(let i=0;i<ids.length-1;i++){const r=rank.get(ids[i]*100000+ids[i+1]);
      if(r!==undefined&&r<best){best=r;pos=i;}}
    if(pos<0)break;
    const novo=5+256+best,out=[];
    for(let i=0;i<ids.length;i++){
      if(i<ids.length-1&&ids[i]===merges[best][0]&&ids[i+1]===merges[best][1]){out.push(novo);i++;}
      else out.push(ids[i]);}
    ids=out;
  }
  cacheChunk.set(chunk,ids);return ids;
}
function encode(texto){const ids=[];for(const c of texto.match(PADRAO)||[])ids.push(...encodeChunk(c));return ids;}
function decode(ids){const partes=ids.filter(i=>i>=5).map(i=>vocabBytes[i]);
  const total=partes.reduce((s,p)=>s+p.length,0);const buf=new Uint8Array(total);
  let o=0;for(const p of partes){buf.set(p,o);o+=p.length;}
  return new TextDecoder().decode(buf);}

// ---- transformer com cache KV ----
function ln(x,g,b,out){const d=x.length;let m=0;for(let i=0;i<d;i++)m+=x[i];m/=d;
  let v=0;for(let i=0;i<d;i++){const e=x[i]-m;v+=e*e;}v/=d;
  const inv=1/Math.sqrt(v+1e-5);
  for(let i=0;i<d;i++)out[i]=(x[i]-m)*inv*g[i]+b[i];}
function matvec(t,x,out){const [linhas,colunas]=t.shape,dados=t.dados,esc=t.esc;
  for(let r=0;r<linhas;r++){let s=0;const base=r*colunas;
    for(let c=0;c<colunas;c++)s+=dados[base+c]*x[c];
    out[r]=s*esc[r];}}
const gelu=x=>0.5*x*(1+Math.tanh(0.7978845608028654*(x+0.044715*x*x*x)));

let cacheK=[],cacheV=[],posicao=0;
function zerarCache(){cacheK=[];cacheV=[];posicao=0;
  for(let i=0;i<CFG.n_camadas;i++){cacheK.push([]);cacheV.push([]);}}
function passoModelo(id){
  const d=CFG.d_model,H=CFG.n_cabecas,dh=d/H;
  let x=new Float32Array(d);
  const emb=T.tok_emb,pos=T.pos_emb;
  for(let i=0;i<d;i++)x[i]=emb.dados[id*d+i]*emb.esc[id]+pos.dados[posicao*d+i]*pos.esc[posicao];
  const h=new Float32Array(d);
  for(let L=0;L<CFG.n_camadas;L++){
    const p="c"+L+".";
    ln(x,T[p+"ln1_g"].dados,T[p+"ln1_b"].dados,h);
    const qkv=new Float32Array(3*d);matvec(T[p+"qkv_w"],h,qkv);
    const qb=T[p+"qkv_b"].dados;for(let i=0;i<3*d;i++)qkv[i]+=qb[i];
    cacheK[L].push(qkv.subarray(d,2*d));cacheV[L].push(qkv.subarray(2*d,3*d));
    const y=new Float32Array(d),Tlen=cacheK[L].length;
    for(let cab=0;cab<H;cab++){
      const scores=new Float32Array(Tlen);let mx=-1e30;
      for(let t=0;t<Tlen;t++){let s=0;const k=cacheK[L][t];
        for(let i=0;i<dh;i++)s+=qkv[cab*dh+i]*k[cab*dh+i];
        scores[t]=s/Math.sqrt(dh);if(scores[t]>mx)mx=scores[t];}
      let soma=0;for(let t=0;t<Tlen;t++){scores[t]=Math.exp(scores[t]-mx);soma+=scores[t];}
      for(let t=0;t<Tlen;t++){const w=scores[t]/soma,v=cacheV[L][t];
        for(let i=0;i<dh;i++)y[cab*dh+i]+=w*v[cab*dh+i];}
    }
    const proj=new Float32Array(d);matvec(T[p+"attn_w"],y,proj);
    const ab=T[p+"attn_b"].dados;
    for(let i=0;i<d;i++)x[i]+=proj[i]+ab[i];
    ln(x,T[p+"ln2_g"].dados,T[p+"ln2_b"].dados,h);
    const m1=new Float32Array(CFG.d_mlp);matvec(T[p+"mlp1_w"],h,m1);
    const b1=T[p+"mlp1_b"].dados;
    for(let i=0;i<m1.length;i++)m1[i]=gelu(m1[i]+b1[i]);
    const m2=new Float32Array(d);matvec(T[p+"mlp2_w"],m1,m2);
    const b2=T[p+"mlp2_b"].dados;
    for(let i=0;i<d;i++)x[i]+=m2[i]+b2[i];
  }
  posicao++;
  ln(x,T.lnf_g.dados,T.lnf_b.dados,h);
  const logits=new Float32Array(CFG.vocab_size);matvec(T.tok_emb,h,logits);
  return logits;
}
function amostrar(logits){
  logits[PAD]=logits[BOS]=logits[KOSA]=-1e9;
  if(new URLSearchParams(location.search).has("greedy")){let m=0;for(let i=1;i<logits.length;i++)if(logits[i]>logits[m])m=i;return m;}
  const temp=0.8,topk=40;
  const idx=[...logits.keys()].sort((a,b)=>logits[b]-logits[a]).slice(0,topk);
  const mx=logits[idx[0]]/temp;let soma=0;const ps=idx.map(i=>{const e=Math.exp(logits[i]/temp-mx);soma+=e;return e;});
  let r=Math.random()*soma;
  for(let i=0;i<idx.length;i++){r-=ps[i];if(r<=0)return idx[i];}
  return idx[0];
}
async function responder(texto,aoToken){
  historico.push(["usuario",texto]);
  let ids=[BOS];
  for(const [papel,t] of historico){ids.push(papel==="usuario"?USUARIO:KOSA);ids.push(...encode(t));}
  ids.push(KOSA);
  ids=ids.slice(-CFG.contexto);
  zerarCache();
  let logits=null;
  for(const id of ids)logits=passoModelo(id);
  const gerados=[];
  for(let n=0;n<60;n++){
    const prox=amostrar(logits);
    if(prox===EOS||prox===USUARIO)break;
    gerados.push(prox);aoToken(decode(gerados));
    if(posicao>=CFG.contexto)break;
    logits=passoModelo(prox);
    if(n%4===3)await new Promise(r=>setTimeout(r,0));
  }
  const resposta=decode(gerados).trim()||"(ela ficou quieta)";
  historico.push(["kosa",resposta]);
  if(historico.length>8)historico=historico.slice(-8);
  return resposta;
}


return{carregar:function(){if(!carregado)carregado=carregar();return carregado;},responder:responder,info:function(){return info;},
definirHistorico:function(h){historico=(h||[]).slice(-8).map(function(x){return[x[0]==="usuario"?"usuario":"kosa",String(x[1]||"")];});}};
})();
