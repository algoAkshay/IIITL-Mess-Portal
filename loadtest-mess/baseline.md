# Admin Scalability Benchmark — Baseline

- **Machine CPU:** AMD Ryzen 7 5800H with Radeon Graphics (16 logical cores)
- **Machine RAM:** 15.86 GB
- **Database:** local Docker mongo:7
- **Dataset:** 5000 Buyers, 5000 DishRatings (fixed seed, 5 runs per operation)

| Operation | Median (ms) | Peak Heap Increase (MB) | DB Calls | Runs (ms) |
|---|---:|---:|---:|---|
| `admin/meals` (POST /api/admin/meals) | 2259.81 | 149.96 | 2 | 2866.35, 2740.49, 2259.81, 2112.25, 2172.97 |
| `Buyer.rolloverWeek` | 47009.52 | 188.23 | 12502 | 45877.99, 47009.52, 47827.47, 48145.99, 46931.88 |
| `admin/dishRatings` (GET /api/admin/dishRatings) | 167.93 | 14.92 | 2 | 338.42, 167.93, 149.45, 159.99, 212.6 |

## Baseline Verification Hashes / Outputs

- **Post-rollover Buyer state SHA-256:** `2da18162d5381dd8d968d39a70ac4762444ed7ffc16227d27f5b3164941236e7`
- **DishRatings summary:** `{"breakfast":{"count":1667,"average":3.02},"lunch":{"count":1667,"average":2.99},"dinner":{"count":1666,"average":3}}` (5000 rows)
- **Meals count output:** `[{"day":"monday","breakfast":2709,"lunch":2736,"dinner":2796},{"day":"tuesday","breakfast":2695,"lunch":2739,"dinner":2790},{"day":"wednesday","breakfast":2726,"lunch":2773,"dinner":2731},{"day":"thursday","breakfast":2757,"lunch":2688,"dinner":2753},{"day":"friday","breakfast":2722,"lunch":2772,"dinner":2809},{"day":"saturday","breakfast":2770,"lunch":2769,"dinner":2709},{"day":"sunday","breakfast":2790,"lunch":2767,"dinner":2812}]`
