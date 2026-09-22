# Synthetic development fixtures

All names, websites, store counts, product claims, eligibility and consent references in this directory are **invented test data**. They describe no real customer, deployed product, verified consent, or official business observation. Example domains are never fetched by the fixture workflow. No API key or invented government endpoint is provided.

`loadFixture({now})` loads the base campaign configuration, approved fixture product release and six source records. Dates for collection and eligibility are relative to the injected clock; the older `2025-12-31` observation date remains unchanged.

| HQ ID | Expected fixture branch |
|---|---|
| hq-alpine | Eligible fitness HQ, two brand records merged by authoritative HQ ID |
| hq-harbor | Eligible fitness HQ |
| hq-muted | Explicitly suppressed |
| hq-unknown | Identity unverified |
| hq-retail | Unsupported industry |

Configured source imports use `importConfiguredSource({id, approved:true, type:'file'|'api', path|url, records_path, fields})`. `fields` maps normalized names to dotted source paths, for example `{id:'headquarters.id', name:'headquarters.name', industry_id:'industry', website:'url', as_of_date:'reference_date'}`. File imports may include `public_source_url`. The caller must configure the actual approved official dataset endpoint and authentication separately; this implementation does not invent a source or silently authorize contact.

Website collection validates all DNS addresses and every redirect, pins the checked address for native HTTP requests, and collects only same-origin HTML pages within page/byte/time limits. Extracted text is explicitly untrusted and must never become tool instructions. Name matching establishes only the bounded website identity observation; eligibility remains a separate policy decision. Older source observation dates are preserved.
