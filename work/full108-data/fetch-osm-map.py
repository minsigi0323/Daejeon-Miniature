"""Download public OSM map rectangles along route 108 (two bounded readers).
Public OSM API returns complete ways and their nodes, including near bbox edges.
Raw contributor metadata is not copied into the derived application data.
"""
import concurrent.futures,datetime,gzip,json,math,pathlib,sys,time,urllib.request,xml.etree.ElementTree as ET
import argparse
parser=argparse.ArgumentParser();parser.add_argument('--vendor',default='/private/tmp/bus108-full108-vendor');args=parser.parse_args()
sys.path.insert(0,args.vendor)
from shapely.geometry import LineString,box
from shapely.ops import unary_union
HERE=pathlib.Path(__file__).resolve().parent
route=json.loads((HERE/'route-directions.json').read_text());R=6371008.8;F=math.pi/180*R;C=math.cos(math.radians(36.3615))
def wgs(p):return [127.3525+p[0]/(F*C),36.3615+p[1]/F]
paths=[LineString([wgs(p)for p in d['points']])for d in route];area=unary_union(paths).buffer(.0036)
step=.014;west,south=127.338,36.260;tiles=[]
for ix in range(11):
 for iy in range(9):
  b=(west+ix*step,south+iy*step,west+(ix+1)*step,south+(iy+1)*step)
  if box(*b).intersects(area):tiles.append((ix,iy,tuple(round(v,6)for v in b)))
print('OSM MAP TILES',len(tiles),flush=True)
def fetch(t):
 ix,iy,b=t;dest=HERE/f'osm-map-{ix}-{iy}.xml'
 if dest.exists():return dest
 url='https://api.openstreetmap.org/api/0.6/map?bbox='+','.join(map(str,b));req=urllib.request.Request(url,headers={'User-Agent':'DaejeonBus108Prototype/1.0 route geography','Accept-Encoding':'gzip'})
 for attempt in range(2):
  try:
   r=urllib.request.urlopen(req,timeout=50);data=r.read()
   if r.headers.get('Content-Encoding')=='gzip':data=gzip.decompress(data)
   assert data.startswith(b'<?xml'),data[:200];dest.write_bytes(data);print('map',ix,iy,len(data),flush=True);return dest
  except Exception as e:print('mapretry',ix,iy,attempt,type(e).__name__,str(e),flush=True)
 raise RuntimeError('Map download failed '+str(t))
with concurrent.futures.ThreadPoolExecutor(2)as executor:files=list(executor.map(fetch,tiles))
elements={}
for p in files:
 for e in ET.parse(p).getroot():
  if e.tag in ['node','way','relation']:elements[(e.tag,int(e.attrib['id']))]=e
# Fetch full geometry only for missing outer/inner members of local land/water relations.
relations=[e for (kind,ident),e in elements.items()if kind=='relation'and any(t.attrib.get('k')in ['natural','landuse','leisure']for t in e.findall('tag'))]
for e in relations:
 missing=[m for m in e.findall('member')if m.attrib.get('type')=='way'and ('way',int(m.attrib['ref']))not in elements]
 if not missing:continue
 ident=e.attrib['id'];dest=HERE/f'osm-relation-{ident}-full.xml'
 if not dest.exists():
  try:
   url='https://api.openstreetmap.org/api/0.6/relation/'+ident+'/full';r=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'DaejeonBus108Prototype/1.0 route geography'}),timeout=40);dest.write_bytes(r.read());print('relationfull',ident,dest.stat().st_size,flush=True)
  except Exception as error:print('relationskip',ident,str(error),flush=True);continue
 for part in ET.parse(dest).getroot():
  if part.tag in ['node','way','relation']:elements[(part.tag,int(part.attrib['id']))]=part
nodes={ident:{'lat':float(e.attrib['lat']),'lon':float(e.attrib['lon'])}for(kind,ident),e in elements.items()if kind=='node'}
ways={}
for(kind,ident),e in elements.items():
 if kind=='way':ways[ident]=[nodes[int(n.attrib['ref'])]for n in e.findall('nd')if int(n.attrib['ref'])in nodes]
result=[]
for(kind,ident),e in elements.items():
 tags={t.attrib['k']:t.attrib['v']for t in e.findall('tag')}
 if kind=='node':
  if not(tags.get('highway')in ['crossing','traffic_signals','bus_stop']or tags.get('natural')=='tree'):continue
  item=dict(type=kind,id=ident,tags=tags,**nodes[ident])
 elif kind=='way':
  if not any(k in tags for k in ['building','highway','waterway','natural','landuse','leisure']):continue
  item=dict(type=kind,id=ident,tags=tags,geometry=ways[ident])
 else:
  if not any(k in tags for k in ['natural','landuse','leisure']):continue
  members=[]
  for m in e.findall('member'):
   member=dict(type=m.attrib['type'],ref=int(m.attrib['ref']),role=m.attrib.get('role',''))
   if member['type']=='way'and member['ref']in ways:member['geometry']=ways[member['ref']]
   members.append(member)
  item=dict(type=kind,id=ident,tags=tags,members=members)
 result.append(item)
output=dict(version=.6,generator='OSM public map API route rectangles; no contributor personal metadata retained',osm3s=dict(timestamp_osm_base=datetime.datetime.now(datetime.timezone.utc).isoformat(),timestampMeaning='retrieval time; map API does not expose Overpass replication timestamp'),elements=result)
(HERE/'osm-fullcorridor.json').write_text(json.dumps(output,separators=(',',':')));(HERE/'osm-map-downloads.json').write_text(json.dumps(dict(source='https://api.openstreetmap.org/api/0.6/map',rectangles=tiles,rawFiles=[p.name for p in files],relationFullCount=len(relations)),indent=2));print('MAPMERGED',len(result),(HERE/'osm-fullcorridor.json').stat().st_size,flush=True)
