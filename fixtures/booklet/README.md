# 책자 조립 기준 자료

이 디렉터리는 `tests/booklet-*.test.mjs`가 사용하는 고객 정보와 골든 IR을 보관한다. 시안 원본은 Git 추적 대상이 아닌 `runtime/pipeline-test-v0.7/`에 있으므로, 2026-09-27에 필요한 자료만 이 위치로 복사했다. 골든 IR은 카드 원본(`master/packs/`)으로 조립한 결과가 시안과 같은지 확인하는 기준이다.

## 1. 고객 정보 (`profiles/`)

| 파일 | 원본 | 내용 |
|---|---|---|
| `hufshs.json` | `eb1/booklet-6p/target.json` | 외대HS어학원. 공개 자료 사실 F1, H4, H5, B1 |
| `fictional-academy.json` | `eb1/booklet-6p/target.dryrun.json` | 가상 어학원 45곳, 직영 5곳 |
| `fictional-academy-149.json` | `eb1/booklet-6p/target.dryrun-149.json` | 가상 어학원 149곳, 밝은 브랜드 색 |
| `fictional-academy-fallback.json` | `eb1/booklet-6p/target.dryrun-fallback.json` | 사업장 수, 공지, 과정 이름이 없는 가상 어학원 |
| `coffeenie.json` | `coffeenie/booklet-6p/content_ir.json`의 company와 personalization | 커피니. 사실 F2, F8, D3 |
| `avalon.json` | `eb1/candidates.md` 3.1장과 아발론교육 공식 사이트 | 아발론잉글리쉬. 2025년 말 분원 수는 2026-09-27 공정위 정보공개서 확인 기록을 사용했고, 이번 자동 열람에서 공정위 화면은 열리지 않았다. |

시안 입력의 값은 `cal-booklet-profile/v0.1` 형식(`values.<이름> = {value, fact_ids}`)으로 옮겼다. 예를 들어 `branch_total`과 `count_fact_ids`는 `site_total`의 값과 사실 ID가 되었다. 또한 외대HS어학원의 법인명은 정보공개서 사실 F1을 근거로 연결했다.

## 2. 골든 IR (`golden/`)

EB1 골든 4개는 2026-09-27 기준 시안 빌더(`eb1/scripts/build-ir.mjs`)를 위 입력 4개로 다시 실행한 결과다. 이 가운데 외대HS어학원 결과는 EB1 1회차 IR(`eb1/booklet-6p/content_ir.json`)과 바이트 단위로 같다. 반면 시안 폴더의 가상 업체 IR 3개는 이전 빌더로 만든 파일이므로 기준으로 사용하지 않았다.

B3 골든은 커피니 10회차 IR(`coffeenie/booklet-6p/content_ir.json`)에서 `source_ir` 필드만 삭제한 것이다. `source_ir`는 시안의 작업 이력이며 카드 내용이 아니기 때문이다. 또한 테스트는 장면 이미지와 마스코트의 파일 경로를 비교하지 않는다. 장면 이미지는 `master/packs/<업종>/scenes/`로 옮겼고, 마스코트는 공통 자산 경로에서 읽기 때문이다.

## 3. 렌더링 기준 자료 (`render/`)

`render/<카드>-<고객>/`은 렌더러와 검사 규칙의 회귀 기준이다. 각 폴더에는 이미지와 글꼴 데이터를 `data:<omitted>`로 바꾼 HTML(`booklet.normalized.html`), 측정값(`metrics.json`), 고객 브랜드 테마(`theme.json`), 검사 결과(`check.json`)가 있다. 이미지 바이트는 축소 캐시에 따라 달라지므로 비교하지 않는다. 반면 쪽 구조, 문장, CSS는 업종 공통 시안 렌더러(`eb1/scripts/render-6p.mjs`)의 결과와 같아야 한다.

| 폴더 | 원본 | 확인하는 경우 |
|---|---|---|
| `EB1-hufshs/` | `eb1/render/6p-round1/` | 실제 업체, 어두운 브랜드 색(`tint` 방식), 보조 색 |
| `EB1-fictional-academy-149/` | 2026-09-27 재렌더링 | 사업장 149곳(넓은 격자), 밝은 브랜드 색(색 띠 방식) |
| `EB1-fictional-academy-fallback/` | 2026-09-27 재렌더링 | 사업장 수, 공지, 과정 이름이 없는 경우의 대체 문구, 브랜드 색 없음 |
| `B3-coffeenie/` | `coffeenie/render/6p-round10/`, 2026-09-27 재렌더링 | 카페 카드, 브랜드 색 없음 |

재렌더링은 골든 IR을 업종 공통 시안 렌더러와 검사기(`eb1/scripts/check-6p.mjs`)로 다시 실행한 결과다. 예를 들어 커피니 10회차 HTML은 커피니 전용 렌더러로 만든 결과이므로, 업종 공통 렌더러의 결과와 CSS 5줄(격자 칸 크기 변수와 체크리스트 화면)과 1쪽 고객 표시 자리의 빈 줄이 다르다. 따라서 B3 HTML 기준은 재렌더링 결과로 교체했다. 반면 두 렌더러의 측정값, 테마, 검사 결과는 같았으므로 B3 측정값은 10회차 파일을 그대로 사용한다.

기준 자료는 시안 결과에 2단계 공통 규칙 수정(계획서 2.3)만 더한 것이다. 먼저 `theme.json`에는 색마다 만든 방법을 적은 `derivation`을 추가했다(EB1 컨셉 검토 관찰 사항 4). 다음으로 외대HS어학원의 `check.json`에는 보조 색 #b1872e와 마이파이소 주황의 거리 경고 1건을 추가했다(EB1 컨셉 검토 이슈 3). 이 두 가지 외의 HTML, 측정값, 테마, 검사 결과는 시안 렌더러와 검사기의 결과와 같다.

4단계 4.0에서 공통 표현을 수정하고 `node scripts/booklet-fixtures.mjs`로 4종을 다시 만들었다. 흰 바탕에서 기본 글자색과 대비가 2 미만인 외대HS어학원의 주 색 #002d56은 제목에 `tint` 방식으로 적용한다. 따라서 이 자료의 `theme.json`과 검사 메모만 브랜드 방식이 바뀐다. 또한 4종의 예시 표시, 1쪽 서비스 설명, 3쪽 이름표를 26px 이상으로 키웠다. 2쪽과 3쪽의 휴대폰 예시 위치와 크기를 함께 조정해 이름표와 이미지 영역의 충돌을 없앴다. 따라서 4종의 HTML, 측정값, 검사 결과가 바뀌었으며, 시안 렌더러의 원본 결과와 더 이상 같지 않다. EB1 3종의 결정적 검사 오류는 0건이다. 반면 B3 커피니는 시안 때 공식 브랜드 색을 수집하지 않아 기존의 '실제 업체 시안에 고객 브랜드 색이 없음' 오류 1건이 남아 있다. 새 오류는 없다.
