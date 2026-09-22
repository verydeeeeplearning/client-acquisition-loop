# Industry packs

These four packs are synthetic fixtures, not approvals for live outreach or claims of implemented customer deployments. They cover beauty/wellness, cafes/restaurants, education, and home services. The example domains and all demo records are synthetic.

`loadIndustryPacks(paths)` reads explicit JSON paths and returns an object keyed by `industry_id`. `validateIndustryPack(pack)` checks the shape and registered template names. Pack scenario IDs and feature IDs must also be present in the approved product release; artifact validation verifies those relationships before rendering.

Approved release scenarios supply `demo_template` and `demo_data`. Templates are restricted to `followup-v1`, `booking-v1`, and `inquiry-triage-v1`. Data contains `role_noun`, two to eight `synthetic_records` (`id`, `label`, `detail`, `draft`), three distinct `stages` (`initial`, `prepared`, `completed`), and button `copy` (`select`, `prepare`, `complete`, `reset`). All fields are plain bounded text; script, HTML, external URLs, contact addresses, and arbitrary template code are rejected. Changing selection invalidates prepared work; completion requires preparation; reset restores the initial state. Templates never contact external customer systems.

`validateDemoScenario(scenario, {industryPack, release, industryId})` validates compatibility and returns a copy of the synthetic data. The isolated compatibility fallback supports the existing approved synthetic fitness fixture only. A live release needs explicit registered template data regardless of industry. Live approval, eligibility, and product evidence remain separate runtime requirements; a valid JSON shape is not permission to send.

`loadMultiIndustryFixture({now})` returns `{config, release, accounts}` with agent workflow enabled, four supported accounts, one suppressed account, one unsupported account, and time-relative fixture eligibility. It retains mock delivery. Shared catalogue assets and the neutral common demo are independent of customer identity; personalized demos contain only that scenario's synthetic records.
