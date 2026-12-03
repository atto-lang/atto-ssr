# Hybrid SSR/client boundary v1 — design candidate

Status: proposed, not implemented. No new grammar, compiler release, or parity claim. Target profiles are build metadata until atto-spec ratifies source-level syntax. The client is untrusted from the server's perspective.

## Build graph and roles

A single .atto application has explicit server, client and shared entry roots. The checked dependency graph is partitioned by target and transitive effects/capabilities, not merely filename or a developer annotation. Server-only dependency reaching a client root fails before artifact emission, including through reexports, closures, generic specialization and generated initialization. Shared code cannot transitively access server-only or browser-only capabilities; platform-specific bindings are resolved per target.

- atto-ssr: route rendering, typed public view model, HTML/stream response, hydration manifest and handoff.
- atto-source.rs: checked frontend and native/browser-hosted compiler; emits guest core Wasm and its supported typed-IR ESM profile. Prefer a shared typed IR contract with atto-source.js; never silently mix independently checked semantics.
- atto-source.js: supported .atto -> ESM lowering, JS-side UI/event/DOM integration, source maps and tree shaking. Use JS for the UI boundary by default; no eval or runtime transpilation of untrusted input.
- atto-source.wasm: binary admission, explicit import ABI, worker execution, backend/mobile embedding and isolation. No ambient global access. Keep trusted host linking (#446) distinct from untrusted guest admission and the bounded scripting profile (#402).
- atto-browser: typed DOM, fetch, event and worker adapters. atto-spec: eventual normative source syntax, effects and wire semantics. atto-platform-conformance: actual compiled guest and browser evidence.

Production builds run the compilers before deployment. SSR requests invoke already-built render entrypoints, not a compiler per request. Dev/on-device compilation is an opt-in distinct workflow and must preserve compiler artifact approval and provenance. A native server can serve the same client artifacts as Node/Bun/Deno or an independently validated Wasmtime/WASI adapter; browser DOM and server WASI imports are different capabilities. The proposed profiles do not assert present engine support.

## Three artifacts and the handoff

1. Server bundle (native, JS or admitted Wasm) stays on server. It resolves authorized data and renders a safe typed HTML tree; use existing atto-ssr context-aware escaping and HTTP bodyless/HEAD rules.
2. Client ESM contains only explicitly client-reachable code; attaches event handlers, updates the DOM and calls typed remote actions. Static pages have no hydration payload by default. Per-island ESM entry and lazy load by interaction/visibility/idle only when appropriate.
3. Optional client Wasm modules contain coarse compute kernels or actor workloads. JS imports/instantiates approved content-addressed artifacts lazily; worker offload for long computation. No mandatory Wasm startup for ordinary DOM events. If unsupported, select a separately compiled and parity-tested ESM alternative or report unsupported, never silent semantic degradation.

Proposed manifest: schema version; build ID; stable island IDs; root selector derived from generated IDs (not user input); client entry and integrity digest; optional Wasm entry, digest, ABI/version and required features; public state schema ID/version; public state payload; typed action IDs; compatible server protocol version. Separate build-time immutable asset manifest from per-request state; do not accept asset URLs from serialized user state. Content-addressed assets with deployment-level integrity policy; same-origin external scripts and restrictive CSP by default. Never interpolate user JSON into executable JS; use safe inert transport (e.g. application/json with HTML-safe escaping or separate JSON response). Reject unknown IDs, duplicates, incompatible versions, malformed state, oversized payloads and cross-build manifests. On hydration mismatch preserve readable SSR HTML and recover only by explicit safe remount/reload; never duplicate event handlers.

## Types, trust and lifecycle

Serialization is a separate boundary from Sendable/actor ownership. Only explicitly public, bounded, versioned Serializable DTOs may cross the server/client boundary. No raw pointers, borrows, actor-local heap offsets, capabilities, server closure captures, secret/env values or host objects cross. For signed i64 use canonical decimal strings in JSON with range checks, BigInt at JS/Wasm edge; never truncate through JS Number. Define Option/Result tags, byte encoding, limits and unknown field behavior per version; negative tests required. Use same contract for native mobile clients.

Server action calls are versioned typed RPC with server-side validation, authentication, object-level authorization, CSRF protection where cookie authentication applies, bounded request bodies, replay/idempotency policy for mutations and stable public errors. Client validation is UX only. No privileged execution from client-supplied target names. Disconnects and cancellation propagate according to action policy. Client actor references are revocable opaque protocol handles, never server process addresses. Per-request render state and per-island owned memory cannot leak across users. Stale responses after disposal/generation change are ignored; dispose workers, listeners and buffers once.

## Performance policy

JS handles DOM/events/strings/network integration; Wasm is optional for measured compute, SIMD, binary transforms and isolated actor workloads. Batch transfers across JS/Wasm boundary, validate ptr+len against current memory, use owned copies by default; only explicitly bounded synchronous borrows inside one call, no retained memory view across grow/await. Avoid serializing entire server state, repeated DOM bridge calls and per-request compilation. Cache immutable module code rather than mutable instance state unless reset/isolation is proved. Host JS GC is not zero-guest-GC; browser engine Wasm compilation is not strict native AOT.

Mobile web: Chromium Android and Safari iOS device/browser lanes, same ESM+Wasm assets with feature probes, no assumed threads/SIMD/JSPI. Native mobile: platform-approved embedded engine/AOT or native Atto output, typed Swift/Kotlin or platform host bridge, app lifecycle/storage/network permissions; no claim that arbitrary JIT is allowed on iOS. PWA/offline caching optional and public assets only by default; never persist private SSR payloads indiscriminately.

## Acceptance gates

- Compile exact shared .atto fixture to JS and Wasm and verify equal checked outcomes (including i64 bounds, Option/Result, errors). Verify actual compiler digests, source tree, artifact digests and executed receipts. No synthetic host model substitutes.
- SSR HTML works without JS; one interactive island hydrates once; another lazy Wasm worker returns same result as JS; zero client references to private server symbols or embedded secrets; negative transitive dependency cases emit no artifact.
- XSS-shaped view model, hostile URL, malformed/oversized manifest, wrong build/schema, stale response, cross-user access, unauthorized action, cancellation and repeated teardown negative tests. Keep HEAD/bodyless and HTMX behavior from existing SSR candidates.
- Browser E2E: Chromium, Firefox, WebKit and real mobile Safari/Android smoke. Node/Bun/Deno server matrix and separately admitted native Wasmtime profile. JS-only fallback, Wasm-only compute, hybrid and static SSR. Missing features/test runners recorded as UNSUPPORTED/NOT_EXECUTED, not PASS.
- Benchmark static/JS-only/Wasm-only/hybrid under cold/warm and throttled mobile conditions: compressed bytes, TTFB, LCP, INP, hydration CPU/long tasks, boundary call count, worker startup, memory and server p95. No universal speed claim; choose smallest measured viable artifact.
- Formal targets: graph reachability noninterference (no client -> server-only edge); manifest admission exactness; ownership and cancellation state machine, no stale generation use and at-most-once teardown. Bounded model proof plus compiled execution evidence, not a replacement for the latter.

Existing work: atto-ssr #9/#10/#13/#15 (HTML/HTMX, typed nodes, HTTP response contracts) and #11 (compiler pinning) remain independent; legacy counterparts #13/#18/#31/#32/#33/#38 must not be discarded. This document complements them and changes no existing runtime code. No release or cross-org private source transfer authorized.


## Executable reference gate (2026-12-03)

The trusted build-time target-graph reference in `src/target-graph-v1.mjs` accepts up to 1024 resolved nodes and 8192 edges. It is **not** a compiler fact producer. For every edge u -> v, require role(v) = role(u) or role(v) = shared. Since a shared node may only reach shared, the base case (zero-length path) and induction over every successive edge prove that a path from a client root cannot reach a server node, and conversely; a shared root cannot reach either specific target. This proof assumes all edges and roles are correctly and completely extracted, including closures, generics, reexports and initializers. The real compiler must independently validate that premise before emission.

The test exhaustively enumerates 27 role assignments x 512 edge sets for three labeled nodes, comparing the edge rule with an independently computed Floyd-Warshall reachability oracle: 13,824 cases, 3,456 admitted and 10,368 rejected. All agree locally. Cycles and unreachable nodes are included; missing and duplicate facts fail closed. This bounded model and induction argument do not prove compiler completeness or absence of secrets in actual bundles.

The current counter-only hydration protocol uses compact JSON.stringify spelling, rejects duplicate keys/noncanonical escapes/whitespace, validates canonical signed i64 strings and full identifiers without trailing line terminators. This deliberate restriction is for the experimental ASCII-only schema, not a blanket policy for future public DTOs.

Next adapters: use resolved checked IR dependency facts (see atto-source.js #408, currently stacked on #403) and corresponding Rust/LLVM/Java/.NET/Forge producers, not source scanning. Pin graph schema and canonical logical identities; require a complete-facts marker from independently authenticated compiler provenance, and test cross-target negative source emits no artifact. The Wasm host and JS emitter consume the same checked contract. Do not represent the current host-only model as backend parity.

Local Node 22.16.0: 8/8 tests passed on exact four file blobs (handoff 83c18cc923eaf3032b9ff7784da66bf5384b8bc6, handoff tests a69bf014ab7d4cfd40344ad9fe92d6f17179ab9c, graph 768ca23a9aace8775358150f17960f4a8ffd4e65, graph tests cbb7e9c4e20d2f4369b10373038148af3bfdcfea). Full checkout, Chromium, compiler-emitted .atto, native mobile and other backend execution remain unverified.


## Bounded scalar RPC admission candidate

The reference host session accepts only a canonical compact JSON record (version, build, session, seq, action, value); value and seq are signed i64 decimal strings. The authenticated HTTP layer must select the session object from trusted credentials, not from the request's claimed session ID. The build-owned action registry is supplied after server-side object-level authorization and is snapshotted per session. No raw actor references, addresses, tokens, or arbitrary method names are admitted. The current prototype allows one strictly ordered synchronous in-memory request sequence; it is not a production RPC transport, distributed idempotency store, or concurrent actor dispatcher. Authorization revocation requires closing/replacing the session; real deployments need fresh authorization and authenticated session lookup on every request, CSRF controls where relevant, bounded session ownership/expiry and durable mutation idempotency where required.

Proof sketch: let last be the highest admitted sequence, initially zero. For any transition, closed or active sessions reject. A malformed, ungranted, mismatched or non-successor request leaves last unchanged and dispatches nothing. An admitted request sets last := last + 1 before calling the trusted handler, including on handler failure; last cannot exceed signed i64 max. Thus by induction last is monotone and each admitted sequence is unique within that session object. Once closed, no further dispatch is admitted. A reentrant call rejects before any state mutation. These claims assume synchronous trusted handlers; host exceptions are not transactional rollback and client cancellation cannot undo already committed effects. No cross-session, crash/restart or exactly-once network guarantee is implied.

The finite model compares actual implementation with an independent next-sequence oracle over all 6^5 operation sequences (7,776 sequences / 38,880 transitions). Negative cases include unknown action, wrong build/session, gaps, replay, noncanonical JSON, overflow, reentry and close. Separate response fences govern stale UI effects; they do not authorize server-side operations.

The native guest parity harness `scripts/verify-handoff-native.sh` consumes the same exact `handoff-kernel.atto` fixture as JS/Rust. It runs LLVM-generated machine code at O0/O2 and under ASan/UBSan; for Cranelift it links a generated object with a minimal C ABI host. It requires expected result 42 and rejects unbound source. These are scalar guest tests, not proof of native SSR or RPC implementation. Backend receipts must record exact source revisions, compiler/tree/artifact hashes, diagnostic and toolchain evidence.
