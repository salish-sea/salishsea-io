#lang racket/base

;; Every code file the salishsea graph declares exists in the checkout. A declared
;; file that is gone makes its task's input address unresolvable, so the task can
;; never be skipped: when salishsea #664 deleted src/supabase.ts, eight tasks that
;; named it reran on every five-minute build for sixteen days, and nothing said so
;; but --explain (st-wn4). Needs the checkout, so CI, which has none, skips. Files
;; under dist/ are checked when the checkout has a dist/: the site build writes them,
;; and a Vite input renamed there strands the page shells the same way. A checkout
;; that has never run the site build has no dist/, and its dist/ files are skipped.

(require rackunit
         racket/file
         racket/path
         racket/string
         stelis/model
         "salishsea.rkt")

(cond
  [(not (file-exists? (build-path SALISHSEA "package.json")))
   (printf "salishsea-checkout-test: no salishsea checkout at ~a — skipping.\n" SALISHSEA)]
  [else
   (define dist (path->string (simplify-path (build-path SALISHSEA "dist"))))
   (define built? (directory-exists? dist))
   (for* ([g (in-list (list salishsea-graph salishsea-ingest-graph))]
          [(name t) (in-hash (graph-tasks g))]
          [inv (in-value (task-invoke t))]
          #:when (recipe? inv)
          [c (in-list (recipe-code inv))]
          #:unless (optional-code? c)
          [p (in-value (path->string (simplify-path c)))]
          #:unless (and (not built?) (string-prefix? p dist)))
     (check-true (or (file-exists? p) (directory-exists? p))
                 (format "~a declares ~a as code, which the checkout does not have" name p)))
   ;; The Salish Sea region is an outline kept in a JSON file (salishsea decision 022). The steps
   ;; that count by region must rerun when it changes, or the calendar goes on counting by the old one.
   (define basin (path->string (simplify-path (build-path SALISHSEA "src" "salish-sea-basin.json"))))
   (for ([name (in-list '(calendar brief))])
     (define code (recipe-code (task-invoke (hash-ref (graph-tasks salishsea-graph) name))))
     (check-not-false (member basin (map (lambda (c) (path->string (simplify-path c)))
                                         (filter (lambda (c) (not (optional-code? c))) code)))
                      (format "~a's code lists the Salish Sea's outline" name)))
   ;; The derivations declare each register table their code names (salish-3ppo). A task
   ;; reruns only when a declared input changes, so a table read and not declared leaves the
   ;; task's output stale. The names are looked for in the SQL and TypeScript the task's
   ;; recipe lists, comments aside. A name in a view the task defines and never queries
   ;; counts too: at worst, declaring it costs a rerun when the register changes.
   (define register-tables
     (remq 'register.edition
           (task-outputs (hash-ref (graph-tasks salishsea-ingest-graph) 'ingest-register))))
   (define (code-without-comments file)
     (define comment
       (if (regexp-match? #rx"[.]sql$" file) #px"--[^\n]*" #px"/\\*.*?\\*/|//[^\n]*"))
     (regexp-replace* comment (file->string file) " "))
   (define (register-tables-named task)
     (define names
       (for*/list ([c (in-list (recipe-code (task-invoke (hash-ref (graph-tasks salishsea-graph) task))))]
                   #:unless (optional-code? c)
                   [file (in-value (path->string (simplify-path c)))]
                   #:when (regexp-match? #rx"[.](sql|ts)$" file)
                   [name (in-list (regexp-match* #px"\\bregister\\.[a-z_]+" (code-without-comments file)))])
         (string->symbol name)))
     (filter (lambda (t) (memq t names)) register-tables))
   (for ([task (in-list '(derive-occurrences derive-profile-links))])
     (define named (register-tables-named task))
     ;; the scan found the SQL: every derivation here reads the register's entities
     (check-not-false (memq 'register.entities named) (format "~a's code names the register" task))
     (define inputs (task-inputs (hash-ref (graph-tasks salishsea-graph) task)))
     (for ([table (in-list named)])
       (check-not-false (memq table inputs) (format "~a names ~a and does not declare it" task table))))])
