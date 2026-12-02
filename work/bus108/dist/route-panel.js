/* Route overview and attribution drawn from the same meter-based geometry as the world. */
(function (global) {
  'use strict';
  function draw(canvas, data, distance) {
    const context = canvas.getContext('2d'), width = 760, height = 520;
    canvas.width = width; canvas.height = height;
    const route = data.route.points;
    const xs = route.map(p => p[0]), ys = route.map(p => p[1]);
    const bounds = [Math.min(...xs) - 100, Math.min(...ys) - 100, Math.max(...xs) + 100, Math.max(...ys) + 100];
    const scale = Math.min((width - 62) / (bounds[2] - bounds[0]), (height - 62) / (bounds[3] - bounds[1]));
    const cx = (bounds[0] + bounds[2]) / 2, cy = (bounds[1] + bounds[3]) / 2;
    const pixel = p => [width / 2 + (p[0] - cx) * scale, height / 2 - (p[1] - cy) * scale];
    context.fillStyle = '#e5e5cf'; context.fillRect(0, 0, width, height);
    function line(points, color, size, close) {
      if (!points || points.length < 2) return;
      context.beginPath(); points.forEach((p, i) => { const q = pixel(p); i ? context.lineTo(...q) : context.moveTo(...q); });
      if (close) { context.closePath(); context.fillStyle = color; context.fill(); } else { context.strokeStyle = color; context.lineWidth = size; context.lineJoin = 'round'; context.lineCap = 'round'; context.stroke(); }
    }
    for (const area of data.features.areas || []) for (const ring of area.rings || []) line(ring, area.kind === 'water' ? '#86b7b5' : area.kind === 'urban' ? '#cfcec2' : area.kind === 'farmland' ? '#c3bb93' : '#b7ca9e', 0, true);
    for (const building of data.features.buildings || []) if (building.rings && building.rings[0]) line(building.rings[0], '#c4c3b1', 0, true);
    for (const road of data.features.roads || []) if (!['footway', 'path', 'cycleway', 'steps'].includes(road.tags && road.tags.highway)) line(road.points, '#f9f4dd', Math.max(2, (road.width || 6) * scale), false);
    line(route, '#fff6cc', 9, false); line(route, '#386b5e', 5, false);
    context.font = '600 19px system-ui'; context.textBaseline = 'middle';
    data.route.stops.forEach((stop, index) => {
      const p = pixel(stop.point); context.beginPath(); context.arc(p[0], p[1], 7, 0, Math.PI * 2); context.fillStyle = '#f5d488'; context.fill(); context.strokeStyle = '#36594c'; context.lineWidth = 2; context.stroke();
      const closestStop=data.route.stops.reduce((best,item,i)=>Math.abs(item.distance-distance)<Math.abs(data.route.stops[best].distance-distance)?i:best,0);if(data.route.stops.length>10&&index!==0&&index!==data.route.stops.length-1&&Math.abs(index-closestStop)>1&&index%8!==0)return;
      const right = p[0] < width * .6; context.textAlign = right ? 'left' : 'right';
      context.strokeStyle = '#f0efdd'; context.lineWidth = 5; context.strokeText(stop.name, p[0] + (right ? 13 : -13), p[1] + (index % 2 ? 13 : -11)); context.fillStyle = '#284e43'; context.fillText(stop.name, p[0] + (right ? 13 : -13), p[1] + (index % 2 ? 13 : -11));
    });
    let passed = 0, current = route[0];
    for (let i = 1; i < route.length; i++) { const length = Math.hypot(route[i][0] - route[i-1][0], route[i][1] - route[i-1][1]); if (passed + length >= distance) { const ratio = length ? Math.max(0, (distance - passed) / length) : 0; current = [route[i-1][0] + (route[i][0] - route[i-1][0]) * ratio, route[i-1][1] + (route[i][1] - route[i-1][1]) * ratio]; break; } passed += length; current = route[i]; }
    const here = pixel(current); context.beginPath(); context.arc(here[0], here[1], 10, 0, Math.PI * 2); context.fillStyle = '#d58a53'; context.fill(); context.strokeStyle = '#fff4d7'; context.lineWidth = 3; context.stroke();
    context.textAlign = 'right'; context.font = '16px system-ui'; context.fillStyle = '#526959'; context.fillText('북쪽 ↑', width - 20, 24);
  }
  global.Bus108RoutePanel = { draw };
})(window);
