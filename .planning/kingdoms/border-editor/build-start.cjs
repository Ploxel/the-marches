const R=require('./regions.js'),fs=require('fs');
const world=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
let t=Date.now();const G=R.prepare(world);console.log('prepare',Date.now()-t);
const sd=JSON.parse(fs.readFileSync('seeds.json','utf8'));
const st={v:1,nextId:1,params:{river:3,ridge:0.8,mountain:1,biome:0.4,sea:6,noise:0.6,noiseSeed:1,smooth:1},
 levels:[{name:'Realm',target:null},{name:'Duchy',target:120},{name:'County',target:10},{name:'Barony',target:3}],
 regions:{},locks:[new Map(),new Map(),new Map(),new Map()],walls:[]};
for(const r of sd.L1) st.regions[r.i]={...r,l:0};
for(const r of sd.L2) st.regions[r.i]={...r,l:1};
t=Date.now();let res=R.compute(G,st);console.log('compute all',Date.now()-t,res.levels.map(l=>l.ids.length));
t=Date.now();console.log('duchies added',R.autoDivide(G,st,1,120),Date.now()-t);
t=Date.now();console.log('counties added',R.autoDivide(G,st,2,10),Date.now()-t);
t=Date.now();res=R.compute(G,st);console.log('compute all',Date.now()-t,res.levels.map(l=>l.ids.length));
const lv=res.levels[2];const sizes=Array.from(lv.count).filter(x=>x>0).sort((a,b)=>a-b);
console.log('county sizes p5/50/95',sizes[Math.floor(sizes.length*.05)],sizes[sizes.length>>1],sizes[Math.floor(sizes.length*.95)]);
const d=res.levels[1];const ds=Array.from(d.count).filter(x=>x>0).sort((a,b)=>a-b);console.log('duchy sizes',ds[0],ds[ds.length>>1],ds[ds.length-1]);
const pk=R.pack(st);fs.writeFileSync('start.json',JSON.stringify(pk));
for(const k of ['meta','locks']) console.log(k,JSON.stringify(pk[k]).length);pk.regions.forEach((r,i)=>console.log('L'+i,JSON.stringify(r).length));
// quick render check
const {createCanvas}=(()=>{try{return require('canvas')}catch(e){return {}}})();
fs.writeFileSync('owners.json',JSON.stringify(res.levels.map(l=>Array.from(l.owner))));
