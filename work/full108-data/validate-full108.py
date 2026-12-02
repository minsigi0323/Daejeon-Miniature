#!/usr/bin/env python3
"""Independent geometry/source checks for the retained full-route snapshot."""
import json,math,pathlib,sys
import argparse
parser=argparse.ArgumentParser();parser.add_argument('--vendor',default='/private/tmp/bus108-full108-vendor');args=parser.parse_args()
sys.path.insert(0,args.vendor)
from shapely.geometry import LineString,Point,Polygon
from shapely.strtree import STRtree
HERE=pathlib.Path(__file__).resolve().parent
DIST=HERE.parent/'bus108/dist'
p=json.loads((DIST/'data/geographic-data.json').read_text());source=json.loads((HERE/'route108-full.geojson').read_text());factor=math.pi/180*6371008.8;cos=math.cos(math.radians(p['origin'][1]))
def local(q):return [(q[0]-p['origin'][0])*factor*cos,(q[1]-p['origin'][1])*factor]
source_lines=[LineString([local(q)for q in f['geometry']['coordinates']])for f in source['features']];tree=STRtree(source_lines)
exclude={'footway','path','steps','pedestrian','cycleway','track','corridor','elevator','construction','proposed'}
roads=[LineString(r['points'])for r in p['features']['roads']if r['tags'].get('highway')not in exclude and len(r['points'])>=2];roadtree=STRtree(roads)
report={'directions':[],'sourceCoverage':p['counts']}
for direction,endpoint,count in zip(p['route']['directions'],['getBusRouteUpRun.json','getBusRouteDownRun.json'],[45,43]):
 original=json.loads((HERE/endpoint).read_text());assert len(direction['stops'])==count
 assert [s['name']for s in direction['stops']]==[s['busstopNm']for s in original]
 assert [s['officialSequence']for s in direction['stops']]==[s['busstopSeq']for s in original]
 for s,o in zip(direction['stops'],original):
  assert math.dist(s['point'],local([o['gpsLong'],o['gpsLati']]))<.001
  assert s['centerlineOffsetMeters']<30
 assert direction['stops'][0]['distance']==0
 assert abs(direction['stops'][-1]['distance']-direction['length'])<.001
 assert all(a['distance']<b['distance']for a,b in zip(direction['stops'],direction['stops'][1:]))
 route=LineString(direction['points']);assert abs(route.length-direction['length'])<.001
 error=max(Point(q).distance(source_lines[tree.nearest(Point(q))])for q in direction['points']);assert error<.002,error
 samples=[]
 for i in range(math.ceil(route.length/25)+1):
  d=min(route.length,i*25);q=route.interpolate(d);err=q.distance(roads[roadtree.nearest(q)]);samples.append((err,d))
 maximum=max(samples)
 report['directions'].append(dict(id=direction['id'],meters=route.length,stops=count,sourceVertexMaxErrorMeters=error,roadSampleCount=len(samples),roadMedianErrorMeters=sorted(x[0]for x in samples)[len(samples)//2],maxRoadErrorMeters=maximum[0],maxRoadErrorAtMeters=maximum[1],roadCoverageWithin35m=sum(x[0]<=35for x in samples)/len(samples)))
 assert maximum[0]<80,maximum
assert len(p['features']['trafficSignals'])==39
assert sum(s['kind']=='crossing'for s in p['features']['points'])==536
for k in ['roads','buildings','areas','points']:assert p['counts'][k]==len(p['features'][k])
js=(DIST/'geographic-data.js').read_text();assert json.loads(js[js.index('=')+1:].strip().rstrip(';'))==p
report['passed']=True
(HERE/'validation-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
