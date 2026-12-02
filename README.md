# 대전 버스 108 · 느린 대전

대전 108번 버스의 실제 경로 일부를 따라 천천히 머무는 PS1 스타일 웹 시제품입니다. 기존 대전 미니어처 프로젝트를 현재 버스로 업데이트했으며, 이전 미니어처 버전은 이 저장소의 Git 커밋 이력에서 확인할 수 있습니다.

2026년 12월 2일 현재 버전을 보존했습니다. 개발은 이 상태에서 잠시 멈춥니다.

## 실행

저장소의 `index.html`을 내려받아 브라우저로 열고 **소리와 함께 타기**를 누릅니다. 3D 엔진과 음원 18개를 포함한 단일 HTML입니다. 같은 실행 파일이 `outputs/bus108-PS1.html`에도 있습니다.

편집 가능한 소스는 `work/bus108/dist/`에 있습니다. 저장소 루트에서 다음 명령을 실행한 뒤 `http://localhost:8080`으로 접속합니다.

```sh
python3 -m http.server 8080 --directory work/bus108/dist
```

## 현재 구현

- 월평역–유림공원–다솔아파트–충남대산학연 약 2.08km의 실제 도로·건물 배치
- 좌석 선택, 둘러보기, 정류장 산책, 자동차·다른 버스·도로 공사·보행자·차내 승객
- 고양이·행운의 편지·구름·다스베이더 같은 작은 이벤트와 알림
- ElevenLabs로 제작한 정류장·광고·안전 방송 7개와 효과음 11개
- 앞문 승차·중문 하차 시 교통카드 태그 동작, 소리와 단말기 표시등

음원은 실제 대전 버스 녹음이 아닌 새로 만든 재현 음원입니다. 건물 외벽과 높이는 일부 단순화·추정했습니다. 실시간 운행 정보, 이용자 간 채팅, 1인칭·3인칭 전환은 후속 작업으로 남아 있습니다.

## 빌드와 검증

Node.js와 Python 3이 있는 환경에서 저장소 루트 기준:

```sh
node work/build-bus108.cjs
cp outputs/bus108-PS1.html index.html
node work/bus108-audio-tests.cjs
node work/bus108-generated-sounds-tests.cjs
node work/bus108-boarding-passengers-tests.cjs
node work/bus108-people-integration-tests.cjs
```

빌더는 실행 HTML·소스 ZIP·사용 안내를 `outputs/`에 만듭니다. `bus108-eleven-assets-tests.cjs`의 원본 생성물 대조에는 별도 보관된 raw MP3·생성 영수증이 필요합니다. `bus108-urban-frontage-tests.cjs`의 공간 검증에는 Python Shapely가 필요합니다.

## 파일과 출처

- 상세 안내: `work/bus108/README.txt`
- 공공데이터 출처: `work/bus108/dist/data/`
- 음원 생성 ID·해시·음량 검증: `work/bus108/dist/audio/generated/provenance.json`
- Three.js 라이선스: `work/bus108/dist/vendor/`
- 보존 파일 목록·해시: `BACKUP-MANIFEST.json`

최종 음원과 정제된 출처·검증 기록을 함께 보관합니다. API 키, 로그인 정보, 임시 MCP 응답, 서명된 다운로드 주소는 포함하지 않습니다.
