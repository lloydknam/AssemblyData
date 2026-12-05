---
name: 클사무관의 국회터미널
description: 22대 국회의 의원·법안·표결·회의를 드릴다운으로 찾는 시민용 의정 대시보드
colors:
  bg: "#0a0c10"
  card: "#0e1217"
  card-raised: "#131922"
  ink: "#ffffff"
  ink-sub: "#8a909c"
  ink-note: "#9aa1ad"
  line: "#2a3342"
  line-strong: "#5a6880"
  accent: "#28cc95"
  warn: "#ff8a3d"
  vote-yes: "#28cc95"
  vote-no: "#ff6b5b"
  vote-abstain: "#facc15"
  vote-absent: "#3a4252"
  status-merged: "#facc15"
  party-democratic: "#3b82f6"
  party-ppp: "#ef4444"
  party-rebuilding: "#22b8d8"
  party-reform: "#ff8a3d"
  party-progressive: "#e0457b"
  party-basic-income: "#2dd4bf"
  party-social-democratic: "#f5b400"
  party-independent: "#8a909c"
typography:
  display:
    fontFamily: "Pretendard Variable, Pretendard, system-ui, sans-serif"
    fontSize: "clamp(22px, 2.2vw + 14px, 28px)"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.04em"
  section:
    fontFamily: "Pretendard Variable, Pretendard, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    letterSpacing: "-0.035em"
  body:
    fontFamily: "Pretendard Variable, Pretendard, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  meta:
    fontFamily: "Pretendard Variable, Pretendard, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
  number:
    fontFamily: "Pretendard Variable, Pretendard, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    letterSpacing: "-0.03em"
rounded:
  sm: "6px"
  md: "12px"
  lg: "14px"
  card: "20px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
components:
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.card}"
    padding: "18px 20px"
  kpi:
    backgroundColor: "{colors.card-raised}"
    rounded: "{rounded.lg}"
    padding: "12px 14px"
  button:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "7px 14px"
  button-go:
    backgroundColor: "{colors.accent}"
    textColor: "#04241a"
    rounded: "{rounded.pill}"
  chip:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
  chip-on:
    textColor: "{colors.accent}"
  tag:
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  search:
    backgroundColor: "{colors.card}"
    rounded: "8px"
    height: "36px"
---

# 클사무관의 국회터미널 디자인 시스템

## Overview

「클사무관의 예산 프리즘」과 같은 디자인 언어를 쓰는 짙은 바탕의 작업용 대시보드다(Operate 모드). 사람은 휴대폰으로 출퇴근길에, 책상에서는 넓은 화면으로 연다. 화면은 국민이 찾는 순서(의원 → 위원회 → 법안 → 표결 → 회의)로 엮여 있고, 모든 상세 화면 위에 드릴다운 경로(crumb)가 붙는다.

이 사이트의 한 장면은 **반원 의석도**다. 의석이 정당 순서로, 또는 찬반으로 채워지는 모습만 연출하고, 나머지 움직임은 빠른 상태 변화(막대 드러남, 숫자 세기, 선 그리기)에 머문다.

## Colors

- 바탕 `bg` 위에 카드 `card`, 그 안의 작은 상자는 `card-raised`.
- 포인트 색은 초록 `accent` 하나. 링크·선택 상태·주요 버튼·가결에 쓴다.
- 경고·계류는 `warn` 주황.
- **찬반색**(`vote-*`)은 표결 의미에만 쓴다. 찬성 초록, 반대 산호, 기권 노랑, 불참 회색. 색만으로 뜻을 전하지 않고 늘 글자(찬성·반대·기권·불참)를 함께 둔다.
- **정당색**(`party-*`)은 의원과 정당을 가리킬 때만 쓴다. 반대(산호)와 국민의힘(빨강)이 비슷하므로, 표결 화면의 반원도는 찬반색만, 정당 표는 정당 이름을 글자로 함께 쓴다.
- 대안반영폐기는 실패가 아니므로 빨강이 아닌 `status-merged` 노랑.
- 보조 글자 `ink-sub`는 카드 위에서 4.5:1 이상을 지킨다(측정됨).
- 브라우저 표면(텍스트 선택, 스크롤바, 캐럿, 포커스 고리)도 이 팔레트로 칠한다.

## Typography

Pretendard 가변 글꼴 하나. 단계는 제목(display) · 소제목(section) · 본문(body) · 주석(meta) · 숫자(number). 숫자는 모두 tabular-nums. 한글은 `word-break: keep-all`, 제목은 `text-wrap: balance`. 법안 이름은 목록에서 두 줄까지 보이고 나머지는 말줄임(전체는 title). 모바일에서도 12px 아래로 내려가지 않는다. 차트 축 글자는 12px이며, 차트 좌표 폭을 실제 폭에 맞춰 작아지지 않게 한다.

## Layout

- 본문 최대 폭 960px, 머리글은 화면 전체 폭으로 고정(sticky)하고 안쪽만 960px.
- 720px 아래에서는 위쪽 메뉴를 숨기고 **하단 탭 바**(오늘·의원·법안·표결·더보기)를 쓴다. 더보기는 아래에서 올라오는 판(회의·위원회·국회지도·AI·자료).
- 카드 두 개를 나란히 둘 때는 `.grid2`(720px 아래 한 줄). 격자 칸은 `min-width: 0`.
- 간격 단계 4·8·12·16·24·32px. 제목 위 간격이 아래보다 넓다.
- 손가락으로 누르는 화면(`pointer: coarse`)에서는 누를 곳을 40~44px 이상으로.

## Elevation & Depth

그림자는 거의 쓰지 않는다. 깊이는 바탕 → 카드 → 카드 안 상자의 밝기 차이와 1px 테두리로 만든다. 떠 있는 것(검색 결과, 용어 풀이, 더보기 판)만 아래로 떨어지는 부드러운 그림자를 갖는다. 0-오프셋 광채는 쓰지 않는다.

## Shapes

카드 20px, 작은 상자 14px, 태그 6px, 버튼·칩·검색 결과 항목은 알약형(999px). 아바타는 정당색 고리 원형.

## Components

- **경로(crumb)**: 단계 배지 + 「이름표/값」 쌍. 마지막 칸은 현재 위치(굵게).
- **KPI**: 숫자 + 짧은 이름. 누르면 해당 목록으로 간다(장식용 숫자 금지).
- **목록 행(item)**: 제목(두 줄) + 메타(날짜·제안자·위원회) + 오른쪽 상태 태그.
- **상태 태그**: 가결 초록, 대안반영 노랑, 폐기·부결 산호, 계류 테두리만. 뜻이 있는 태그는 눌러서 용어 풀이.
- **용어 풀이**: 점선 밑줄 단어를 누르면 짧은 설명 판. Esc·바깥 누르기로 닫힘.
- **반원 의석도**: 점은 마우스용 링크(키보드 탭 순서에서 제외). 같은 정보는 늘 목록·표로도 있다.
- **선 그래프**: 화면에 보일 때 그려지고, 마우스·손가락·좌우 화살표로 달마다 값을 읽는다.
- **순위 띠**: 299명을 점으로 깔고 한 사람의 위치와 중앙값을 보인다.
- **오류 상자**: 문제 + 「다시 시도」 버튼. 요청은 15초 시간 제한, 호출 제한·서버 오류는 두 번 다시 시도.

## Do's and Don'ts

- 하라: 모든 숫자에 출처와 갱신 시각을 붙인다.
- 하라: 정치적으로 민감한 지표(당 다수 의견, 투표 지도 축)는 계산 방법을 한 줄로 밝히고 해석을 덧붙이지 않는다.
- 하라: 실제 인물 사진은 사용자가 직접 넣은 파일만 쓴다(`assets/members/<MONA_CD>.jpg`), 없으면 정당색 이니셜.
- 하지 마라: 요소 자체를 움직이는 호버(들어 올리기), 레이아웃 속성 애니메이션, 페이지마다 같은 입장 효과.
- 하지 마라: 유니코드 기호나 이모지를 아이콘 대신 쓰기. 아이콘은 SVG.
- 하지 마라: 색만으로 찬반·상태를 구분하기.
- 예외(브리프): 메뉴의 그라데이션 글자는 예산 프리즘과 맞추기 위한 브랜드 요소로 유지한다.

## 모바일 밀도 (719px 이하)

촘촘한 쪽으로 맞춘다. 묶음 안 간격 4·8px, 카드 사이 10px, 구획 제목 위 16px · 아래 8px. 카드 안 여백 12px 14px, 모서리 16px. 쪽 제목 22px, 카드 제목 18px, KPI 숫자 21px. 첫 화면 바로가기는 '우리 지역 의원'만 가로 전체, 나머지 둘은 두 칸으로 나란히(설명 두 줄까지). 메뉴는 데스크톱과 같이 위쪽 한 줄(오늘·의원·법안·표결·회의·정책·위원회·국회지도·AI·자료)로, 머리글 아래에 붙어 따라 내려오며 옆으로 밀어 본다. 지금 화면은 데스크톱과 같은 무지개 글자이고, 더 있는 쪽 끝은 흐리게 한다. 아래 탭은 쓰지 않는다. 맨 위 검색칸은 왼쪽 사진·제목과 같은 32px 높이. 누를 곳은 손가락 기준 38~44px를 지킨다.

## 숫자·모양 규칙 (Impeccable critique 2026-12-05)

- 숫자 묶음은 상자 타일이 아니라 한 줄 띠: 위아래 가는 선, 칸 사이 세로 구분선, 숫자는 흰색. 색은 찬성·반대·기권·가결·부결처럼 뜻이 있을 때만.
- 모양 세 가지: 전환(목록/랭킹 등)=흰 알약 세그먼트 · 거르기/선택=알약, 선택되면 민트 바탕 · 실행(찾기·내려받기·이전/다음)=모서리 10px 사각 버튼.
- 사진+이름으로 된 사람 링크는 테두리 없이 늘어놓는다. 카드 안에 또 테두리 상자를 넣지 않는다.
- 첫 화면 순서: 제목 → 숫자 띠 → 최근 본회의 표결(주인공)·다음 본회의 → 바로가기 → 나머지.
- 내려받기(CSV) 버튼은 결과 목록 아래.
- 모바일 경로는 한 줄(위의 작은 분류 이름 숨김). 의원 목록은 초성 색인 줄이 메뉴 아래 따라온다.

## 인터랙티브 차트 (AntV G2 v5, 2026-12-05)

- 라이브러리: `web/vendor/g2.min.js`(MIT, 5.4.9)를 차트가 있는 화면에서만 불러온다. 화면을 옮기면 `g2Clear()`로 정리.
- 테마는 `'classicDark'` 이름만 쓴다(테마 객체 일부를 덮어쓰면 축 글자 방향·범례 간격이 사라지는 문제가 있었음).
- 색: 정당=정당색, 법안 결과=가결 #28cc95 · 대안·수정 반영 #b56cf0 · 폐기·철회·부결 #ff6b5b · 계류 #5a6880, 발의 주체=의원 민트·정부 파랑·위원장 금색, 크기=한 가지 색 진하기(히트맵).
- 모든 차트: 손가락/마우스를 대면 말풍선, 범례 누르면 켜고 끄기, 시간축은 아래 막대(slider)로 기간 확대, 점·칸을 누르면 해당 법안·의원·목록으로 이동.
- 가로축 글자는 눕히지 않고(labelAutoRotate false) 겹치면 건너뛴다.
- 자리: 첫 화면 의안 흐름(누적 영역+처리 선) · 법안 산키 · 위원회 히트맵·처리 기간 박스플롯 · 표결 점 그래프·정당 동조 코드 · 의원 레이더 · 투표 지도(점 그래프, 이름 찾기) · 정책자료 파티션 · 대표발의 레이스.
- 정당색은 실제 정당 고유색이라 색약 구분(CVD)이 약하다 → 범례·말풍선·이름 표기를 항상 같이 둔다.
