# Controlled RelateDB retrieval benchmark

## Reproduce

Run both orders on a quiet machine from the repository root. The script creates and removes its own temporary stores.

```sh
pnpm exec tsx scripts/intelligence-retrieval-benchmark.ts small-first
pnpm exec tsx scripts/intelligence-retrieval-benchmark.ts large-first
```

The runner seeds two independent real RelateDB graphs with 250 and 1,000 memories. Both graphs contain the same first 250 records. Each record contains a project fact and a link to its corresponding synthetic checkout file. A session's working directory is a non-Git folder. Each case receives the same 25 file-targeted queries and uses the normal Devpilot memory service. Every sample checks that the cited fixture was retrieved.

The cold metric times the first targeted search after creating a fresh memory service and closing the previous worker. The store already has its data and schema. The operating system file cache remains in place. An empty-store enable timing is printed separately. Each run measures four cold reopens per size, alternating which size goes first.

The warm phase starts with 50 unmeasured searches and 50 unmeasured prompt preparations per size. It then measures 250 searches and 250 new-session prompt preparations per size, using ten repetitions of the 25 queries. Search and preparation alternate in paired order across sizes, with each query measured first equally often on both sizes. Prompt timing begins after constructing the fixture session and user item, and includes automatic context selection and packing. Requests run sequentially. Percentiles use nearest rank. The output includes the platform, CPU, Node version and available Linux cgroup metrics.

These runs used Linux x64 kernel 6.18.64, Node 24.22.3 and RelateDB 1.5.0 on a shared host with an AMD EPYC 9V74 CPU. The container had a four-CPU quota, affinity for CPU IDs 0 through 4, and a 16 GiB memory limit. Search timings include project scope resolution and worker IPC as well as graph work. Git repositories, concurrent writes and other query mixes can produce different results.

## Results

Each row contains 250 timed searches, 250 timed prompt preparations and four cold worker reopens. Warm percentiles are p50 / p95 / p99 in milliseconds. Cold ranges cover all four samples.

| Seed order | Memories | Warm search | Warm prompt preparation | Cold first search | Empty-store enable |
| --- | ---: | ---: | ---: | ---: | ---: |
| 250 then 1,000 | 250 | 3.91 / 6.59 / 12.02 | 6.09 / 9.50 / 11.82 | 124.43–187.19 ms | 288.35 ms |
| 250 then 1,000 | 1,000 | 4.05 / 6.69 / 10.19 | 6.13 / 9.38 / 13.93 | 164.69–182.15 ms | 120.60 ms |
| 1,000 then 250, quiet repeat | 250 | 3.69 / 5.81 / 7.57 | 5.77 / 8.12 / 12.10 | 125.93–194.25 ms | 151.73 ms |
| 1,000 then 250, quiet repeat | 1,000 | 3.75 / 5.43 / 11.53 | 5.85 / 8.04 / 10.42 | 154.65–228.45 ms | 175.30 ms |

The timed warm phase took 5.54 seconds in the small-first run and 5.13 seconds in the quiet large-first repeat. One-minute load averages were 0.49–0.53 and 0.58–0.63 respectively. Neither phase added a CPU-throttled cgroup period. The largest warm search in the quiet runs was 50.93 ms. The bridge event-loop delay monitor reported p99 values of 11.99 and 11.95 ms across the phases, with peaks of 14.12 and 42.47 ms.

An earlier large-first pass overlapped a local Electron smoke. Its warm search p95 was 6.61 ms at 250 memories and 6.49 ms at 1,000. Its 250-memory maximum was 78 ms. The table uses the quiet repeat for that order.

Across both quiet orders, warm search p95 ranged from 5.43 to 6.69 ms, and warm prompt preparation p95 ranged from 8.04 to 9.50 ms. The earlier gap did not recur under this matched workload. The near-equal medians and changing tail samples support comparing warmed percentiles across repeated runs. This experiment covers two small graphs and a fixed query mix.

## Earlier measurements

The single-size script took 25 searches per run with no explicit retrieval warm-up. It recorded 49.74 ms search p95 at 250 memories and 4.55 ms at 1,000 memories. Their p50 values were 4.47 ms and 3.64 ms. With 25 observations, p95 is the second-slowest sample. The 250-memory run also recorded 39.78 ms p99 event-loop delay across its workload, compared with 13.05 ms for the 1,000-memory run. A separate 250-memory run alongside regression tests recorded 82.56 ms search p95. These measurements provide evidence of variable latency under the original protocol. The logs lack per-request scheduler attribution.
