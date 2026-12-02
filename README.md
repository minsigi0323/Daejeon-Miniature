# Daejeon Miniature · 108 느린 대전

대전108번의 실제 양방향 전체 경로에서 창밖을 바라보고 정류장 보도를 걷는 PS1 스타일 버스 시제품입니다. 12월 겨울 풍경과 작은 일상 사건이 이어집니다.

[실행하기](https://daejeon-bus108-slowride.playfulglove1.chatgpt.site/) · [단일 HTML](./index.html) · [사용 안내](./outputs/108번-사용안내.txt) · [소스 ZIP](./outputs/bus108-PS1-source.zip)

- 낭월 출발45개 정류장·약22.17km / 충대농대 출발43개·약21.50km. 지도에서 방향과 탑승할 정류장을 고릅니다.
- 우측 통행·일방통행, 연결된 도로를 따라 회전하는 자동차·다른 버스, 신호·앞차 대기, 차량용·보행자용 신호와 횡단보도를 재현합니다.
- 도로4,068개 부분, 건물1,016개 평면, 공원·하천 등479개 영역에 실제 지도 배치를 사용합니다.
- 일반석·교통약자석·임산부 배려석, 창가 하차벨, 거리 보행자와 승객의 카드 태그, 공사, 회색·검정·치즈 고양이가 있습니다.
- 하차 후 WASD·방향키로 보도에서 걷고 다시 탑승할 수 있습니다. 드래그로 둘러보고 작은 일들 메뉴에서 소리와 분위기를 바꿉니다.
- 기존 ElevenLabs 음성7개와 효과음11개를 포함합니다. 새 정류장 전용 녹음이 없는 안내는 기기 음성으로 재생하며 출처를 화면에 표시합니다.

## 자료와 한계

[대전시 경로](https://www.data.go.kr/data/15178240/fileData.do), [정류장 자료](https://www.data.go.kr/data/15081730/fileData.do), [대전교통정보센터](https://traffic.daejeon.go.kr/), [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)를 사용합니다. 자료 수집·검증 절차는 [전체 노선 자료](./work/full108-data/README.txt), [앱 출처](./work/bus108/dist/data/source-provenance.json)에 있습니다.

실제 경로·정류장 순서·도로·건물 평면 배치를 반영합니다. 지도에 없는 큰 교차로 신호 위치와 도로 폭 일부는 추정입니다. 신호 주기·차량·승객·공사·날씨는 게임 속 연출이며 실시간 교통 자료가 아닙니다. 건물 높이 대부분·외벽·간판과 지형 높이는 실측 복제가 아닙니다. 교량·터널의 실제 높낮이는 아직 평면으로 표현합니다.

실내는 [2025 대전시 점검 사진](https://www.daejeon.go.kr/drh/board/boardNormalView.do?boardId=normal_0189&menuSeq=1632&ntatcSeq=1481363489), [2026 승강구 사진](https://www.daejeon.go.kr/drh/depart/board/boardNormalView.do?boardId=normal_0189&menuSeq=1632&ntatcSeq=1513372801), [IBS 좌석 안내](https://centers.ibs.re.kr/html/living_en/transport/bus-c-res-seating.html)를 참고했습니다. 2025 실내는203번이며108번 특정 차량을 그대로 복제하지 않았습니다.

## 후속 요청

아직 구현하지 않은 내용은 [FOLLOW-UP.md](./FOLLOW-UP.md)에 있습니다. 현재 교통·전체 노선 개선본을 마지막으로 저장하고, 이후에는 사용자 요청이 있을 때만 GitHub에 커밋·업로드합니다.

## 파일

- `index.html`: 외부 라이브러리 다운로드 없이 실행하는 배포본
- `work/bus108/dist`: 분리된 앱 소스·음원·지리자료
- `work/full108-data`: 전체 노선 재수집·준비·검증 자료
- `work/build-bus108.cjs`: 배포본 작성 도구
- `BACKUP-MANIFEST.json`: 저장된 파일의 크기·SHA-256 목록

Three.js(MIT) 라이선스는 배포본과 소스에 포함됩니다. 지도 자료는 ODbL이며 출처를 표시합니다.
