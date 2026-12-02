#!/usr/bin/env python3
"""Reproduce the full 108 snapshot from retained official CSV/BIS/OSM sources.

Install Shapely in an isolated directory and pass --vendor when clipping OSM.
The route vertices are official 2026-11-02 road-link geometry; stop order and
positions are the public Daejeon Traffic Information Center response, 2026-12-03.
No API keys, live vehicle identities or invented stops are shipped.
"""
import argparse, collections, datetime, gzip, hashlib, json, math, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK = HERE.parent
DIST = WORK / 'bus108/dist'
ORIGIN = [127.3525, 36.3615]
FACTOR = math.pi / 180 * 6371008.8
COS = math.cos(math.radians(ORIGIN[1]))


def local(p):
    return [(p[0] - ORIGIN[0]) * FACTOR * COS, (p[1] - ORIGIN[1]) * FACTOR]


def rounded(p):
    return [round(p[0], 3), round(p[1], 3)]


def cumulative(points):
    result = [0.0]
    for a, b in zip(points, points[1:]):
        result.append(result[-1] + math.dist(a, b))
    return result


def project(point, points, ds, minimum=0):
    best = None
    for i, (a, b) in enumerate(zip(points, points[1:])):
        if ds[i + 1] < minimum:
            continue
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
        q = [a[0] + t * dx, a[1] + t * dy]
        value = (math.dist(point, q), ds[i] + t * (ds[i + 1] - ds[i]), q)
        if best is None or value[0] < best[0]:
            best = value
    return best


def interpolate(points, ds, distance):
    for i, (a, b) in enumerate(zip(points, points[1:])):
        if ds[i] <= distance <= ds[i + 1]:
            t = (distance - ds[i]) / (ds[i + 1] - ds[i] or 1)
            return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
    return points[-1]


def make_direction(identifier, label, features, stops):
    points, gaps = [], []
    for f in features:
        line = [local(p) for p in f['geometry']['coordinates']]
        if points:
            gaps.append({'beforeLink': f['properties']['linkSequence'], 'meters': round(math.dist(points[-1], line[0]), 3)})
        for p in line:
            if not points or math.dist(points[-1], p) > .001:
                points.append(p)
    ds = cumulative(points)
    prepared, minimum = [], 0
    for s in stops:
        point = local([s['gpsLong'], s['gpsLati']])
        error, distance, nearest = project(point, points, ds, minimum - 10)
        assert error < 30, (identifier, s['busstopNm'], error)
        assert distance + .1 >= minimum, (identifier, s['busstopNm'], 'nonmonotonic')
        minimum = distance
        stopid = s['busstopId'] if s['busstopId'] != 'none' else 'node/' + s['busNodeId']
        prepared.append(dict(id=stopid, officialStopId=s['busstopId'], nodeId=s['busNodeId'], officialSequence=s['busstopSeq'],
            name=s['busstopNm'], distance=distance, point=rounded(point), routePoint=rounded(nearest),
            pointWgs84=[s['gpsLong'], s['gpsLati']], centerlineOffsetMeters=round(error, 3), sourceId='daejeon-bis-stops'))
    start, end = prepared[0]['distance'], prepared[-1]['distance']
    clipped = [interpolate(points, ds, start)] + [p for p, d in zip(points, ds) if start < d < end] + [interpolate(points, ds, end)]
    clipped = [rounded(p) for p in clipped]
    actual_length = cumulative(clipped)[-1]
    for s in prepared:
        s['distance'] = round(max(0, min(actual_length, s['distance'] - start)), 3)
    prepared[0]['distance'] = 0
    prepared[-1]['distance'] = actual_length
    return dict(id=identifier, name=label, direction=label, points=clipped, length=actual_length, stops=prepared,
        sourceId='official-route-links-20261102', sourceLinkSequences=[f['properties']['linkSequence'] for f in features],
        joinGaps=gaps, terminalPolicy='Begin and end at the official terminal stop projected to this direction. Depot/terminal overshoot removed.')


def routes():
    original_path = HERE / 'route108-full.geojson'
    if not original_path.exists():
        original_path = WORK / 'realcity-data/route/route108-full.geojson'
    original = json.loads(original_path.read_text())['features']
    outbound = json.loads((HERE / 'getBusRouteUpRun.json').read_text())
    inbound = json.loads((HERE / 'getBusRouteDownRun.json').read_text())
    assert len(original) == 105 and len(outbound) == 45 and len(inbound) == 43
    directions = [make_direction('outbound', '낭월공영차고지 → 충대농대', original[:54], outbound),
                  make_direction('inbound', '충대농대 → 낭월공영차고지', original[54:], inbound)]
    return directions


def number(v):
    m = re.search(r'-?\d+(?:\.\d+)?', str(v or ''))
    return float(m.group()) if m else None


def make_geography(directions, vendor):
    if vendor:
        sys.path.insert(0, vendor)
    from shapely.geometry import LineString, Point, Polygon, MultiPolygon, mapping
    from shapely.ops import unary_union, polygonize
    from shapely.validation import make_valid
    raw_path = HERE / 'osm-fullcorridor.json'
    raw = json.loads(raw_path.read_bytes() if raw_path.exists() else gzip.decompress((HERE / 'osm-fullcorridor.json.gz').read_bytes()))
    corridor = unary_union([LineString(d['points']).buffer(260, quad_segs=4) for d in directions])
    output = {'roads': [], 'buildings': [], 'areas': [], 'points': [], 'trafficSignals': []}
    warnings, relation_members = [], set()

    def polygons(geom):
        if geom.geom_type == 'Polygon':
            return [geom]
        if hasattr(geom, 'geoms'):
            return [p for g in geom.geoms for p in polygons(g)]
        return []

    def lines(geom):
        if geom.geom_type == 'LineString':
            return [geom]
        if hasattr(geom, 'geoms'):
            return [p for g in geom.geoms for p in lines(g)]
        return []

    def add(e, geometry, kind):
        tags = dict(e.get('tags', {}))
        tags.update(osmType=e['type'], osmId=e['id'], source='OpenStreetMap', kind=kind)
        if not geometry.is_valid:
            geometry = make_valid(geometry)
        clipped = geometry.intersection(corridor)
        if clipped.is_empty:
            return
        tags['geometryClippedToCorridorBounds'] = not clipped.equals(geometry)
        identifier = e['type'] + '/' + str(e['id'])
        if kind == 'road':
            w, lanes = number(tags.get('width')), number(tags.get('lanes'))
            if w and w > 0:
                basis, estimated = 'osm-width', False
            elif lanes and lanes > 0:
                w, basis, estimated = round(lanes * 3.25, 2), 'osm-lanes-times-3.25m', True
            else:
                w = {'motorway': 18, 'motorway_link': 7, 'trunk': 20, 'primary': 22, 'primary_link': 7, 'secondary': 16, 'secondary_link': 7,
                     'tertiary': 11, 'tertiary_link': 6, 'residential': 6, 'living_street': 4.5, 'service': 4, 'footway': 2, 'path': 1.7,
                     'cycleway': 2.5, 'steps': 1.8, 'pedestrian': 5, 'track': 3, 'corridor': 2}.get(tags.get('highway'), 5)
                basis, estimated = 'generic-road-class-estimate', True
            tags.update(renderWidth=w, widthBasis=basis, widthIsEstimated=estimated)
            for i, g in enumerate(lines(clipped)):
                if g.length < .1:
                    continue
                output['roads'].append(dict(id=identifier + ('-part-' + str(i) if i else ''), tags=tags,
                    points=[rounded(p) for p in g.simplify(.15).coords], width=w))
        elif kind in ('building', 'area'):
            for i, g in enumerate(polygons(clipped)):
                if g.area < 1:
                    continue
                rings = [[rounded(p) for p in g.exterior.coords]] + [[rounded(p) for p in ring.coords] for ring in g.interiors]
                item = dict(id=identifier + ('-part-' + str(i) if i else ''), tags=tags, rings=rings)
                if kind == 'building':
                    h, levels = number(tags.get('height')), number(tags.get('building:levels'))
                    if h and h > 0:
                        basis, estimated = 'osm-height', False
                    elif levels and levels > 0:
                        h, basis, estimated = round(levels * 3.1, 2), 'osm-levels-times-3.1m', True
                    else:
                        h = {'apartments': 45, 'university': 13, 'school': 12, 'commercial': 12, 'residential': 7,
                             'greenhouse': 3, 'shed': 3, 'roof': 4, 'warehouse': 6, 'dormitory': 18, 'church': 13}.get(tags.get('building'), 9)
                        basis, estimated = 'generic-building-type-estimate', True
                    tags.update(renderHeight=h, heightBasis=basis, heightIsEstimated=estimated)
                    item.update(height=h, heightSource=basis, heightIsEstimated=estimated)
                    output['buildings'].append(item)
                else:
                    area_kind = ('water' if tags.get('natural') == 'water' or tags.get('water') else
                                 'park' if tags.get('leisure') in ('park', 'garden', 'recreation_ground') or tags.get('landuse') in ('forest', 'recreation_ground') else
                                 'urban' if tags.get('landuse') in ('residential', 'commercial', 'retail', 'industrial', 'religious', 'farmyard') else
                                 'pitch' if tags.get('leisure') in ('pitch', 'playground', 'bandstand') else 'farmland' if tags.get('landuse') == 'farmland' else 'grass')
                    item['kind'] = area_kind
                    output['areas'].append(item)

    for e in raw['elements']:
        if e['type'] != 'relation':
            continue
        members = e.get('members', [])
        outers, inners = [], []
        for m in members:
            g = m.get('geometry', [])
            if m.get('type') == 'way' and len(g) >= 2:
                line = LineString([local([p['lon'], p['lat']]) for p in g if p])
                (inners if m.get('role') == 'inner' else outers).append(line)
        try:
            polygons_out = list(polygonize(unary_union(outers)))
            polygons_in = list(polygonize(unary_union(inners))) if inners else []
            if not polygons_out:
                warnings.append('unclosed relation/' + str(e['id']))
                continue
            area = unary_union(polygons_out)
            if polygons_in:
                area = area.difference(unary_union(polygons_in))
            add(e, area, 'area')
            relation_members.update(m['ref'] for m in members if m.get('type') == 'way')
        except Exception as error:
            warnings.append('relation/' + str(e['id']) + ': ' + str(error))
    for e in raw['elements']:
        tags = e.get('tags', {})
        if e['type'] == 'node':
            if tags.get('highway') == 'traffic_signals':
                kind = 'traffic_signal'
            elif tags.get('highway') == 'crossing':
                kind = 'crossing'
            elif tags.get('natural') == 'tree':
                kind = 'tree'
            else:
                continue
            pt = local([e['lon'], e['lat']])
            if not corridor.covers(Point(pt)):
                continue
            item = dict(id='node/' + str(e['id']), tags=dict(tags, osmType='node', osmId=e['id'], source='OpenStreetMap', kind=kind), kind=kind, point=rounded(pt))
            output['points'].append(item)
            if kind == 'traffic_signal':
                output['trafficSignals'].append(item)
        elif e['type'] == 'way':
            points = [local([p['lon'], p['lat']]) for p in e.get('geometry', []) if p]
            if len(points) < 2:
                continue
            if 'building' in tags and len(points) >= 4 and points[0] == points[-1]:
                add(e, Polygon(points), 'building')
            elif 'highway' in tags:
                add(e, LineString(points), 'road')
            elif e['id'] not in relation_members and len(points) >= 4 and points[0] == points[-1]:
                add(e, Polygon(points), 'area')
    return output, dict(osmDataTimestamp=raw.get('osm3s', {}).get('timestamp_osm_base'), corridorRadiusMeters=260,
        downloadMethod=raw.get('generator'), featureCounts={k: len(v) for k, v in output.items()}, warnings=warnings,
        geometryProcessing='Source geometry projected to local metres and intersected with a 260m buffer of both official route directions. Roads simplified by at most 0.15m.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--vendor')
    parser.add_argument('--route-only', action='store_true')
    args = parser.parse_args()
    directions = routes()
    (HERE / 'route-directions.json').write_text(json.dumps(directions, ensure_ascii=False, indent=2))
    if args.route_only:
        print(json.dumps([dict(id=d['id'], length=d['length'], points=len(d['points']), stops=len(d['stops'])) for d in directions], ensure_ascii=False))
        return
    features, geo_meta = make_geography(directions, args.vendor)
    old_js = (DIST / 'geographic-data.js').read_text()
    seed = json.loads(old_js[old_js.index('=') + 1:].strip().rstrip(';'))
    seed.update(version=2, title='108 · 낭월공영차고지 ↔ 충대농대 전 구간', route=dict(directions[0], directions=directions),
        features=features, counts={k: len(v) for k, v in features.items()}, buildingHeightCounts=dict(collections.Counter(b['heightSource'] for b in features['buildings'])),
        reproduction={'routeSource': 'work/full108-data/prepare-full108.py', 'routeShapeSource': 'work/realcity-data/route/route108-full.geojson',
            'stopSource': 'https://traffic.daejeon.go.kr/bus/busInfo', 'scenerySource': 'work/full108-data/osm-fullcorridor.json'})
    seed['sources'] = [
        dict(name='대전광역시 시내버스 노선별 경로 좌표', url='https://www.data.go.kr/data/15178240/fileData.do', sourceDate='2026-11-02', license='이용허락범위 제한 없음'),
        dict(name='대전교통정보센터 108번 양방향 경유 정류장', url='https://traffic.daejeon.go.kr/bus/busInfo', retrievedDate='2026-12-03', routeCd='30300043', officialSequenceGaps=[2,46]),
        dict(name='OpenStreetMap', url='https://www.openstreetmap.org/copyright', snapshot=geo_meta['osmDataTimestamp'], license='ODbL-1.0', licenseUrl='https://opendatacommons.org/licenses/odbl/1-0/', attribution='© OpenStreetMap contributors')
    ]
    seed['limitations'] = [
        '노선 형상은 2026-11-02 대전광역시 도로 링크 105개 원자료이며, 차로별 측량선이 아닙니다. 버스 주행 위치는 도로·진행방향을 별도로 확인해 결정합니다.',
        '정류장 순서·위치는 2026-12-03 대전교통정보센터 공개 응답입니다. 공식 응답의 순번 2·46은 비어 있어 임의 정류장을 만들지 않았습니다. 방면별 45곳·43곳입니다.',
        '도로 링크 사이에는 최대 38.72m의 간격이 있습니다. 실제 두 끝점을 직선 연결한 구간은 정밀 교차로 주행선이 아닙니다.',
        '정류장 distance는 공식 위치를 해당 방향 경로에 투영한 누적거리이며 실제 GPS와 routePoint를 별도로 보존합니다. 최대 투영 오차는 19.38m입니다.',
        'OpenStreetMap 도로·건물·횡단보도·신호 자료는 기여자 지도이며 누락될 수 있습니다. 도로 폭은 명시 width 우선, 차로수 또는 도로종별로 추정합니다.',
        '건물 높이는 명시 height 이외에는 층수 또는 건물종별 추정입니다. 외벽·간판·겨울색과 승강장 모양은 미술 표현입니다.',
        '교통신호의 운영 주기는 시뮬레이션이며 실제 대전 신호 제어·실시간 교통량·실시간 버스 운행과 연동되지 않습니다.',
        '지면은 평면으로 표현합니다. 보존된 DEM 참조 자료는 도로·건물 배치의 높이 측량에 사용하지 않습니다.'
    ]
    raw_path = HERE / 'osm-fullcorridor.json'
    raw_bytes = raw_path.read_bytes() if raw_path.exists() else gzip.decompress((HERE / 'osm-fullcorridor.json.gz').read_bytes())
    provenance = dict(retrievedDate='2026-12-03', shapeSource=seed['sources'][0], stopSource=seed['sources'][1], geography=geo_meta,
        directions=[dict(id=d['id'], name=d['name'], lengthMeters=d['length'], pointCount=len(d['points']), stopCount=len(d['stops']), sourceLinkSequences=d['sourceLinkSequences'], joinGaps=d['joinGaps']) for d in directions],
        retainedFiles={p.name: dict(bytes=p.stat().st_size, sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in [HERE/'getBusRouteUpRun.json', HERE/'getBusRouteDownRun.json']})
    provenance['retainedFiles']['osm-fullcorridor.json'] = dict(bytes=len(raw_bytes), sha256=hashlib.sha256(raw_bytes).hexdigest(), compressedSnapshot='osm-fullcorridor.json.gz')
    encoded = json.dumps(seed, ensure_ascii=False, separators=(',', ':'))
    (DIST / 'geographic-data.js').write_text('/* Full official route snapshot; © OpenStreetMap contributors, ODbL-1.0. Sources and limitations below. */\nwindow.Bus108GeographicData=' + encoded.replace('</script', '<\\/script') + ';\n')
    # Replace an iCloud placeholder inode instead of trying to hydrate it.
    for name, value in [('geographic-data.json', encoded), ('source-provenance.json', json.dumps(provenance, ensure_ascii=False, indent=2))]:
        dest = DIST / 'data' / name
        temp = dest.with_suffix(dest.suffix + '.new')
        temp.write_text(value)
        temp.replace(dest)
    (DIST / 'data/README.txt').write_text('실제 108번 양방향 전 구간 좌표 스냅샷입니다. 실시간 운행 안내가 아닙니다.\n경로: 대전광역시 2026-11-02 도로 링크. 정류장: 대전교통정보센터 2026-12-03 공개 응답, 낭월→충대농대45곳·역방향43곳.\n도로·건물·공원·신호·횡단보도: © OpenStreetMap contributors, ODbL-1.0 https://www.openstreetmap.org/copyright\n실제 신호 운영 주기·정밀 차로 폭·건물 외벽 자료를 제공하는 데이터는 아닙니다.\n전체 출처와 가공 한계는 geographic-data.json 및 source-provenance.json에 있습니다.\n')
    (HERE / 'provenance.json').write_text(json.dumps(provenance, ensure_ascii=False, indent=2))
    print(json.dumps(dict(directions=provenance['directions'], features=seed['counts'], bytes=len(encoded.encode())), ensure_ascii=False))


if __name__ == '__main__':
    main()
