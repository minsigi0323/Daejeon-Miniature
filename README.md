# 대전 미니어처 · Daejeon Miniature

대전의 평범한 하루를 날아다니며 구경하는 3D 웹 미니어처입니다.
버스가 달리고, 사람들이 걷고, 버튼 하나로 땅 밑 지하철 1호선이 보입니다.
그런데 도시에 딱 한 곳, 이상하게 빛나는 곳이 있어요.

A 3D web miniature of an ordinary day in Daejeon, Korea.
Buses roll, people walk, and one button reveals Line 1 trains running underground.
But somewhere in the city, one spot is glowing strangely.

## 기능 · Features

- 둔산, 원도심, 유성, 노은, 대덕연구단지, 전민동, 신탄진 등 동네와 갑천·유등천·대전천, 둘러싼 산
- 대전역, 시청, 정부청사, 엑스포 한빛탑, 월드컵경기장
- 걷는 사람, 버스(간선·지선·급행), 승용차
- 지하철 1호선 22개 역(반석~판암)과 운행하는 열차
- 낮/밤 전환, 버스 따라가기, 미니맵, 장소 바로가기
- 한국어 / English

## 실행 · Run

설치할 것이 없습니다. `index.html`을 브라우저로 열면 됩니다.
No build step. Open `index.html` in a browser.

3D 엔진은 [three.js](https://threejs.org/) r128을 CDN에서 불러옵니다.
Uses three.js r128 from a CDN.

## 조작 · Controls

| 동작 | Action | 입력 · Input |
|---|---|---|
| 이동 | Move | 드래그 · Drag / WASD |
| 회전 | Rotate | 우클릭 드래그 · Right-drag |
| 확대 | Zoom | 휠 · Scroll |
| 휴대폰 | Phone | 한 손가락 이동, 두 손가락 회전/확대 · One finger moves, two fingers rotate/zoom |

## 가게 정보 수정 · Edit shop info

`index.html` 안의 `SHOP` 객체만 고치면 됩니다 (이름, 주소, 영업시간, 인스타그램 아이디).
Edit the `SHOP` object in `index.html`.

## 참고 · Note

실제 대전을 단순화한 미니어처입니다. 위치와 축척은 정확하지 않습니다.
A simplified miniature. Positions and scale are approximate.

---

만든 사람: 투웨이버거 전민점 사장 · Made by the owner of TWOWAY BURGER Jeonmin
