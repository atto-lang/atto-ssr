; Scalar RPC admission abstraction: exact canonical decoding and authorization are
; represented by booleans. This proves transition invariants, not parser fidelity,
; transport authentication, handler rollback, or persistence across restarts.
(set-logic QF_LIA)
(define-fun max-seq () Int 9223372036854775807)
(define-fun bounded ((n Int)) Bool (and (<= 0 n) (<= n max-seq)))
(define-fun admit ((last Int) (seq Int) (closed Bool) (active Bool) (valid Bool) (granted Bool)) Bool
  (and (bounded last) (not closed) (not active) valid granted (< last max-seq) (= seq (+ last 1))))
(define-fun step ((last Int) (seq Int) (closed Bool) (active Bool) (valid Bool) (granted Bool)) Int
  (ite (admit last seq closed active valid granted) seq last))
(declare-const last Int)
(declare-const seq Int)
(declare-const closed Bool)
(declare-const active Bool)
(declare-const valid Bool)
(declare-const granted Bool)
(declare-const result Int)
(assert (bounded last))
(assert (= result (step last seq closed active valid granted)))
; Inductive preservation of bounded and monotone state.
(push)
(assert (or (not (bounded result)) (< result last)))
(check-sat)
(pop)
; No state mutation on denied requests.
(push)
(assert (not (admit last seq closed active valid granted)))
(assert (not (= result last)))
(check-sat)
(pop)
; No replay of the same sequence after admission (even handler failure).
(push)
(assert (admit last seq closed active valid granted))
(assert (admit result seq false false true true))
(check-sat)
(pop)
; Closed, active, unauthorized or malformed requests cannot be admitted.
(push)
(assert (or closed active (not valid) (not granted)))
(assert (admit last seq closed active valid granted))
(check-sat)
(pop)
; Exhaustion cannot wrap around.
(push)
(assert (= last max-seq))
(assert (admit last seq closed active valid granted))
(check-sat)
(pop)
; Positive witness: ordinary successor.
(push)
(assert (= last 0))
(assert (= seq 1))
(assert (admit last seq closed active valid granted))
(check-sat)
(pop)
; Mutation: failure incorrectly rolls the sequence back, enabling replay.
(push)
(assert (admit last seq closed active valid granted))
(assert (admit last seq false false true true))
(check-sat)
(pop)
; Mutation: accepting >= last instead of successor permits a replay.
(push)
(assert (> last 0))
(assert (= seq last))
(assert (>= seq last))
(check-sat)
(pop)
