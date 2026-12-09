# Codebase graph benchmark

Measured at revision `59cee452a9c8c35973ecf46489a1bb0aaa69c97e` on Linux x64 with four available AMD EPYC 9V74 CPUs, Node.js 24.22.3, Git 2.56.1, and RelateDB 1.5.0. Both commands use a temporary Devpilot profile, the real backend, Git intake, compiler worker and database owner. No live agents are required.

```sh
pnpm codebase:benchmark 250,1000,5000
pnpm codebase:benchmark --repo .
```

The generated repositories each contain one exported function per file. Every file after the first imports and calls the function in its predecessor. The Devpilot checkout is a denser, mixed-language workload. The measured impact query follows up to three hops and returns up to 16 results. Queries use eight warm-up requests followed by 40 observations. Build and refresh times come from one end-to-end run per dataset. The checkout is read-only in this experiment, so the single-file and effective refresh measurements apply to the generated fixtures.

## Index and resource use

| Dataset | Files | Symbols | Relationships | Initial build | Unchanged refresh | Single-file refresh | Effective overlay | Artifact reuse after single-file change | Final store | Peak bridge / process-tree RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| Generated 250 | 250 | 250 | 498 | 1.67 s | 1.13 s | 1.22 s | 1.20 s | 249 / 250 | 0.27 MiB | 123.51 / 444.78 MiB |
| Generated 1,000 | 1,000 | 1,000 | 1,998 | 2.07 s | 1.16 s | 1.59 s | 1.85 s | 999 / 1,000 | 0.95 MiB | 158.37 / 539.79 MiB |
| Generated 5,000 | 5,000 | 5,000 | 9,998 | 4.91 s | 1.45 s | 3.89 s | 4.22 s | 4,999 / 5,000 | 4.93 MiB | 214.12 / 771.86 MiB |
| Devpilot | 1,188 | 66,242 | 164,210 | 44.71 s | 1.69 s | — | — | — | 93.82 MiB | 270.70 / 2,021.25 MiB |

All three generated graphs reported complete coverage for the supported analyzer. The Devpilot graph included all 1,188 eligible files and reported partial semantic coverage. The index reported 58,452 unresolved sites, and 187 non-source entries were excluded. Bridge and descendant RSS were sampled during the initial build with `ps` approximately every 120 ms. Summed RSS can count shared pages more than once. Store sizes are for the profile after shutdown and include memory and the published generations produced by the measurement. The bridge event-loop delay at p99 was 13.99 ms on the 5,000-file workload and 15.98 ms on Devpilot. The highest observed bridge delay on Devpilot was 36.41 ms.

The 5,000-file fixture demonstrates capacity for small files with sparse relationships. Devpilot's denser graph required roughly 2 GiB of sampled process-tree RSS. Changed snapshots reuse most persisted artifacts on the generated workloads and still reanalyze the restricted compiler catalog. The 5,000-file single-file refresh was about 21% faster than the initial build. Unchanged refresh retained the same generation without semantic analysis. Discovery, compiler resolution and publication are included in the total. This run did not separately time those stages, configuration invalidation, branch switching or automatic prompt assembly.

## Warm query latency

Values are p50 / p95 / p99 in milliseconds. Timings include scope resolution, worker communication and serialization.

| Dataset | Symbol search | File inspection | File impact |
| --- | ---: | ---: | ---: |
| Generated 250 | 23.63 / 31.00 / 84.65 | 25.13 / 30.00 / 32.14 | 31.77 / 34.28 / 40.89 |
| Generated 1,000 | 26.36 / 30.71 / 124.82 | 25.64 / 30.22 / 32.99 | 44.23 / 69.53 / 123.25 |
| Generated 5,000 | 29.97 / 49.02 / 151.99 | 27.13 / 30.96 / 33.17 | 90.67 / 100.79 / 191.74 |
| Devpilot | 64.21 / 144.16 / 230.42 | 33.96 / 43.90 / 47.21 | 981.42 / 1,208.48 / 1,302.11 |

Devpilot's `server/app.ts` impact workload exceeded the 300 ms target at both the median and p95. The dense checkout also exceeded the 100 ms symbol-search target at p95. Its much higher relationship density is part of that workload difference.

## Phase 1 memory on the shared store

The same Git project starts with 35 memory facts and no published graph. A second session searches for memories linked to the target file before, during and after the initial code build. Every fifth concurrent operation is a memory write. Values are p95 milliseconds. The after-build sample includes the additional facts written during indexing.

| Dataset | Search before | Search while building | Search after publication | Write while building | Concurrent errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| Generated 250 | 14.31 | 40.44 | 15.96 | 27.63 | 0 |
| Generated 1,000 | 14.96 | 50.76 | 15.32 | 52.57 | 0 |
| Generated 5,000 | 12.13 | 48.58 | 21.91 | 60.19 | 0 |
| Devpilot | 13.61 | 119.02 | 26.17 | 142.01 | 0 |

The Devpilot build had 210 successful concurrent searches and 52 successful writes. Some generated builds completed after only two concurrent writes, so their tail measurements should be treated as individual observations. The existing Phase 1 benchmark remains reproducible with its own workload. [Phase 1 benchmark](BENCHMARK.md)
