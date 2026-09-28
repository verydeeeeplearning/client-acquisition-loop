# 고정 제품 상세 10쪽

마이파이소 제품 공통판이다. 고객명·업종·브랜드 색을 입력받지 않는다. 제공 중 16개와 예정 13개, Agentic 운영 설계와 현재 연결 범위를 구분한다.

## 재현

Node 24에서 `npm run booklet:product-detail`을 실행한다. 출력은 `output/pdf/product-detail/`의 PDF 10쪽, PNG 10장, `index.html`, 전체 제품 화면 열람, SVG 도식 9개, manifest다. HTML과 SVG는 편집 가능한 텍스트·벡터이며 PNG는 미리보기다. PDF에는 Pretendard가 포함된다.

본문 원본은 `content.json`, 화면 원본은 `assets/screens/product-*.png`, 캡처 기록은 `screens.json`이다. `capture-source.json`은 원본 웹 파일 639개의 커밋 대조 기록이다. CRLF를 LF로 정규화하고 Next가 생성하는 `next-env.d.ts`만 제외한다. 대장의 기능 상태는 변경하지 않는다.

화면을 새로 캡처할 때만 StoreManager 로컬 사본과 고정 lockfile의 웹 의존성이 필요하다. `node scripts/capture-product-screens.mjs`는 루프백의 가상 응답 서버와 제품 웹앱을 띄워 캡처한 뒤 자신이 띄운 프로세스를 종료한다. 외부 네트워크는 브라우저에서 차단한다. 운영 DB·실발송·제품 소스 수정은 없다. 가상 UI 응답은 `upstream.mjs`에 있고, 응답이 없는 보조 기능은 비가용으로 남긴다. 캡처는 본문에서 사용할 실제 업무 영역을 선택한다.

문서 생성은 기존 화면 등록부를 변경하지 않고 PNG 해시·원본 커밋·fixture 해시·소스 대조 기록을 검증한다. 새 캡처의 중립성을 직접 확인한 뒤에만 `node scripts/booklet-product-detail.mjs --register-reviewed 검토자이름`으로 초안을 등록한다. 같은 이미지·커밋의 기존 검토 결과는 보존한다. 화면·본문·기능 대장의 운영 승인은 별개다. `dry_run`·`live` 모드는 필요한 승인이 없으면 거부한다.

## 기존 자료 묶음

기존 역할별 카탈로그와 6쪽 렌더러의 기본 동작은 보존한다. 공통 자료를 포함할 때는 `createPrepService`의 `productDetailRenderer`에 `renderProductDetail`을 주입한다. 파일 종류는 기존 게시 경로의 `catalogue_pdf`, `catalogue_html`을 쓰므로 공통 PDF와 자체 포함 HTML이 함께 전달된다. 고객·역할은 새 렌더러 입력과 캐시 키에 포함하지 않는다.

```js
import { renderProductDetail } from '../../../packages/booklet/product-detail/render.mjs';
// Existing service options remain unchanged.
const prepOptions = { productDetailRenderer: renderProductDetail };
```

일반 업종 자료와 새 공통 자료는 열람 화면에서 이동한다. 현재 자동 영업 발송 설정을 켜지는 않았다. 동일한 콘텐츠·기능 대장·렌더러·글꼴·화면 버전은 `runtime/product-detail-cache/`의 공통 파일을 재사용한다. 캐시 파일이나 페이지 목록이 바뀌면 조용히 재사용하지 않고 실패한다.

## 검증

- `node --test tests/booklet-product-detail.test.mjs tests/booklet-6p-flow.test.mjs`
- `node --test tests/browser/product-detail.test.mjs`
- `python scripts/check-product-detail.py`
- Poppler로 PDF 전 쪽을 PNG로 다시 렌더링하고 시각 검토한다.

제작 근거와 수리 기록은 `docs/product-detail/`에 있다. 이 자료의 생성·검증은 StoreManager 전체 제품의 운영 배포나 Agentic 루프의 완전 구현을 뜻하지 않는다.
