# Failure learning benchmarks

The local runs used Linux x64, Node 24.22.3 and four available AMD EPYC 9V74 CPUs. Each project was seeded with 120 failure episodes and an existing memory and work item. After a warm-up, one session queried the shared database while a second session submitted bounded failure reports. Measurements include backend work and database-owner IPC. Neither run used live providers.

| Dataset | Indexed files | Declarations | Edges | Code graph coverage |
| --- | ---: | ---: | ---: | --- |
| Generated TypeScript chain | 250 | 250 | 498 | Complete |
| DevPilot at `6bdfae8` | 1,215 | 68,306 | 169,961 | Partial, with 60,493 unresolved relationships |

| Operation | Sparse p50 / p95 / p99 | DevPilot p50 / p95 / p99 |
| --- | ---: | ---: |
| Exact signature lookup, 30 requests | 21.39 / 36.80 / 55.95 ms | 21.68 / 63.32 / 65.75 ms |
| Related file lookup, 25 requests | 40.84 / 53.88 / 135.37 ms | 46.79 / 72.71 / 292.29 ms |
| Warm direct graph writes, 116 writes | 5.47 / 6.68 / 7.47 ms | 5.98 / 7.92 / 8.72 ms |
| Concurrent end-to-end reports, 51 / 62 writes | 30.57 / 42.46 / 123.29 ms | 36.79 / 80.49 / 262.30 ms |
| Backend event-loop delay, p99 | 13.09 ms | 24.00 ms |

All observed concurrent writes completed. The exact and related p95 latencies met the local targets for these workloads. The dense related-query p99 reached 292.29 ms. Automatic context has a 230 ms deadline and ordinary prompt preparation continues if enrichment misses its budget. These samples do not measure advisory omission frequency under sustained use.

| Shared database operation | Sparse p95 before → during reports | DevPilot p95 before → during reports |
| --- | ---: | ---: |
| Memory search | 11.88 → 19.98 ms | 18.66 → 30.41 ms |
| Code search | 176.39 → 43.70 ms | 73.48 → 99.75 ms |
| Handover overview | 21.35 → 25.17 ms | 191.64 → 164.17 ms |

Each phase comparison uses 18 samples before and during writes. At that sample size the p95 is the maximum. Sparse code search and dense handover each had a longer single sample before concurrent capture began, so their p95 decreases give little evidence of a speedup. Memory search was slower with concurrent capture on both datasets. Dense code-search p50 increased from 66.39 to 67.37 ms. The results describe one workload with a short pause between writes. They leave sustained multi-project throughput and larger graphs for further measurement.

## Controlled replay

The replay retrieved one verified historical approach and one previously unsuccessful attempt. It rejected an unrelated successful command as proof. A semantic symbol lookup found the episode through a shared File even though the diagnostic omitted the file name. After a new app instance opened the same project, a real repeated exit linked to the earlier episode. The final replay measured 25.39 ms for an exact lookup and asserted that the actual provider-bound prompt contained the prior episode within its byte budget. It delivered 1,013 bytes of advisory context. The disabled run delivered zero bytes. The replay verifies retrieval and delivery only. It has no live agent outcome, token usage or repeated-investigation measurement.

```sh
pnpm failures:demo
pnpm failures:benchmark
pnpm failures:benchmark --repo .
```
