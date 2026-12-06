# Admin Scalability Benchmark — Before vs After

- **Machine CPU:** AMD Ryzen 7 5800H with Radeon Graphics (16 logical cores)
- **Machine RAM:** 15.86 GB
- **Database:** local Docker mongo:7
- **Dataset:** 5000 Buyers, 5000 DishRatings (fixed seed, 5 runs per operation)

| Operation | Before Median (ms) | After Median (ms) | Before Peak Heap (MB) | After Peak Heap (MB) | Before DB Calls | After DB Calls | Output Equality |
|---|---:|---:|---:|---:|---:|---:|---|
| `admin/meals` | 2259.81 | 79.04 | 149.96 | 0.52 | 2 | 1 | PASS (exact match) |
| `Buyer.rolloverWeek` | 47009.52 | 2660.58 | 188.23 | 30.14 | 12502 | 16 | PASS (SHA-256 match) |
| `admin/dishRatings` | 167.93 | 105.21 | 14.92 | 18.84 | 2 | 3 | PASS (exact match) |

## Output Equality Verification

- **Meals output exact match:** PASS
- **Post-rollover Buyer state SHA-256:** `2da18162d5381dd8d968d39a70ac4762444ed7ffc16227d27f5b3164941236e7` (matches baseline `2da18162d5381dd8d968d39a70ac4762444ed7ffc16227d27f5b3164941236e7`)
- **DishRatings summary & rows exact match:** PASS (5000 rows)

## After Run Details (ms per run)

- `admin/meals`: 162.58, 85.67, 79.04, 69.24, 60.77
- `Buyer.rolloverWeek`: 2660.58, 3130.85, 2427.89, 2692.18, 2332.36
- `admin/dishRatings`: 185.82, 129.71, 95.4, 100.12, 105.21
