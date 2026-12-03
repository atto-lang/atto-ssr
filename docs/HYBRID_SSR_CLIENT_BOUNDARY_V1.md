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
