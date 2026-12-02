#!/usr/bin/env python3
"""Retain public official Daejeon route 108 stop order; no private API key."""
import urllib.request,json,pathlib
HERE=pathlib.Path(__file__).resolve().parent
BASE='https://traffic.daejeon.go.kr/web-service/api/v1/busInfo/'
HEADERS={'Content-Type':'application/json;charset=UTF-8','Origin':'https://traffic.daejeon.go.kr','Referer':'https://traffic.daejeon.go.kr/bus/busInfo','User-Agent':'Daejeon108Prototype/1.0'}
for endpoint in ['getBusRouteUpRun','getBusRouteDownRun','getBusRouteDetail']:
 request=urllib.request.Request(BASE+endpoint,data=json.dumps({'routeCd':'30300043'}).encode(),headers=HEADERS)
 data=urllib.request.urlopen(request,timeout=30).read()
 (HERE/(endpoint+'.json')).write_bytes(data)
 print(endpoint,len(json.loads(data)))
