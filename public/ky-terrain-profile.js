(function () {
  'use strict';
  // KY_LIVE_TOOL
  const seen = new WeakSet();
  const liveMaps = window.__kyTerrainMaps || new Set();

  L.Map.addInitHook(function () {
    if (this.getContainer().id === 'liveMap') {
      const m = this;
      liveMaps.add(m);
      m.on('unload', () => liveMaps.delete(m));
    }
  });

  function attach(map) {
    const LOS = window.MeshLOS;

    if (!map || !LOS || seen.has(map) ||
        !map._loaded ||
        !map.getContainer().isConnected) return;

    seen.add(map);
    let points = [];
    let active = false;
    let generation = 0;
    const layer = L.layerGroup().addTo(map);
    // KY_RESPONSIVE_LAYOUT
    function getLiveInsets() {
      const el = map.getContainer();

      if (el.id !== 'liveMap') {
        return {top:8,bottom:8};
      }

      const bounds = el.getBoundingClientRect();

      let top = 12;
      let bottom = window.innerWidth >= 768 ? 104 : 72;

      const header = document.getElementById('liveHeader');

      if (header) {
        const r = header.getBoundingClientRect();

        if (r.width && r.height) {
          top = Math.max(top,r.bottom-bounds.top+12);
        }
      }

      document.querySelectorAll(
        '[class*="playback" i],[id*="playback" i],' +
        '[class*="timeline" i],[id*="timeline" i]'
      ).forEach(el => {
        const r = el.getBoundingClientRect();

        if (r.width > Math.min(220,bounds.width*0.6) &&
            r.height > 0 &&
            r.top > bounds.top+bounds.height*0.55 &&
            r.top < bounds.bottom &&
            r.bottom > bounds.bottom-180) {

          bottom = Math.max(bottom,bounds.bottom-r.top+12);
        }
      });

      return {top,bottom};
    }

    const control = L.control({position:map.getContainer().id === 'liveMap' ? 'bottomleft' : 'topleft'});
    control.onAdd = function () {
      // KY_STYLED_CONTROL
      const div = L.DomUtil.create(
        'div','leaflet-bar leaflet-control-zoom'
      );

      const btn = L.DomUtil.create('a','',div);
      // KY_AUTO_BUTTON_SPACING
      if (map.getContainer().id === 'liveMap') {
        let lastSpacing = '';

        function syncLayout() {
          const safe = getLiveInsets();
          const key = safe.top+':'+safe.bottom;

          if (key === lastSpacing) return;

          lastSpacing = key;

          div.style.setProperty(
            'margin-bottom',safe.bottom+'px','important'
          );

          map.fire('kyTerrainLayout');
        }

        syncLayout();

        const timer = setInterval(syncLayout,1000);

        map.on('unload',() => clearInterval(timer));
      }
      btn.href = '#';
      btn.title = 'Measure distance and terrain';

      btn.style.cssText =
        'display:flex;align-items:center;justify-content:center;' +
        'gap:8px;padding:0 12px;min-width:112px;' +
        'font-size:13px;font-weight:600;cursor:pointer;';

      btn.style.setProperty('width','auto','important');
      btn.style.setProperty('height','42px','important');

      btn.innerHTML =
        '<svg width="20" height="20" viewBox="0 0 24 24" ' +
        'fill="none" stroke="currentColor" stroke-width="1.7">' +
        '<path d="M3 16L16 3L21 8L8 21Z"/>' +
        '<path d="M7 12L9 14M10 9L12 11M13 6L15 8"/>' +
        '</svg><span>Terrain</span>';

      const label = btn.querySelector('span');
      const clear = L.DomUtil.create('a','',div);

      clear.href = '#';
      clear.textContent = 'Clear';
      clear.style.cssText =
        'display:none;font-size:12px;cursor:pointer;';
      clear.style.setProperty('width','auto','important');

      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);

      function setState(text, selecting) {
        label.textContent = text;
        btn.style.outline = selecting
          ? '2px solid var(--ky-terrain-color-0)' : '';
        btn.setAttribute('aria-pressed', selecting);
        clear.textContent = selecting ? 'Cancel' : 'Clear';
        clear.style.display =
          active || points.length ? 'block' : 'none';
      }

      function reset(select) {
        generation++;
        points = [];
        layer.clearLayers();
        active = select;
        setState(select ? 'Select point A' : 'Terrain',select);
      }

      btn.onclick = e => {
        e.preventDefault();
        reset(!active);
      };

      clear.onclick = e => {
        e.preventDefault();
        reset(false);
      };
      map.on('click', async e => {
        if (!active) return;

        points.push({lat:e.latlng.lat,lon:e.latlng.lng});
        L.marker(e.latlng).addTo(layer);

        if (points.length === 1) {
          setState("Select point B",true);
          return;
        }

        active = false;
        const job = generation;
        setState("Loading...",false);

        const a = points[0], b = points[1];
        const km = LOS.haversineKm(a,b);
        const bearing = LOS.bearingDeg;
        const line = L.polyline(
          [[a.lat,a.lon],[b.lat,b.lon]],
          {color:'var(--ky-terrain-color-0)',weight:3}
        ).addTo(layer);

        line.bindPopup(
          'Distance: '+(km*0.621371).toFixed(3)+' miles'
          +'<br>Loading elevation...'
        ).openPopup();

        try {
          const count = Math.min(500,Math.max(10,Math.ceil(km*100)));
          const url = 'https://kyraster.ky.gov/arcgis/rest/services/ElevationServices/Ky_DEM_KYAPED_2FT_Phase2_ZMeters_WGS84WM/ImageServer/getSamples';

          const params = new URLSearchParams({
            f:'json',
            geometryType:'esriGeometryPolyline',
            geometry:JSON.stringify({
              paths:[[[a.lon,a.lat],[b.lon,b.lat]]],
              spatialReference:{wkid:4326}
            }),
            sampleCount:count,
            returnFirstValueOnly:'true'
          });

          const data = await CSApi.externalJSON(url+'?'+params);

          if (!data.samples || data.samples.length < 3)
            throw new Error('No elevation data');

          const elev = data.samples
            .sort((a,b)=>a.locationId-b.locationId)
            .map(s=>Number(s.value));

          if (elev.some(v=>!Number.isFinite(v)||v < -100||v > 2000))
            throw new Error('Invalid elevation data');

          let analysis = LOS.analyze({
            elevM:elev,
            distanceKm:km,
            antennaAM:6.096,
            antennaBM:6.096,
            freqMHz:915
          });

          if (!analysis) throw new Error('Profile calculation failed');
          if (job !== generation) return;

          function renderTerrain(an) {
            return LOS.renderProfileSvg({...an,
              terrainM:elev.slice(),
              losM:an.losM.map((v,i)=>v-(an.terrainM[i]-elev[i]))
            },{nameA:"A",nameB:"B"});
          }
          line.setPopupContent(
            '<div style="width:300px;max-width:65vw">'+
            '<b>KYFromAbove Terrain Profile</b><br>'+
            'Distance: '+(km*0.621371).toFixed(3)+' mi<br>'+
            'A to B Azimuth: '+bearing(a,b).toFixed(2)+'°<br>'+
            'B to A Azimuth: '+bearing(b,a).toFixed(2)+'°<br>'+
            '<small>True north</small><br>'+
            'Minimum: '+Math.round(Math.min(...elev)*3.28084)+' ft<br>'+
            'Maximum: '+Math.round(Math.max(...elev)*3.28084)+' ft<br>'+
            '<div class="mc-los-chart">'+
            renderTerrain(analysis)+
            '</div>915 MHz<br>'+
            elev.length+' elevation samples</div>'
          ).openPopup();
          // KY_PROFILE_CURSOR_V2
          let idx = analysis.worstIdx;
          const locs = data.samples.map(s => [
            s.location.y, s.location.x
          ]);

          let obstruction = null;
          let profileMarker = null;

          if (idx >= 0 && locs[idx] && analysis.clearance < 1) {
            const blocked = analysis.clearance < 0;

            obstruction = L.circleMarker(locs[idx], {
              pane: 'markerPane',
              radius: 10,
              color: 'var(--ky-terrain-color-1)',
              weight: 2,
              fillColor: blocked ? 'var(--ky-terrain-color-2)' : 'var(--ky-terrain-color-3)',
              fillOpacity: 1
            }).bindTooltip(
              blocked ? 'Terrain obstruction' : 'Fresnel obstruction'
            ).addTo(layer);
          }

          // KY_FLOATING_PANEL_V1

          const popup = line.getPopup();
          const content = popup.getContent();
          const old = popup.getElement();
          const wrapper = old?.querySelector('.leaflet-popup-content-wrapper');

          const bg = wrapper
            ? getComputedStyle(wrapper).backgroundColor
            : 'var(--ky-terrain-color-4)';

          const fg = old
            ? getComputedStyle(old).color
            : 'var(--ky-terrain-color-5)';

          line.closePopup();
          line.unbindPopup();

          const container = map.getContainer();
          const floating = document.createElement('div');

          floating.style.cssText =
            'position:absolute;z-index:10000;' +
            'width:min(350px,calc(100% - 16px));' +
            'max-height:calc(100% - 16px);' +
            'display:none;flex-direction:column;' +
            'border:1px solid var(--ky-terrain-color-6);border-radius:10px;' +
            'box-shadow:0 4px 20px var(--ky-terrain-color-7);' +
            'box-sizing:border-box;font-size:13px;' +
            'overflow:hidden;';

          floating.style.backgroundColor = bg;
          floating.style.color = fg;

          const header = document.createElement('div');

          header.style.cssText =
            'display:flex;align-items:center;' +
            'justify-content:space-between;' +
            'padding:10px 12px;gap:10px;' +
            'border-bottom:1px solid var(--ky-terrain-color-6);' +
            'cursor:grab;touch-action:none;' +
            'user-select:none;font-weight:bold;';

          header.innerHTML =
            '<span>KYFromAbove Terrain Profile</span>';

          const close = document.createElement('button');
          close.textContent = '×';
          close.title = 'Close profile';
          close.style.cssText =
            'background:transparent;border:none;' +
            'color:inherit;font-size:24px;cursor:pointer;';

          header.appendChild(close);

          const body = document.createElement('div');

          body.style.cssText =
            'padding:10px 12px;overflow:auto;min-height:0;';

          body.innerHTML = content;
          // KY_MODEL_NOTE
          const modelNote = document.createElement('details');

          modelNote.style.cssText =
            'font-size:11px;line-height:1.5;' +
            'margin-top:12px;padding-top:8px;' +
            'border-top:1px solid var(--ky-terrain-color-6);';

          modelNote.innerHTML = `
            <summary style="cursor:pointer;font-weight:600">
              About this analysis
            </summary>
            <p><b>Elevation:</b> KYFromAbove 2-ft bare-earth DEM.</p>
            <p><b>Sample spacing:</b> Approximately
              ${Math.round(km*3280.84/(elev.length-1))} ft.</p>
            <p><b>Earth curvature:</b> 4/3 effective Earth radius,
              accounting for assumed atmospheric refraction.</p>
            <p><b>Antenna heights:</b> Feet above ground level.</p>
            <p><b>Fresnel zone:</b> Full first zone and
              60% clearance boundary.</p>
            <p><b>Limitations:</b> Trees, buildings and varying
              atmospheric conditions are not modeled.
              Clear line of sight does not guarantee communication.</p>
          `;

          body.appendChild(modelNote);

          if (body.firstElementChild) {
            body.firstElementChild.style.width = '100%';
            body.firstElementChild.style.maxWidth = 'none';
          }

          const duplicateTitle = body.querySelector('b');

          if (duplicateTitle &&
              duplicateTitle.textContent === 'KYFromAbove Terrain Profile') {
            const br = duplicateTitle.nextElementSibling;
            duplicateTitle.remove();
            if (br?.tagName === 'BR') br.remove();
          }

          floating.appendChild(header);
          floating.appendChild(body);
          container.appendChild(floating);

          L.DomEvent.disableClickPropagation(floating);
          L.DomEvent.disableScrollPropagation(floating);

          let left = null;
          let top = container.id === "liveMap" ? getLiveInsets().top : 60;
          let drag = null;

          function movePanel(x,y) {
            left = Math.max(8,Math.min(x,
              container.clientWidth - floating.offsetWidth - 8
            ));

            // KY_SAFE_PANEL_POSITION
            const safe = getLiveInsets();

            floating.style.maxHeight = Math.max(
              80,container.clientHeight-safe.top-safe.bottom
            )+'px';

            top = Math.max(safe.top,Math.min(y,
              container.clientHeight-floating.offsetHeight-safe.bottom
            ));

            floating.style.left = left + 'px';
            floating.style.top = top + 'px';
          }

          function hideFloating() {
            floating.style.display = 'none';
          }

          function showFloating() {
            floating.style.display = 'flex';
            if (left === null) left = window.innerWidth >= 768 ? Math.max(8,container.clientWidth-floating.offsetWidth-70) : 12;
            movePanel(left,top);
            wireProfile();
          }

          header.onpointerdown = e => {
            if (close.contains(e.target)) return;

            e.preventDefault();
            e.stopPropagation();

            drag = {
              id:e.pointerId,
              x:e.clientX-left,
              y:e.clientY-top
            };

            header.setPointerCapture(e.pointerId);
            header.style.cursor = 'grabbing';
          };

          header.onpointermove = e => {
            if (!drag || drag.id !== e.pointerId) return;
            movePanel(e.clientX-drag.x,e.clientY-drag.y);
          };

          header.onpointerup =
          header.onpointercancel = () => {
            drag = null;
            header.style.cursor = 'grab';
          };

          close.onclick = hideFloating;

          function onResize() {
            if (floating.style.display !== 'none')
              movePanel(left,top);
          }

          map.on('resize',onResize);
          map.on("kyTerrainLayout",onResize);

          line.on('remove',() => {
            floating.remove();
            map.off('resize',onResize);
            map.off("kyTerrainLayout",onResize);
          });
          // KY_VARIABLE_ANTENNAS

          const profileChart = body.querySelector('.mc-los-chart');
          const settings = document.createElement('div');

          settings.style.cssText =
            'display:grid;grid-template-columns:1fr 1fr;' +
            'gap:8px;margin:10px 0;';

          settings.innerHTML = `
            <label>Antenna A (ft)
              <input data-ky-a type="number" min="0" value="20">
            </label>
            <label>Antenna B (ft)
              <input data-ky-b type="number" min="0" value="20">
            </label>
          `;

          settings.querySelectorAll('input').forEach(input => {
            input.style.cssText =
              'display:block;width:100%;box-sizing:border-box;' +
              'margin-top:4px;padding:7px;border-radius:5px;' +
              'border:1px solid var(--ky-terrain-color-8);color:inherit;' +
              'background:var(--ky-terrain-color-9);font-size:16px;';
          });

          profileChart.before(settings);

          const inputA = settings.querySelector('[data-ky-a]');
          const inputB = settings.querySelector('[data-ky-b]');

          function recalculate() {
            const a = inputA.valueAsNumber;
            const b = inputB.valueAsNumber;

            if (!Number.isFinite(a) || !Number.isFinite(b) ||
                a < 0 || b < 0) return;

            const next = LOS.analyze({
              elevM:elev,
              distanceKm:km,
              antennaAM:a*0.3048,
              antennaBM:b*0.3048,
              freqMHz:915
            });

            if (!next) return;

            analysis = next;
            idx = analysis.worstIdx;

            if (obstruction) layer.removeLayer(obstruction);
            if (profileMarker) layer.removeLayer(profileMarker);

            obstruction = null;
            profileMarker = null;

            if (idx >= 0 && locs[idx] && analysis.clearance < 1) {
              const blocked = analysis.clearance < 0;

              obstruction = L.circleMarker(locs[idx],{
                pane:'markerPane',
                radius:10,
                color:'var(--ky-terrain-color-1)',
                weight:2,
                fillColor:blocked?'var(--ky-terrain-color-2)':'var(--ky-terrain-color-3)',
                fillOpacity:1
              }).bindTooltip(
                blocked?'Terrain obstruction':'Fresnel obstruction'
              ).addTo(layer);
            }

            profileChart.innerHTML = renderTerrain(analysis);

            wireProfile();
            onResize();
          }

          inputA.addEventListener('input',recalculate);
          inputB.addEventListener('input',recalculate);

          // KY_PANEL_RESIZE

          floating.style.maxWidth = 'calc(100% - 16px)';
          body.style.flex = '1 1 auto';
          body.style.paddingBottom = '24px';
          header.style.flexShrink = '0';

          function addResizeGrip(side) {
            const grip = document.createElement('button');

            grip.title = 'Drag to resize';
            grip.setAttribute('aria-label','Resize terrain profile');

            grip.style.cssText =
              'position:absolute;bottom:2px;width:24px;height:24px;' +
              'background:transparent;border:0;color:inherit;' +
              'touch-action:none;cursor:' +
              (side==='left'?'nesw-resize':'nwse-resize');

            grip.style[side] = '2px';

            grip.innerHTML =
              '<svg width="18" height="18" viewBox="0 0 20 20"' +
              ' stroke="currentColor" stroke-width="1.5">' +
              '<path d="M5 18L18 5M11 18L18 11M16 18L18 16"/>' +
              '</svg>';

            if (side==='left')
              grip.firstElementChild.style.transform='scaleX(-1)';

            let start = null;

            grip.onpointerdown = e => {
              e.preventDefault();
              e.stopPropagation();

              start = {
                id:e.pointerId,
                x:e.clientX,
                y:e.clientY,
                w:floating.offsetWidth,
                h:floating.offsetHeight,
                left:left,
                top:top
              };

              grip.setPointerCapture(e.pointerId);
            };

            grip.onpointermove = e => {
              if (!start || start.id!==e.pointerId) return;

              const dx=e.clientX-start.x;
              const dy=e.clientY-start.y;
              const safe=getLiveInsets();

              const maxW=Math.max(80,side==='left'
                ? start.left+start.w-8
                : container.clientWidth-start.left-8);

              const maxH=Math.max(80,
                container.clientHeight-safe.bottom-start.top);

              const w=Math.max(Math.min(250,maxW),
                Math.min(maxW,start.w+(side==='left'?-dx:dx)));

              const h=Math.max(Math.min(220,maxH),
                Math.min(maxH,start.h+dy));

              floating.style.width=w+'px';
              floating.style.height=h+'px';

              movePanel(
                side==='left'?start.left+start.w-w:start.left,
                start.top
              );
            };

            grip.onpointerup = grip.onpointercancel = () => {
              start=null;
            };

            floating.appendChild(grip);
          }

          addResizeGrip('left');
          addResizeGrip('right');
          function wireProfile() {
            const el = floating;
            if (!el) return;

            const svg = el.querySelector('.mc-los-chart svg');
            if (!svg) return;

            if (!svg.hasAttribute('data-ky-imperial')) {
              svg.querySelectorAll('text').forEach(text => {
                const m = text.textContent.trim().match(
                  /^(-?[\d.]+)\s*(km|m)$/
                );
                if (!m) return;

                const value = Number(m[1]);

                text.textContent = m[2] === 'km'
                  ? Number((value * 0.621371).toFixed(
                      km >= 2 ? 1 : km >= 0.2 ? 2 : 3
                    )) + ' mi'
                  : Math.round(value * 3.28084) + ' ft';
              });

              svg.setAttribute('data-ky-imperial','1');
            }

            svg.style.touchAction = 'none';
            svg.style.cursor = 'crosshair';

            let info = el.querySelector('[data-ky-readout]');

            if (!info) {
              info = document.createElement('div');
              info.setAttribute('data-ky-readout','');
              info.style.fontSize = '12px';
              info.textContent = 'Touch or drag along profile';
              svg.parentElement.appendChild(info);

              if (obstruction) {
                const button = document.createElement('button');
                button.textContent = 'Show obstruction on map';

                button.style.cssText =
                  'margin-top:8px;padding:8px;' +
                  'border:1px solid var(--ky-terrain-color-8);border-radius:5px;' +
                  'background:var(--ky-terrain-color-10);color:var(--ky-terrain-panel-text);cursor:pointer;';

                button.onclick = e => {
                  e.stopPropagation();
                  hideFloating();
                  map.panTo(locs[idx]);
                  obstruction.openTooltip();
                };

                svg.parentElement.appendChild(button);
              }
            }

            function trace(e) {
              const matrix = svg.getScreenCTM();
              if (!matrix) return;

              const p = svg.createSVGPoint();
              p.x = e.clientX;
              p.y = e.clientY;

              const pos = p.matrixTransform(matrix.inverse());
              const plot = LOS.PLOT;
              const width = plot.W - plot.ML - plot.MR;

              const t = Math.max(0,Math.min(1,
                (pos.x - plot.ML) / width
              ));

              const i = Math.round(t * (elev.length - 1));

              if (!profileMarker) {
                profileMarker = L.circleMarker(locs[i], {
                  pane: 'markerPane',
                  radius: 6,
                  color: 'var(--ky-terrain-color-1)',
                  weight: 2,
                  fillColor: 'var(--ky-terrain-color-0)',
                  fillOpacity: 1,
                  interactive: false
                }).addTo(layer);
              }

              profileMarker.setLatLng(locs[i]);

              const cx = plot.ML +
                i / (elev.length - 1) * width;

              const cursor = svg.querySelector('.mc-los-cursor');

              if (cursor) {
                cursor.setAttribute('x1',cx);
                cursor.setAttribute('x2',cx);
                cursor.setAttribute('visibility','visible');
              }

              info.textContent =
                (km * 0.621371 * i / (elev.length - 1)).toFixed(3)
                + ' mi | Elevation: '
                + Math.round(elev[i] * 3.28084) + ' ft';
            }

            svg.onpointerdown = trace;
            svg.onpointermove = trace;
          }

          line.on("click",showFloating);
          showFloating();

        } catch(err) {
          if (job === generation)
            line.setPopupContent('Elevation error: '+LOS.esc(err.message));
        } finally {
          if (job === generation) setState("Terrain",false);
        }
      });

      return div;
    };

    control.addTo(map);
  }
  setInterval(() => {
    attach(window.__mc_map);
    liveMaps.forEach(attach);
  },1000);
})();
