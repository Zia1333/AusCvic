# FIXTURE: fake AU M1 data (not real statistics)

Hand-made files in the AU M1 shape of `docs/DATA_CONTRACTS.md` ("AU M1"), for front-end work before the real
Census 2021 / ERP / State Accounts data exists. **Every statistic is invented** (round numbers on purpose); only ids,
names, SA2 codes (a truncated sample), UCL points and grid cells are real. Every row carries a `_fixture` marker.
Never copy these files into `web/data/`. Regenerate with `uv run python tests/make_m1_fixture.py`;
`tests/test_m1_fixture.py` checks them against the contract.

Cities: Sydney (1GSYD), Melbourne (2GMEL), Gold Coast–Tweed Heads (3007, QLD + NSW), Canberra (8ACTE, national
capital, GDP not estimated), Geelong (2008), Townsville (3017).
