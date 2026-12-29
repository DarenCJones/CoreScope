'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const config = JSON.parse(read('config.kentucky.example.json'));
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('PASS ' + name); }
function registry(mapConfig, stored) {
  const values = new Map(stored === undefined ? [] : [['mc-tile-overlays', stored]]);
  const images = [];
  const L = {
    Layer: { extend(def) { return class { constructor() { Object.assign(this, def); this.initialize(); } }; } },
    setOptions(layer, opts) { layer.options = opts; },
    latLngBounds() { return {}; },
    CRS: { EPSG3857: { project(p) { return {x:p.lng, y:p.lat}; } } },
    imageOverlay(url, bounds, options) {
      const img = {url, bounds, options, events:{}, on(e,fn) { this.events[e]=fn; return this; },
        addTo(m) { m.addLayer(this); return this; }, setOpacity(v) { this.opacity=v; } };
      images.push(img); return img;
    }
  };
  const w = { MC_MAP_CFG:mapConfig, localStorage:{getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,v)},
    addEventListener(){}, removeEventListener(){}, dispatchEvent(){}, matchMedia:()=>({matches:false}) };
  const context = {window:w,L,console,URLSearchParams,setTimeout,clearTimeout,
    document:{documentElement:{getAttribute:()=> 'light'},querySelector:()=>null}};
  vm.runInNewContext(read('public/map-tile-providers.js'), context);
  return {w,images};
}
check('Kentucky imagery and Esri source URLs retain attribution and coordinate order',()=>{
  const custom=config.map.tiles.custom;
  assert.equal(custom.length,2);
  for(const entry of custom) { assert.match(entry.url,/tile\/\{z\}\/\{y\}\/\{x\}$/); assert.ok(entry.attribution); }
  assert.equal(config.map.tiles.darkDefault,'custom-esri-world');
  assert.equal(config.map.tiles.lightDefault,'custom-esri-world');
});
check('all Kentucky layers register and first-visit defaults activate',()=>{
  const {w}=registry(config.map);
  assert.equal(w.MC_TILE_OVERLAYS['ky-roads'].layers,'show:10,11,12');
  assert.equal(w.MC_TILE_OVERLAYS['ky-counties'].dynamicLayers[0].drawingInfo.labelingInfo[0].labelExpression,'[NAME]');
  assert.deepEqual(Array.from(w.MC_getTileOverlays()),['custom-kyfromabove','ky-roads','ky-counties']);
});
check('saved empty or individual selections override defaults',()=>{
  assert.deepEqual(Array.from(registry(config.map,'[]').w.MC_getTileOverlays()),[]);
  assert.deepEqual(Array.from(registry(config.map,'["ky-counties"]').w.MC_getTileOverlays()),['ky-counties']);
  assert.deepEqual(Array.from(registry(config.map,'invalid JSON').w.MC_getTileOverlays()),[]);
});
check('ordinary upstream configuration has no Kentucky overlays or default requests',()=>{
  const {w}=registry({tiles:{}});
  assert.equal(w.MC_TILE_OVERLAYS['ky-roads'],undefined);
  assert.deepEqual(Array.from(w.MC_getTileOverlays()),[]);
});
check('ArcGIS reference rendering caps image size, preserves pane and cleans up',()=>{
  const {w,images}=registry(config.map);
  const layer=w.MC_buildOverlayLayer(w.MC_TILE_OVERLAYS['ky-roads'],{pane:'references'});
  const shown=new Set(); const handlers=new Map();
  let zoom=10, intersects=true;
  const bounds={intersects:()=>intersects,getSouthWest:()=>({lat:37,lng:-86}),getNorthEast:()=>({lat:38,lng:-85})};
  const map={on:(ev,fn)=>handlers.set(ev,fn),off:ev=>handlers.delete(ev),getBounds:()=>bounds,
    getZoom:()=>zoom,getSize:()=>({x:8192,y:4096}),addLayer:i=>shown.add(i),removeLayer:i=>shown.delete(i)};
  layer.onAdd(map);
  const params=new URL(images[0].url).searchParams;
  assert.equal(params.get('size'),'4096,2048'); assert.equal(params.get('layers'),'show:10,11,12');
  assert.equal(params.get('bboxSR'),'3857'); assert.equal(params.get('transparent'),'true');
  assert.equal(images[0].options.pane,'references');
  images[0].events.load(); assert.equal(images[0].opacity,1);
  layer._renderImage(); assert.equal(shown.size,2);
  images[1].events.error(); assert.equal(shown.size,1);
  zoom=5; layer._renderImage(); assert.equal(shown.size,0);
  zoom=10; intersects=false; layer._renderImage(); assert.equal(images.length,2);
  layer.onRemove(map); assert.equal(handlers.size,0);
});
check('packet cache retains one day without changing disk retention',()=>{
  assert.equal(config.packetStore.retentionHours,24);
  assert.equal(config.packetStore.maxMemoryMB,256);
  assert.equal(config.retention,undefined);
  const compose=read('docker-compose.kentucky.yml');
  assert.match(compose,/mem_limit: 4g/); assert.match(compose,/memswap_limit: 4g/);
});
check('loader inherits automatic cache version and registers Live map lifecycle',()=>{
  const hooks=[],scripts=[],maps=[];
  const window={L:{Map:{addInitHook:fn=>hooks.push(fn)}}};
  const document={currentScript:{src:'https://fixture.invalid/ky-terrain-loader.js?v=commit123'},
    createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
  vm.runInNewContext(read('public/ky-terrain-loader.js'),{window,L:window.L,document,URL,encodeURIComponent});
  assert.equal(scripts[0].src,'https://fixture.invalid/ky-terrain-profile.js?v=commit123');
  let unload;
  const map={getContainer:()=>({id:'liveMap'}),on:(e,fn)=>{unload=fn;}};
  hooks[0].call(map); maps.push(...window.__kyTerrainMaps); assert.equal(maps[0],map);
  unload(); assert.equal(window.__kyTerrainMaps.size,0);
});
(async()=>{
  const requests=[];
  const window={CS_DEPLOYMENT:{}};
  const context={window,URL,location:{},fetch:async(url,opts)=>{requests.push({url,opts});return{ok:true,json:async()=>({samples:[1,2,3]})};}};
  vm.runInNewContext(read('public/api-base.js'),context);
  assert.deepEqual(await window.CSApi.externalJSON('https://elevation.example/samples'),{samples:[1,2,3]});
  assert.equal(requests[0].opts.credentials,'omit'); assert.equal(requests[0].opts.referrerPolicy,'no-referrer');
  await assert.rejects(window.CSApi.externalJSON('http://elevation.example/samples'));
  await assert.rejects(window.CSApi.externalJSON('https://user:password@elevation.example/samples'));
  context.fetch=async()=>({ok:false,status:503});
  await assert.rejects(window.CSApi.externalJSON('https://elevation.example/samples'),/HTTP 503/);
  console.log(`PASS external elevation requests omit credentials, reject unsafe URLs and surface service errors\n${passed+1} Kentucky profile groups passed`);
})().catch(error=>{console.error(error);process.exitCode=1;});
