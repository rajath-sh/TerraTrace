# TerraTrace: Comprehensive Software Engineering & Implementation Specification

> **Project Name:** TerraTrace (IEEE ClimateChain Prototype)  
> **Repository Folder:** `ieee_climate-main`  
> **Course / Context:** 5th Semester Cloud Computing — Experiential Learning (Cloud EL)  
> **Target Audience:** Software Evaluators, System Architects, Viva Examiners  
> **Document Purpose:** Complete, line-by-line software engineering breakdown of the frontend, backend, mathematical engines, Web Worker threads, machine learning models, database/storage layer, blockchain subsystem, and serverless cloud mapping.

---

## 1. System Overview & Architectural Paradigm

TerraTrace is architected as an **Edge-Cloud Hybrid Spatial Digital Twin**. It merges real-time numerical weather prediction (NWP) feeds, Copernicus atmospheric satellite grids, and OpenStreetMap (OSM) vector geometry into an interactive 3D WebGL environment with deterministic, physics-based simulations and cryptographic provenance.

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    HIGH-LEVEL SYSTEM ARCHITECTURE                                │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                                  │
│   [ External Data Providers ]                                                                    │
│   • Open-Meteo API (ECMWF IFS / NOAA GFS)                                                        │
│   • Copernicus CAMS (Satellite Atmosphere)                                                      │
│   • OpenStreetMap Overpass (Vector GIS)                                                          │
│   • UK Environment Agency (Rain Gauges)                                                          │
│                                │                                                                 │
│                                ▼                                                                 │
│   [ Edge / Serverless API Gateway Layer (Next.js / Cloudflare / Node / AWS Lambda) ]             │
│   • /api/climate           -> Provider aggregation, coordinate validation, in-memory caching     │
│   • /api/campus-forecast   -> GFS ensemble rainfall & solar radiation ingestion                 │
│   • /api/urban             -> Overpass vector polygon extraction, height & roof clipping         │
│   • /api/search            -> Global city geocoding                                              │
│                                │                                                                 │
│                                ▼                                                                 │
│   [ Client-Side Main Thread (Next.js 16 + React 19 + Three.js) ]                                 │
│   • React Three Fiber Scene -> 3D Building extrusion, astronomical sun lighting, tree crowns     │
│   • UI Dashboards           -> Strategy Lab, Evidence Lens, Rainwater Lab, Campus Resilience     │
│   • Local Storage Engine    -> IndexedDB 'terratrace-evidence' object store                      │
│                                │                                                                 │
│              ▲                 │ (Heavy Jobs Offloaded via PostMessage)                          │
│              │                 ▼                                                                 │
│   [ Dedicated Background Web Worker Threads ]                                                    │
│   • campus-analysis.worker.ts  -> Multi-year rainfall replays & route Dijkstra evaluations       │
│   • campus-planner.worker.ts   -> Multi-objective Pareto candidate optimization                  │
│   • campus-passport.worker.ts  -> Canonical JSON sorting & SHA-256 evidence sealing              │
│                                │                                                                 │
│                                ▼                                                                 │
│   [ Verification & Cryptographic Ledger Subsystem ]                                              │
│   • Pure TS In-Browser GBDT Engine -> Building Data Genome 2 Quantile Regression                 │
│   • Isolation Forest (64 Trees)   -> Multi-variate weather anomaly detection                     │
│   • Solidity Smart Contract        -> ClimateEvidenceRegistry.sol (Ganache / Sepolia)            │
│                                                                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Server API Layer (`app/api/`)

The backend is built using Next.js Route Handlers (`app/api/*/route.ts`) designed to run seamlessly on Node.js 22, Cloudflare Workers isolates, or AWS Lambda serverless functions.

### 2.1 `/api/climate/route.ts` — Meteorological & Air Quality Ingestion
* **Location:** [`app/api/climate/route.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/app/api/climate/route.ts)
* **Functionality:** Ingests live weather and Copernicus atmospheric data for any given latitude/longitude.
* **Resilience & Fallback Architecture:**
  1. Validates numerical coordinates: latitude $\in [-90, 90]$, longitude $\in [-180, 180]$.
  2. Queries Open-Meteo for `temperature_2m`, `relative_humidity_2m`, `rain`, `showers`, and `shortwave_radiation_instant`.
  3. Queries Copernicus CAMS via Open-Meteo for `pm2_5`, `pm10`, `carbon_monoxide`, and `ozone`.
  4. **Isolated Failure Guarantee:** If the Copernicus air-quality API fails or times out, the route still returns usable weather data; it **never silently merges old air data with new weather data**.
  5. **In-Memory Cache:** Responses are cached in the server isolate for 5 minutes (for complete responses) and 30 seconds (for partial responses) to prevent upstream API rate-limiting.
  6. **Static File Fallbacks:** When external networks are unreachable, it falls back to authentic, frozen reference snapshots: `public/climate-reference-v2.json` (captured Oct 12, 2026).

### 2.2 `/api/campus-forecast/route.ts` — High-Resolution Ensemble Ingestion
* **Location:** [`app/api/campus-forecast/route.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/app/api/campus-forecast/route.ts)
* **Functionality:** Retrieves NOAA GFS ensemble forecast members to capture probabilistic precipitation uncertainty.
* **Unit Safety:** Strictly enforces `precipitation_unit=mm`. If the upstream provider returns anything other than millimeter units, the handler rejects the payload rather than corrupting downstream hydrology calculations.

### 2.3 `/api/urban/route.ts` — OpenStreetMap Vector Ingestion
* **Location:** [`app/api/urban/route.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/app/api/urban/route.ts)
* **Functionality:** Executes Overpass QL queries over a $1.6 \times 1.6\text{ km}$ spatial bounding box around the selected city coordinates.
* **Data Extraction & Heuristics:**
  - Extracts building ways, relation nodes, mapped floors, and roof tags.
  - Height calculation priority:
    $$\text{Height} = \begin{cases} 
    \text{Mapped Tag (`height`)}, & \text{if present} \\
    \text{Building Levels (`levels`)} \times 3.0\text{ m}, & \text{if levels present} \\
    10.0\text{ m (Default assumption)}, & \text{otherwise}
    \end{cases}$$
  - Caps building height at $150\text{ m}$ to prevent rogue display distortions.
  - Computes 2D polygon footprint area using the shoelace surveyor formula projected into metric coordinates.

---

## 3. Mathematical & Algorithmic Core Libraries (`lib/`)

The core physics, hydrology, solar geometry, and machine learning models are located in `lib/`. They are implemented in pure, highly-optimized TypeScript with zero third-party math library dependencies.

### 3.1 Hydrological Differential Mass-Conservation Solver (`lib/water.ts`)
* **Location:** [`lib/water.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/lib/water.ts)
* **Purpose:** Simulates the continuous 24-hour water balance of a building roof connected to a detention/harvesting tank.
* **Key Function:** `waterBalance(active, feature, settings)`
* **Discrete Hourly Differential State Machine:**
  For hour $t \in [1, 24]$:
  ```typescript
  // 1. Runoff from roof catchment
  const roofRunoff = row.rainMm * (area / 1000) * settings.runoffCoefficient;
  
  // 2. Separation of connected inflow vs disconnected bypass
  const inflow = roofRunoff * settings.connectedFraction;
  const bypass = roofRunoff - inflow;
  
  // 3. Spillage before reuse (overflow occurs if tank capacity is exceeded)
  const overflow = Math.max(storage + inflow - settings.capacityM3, 0);
  
  // 4. Available water bounded by tank volume
  const available = Math.min(settings.capacityM3, storage + inflow);
  
  // 5. Non-potable reuse and storage update
  const reuse = Math.min(demand, available);
  storage = available - reuse;
  
  // 6. Release after tank
  const afterRelease = bypass + overflow;
  ```
* **Strict Residual Check:**
  $$\text{Residual} = \text{Initial Storage} + \sum \text{Inflow} - \sum \text{Overflow} - \sum \text{Reuse} - \text{Final Storage}$$
  If $|\text{Residual}| > 10^{-6}$, the simulation terminates with an error.
* **Candidate Capacity Sweep (`capacitySweep`):**
  Evaluates 8 standardized candidate capacities ($[0, 1, 2.5, 5, 10, 25, 50, 100]\text{ m}^3$) plus user custom capacity under an identical zero-initial-fill baseline to determine the marginal efficiency of larger tanks.

---

### 3.2 Astronomical Solar Mechanics & 3D Ray-Casting (`lib/campus-shade.ts`)
* **Location:** [`lib/campus-shade.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/lib/campus-shade.ts)
* **Purpose:** Computes true solar celestial positions and dynamic 3D ray-cast ground shadows from building envelopes and tree canopies.

#### Astronomical Solar Vector Equations:
```typescript
export function sunPosition(dateISO: string, hour: number, lat: number, lon: number): SunPosition {
  // Julian Day and Julian Century calculation
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525.0;
  
  // Geometric mean longitude & anomaly of the sun
  const L = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const M = (357.52911 + t * (35999.05029 - t * 0.0001537)) % 360;
  
  // Equation of center & apparent solar longitude
  const C = Math.sin(M * DEG) * (1.914602 - t * (0.004817 + 0.000014 * t)) + ...;
  const lambda = L + C - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  
  // Obliquity of ecliptic & Solar Declination (delta)
  const decl = Math.asin(Math.sin(ob) * Math.sin(lambda * DEG));
  
  // Solar Altitude and Azimuth
  const altitude = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha));
  const azimuth = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + 180;
  
  return { altitude: altitude / DEG, azimuth, direction: { x, y, z } };
}
```

#### Ellipsoidal Tree Crown Ray Intersection:
To test whether a ground point $P(x, z)$ is shaded by a 3D tree crown at $(t_x, t_z)$ with height $h$ and radius $r$:
```typescript
function crownHit(p: Vec2, sun: SunPosition, x: number, z: number, height: number, r: number) {
  const vr = Math.min(height * 0.5, r * 1.2), cy = height - vr;
  const dx = (p.x - x) / r, dz = (p.z - z) / r, dy = -cy / vr;
  const sx = sun.direction.x / r, sz = sun.direction.z / r, sy = sun.direction.y / vr;
  
  // Quadratic intersection of ray with unit sphere
  const a = sx*sx + sy*sy + sz*sz;
  const b = 2 * (dx*sx + dy*sy + dz*sz);
  const c = dx*dx + dy*dy + dz*dz - 1;
  const discriminant = b*b - 4*a*c;
  return discriminant >= 0 && (-b + Math.sqrt(discriminant)) / (2*a) >= 0;
}
```

#### Shaded Pedestrian Path Routing:
Implements a modified Dijkstra algorithm over the OpenStreetMap campus walking graph (`WalkGraph`), weighting edges by direct solar exposure duration:
$$\text{Cost}(e) = \text{Length}(e) \times (1.0 + \kappa \cdot \mathbb{I}_{\text{unshaded}})$$
Where $\kappa$ penalizes direct sunlight exposure, allowing users to find the coolest walking route across campus.

---

### 3.3 In-Browser Machine Learning: GBDT Demand Benchmark (`lib/campus-demand.ts`)
* **Location:** [`lib/campus-demand.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/lib/campus-demand.ts)
* **Model Type:** Gradient Boosted Decision Tree (GBDT) Quantile Regressor trained on Building Data Genome 2 (BDG2).
* **Quantiles:** $q = 0.10$ (lower bound), $q = 0.50$ (median expected), $q = 0.90$ (upper bound).
* **Pure TypeScript Tree Traversal:** The tree structure is stored in typed arrays (`left`, `right`, `feature`, `threshold`, `value`). The browser evaluates predictions in sub-millisecond time without loading Python or WebAssembly:
  ```typescript
  export function predictDemandTree(tree: DemandTree, features: number[]): number {
    let index = 0;
    while (true) {
      if (tree.left[index] === -1 && tree.right[index] === -1) {
        return tree.value[index]; // Leaf reached
      }
      const featureVal = features[tree.feature[index]];
      index = featureVal <= tree.threshold[index] ? tree.left[index] : tree.right[index];
    }
  }
  ```

---

### 3.4 Unsupervised Isolation Forest Anomaly Engine (`lib/intelligence.ts`)
* **Location:** [`lib/intelligence.ts`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/lib/intelligence.ts)
* **Purpose:** Detects anomalous multi-variate environmental combinations (temperature, relative humidity, PM₂.₅) across 72 forecast hours.
* **Architecture:** Builds an ensemble of 64 isolation trees using a deterministic Linear Congruential Generator (seed = 2026) for reproducible evidence sealing.
* **Path Length Anomaly Score:**
  $$s(x, n) = 2^{-\frac{\mathbb{E}(h(x))}{c(n)}}$$
  Where $h(x)$ is path length and $c(n) = 2(\ln(n - 1) + 0.5772156649) - \frac{2(n - 1)}{n}$ is the average depth of an unsuccessful search in a Binary Search Tree.

---

## 4. Web Worker Multithreading Architecture

To guarantee smooth 60 FPS 3D rendering and camera manipulation, intensive spatial and statistical computations are offloaded to **HTML5 Web Workers**:

| Worker File | Responsibilities Offloaded | Trigger / Call Site |
| :--- | :--- | :--- |
| **`campus-analysis.worker.ts`** | Multi-year historical rain replays (2018, 2020, 2025), ensemble storage spreads, and full graph route calculations. | Triggered when user selects a building or toggles storage capacity. |
| **`campus-planner.worker.ts`** | Evaluates hundreds of candidate trade-offs across water targets, canopy shade budgets, and installation costs to identify Pareto-optimal solutions. | Triggered inside the Action Planner tab. |
| **`campus-passport.worker.ts`** | Executes deep object canonicalization, recursive key sorting, and SHA-256 cryptographic hashing to seal Action Passports. | Triggered when user clicks "Seal Action Passport". |

---

## 5. Persistence & Browser Database Layer (`lib/storage.ts`)

TerraTrace eliminates reliance on fragile browser `localStorage` by implementing a transactional **IndexedDB** document engine:
* **Database Name:** `terratrace-evidence` (Version 1)
* **Object Store:** `records`
* **Stored Entities:**
  1. `receipts`: Array of canonicalized cryptographic proof objects.
  2. `campus-proposals`: Saved campus plans with frozen snapshots of geometry, tree positions, and weather history.
  3. `strategies`: District planning alternatives (cool roofs, PV allocations).
* **Fallback & Migration:** Gracefully detects and migrates legacy `localStorage` records into IndexedDB upon first boot.

---

## 6. Cryptographic Evidence Ledger & Blockchain Integration

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              ACTION PASSPORT EVIDENCE ENVELOPE                         │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   {                                                                                    │
│     "schema": "terratrace-action-passport-v1",                                         │
│     "observationId": "0x4f8a... (Hash of raw source data + coordinates)",              │
│     "payloadDigest": "0x9e12... (SHA-256 of sorted-key JSON)",                         │
│     "canonicalization": "TerraTrace sorted-key JSON v1",                               │
│     "sources": [                                                                       │
│       { "provider": "Open-Meteo", "retrievedAt": "2026-10-12T17:09:48Z", ... },        │
│       { "provider": "OpenStreetMap", "baseTimestamp": "2026-10-12T00:00:00Z", ... }    │
│     ],                                                                                 │
│     "geometryDigest": "0xbc33... (SHA-256 of building polygon vertices)",              │
│     "assumptions": { "runoffCoeff": 0.85, "tankCapacityM3": 10.0, ... },               │
│     "results": { "totalRunoffM3": 14.2, "reusedM3": 8.0, "overflowM3": 1.1 }           │
│   }                                                                                    │
│                                                                                        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Canonical JSON Hashing (`lib/proof.ts`)
To prevent cryptographic mismatches caused by arbitrary JSON key ordering, `lib/proof.ts` implements recursive key sorting:
```typescript
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const sortedKeys = Object.keys(value as Record<string, unknown>).sort();
  return `{${sortedKeys.map(k => `${JSON.stringify(k)}:${canonicalize((value as Record<string, unknown>)[k])}`).join(',')}}`;
}
```

### 6.2 Solidity Smart Contract (`contracts/ClimateEvidenceRegistry.sol`)
* **Solidity Version:** `^0.8.24`
* **Compiler:** `solc`
* **Access Control:** Publisher-only pattern (`immutable publisher`).
* **Anti-Replay / Anti-Double-Spending Protection:**
  - `records[observationId]` ensures an observation cannot be anchored twice.
  - `registeredPayloads[payloadDigest]` ensures an identical plan digest cannot be registered under a different ID.
* **Automated Testing Harness:** [`scripts/verify-contract.mjs`](file:///c:/Users/rajat/OneDrive/Desktop/EL%20projects/5th%20sem/cloud%20el/ieee_climate-main/scripts/verify-contract.mjs) spins up an in-memory Ganache EVM, compiles the contract via `solc`, deploys it, tests write/read operations, tests unauthorized access rejection, and verifies gas limits.

---

## 7. Cloud-Native AWS Free-Tier Serverless Architecture

To adapt TerraTrace for enterprise cloud evaluation at **$0.00 operational cost**, the components map cleanly to AWS managed services:

```mermaid
flowchart LR
    A["External Weather & Copernicus Feeds"] --> B["Amazon API Gateway (HTTP API)"]
    B --> C["AWS Lambda (Ingestion Microservice)"]
    C --> D[("Amazon DynamoDB (Cache & State)")]
    C --> E["Amazon EventBridge"]
    E --> F["AWS Lambda (Simulation Worker)"]
    F --> G[("Amazon S3 (Action Passport Archive)")]
    E -->|Extreme Rain Detected| H["Amazon SNS (Email Alerts)"]
    I["Browser 3D Client"] <--> B
```

### 7.1 AWS Services Mapping:
1. **Amazon API Gateway:** Exposes lightweight HTTP routes (`/climate`, `/forecast`, `/urban`) with zero server maintenance.
2. **AWS Lambda:** Runs the ingestion validator and mass-balance solver in Node.js 22 runtime. Auto-scales from 0 to 1,000 concurrent executions.
3. **Amazon DynamoDB:** Stores 5-minute meteorological caches and district state records with automatic TTL expiration.
4. **Amazon S3:** Stores sealed Action Passport JSON envelopes with S3 Object Lock for immutable regulatory compliance.
5. **Amazon SNS:** Dispatches real-time email/SMS alerts to campus facility teams when rainfall exceeds detention tank capacity.

---

## 8. Test Suites & Verification Harness (`tests/`)

TerraTrace includes 10 dedicated test suites executable via `tsx`:

```powershell
npm test                  # Core data integrity and ML isolation forest tests
npm run test:twin         # District twin area allocation and solar geometry tests
npm run test:water        # Hydrology mass conservation and 24-hr boundary tests
npm run test:campus       # Campus water, shade, demand, and evidence tests
npm run test:contract     # In-memory Ganache EVM deployment & Solidity checks
```

* **`tests/water.ts`**: Verifies floating-point conservation, zero-fill initial conditions, invalid unit rejections, and spillage timing.
* **`tests/campus-demand.ts`**: Verifies exact mathematical parity between Python `scikit-learn` model weights and TypeScript in-browser tree evaluations.
* **`tests/campus-shade.ts`**: Verifies that astronomical sun positions at solar midnight result in negative altitudes and 100% shade coverage.

---

## 9. Developer Setup & Execution Guide

### 9.1 Prerequisites
* **Node.js:** `>= 22.13.0`
* **Python:** `>= 3.10` (Only needed for retraining BDG2 demand models)

### 9.2 Running Local Preview
```powershell
# 1. Install dependencies
npm run install:ci

# 2. Set the mandatory local preview flag
$env:TERRATRACE_LOCAL_PREVIEW = '1'

# 3. Start development server
npm run dev

# 4. Run full test suite
npm test
npm run test:twin
npm run test:water
npm run test:contract
```

---

## 10. Summary Evaluation Matrix for Evaluators

| Feature Dimension | Implementation in `ieee_climate-main` |
| :--- | :--- |
| **Frontend Rendering** | React 19, Next.js 16, Three.js (`@react-three/fiber`), Tailwind CSS v4 |
| **Multithreading** | 3 Dedicated Web Workers (`analysis`, `planner`, `passport`) |
| **Hydrology Physics** | Discrete hourly differential conservation ($S_t + I_t = S_{t+1} + Y_t + O_t$) |
| **Solar Mechanics** | Julian date celestial mechanics + 3D ellipsoidal crown ray-casting |
| **Machine Learning** | 64-Tree Isolation Forest + Pure TS GBDT Quantile Regressor |
| **Database / Persistence** | Transactional IndexedDB (`terratrace-evidence`) |
| **Data Provenance** | Canonical sorted-key JSON v1 + SHA-256 + Solidity 0.8.24 registry |
| **Cloud Readiness** | 100% Serverless AWS Free Tier compatible ($0.00 / month) |

