# 새로운 관점의 시안

D 운영의 하루, E 운영의 지도, F 도입 전 대화를 각각 첫인상·작동 방식·운영 개선 3쪽으로 구성했다. 세 안 모두 제품의 같은 기능 근거를 쓰지만 질문·서사·본문을 새로 작성한다. 이전 A/B/C의 동일 원문 비교와 목적이 다르다.

```powershell
npm run booklet:product-marketing-perspectives
```

Node 24, 기존 Playwright Chromium·R6 사본, Python `pypdf`가 필요하다. `CAL_PYTHON`으로 Python 실행 경로를 지정할 수 있다. 출력은 `output/pdf/product-marketing-perspectives/`다. 각 방향의 3쪽 PDF·HTML·PNG, 같은 쪽끼리 묶은 비교 9쪽 PDF, 비교 열람 `index.html`과 검사 manifest를 만든다. 이전 자료는 별도 위치에 유지한다.

## 원본

- `story.json`: 하루의 장면과 판단 순서. 사진은 기존 6쪽 자산에서 UI가 없는 두 장만 사용한다.
- `map.json`: 업무 영역과 근무 판단 경로. 물리적 공간은 실제 매장·자동 수집 범위를 의미하지 않는 개념도다.
- `dialogue.json`: 도입 전 질문과 답. 실제 고객 발언이나 AI 채팅 화면이 아니다.
- `assets.json`: 사용 이미지의 출처, 새 지도 일러스트의 정확한 프롬프트·내장 생성 도구·SHA-256을 기록한다.

내장 `image_gen.imagegen`으로 만든 지도는 `assets/marketing-perspectives/operations-map-v1.png`에 저장했다. 1536×1024 RGBA이며 원본 투명도를 유지한다. 기존 R6 캐릭터는 수정하거나 복제하지 않는다.

본문 JSON의 표시 문구는 렌더 결과에서 재귀적으로 대조한다. 현재 기능·부분 구현·자동 환류 개발 상태는 디자인과 무관하게 유지한다. 구조 검사는 의미 검토를 대신하지 않으며, 실제 PDF 시각·주장 리뷰는 `docs/product-detail/marketing-perspectives-qa.md`에 기록했다. 운영 승인·발송·배포는 포함하지 않는다.
