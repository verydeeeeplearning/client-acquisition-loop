# 월간 서비스 적합도 점수 정책

`config/scoring.default.json`은 실제 제품과 우선 고객 정의를 확인하기 전의 조정 가능한 **초안**이다. 점수는 승인된 제품 기능과 관측된 업무의 적합도를 비교하는 우선순위이며 구매·전환 확률, 실제 pain 확정 또는 이메일 발송 허가가 아니다.

| 항목 | 기본 가중치 | 판단 대상 |
|---|---:|---|
| service_fit | 35 | 승인된 released/configurable 기능으로 대응 가능한 관측 업무 |
| workflow_burden | 25 | 반복·수작업·후속 처리의 관측된 부담 |
| digital_gap | 15 | 명시적으로 확인된 업무 도구와 처리 방식의 간극 |
| operational_complexity | 10 | 확인된 다점포·인력·업무 흐름 복잡성 |
| business_scale | 10 | 출처 있는 점포 수·직원 수 등 규모 |
| change_trigger | 5 | 확인된 확장·신규 도입·운영 변경 계기 |

각 값은 0~5이다. 0은 근거를 갖춘 낮은 적합도이고 `null`은 미확인이다. 웹에 도구·문제가 나오지 않는다는 이유로 디지털 격차나 수작업 부담을 단정하지 않는다. 알려진 항목의 `가중치 × 값 / 5`만 합산하고, 미확인 항목은 보수적으로 0 기여로 계산한다. evidence coverage는 관측된 항목 가중치 합계/100이다. 점수 범위의 하한은 현재 합계, 상한은 미확인 항목이 모두 5일 때의 합계다. 75/60/40 이상은 각각 A/B/C, 그 미만은 D다.

coverage 0.6 미만, 분류 신뢰도 0.7 미만, `unclassified`, 분류 근거 누락 또는 service_fit 미확인은 `needs_research`로 보류한다. `candidate`는 이 보류 조건이 없고 총점 60점 이상이며 service_fit이 `thresholds.min_service_fit`(기본 3/5) 이상인 적합도 후보라는 뜻이다. service_fit 0에 나머지가 만점이면 총점 65/B를 그대로 설명하되 후보에서는 제외한다. 명시된 `business_status`가 closed/inactive인 업체도 제외한다. 이 확정 제외 사유는 `exclusion_reasons` 및 `hold_reasons`에 기록하며 추가 조사 필요와 구분한다. 이메일 유무·수신거부·발송 eligibility는 적합도 점수를 바꾸지 않으며 별도 발송 단계에서 검증한다. `production_ready`는 승인된 비합성 release 및 업종 pack 준비 상태이고 점수·후보 여부와 별개다. pack의 모든 feature ID가 release에 존재하고 그중 released/configurable 기능이 하나 이상이며 scenario ID가 모두 유효해야 한다. pack 설명에 custom_build 기능을 포함할 수 있지만 그 기능은 적합도 근거가 될 수 없다.

`assessment`는 `{classification:{industry_id,confidence,reason,fact_ids},signals:{항목:{value,reason,fact_ids,feature_ids}}}`다. 관측값은 출처 있는 account.facts ID를 참조해야 한다. 사실은 `{id,text,source_url}` 또는 `source_ref`/`source`를 갖는다. 합성 테스트에서는 `synthetic:true`도 허용한다. 서비스 적합도는 0점을 포함하여 승인 release의 released/configurable feature ID를 필수로 참조한다. custom_build·미승인 기능은 적합도 근거가 될 수 없다.

`numeric_bands`는 기본 비어 있다. 필요하면 `business_scale` 또는 `operational_complexity`에 `{field:"store_count",bands:[{min:0,value:0},{min:2,value:2},{min:5,value:4}]}`를 설정한다. 직원 수는 `employee_count`를 사용한다. 해당 account 필드와 정확히 일치하는 `{field,value,id,text,source_url}` 사실이 있을 때만 밴드를 적용하며 근거가 없으면 null이다. 규모가 큰 업체가 더 적합하다는 가정은 실제 제품에 맞춰 재검토해야 한다.

taxonomy는 `{id,version,categories:[{id,label,aliases,source_codes}]}`로 확장한다. 분류 헬퍼는 source_category_name/source_category/source_category_code/industry_id를 정규화한 **완전 일치**로만 매핑하며 복수 분류 충돌이나 출처 없는 입력은 unclassified로 남긴다. 모델 분류도 taxonomy ID와 사실 ID를 검증한다. 일반 업종 가설을 업체 관측 사실로 바꾸지 않는다.

재점수는 저장된 assessment와 새 policy version만 사용한다. 수집·모델 호출을 수행하지 않는다. 출력에는 policy/release 버전, 항목별 값·가중치·기여·근거, missing_criteria, coverage, score_range, 보류 사유를 보존한다. 동점 순위는 account ID 순으로 고정한다. timestamp는 호출자가 `now`를 제공할 때만 기록하므로 동일 입력은 동일 결과다.
