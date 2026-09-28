import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parse, stringify } from 'yaml';

// Captures enter the registry as drafts; publication approval is separate.
export async function syncProductScreenRegistry(root, { reviewedBy, reviewedOn } = {}) {
  const file=path.join(root,'master/screen-assets.yaml');
  const registry=parse(await fs.readFile(file,'utf8'));
  const captures=JSON.parse(await fs.readFile(path.join(root,'fixtures/booklet/product-detail/screens.json'),'utf8'));
  for(const capture of captures) {
    if(!/^assets\/screens\/product-[a-z-]+\.png$/.test(capture.file))throw new Error('Unsafe screen registration path');
    const actual=createHash('sha256').update(await fs.readFile(path.join(root,capture.file))).digest('hex');
    if(actual!==capture.sha256)throw new Error(`Screen hash mismatch ${capture.id}`);
    const current=registry.assets.find(item=>item.id===capture.id);
    if(current&&current.file!==capture.file)throw new Error(`Screen ID is already owned: ${capture.id}`);
    if(current?.sha256===capture.sha256&&current.capture.commit===capture.commit)continue;
    if(!reviewedBy?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn??''))throw new Error(`New screen needs explicit neutral review: ${capture.id}`);
    const capturedOn=capture.captured_at.slice(0,10);
    const entry={id:capture.id,title:capture.title,feature_ids:capture.feature_ids,file:capture.file,sha256:capture.sha256,capture:{repository:'https://github.com/verydeeeeplearning/storemanager',commit:capture.commit,captured_on:capturedOn,data:'neutral_demo_data'},neutral_brand_check:{result:'passed',checked_by:reviewedBy,checked_on:reviewedOn,notes:'중립 가상 입력과 원본 UI 캡처다. 고객사 탐색 레일을 제외했다. 실제 백엔드·외부 실행 검증이 아니다.'},approval:{status:'draft',note:'제품 공통 상세 자료 검토용 캡처. 운영 발송 승인과 별개다.'}};
    const index=registry.assets.findIndex(item=>item.id===entry.id);
    if(index<0)registry.assets.push(entry);else registry.assets[index]=entry;
  }
  registry.state_note=`중립 가상 데이터의 제품 UI ${captures.length}종을 등록했다. 세부 캡처·소스 대조 근거는 fixtures/booklet/product-detail/에 있다. 운영 사용 승인은 별도다.`;
  const body=stringify(registry,{lineWidth:0});
  if(await fs.readFile(file,'utf8')!==body)await fs.writeFile(file,body);
  return registry;
}
