#lang racket/base

;; Which days occurrence-days is told to rewrite, on salishsea's own graph (decision 134,
;; st-d9r). It reads three inputs keyed by Pacific day (the occurrences, each report's
;; animals and the build's clock) and the water mask, which has no keys. Today's clock moves
;; every build, so whenever the mask changes, a keyed input has changed beside it: the run
;; must then rewrite every day, since every day's distances moved, not only the days the
;; keyed inputs name. Stelis decides that (`partial-run-deltas`, from 3bf414f); this holds
;; salishsea's graph to it, with the per-key maps stubbed in place of the snapshot's.

(require rackunit
         racket/file
         stelis/model
         stelis/cache
         stelis/history
         stelis/trace
         stelis/delta
         stelis/delta-explain
         stelis/rebuild-policy
         (only-in stelis/project project-partial-tasks)
         (only-in stelis/fan-out-key store-keyed)
         "salishsea.rkt")

(define g salishsea-graph)
(define root (make-temporary-file "salishsea-partial-~a" 'directory))
(define state (build-path root ".stelis"))
(define cache-dir (build-path state "cache"))

;; Each keyed relation's per-day map as the last build recorded it, and as it is now: one
;; day of occurrences moved, and the clock moved on (today's key changed, yesterday's left).
(define recorded
  (hash 'build.occurrences '(("2026-12-11" . "a:3") ("2026-12-12" . "b:5") ("2026-12-13" . "c:2"))
        'build.occurrence_animals '(("2026-12-12" . "x:1"))
        'snapshot.day_clock '(("2026-12-12" . "t0:1") ("2026-12-13" . "t0:1"))))
(define live
  (hash 'build.occurrences '(("2026-12-11" . "a:3") ("2026-12-12" . "b2:6") ("2026-12-13" . "c:2"))
        'build.occurrence_animals '(("2026-12-12" . "x:1"))
        'snapshot.day_clock '(("2026-12-13" . "t1:1"))))
(define digest-of
  (hash 'build.occurrences "occ-1" 'build.occurrence_animals "animals-1" 'snapshot.day_clock "clock-1"))

;; one recorded build in which each relation's producer wrote it with the recorded map
(void (history-append!
       state 'days g "0"
       (for/list ([(a producer) (in-hash (hash 'build.occurrences 'derive-occurrences
                                               'build.occurrence_animals 'derive-occurrence-animals
                                               'snapshot.day_clock 'snapshot))])
         (trace-record producer #f #f 'ok '() #f
                       (list (cons a (hash-ref digest-of a)))
                       (list (cons a (hash-ref recorded a)))
                       '()))))
;; what occurrence-days last read: those digests, and the old mask
(cache-store! cache-dir 'occurrence-days
              (snapshot "r" (hash 'build.occurrences "occ-1" 'build.occurrence_animals "animals-1"
                                  'snapshot.day_clock "clock-1"
                                  'water-mask.png "mask-1" 'water-mask.json "mask-json-1"))
              '() '())
(define env (make-build-env (lambda (_a _dir) #f) root cache-dir
                            #:resolve-store-keys (lambda (a) (hash-ref live a #f))))

(define (told changed)
  (define deltas (partial-run-deltas g 'occurrence-days (decision 'run 'input-changed changed) env state))
  (and deltas (deltas->rebuild+prune g 'occurrence-days deltas)))

(test-equal? "a day's occurrences and the clock moved: those days alone, yesterday's last rewrite included, nothing pruned"
             (told '(build.occurrences snapshot.day_clock))
             '(("2026-12-12" "2026-12-13") . ()))
(test-false "the water mask changed beside them: every day is rewritten (a full run)"
            (told '(build.occurrences snapshot.day_clock water-mask.png water-mask.json)))
(test-false "the mask with the clock alone, as on a build with no new report: every day too"
            (told '(snapshot.day_clock water-mask.png)))

(delete-directory/files root)

;; What the cases above take as given, which a change to salishsea.rkt could take away
;; without failing them: Stelis tells occurrence-days which days moved only if it is a partial
;; task and its directory is keyed by the occurrences' days; and a relation it reads is
;; observed, and so seen to change, only if the observer has a table for it.
(test-equal? "occurrence-days is the project's one partial task"
             (project-partial-tasks salishsea-project) '(occurrence-days))
(test-equal? "the day files are keyed by the occurrences' days, one file a day"
             (artifact-keyed-by (hash-ref (graph-artifacts g) 'days))
             (store-keyed 'build.occurrences "{}.json"))
(test-equal? "the build's clock is observed in its own table"
             (salishsea-relation-tables 'snapshot.day_clock) '("snapshot.day_clock"))
(test-equal? "every relation in the graph has a table to observe"
             (for/list ([(name a) (in-hash (graph-artifacts g))]
                        #:when (and (eq? (artifact-kind a) 'db-relation)
                                    (not (salishsea-relation-tables name))))
               name)
             '())
