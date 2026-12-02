108번 양방향 전체 노선 데이터 스냅샷

경로: 대전광역시 시내버스 노선별 경로 좌표(2026-11-02), 공식 링크 105개.
https://www.data.go.kr/data/15178240/fileData.do
원형 경로를 방면별로 나누고 각 공식 기점·종점 투영 위치에서 잘랐습니다.
낭월공영차고지기점 → 충대농대종점: 22,172.695m, 정류장 45곳.
충대농대종점 → 낭월공영차고지: 21,504.643m, 정류장 43곳.
차고지 입출고·종점 이후의 중복 돌출 구간은 승객 노선에서 제외했습니다.

정류장: 대전교통정보센터 홈페이지 공개 응답, 2026-12-03 취득.
https://traffic.daejeon.go.kr/bus/busInfo
routeCd30300043, getBusRouteUpRun / getBusRouteDownRun.
공식 응답의 busstopSeq 2·46은 비어 있습니다. 임의 정류장을 추가하지 않았습니다.
두 방향의 충대농대종점은 공유하지만 GPS는 각 방향의 도로선에 따로 투영했습니다.
정류장 좌표·명칭·순번 원값과 투영 결과를 모두 보존했습니다.
운행 차량 위치·차량번호는 앱 데이터에 넣지 않았습니다.

실제 지도: © OpenStreetMap contributors, ODbL-1.0.
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/
공개 OSM map API의 29개 사각 영역에서 도로·건물·공원·횡단보도·신호를 확보했습니다.
누락된 하천·토지 관계 5개의 전체 구성원을 추가 확보했습니다.
양방향 경로에서 260m 이내로 정확한 원본 선·면을 자르고, 도로는 최대0.15m 단순화했습니다.
4,068개 도로 조각 / 실제 건물 1,016개 / 영역 479개 / 횡단보도536개 / 차량신호39개.
남부 구간의 OSM 신호 위치는 드물어 실제 도로 교차점 기반 시뮬레이션 배치가 필요합니다.
신호 운영 주기·정밀 차로 폭·건물 외벽은 이 자료에 없습니다.

재현:
python3 -m pip install --target /private/tmp/full108-vendor shapely
python3 work/full108-data/prepare-full108.py --vendor /private/tmp/full108-vendor
python3 work/full108-data/validate-full108.py --vendor /private/tmp/full108-vendor

prepare-full108.py는 보존된 route108-full.geojson, BIS 응답, osm-fullcorridor.json.gz를 사용합니다.
원본 압축 스냅샷은 contributor의 이름·UID·편집 계정·차량번호를 포함하지 않는 정제 공간자료입니다.
fetch-official-stops.py 및 fetch-osm-map.py는 새 공개 자료를 다시 취득하는 선택적 도구입니다.
원자료를 갱신하면 지도·경유 정류장이 바뀔 수 있습니다. 기존 스냅샷의 원본은 provenance.json의 SHA256으로 확인합니다.
fetch-osm-map.py --vendor /private/tmp/full108-vendor 실행 시 29개 원본 XML은 작업 디렉터리에 생성됩니다.
원본 XML은 용량이 크므로 앱·사이트 배포물에는 포함하지 않습니다.
