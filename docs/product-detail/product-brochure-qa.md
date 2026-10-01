# 마이파이소 고객용 10쪽 브로슈어 검증

2026-09-30 · v2 세로형 · 최종 판정: GO

최종 연결 판정(2026-10-01): 고정 제품 PDF 원본 SHA와 실제 Hermes 여섯 실행의 10쪽 사본 SHA/쪽 수를 대조했고 최신 전체 535/535·browser 22/22·kit-Gg5MW1 검증은 통과했다. 새 카탈로그 GCAF v4·CR1 v3의 현재 실제 Agent 전체 준비는 미완료이며 최신 두 사례의 review row·게시·접수는 0이다. 제품 브로슈어의 기존 GO는 보존하되 전체 MCP 인수 GO로 확장하지 않는다. [정본의 최종 기록](../plans/PLAN_v0.8_cal-mcp.md#2026-10-01-보완-승인-반영과-최종-제한-실행)을 따른다.

2026-10-01 카탈로그 보완 승인 반영: GCAF v4·CR1 v3의 변경과 별개로 이 고정 제품 브로슈어 v2.0의 PDF·원고·renderer·검사 기록은 불변이다. 전체 회귀 535/535·fail/cancel/skip/todo 0이며 원본 카드 현재 경로 2개만 승인 범위에서 변경하고 역사적 원문은 승인 SHA로 보존했다. 최신 Agent 인수는 [v0.8 정본](../plans/PLAN_v0.8_cal-mcp.md)을 따르며 브로슈어 GO만으로 전체 MCP 인수나 실제 배포·전송 완료를 뜻하지 않는다. 아래 연결 검증의 새 카드 승인 대기는 이전 이력이다.

2026-10-01 연결·배포 검증: 고정 v2.0 PDF·원고·renderer·검사 기록은 변경하지 않았다. 읽기 전용 공유 validator/doctor의 누락·변조·pin 오류와 배포 재사용·rollback·recovery 거부를 시험했고 전체 532/532·browser 22/22, 보호 입력 73개 불변·깨끗한 로컬 bundle SHA 대조를 통과했다. 이는 기존 제품 브로슈어 QA의 보존·배포 입력 증거이며 새 디자인 검토나 전체 MCP 인수 GO를 뜻하지 않는다. 실제 Hermes의 GCAF·CR1 카탈로그 hold·새 카드 보완 결정·준비 완료 재검증, 정식 Git 릴리스·Mac·외부 발송은 별도 미완료다. 근거는 runtime/cal-mcp-v0.8/20261001-release-inputs/progress-report.json이다.

## 2026-09-30 개편 검증

메일 루프 추가 검증: 고정 v2.0 PDF를 6개 업종의 고객 묶음에 연결하고 첫 메일의 PNG 6장·PDF 링크와 후속 링크만 전달하는 계약을 시험했다. 6개 업종의 모의 접수·회신 중지·중복 대조와 PC·모바일 메일·자료·목록 26개 브라우저 검사가 통과했다. Node 24.21.0 전체 회귀 455건과 기존 책자·MCP·자료 링크·소매 재사용 브라우저 9건도 통과했다. 실행 근거는 `output/coldcall-preview/report.json`이다. PDF 원고는 변경하지 않았으며 실제 메일 프로그램의 렌더링·외부 전송·Mac mini 배포는 검증하지 않았다.

주참조는 사용자가 지정한 [Deline Design one-pagers](https://www.delinedesign.com/work/saas-startup-one-pagers)다. 주 작업자는 실제 인앱 브라우저에서 소개·과정·상세 기능 사례의 이미지와 색면·패널·도식 구성을 직접 확인했다. `brochure_impl_map`의 평가는 현재 10쪽 PNG와 주 작업자가 관찰한 참조 계약을 기준으로 했으며, 원본 이미지 직접 비교라고 기록하지 않는다.

- 10쪽 A4 세로 595.28×841.89pt. HTML·PNG·PDF·열람 모두 최신 v2 원고를 사용한다.
- 렌더 검사: 페이지·바닥글 경계, 가시 본문·블록의 넘침과 겹침 0건. Pretendard 정상 로드.
- 열람: 1440px·390px에서 10개 페이지 이미지 정상, 가로 넘침 0건, PDF와 페이지 링크 11개 유효.
- PDF 문자 검사: 10쪽 전체 한글 검색·DOM 가시 텍스트 보존·개발 상태 및 내부 기능 코드 미노출 PASS.
- PDF의 쪽별 추출 문자 수: 564, 694, 646, 671, 690, 675, 720, 696, 667, 659.
- 최신 Node 브로슈어 테스트 4개 PASS. 출력 생성과 의미·시각 검토는 별도로 수행했다.
- Poppler 110dpi로 PDF 10쪽을 재렌더했다. 주 작업자가 모든 쪽을 확인했으며 경고·글리프 누락·잘림 없음.
- 이미지 13개는 모두 동일한 R6 원본 바이트다. 폰트·이미지 출처와 해시는 `manifest.json`을 따른다.
- 기존 가로형 PDF는 `product-brochure-landscape-v1.pdf`에 보존했다.

| 검토·수리 | 근거와 결과 |
|---|---|
| 참조 구조·전체 시각: `brochure_impl_map` | 10쪽 PNG 전체 GO. 가치 제목·색면의 작동 원리·구체적 기능 패널·하단 운영 가치의 위계와 한국어 가독성 확인. 원본 참조 직접 비교는 주 작업자가 담당 |
| 사실·한국어·밀도: `brochure_copy` | 최초 NEEDS REPAIR 2건. 3쪽의 전 업무 판단 이력 저장으로 읽힐 수 있는 문구를 근거 검토로 좁혔다. 6쪽의 반복 설명을 프로필·배정 조건·부족 인원 확인으로 교체. 재검토 GO |
| 순환도 중심 | 반경과 단계 폭을 조정해 중앙 기록과 단계가 겹치지 않도록 수정. 재렌더와 PDF 시각 확인 |
| 하단 여백 | 첫 렌더의 결과 영역이 바닥글 안전 여백에 걸림. 패딩을 줄이고 마지막 R6를 결과 영역 안에 배치. 검사 비활성화 없이 문제 0건 |

아래는 최초 가로형 v1의 검증 이력이다. 이미지 수·판형·검사 수는 당시 결과이며 최신 검증에는 위 기록을 적용한다.

## 결과물과 조건

- PDF: `output/pdf/product-brochure/product-brochure.pdf`
- 열람: `output/pdf/product-brochure/index.html`
- 원고: `fixtures/booklet/product-brochure/content.json`
- 제작 명세: [product-brochure-spec.md](product-brochure-spec.md)
- 자동 검증 근거: 결과 폴더의 `manifest.json`, `pdf-check.json`
- 사용자의 최신 지시에 따라 개발 상태·로드맵·내부 기능 ID는 고객용 출력에 넣지 않았다. 사실 근거는 내부 자료로 유지했다.
- 신규 의존성·렌더 엔진을 추가하지 않고 기존 `bookletFont`, `renderDocument`, `AssetResolver`를 재사용했다. 기존 상세 자료와 A~F 결과물은 변경하지 않았다.

## 참조와 자산

[선별 기록](brochure-reference-selection-2026-09-29.md)의 외부 공개 PDF 11개 대표 페이지를 참조 계약으로 사용했다. 제품 범위의 전개는 Zoho One, 가치 중심 위계는 Salesforce, 필요와 기능의 대응은 YOOBIC, 한국어 문제·해결 표현은 크리마를 참고했다. 제3자 이미지·화면·로고·숫자를 결과물에 복제하지 않았다.

문서 이미지 3개는 모두 기존 R6 원본의 같은 바이트를 사용한다. 이미지 변경이나 새 캐릭터 생성은 없다. SHA256은 `00865c9c6c43ed7b9686efb0ea3d35e6053626a4f0dad87b37ab32ef99547c79`다. Pretendard는 저장소의 폰트 파일을 자체 포함했다.

## 검증 결과

| 항목 | 결과 |
|---|---|
| 원고 구조 | 10쪽, 내부 기능 ID 합집합 16개, 지정 슬롯 수 확인 |
| Node 테스트 | 새 브로슈어 및 기존 마케팅 3종의 총 20개 테스트 통과 |
| 렌더링 | 10쪽 A4 가로, 폰트 로드, 페이지 경계·바닥글·블록 겹침·본문 넘침 문제 0건 |
| 이미지 | R6 3개 정상 로드, 외부 이미지·제품 화면·가짜 UI 없음 |
| 열람 | 1440px·390px에서 가로 넘침 없음, 10개 이미지 로드, PDF·페이지 링크 11개 유효 |
| PDF 내용 | 10쪽 전부 한글 검색 가능, DOM의 가시 텍스트 모두 보존, 대체/사설 글리프 없음 |
| 고객용 표현 | 개발 상태·로드맵·내부 기능 코드 미노출, 근거 없는 성과 수치 없음 |
| 시각 검토 | 전체 HTML PNG와 Poppler PDF 재렌더 10쪽 확인, 수정된 3·5·6·9쪽 재확인 |

자동 검사는 구조·출력의 증거다. 주장과 디자인 적합성은 아래 사람 관점의 에이전트 검토를 별도로 적용했다.

## 검토와 수리

| 검토 축·검토자 | 최초 결과 | 수리와 확인 | 최종 |
|---|---|---|---|
| 참조 적합성·시각·정보 밀도: `brochure_impl_map` | 전체 10쪽 GO. Zoho 6쪽·Salesforce 7쪽·YOOBIC 11쪽·크리마 6쪽과 직접 비교. 3쪽 예시 끝의 짧은 단어가 다음 줄에 남는 점 지적 | 예시를 짧게 정리하고 순환 단계 라벨과 중앙 기록 문구를 재배치. 전체 구조·브랜드·도식의 구별은 유지 | GO |
| 한국어·주장 범위: `brochure_copy` | NEEDS REPAIR. 3쪽의 닫힌 순환도만 보면 모든 개선이 무인 자동화된 것으로 읽힐 가능성 | 본문에 Agent의 신호·초안 준비와 사람의 결과 검토·계획 보완을 명시. 평가 단계에도 사람을 표시. 개발 상태 표시는 추가하지 않음 | 재검토 GO |
| 독립 주장 점검·PDF: `brochure_build` | 3·7·9쪽 주장의 차단 오류 없음. PDF 문자 보존 PASS | 직접원가 마진, 사람이 주문, 제안 채택·승인·완료의 구분 확인. 수정 후 PDF 검사 재실행 PASS | GO |
| 배치·출력: 주 작업자 | 2·4·9쪽의 부모 경계를 벗어난 장식 선·화살표 4건 | 불필요한 범위 지도 선 제거, 화살표를 각 영역 안으로 이동. 검사 비활성화 없이 재렌더 | 문제 0건 |

원고 작성자가 수행한 자기 검토는 독립 검토로 간주하지 않는다. 독립 참조·시각 검토와 별도 작성자의 주장 점검, 주 작업자의 최종 PDF 확인으로 보완했다.

## 재현 명령

저장소의 Node 24 환경에서 다음을 실행한다. Python은 pypdf가 있는 번들 런타임을 사용했다.

```powershell
npm run booklet:product-brochure
node --test tests/booklet-product-brochure.test.mjs tests/booklet-product-marketing.test.mjs tests/booklet-product-marketing-variants.test.mjs tests/booklet-product-marketing-perspectives.test.mjs
python scripts/check-product-brochure.py output/pdf/product-brochure
pdftoppm -r 110 -png output/pdf/product-brochure/product-brochure.pdf tmp/pdfs/product-brochure
git diff --check
```

Poppler는 `Bad bounding box in Type 3 glyph` 경고를 출력했으나 종료 코드는 0이며 10쪽 모두 렌더됐다. 시각 검사에서 문자 누락·잘림을 발견하지 않았고 별도 PDF 문자 검사는 통과했다. 다른 PDF 뷰어·실물 인쇄의 색상까지 검증한 것은 아니다. 모바일 열람은 고정 지면의 축소 미리보기이며, 개별 이미지 또는 PDF를 열어 확대할 수 있다.

이번 작업은 자료 제작과 로컬 검증이다. 제품의 새 기능 구현·실서비스 종단 검증·외부 발송은 수행하지 않았다.
