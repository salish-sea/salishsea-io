#lang racket/base

;; The salishsea-io build graph (st-ml9): what a logged-out visitor to
;; salishsea.io reads, built as static files. It began as a snapshot of the site's
;; Supabase database, the first step of taking the query API off the read path
;; (salishsea's salish-t3g); Supabase is retired, and the build now fetches the
;; sources itself and snapshots the write API's store.
;;
;; Stelis's second project. The shape, since salishsea's step 3 moved the
;; derivation and the upstream ingests into the build (decision 061, salish-xv35):
;;
;;   ingest-maplify ─────▶ maplify_mirror.*  ──┐   (boundaries: each source's own
;;   ingest-inaturalist ─▶ inaturalist_mirror.*┤    fetch, into a SQLite mirror
;;   ingest-orcasound ───▶ orcasound.*  ───────┤    holding only what it said)
;;   ingest-orcasound-detections ▶ orcasound_detections.*, ┤  (Orcasound's detections and
;;   ingest-orcahello ───▶ orcahello.*  ──────────┤    OrcaHello's answers to them, for
;;                                             │    build.detections: nothing published)
;;                                             │
;;   ingest-register ─▶ register.* ───────────┤   (its newest release, refused if it
;;                                             │    un-names a Maplify pair; decision 064)
;;   reference ─▶ the reference tables ────────┤   (checked-in files under data/
;;                                             │    reference/, decision 064)
;;   catalogue ─▶ the catalogue ───────────────┤   (generated from the register, and
;;                                             │    checked-in files under data/
;;                                             │    catalogue/, decisions 064, 123)
;;   snapshot ──▶ the write API's store ───────┤   (what users write: native sightings,
;;   (boundary)   (decision 065)               │    photos, contributors, identifications)
;;       │                                     │
;;       │              │                      │
;;       │              ▼                      ▼
;;       │        maplify-names ──▶ derive-occurrences ──▶ build.occurrences
;;       │        (gate: every Maplify      (DuckDB twins of            │
;;       │         name the last passing     Postgres's five views)    │
;;       │         build named, the register                           │
;;       │         still names)                                        │
;;       │      ┌──────────────────┬──────────────────┬────────────────┤
;;       │      ▼                  ▼                  ▼                ▼
;;       │  occurrence-days    calendar     occurrence-ids   derive-identifier-candidates
;;       │   ▶ days/          ▶ calendar/      ▶ ids/, aliases/    ▼
;;       │                                              derive-profile-links
;;       │                                              ▶ build.individual_occurrences
;;       │                                                and its three siblings
;;       ├──────▶ the catalogue ──┬──▶ derive-catalogue: its three views over the
;;       │                         │    register (group_parents, matriline_members,
;;       │                         ▼    animal_names), under the snapshot's names
;;       ├──────▶ the catalogue ──────▶ individual-pages ▶ profiles/individuals/
;;       │        (a relation per       matriline-pages ─▶ profiles/matrilines/
;;       │         table) + the links   ecotype-pages ───▶ profiles/populations/
;;       │                              pod-pages ───────▶ profiles/pods/
;;       │                              haulout-pages ───▶ profiles/haulouts/
;;       │                              dwca ▶ organization-pages ─▶ profiles/organizations/
;;       │                              contributor-figures ▶ contributor-figures.json
;;       │                                                  (private, not in the export)
;;       │                              field-guide-pages ▶ animals.html, whales.html,
;;       │                                                  pinnipeds.html
;;       │                              encounters ──────▶ encounters/
;;       │                              profile-index ───▶ redirects.json,
;;       │                                                  sitemap.xml,
;;       │                                                  catalog-codes.json,
;;       │                                                  animal-names.json
;;       │                              search-index ────▶ search-index.json
;;       ├──────▶ snapshot-day ───────▶ dwca ▶ dwca/ (the Darwin Core archive, with
;;       │                                     the native sightings and Maplify's)
;;       ├──────▶ snapshot-year ──────▶ (the pages)
;;       └──────▶ snapshot-meta ──────▶ manifest ──▶ manifest.json
;;                (when it was taken)   (after the files it waits for: days/,
;;                       │               calendar/, ids/, aliases/, the profile
;;                       │               pages and the profile index's files; the
;;                       │               other files are not among them, and
;;                       │               fly/build.sh has them written after it,
;;                       │               except stretches/, which it has written
;;                       │               before it)
;;                       │
;;                       └──▶ quiet-days ▶ quiet-days/ (with build.occurrences:
;;                                         [] for each recent day with none)
;;
;;   derive-occurrences ──▶ build.detections ──▶ stretches ▶ stretches/ (a day's
;;                                              Orcasound detections, with the bouts
;;                                              among build.occurrences; decision 125)
;;
;;   What the day files' join reads beside the occurrences (decision 134), each keyed by day:
;;   derive-profile-links ▶ derive-occurrence-animals ▶ build.occurrence_animals ──┐
;;   snapshot ▶ snapshot.day_clock ───────────────────────────────────────────────┴▶ occurrence-days
;;   and the encounters read the day files it writes: days/ ──▶ encounters ▶ encounters/
;;
;;   Where each group may be (decision 149), from the current days' files:
;;   days/, stretches/, snapshot.day_clock, the species' names and the water mask
;;   ──▶ forecasts ▶ forecasts.json, forecasts-built.json (which the manifest does not wait for)
;;
;; salishsea.io itself reads these files (salish-xv35.16). Postgres is retired
;; (salish-9uu): the build stopped reading it on 2026-10-09, and the test fixtures
;; (scripts/read-path/fixtures/twins/) began as its answers.
;; The snapshot runs every build — it cannot know whether the store changed without
;; asking. What it wrote is content-addressed like any other relation, so a
;; store that did NOT change digests the same and early cutoff skips the rest.
;; salishsea's decision 055 is the problem this answers: a five-minute refresh
;; recomputed all 76k occurrences when about one tick in five changed anything.
;;
;; Transformations stay external (DESIGN): every step is salishsea's own
;; TypeScript under scripts/read-path/, run at its pinned node. This file only
;; says what reads what.

(require racket/list
         racket/port
         racket/runtime-path
         racket/string
         racket/system
         stelis/model
         stelis/exec
         stelis/project
         stelis/relation-digest
         (only-in stelis/fan-out-key store-keyed)
         (only-in stelis/written write-generation)
         (only-in stelis/ts-imports make-ts-import-closure))

;; `project' is what Stelis loads this module for (`--project <path>', Stelis ADR 0020):
;; the derive graph, everything from the snapshot on. The ingest graph is the sibling
;; module salishsea-ingest.rkt's `project'.
;; For the graph's test: which checked-in files give organisations pages.
(provide organization-files-in)
(provide (rename-out [salishsea-project project])
         salishsea-project
         salishsea-graph
         salishsea-ingest-project
         salishsea-ingest-graph
         ingest-task-names
         handed-over-relations
         SALISHSEA
         ;; for the test of what each keyed relation's key is
         (rename-out [keyed-relations salishsea-keyed-relations])
         ;; for the test that every relation has a table for the observer to digest
         (rename-out [relation-tables salishsea-relation-tables])
         ;; for the test that the register is where salishsea's scripts look for it
         (rename-out [snapshot-db salishsea-snapshot-db] [register-db salishsea-register-db]))

;; Where the salishsea-io checkout lives: the repository this module is in (decision
;; 092, Stelis ADR 0020), so a worktree's graph builds that worktree. SALISHSEA_DIR
;; still relocates it, for a build whose checkout is elsewhere than its graph.
(define-runtime-path this-module-dir ".")
(define SALISHSEA
  (or (getenv "SALISHSEA_DIR")
      ;; without the trailing slash a directory path carries, so the commands the
      ;; recipes print are the ones the registered graph printed
      (regexp-replace #rx"/$" (path->string (simplify-path (build-path this-module-dir "..") #f)) "")))
(define (in-checkout . parts) (apply build-path SALISHSEA parts))

;; The snapshot database: in the checkout by default (*.duckdb is gitignored in
;; salishsea), or wherever SALISHSEA_SNAPSHOT_DB says — on the Fly machine, the
;; volume, since the checkout there is the image and does not survive a restart.
;; The recipes and the engine read the same absolute path, so the file a task
;; writes is the file the engine content-addresses.
;; Not strict (project.rkt's db-binding): the build writes this file itself, so
;; the fallback is where a local build keeps it, not a stale copy of someone
;; else's. Still named in every banner — which file is half of any answer.
(define snapshot-db-binding
  (env-db-binding "snapshot DuckDB" "SALISHSEA_SNAPSHOT_DB"
                  (in-checkout "data" "read-path.duckdb")))
(define snapshot-db (db-binding-path snapshot-db-binding))
(define SNAPSHOT-DB (path->string snapshot-db))

;; Each upstream source's mirror, once the build ingests it itself (salishsea decision
;; 061): a SQLite file beside the snapshot, never in the export, so nothing serves it.
;; Derived: a lost mirror costs one fetch.
(define mirror-dir (build-path (let-values ([(dir _n _d) (split-path snapshot-db)]) dir) "mirrors"))
(define orcasound-mirror (build-path mirror-dir "orcasound.sqlite"))
(define maplify-mirror (build-path mirror-dir "maplify.sqlite"))
(define inaturalist-mirror (build-path mirror-dir "inaturalist.sqlite"))
;; Orcasound's detections and OrcaHello's moderators' answers to them (salishsea decision
;; 122, salish-fizm.1): two mirrors of their own, since each has its own source and pace.
(define orcasound-detections-mirror (build-path mirror-dir "orcasound-detections.sqlite"))
(define orcahello-mirror (build-path mirror-dir "orcahello.sqlite"))
;; The register (salishsea decision 064), beside the mirrors since salish-vedj: a DuckDB
;; file of its own that ingest-register writes beside and renames over, so a build that
;; reads it never opens a file being written, and no ingest needs the snapshot file,
;; which one process at a time may hold for writing. Attached as `register', its tables
;; keep the names they had as a schema of the snapshot (register.entities and the rest).
(define register-db (build-path mirror-dir "register.duckdb"))
(define water-regions-file (build-path mirror-dir "water-regions.json"))
(define places-osm-file (build-path mirror-dir "places-osm.json"))
;; The basemap's shore parks (decision 119), which place the landmarks named from it.
(define places-parks-file (build-path mirror-dir "places-parks.json"))
;; The basemap's water mask (basemap decision 028), fetched beside them: the sea as a picture
;; of 90 m cells and the JSON that georeferences it, which the join measures distance by sea on.
(define water-mask-png (build-path mirror-dir "water-mask.png"))
(define water-mask-json (build-path mirror-dir "water-mask.json"))
(define REGISTER-DB (path->string register-db))
;; What the build writes that nothing may serve as it is (salishsea decision 153): each
;; contributor's figures, for a page that is private until they publish it. Never under the
;; export directory, all of which is public, nor in the snapshot database, whose contents
;; can all be published. READ_PATH_PRIVATE_DIR on the Fly machine (fly.toml); in a local
;; build, the checkout's data/private/, which git ignores.
(define private-dir (or (getenv "READ_PATH_PRIVATE_DIR") (path->string (in-checkout "data" "private"))))
(define contributor-figures-file (build-path private-dir "contributor-figures.json"))

;; --- Runtime ----------------------------------------------------------------
;; salishsea pins node in .nvmrc, and nothing about `node' on PATH carries that
;; pin (this machine's default is 26; salishsea wants 24). Same shape as beeatlas's
;; node runtime and for the same reasons — see its comment there: cd into the
;; checkout, source nvm if present, observe the resolved interpreter by probe.
;;
;; The scripts run under plain `node', which strips their TypeScript types
;; itself (salishsea's tsconfig holds them to erasableSyntaxOnly and
;; verbatimModuleSyntax, what that needs). Not tsx: its wrapper process and
;; esbuild service cost ~30 MB beside every task on a Fly machine whose memory is
;; budgeted (decision 091), for a transform node already does. Nor `pnpm exec', which checks the install and
;; may try to fix it — a build must not install.
(define salishsea-runtimes
  (hash 'node (runtime 'node
                       (list "bash" "-c"
                             (string-append
                              "set -e; cd " SALISHSEA "; "
                              "if [ -s \"$HOME/.nvm/nvm.sh\" ]; then "
                              ". \"$HOME/.nvm/nvm.sh\"; nvm use --silent; "
                              "else echo \"WARN: no nvm; node may not match .nvmrc\" >&2; fi; "
                              "exec \"$@\"")
                             "stelis-node")
                       "node/.nvmrc"
                       (list "node" "--version"))))

;; The pins a node task's bytes depend on beyond its own script: the interpreter
;; range, and the lockfile that fixes @duckdb/node-api and the scripts' other
;; dependencies.
(define node-code
  (list (in-checkout ".nvmrc")
        (in-checkout "package.json")
        (in-checkout "pnpm-lock.yaml")))

;; node-script/code : the recipe for a node task running SCRIPT with ARGS, with code files the script
;; reads that its imports don't show. A recipe's code is hashed into the task's address, so editing
;; any of it reruns the task. The script's own import closure is computed when the
;; graph is authored (ts-imports.rkt, st-6i2), so EXTRA-CODE is only what no static
;; scan can see: SQL read by a computed name (``new URL(`./derive/${file}`, ...)``)
;; and what the site build writes under dist/. The hand-kept lists this replaces
;; drifted both ways: a deleted file kept eight tasks from ever skipping for sixteen
;; days, and files the scripts did import went unlisted (stelis #13).
(define ts-import-closure (make-ts-import-closure SALISHSEA))
(define (node-script/code script extra-code args)
  (recipe 'node
          (append (list "node" script) args)
          (append (map in-checkout (ts-import-closure script))
                  (map in-checkout extra-code)
                  node-code)))

;; snapshot-script : the recipe for a node task running scripts/read-path/SCRIPT over the snapshot alone.
(define (snapshot-script script)
  (node-script/code (string-append "scripts/read-path/" script) '() (list SNAPSHOT-DB)))

;; --- The graph --------------------------------------------------------------

;; The snapshot's catalogue tables, as snapshot.ts names them. Each is one
;; relation, `<table>-snapshot' with hyphens, so --why names the one that moved.
(define catalogue-tables
  '("individuals" "designations" "nicknames" "parties" "social_groups"
    "group_parents" "matriline_members" "animal_names" "haulouts"))

;; The relations a mirror holds, each named "<source>.<table>", as the mirror is attached
;; under the source's name.
(define orcasound-relations '(orcasound.bouts orcasound.bout_entities))
;; Orcasound's detections, attached as orcasound_detections beside the bouts' `orcasound'.
;; OrcaHello's windows and state tables, and the detections mirror's state table, are not
;; relations: they change on every fetch, and no derivation reads them.
(define orcasound-detections-relations
  '(orcasound_detections.detections orcasound_detections.feeds))
(define orcahello-relations '(orcahello.detections))
;; Maplify's mirror is attached as maplify_mirror, not maplify: the snapshot named
;; Postgres's copy maplify.sightings while both ingested, and the test fixtures keep
;; Maplify's sightings under that name.
(define maplify-relations '(maplify_mirror.sightings maplify_mirror.covered_days))
;; iNaturalist's, attached as inaturalist_mirror for the same reason.
(define inaturalist-relations
  '(inaturalist_mirror.observations inaturalist_mirror.observation_photos inaturalist_mirror.taxa
    inaturalist_mirror.identifications inaturalist_mirror.comments inaturalist_mirror.covered_days
    inaturalist_mirror.sync))

(define (snapshot-relation table)
  (string->symbol (string-append (string-replace table "_" "-") "-snapshot")))

(define catalogue-relations (map snapshot-relation catalogue-tables))

;; Three of them are views over the register (salishsea decision 064, salish-9uu.2.3):
;; the build derives them from its own register (derive-catalogue). The rest the catalogue
;; task writes: the individuals and social groups are generated whole from the register
;; (salishsea decision 123), and the designations, nicknames, parties and haul-out sites are
;; in part ours, checked in under salishsea's data/catalogue/ (the designations and
;; nicknames keyed by register identifier). The task computes what Postgres derived (the
;; folded codes, an individual's vitals from the register). All keep their snapshot names,
;; which the pages read; the snapshot task copies none of them.
(define catalogue-register-views '("group_parents" "matriline_members" "animal_names"))
(define catalogue-view-relations (map snapshot-relation catalogue-register-views))
(define catalogue-file-relations
  (filter (lambda (r) (not (memq r catalogue-view-relations))) catalogue-relations))
;; The files that hold what is ours, each a declared input nobody in the graph writes. The
;; individuals and the social groups have none: every row of them is generated.
(define catalogue-files
  '(catalogue/designations.tsv catalogue/nicknames.tsv catalogue/parties.tsv catalogue/haulouts.tsv))

;; What users write, as the snapshot copies it from the write API's store (salishsea
;; decision 065): the native sightings, their photos, the contributors, and the
;; identifications people assert, which the profile pages' link views start from
;; (salish-xv35.13). The sources come from the mirrors, and the rest from the reference
;; files and the register.
;; snapshot.ts writes each under its Postgres name and type, as the derivation was
;; ported against (decision 061), typed rather than as documents, so each is named for
;; its table here too: --why names the one that moved, and the per-column observation
;; says which column.
(define snapshot-input-tables
  '("public.observations" "public.observation_photos" "public.contributors"
    "public.identifications"))

;; The register (salishsea decision 064, salish-9uu.2.2): fetched by the build from its
;; newest release, as the three sources are, and written into its own file (register-db)
;; under the names Postgres's copy had, so the derivation reads it unchanged. `register.edition'
;; says which release; nothing reads it but a person asking.
(define register-tables
  '("register.entities" "register.names" "register.mappings"
    "register.ancestor" "register.deprecations" "register.classification"
    ;; what an individual's sex, birth years and life status are derived from (decision
    ;; 051, salish-9uu.2.3), which the catalogue task reads
    "register.vitals" "register.current_status"
    ;; when each current status took effect: the year of a death (salish-fwyt.4.3)
    "register.status_dates"
    ;; each taxon's lineage to its kingdom: what makes a species a cetacean or a
    ;; pinniped, for the animals pages (salish-nkbq, salishsea decision 136)
    "register.taxon_ancestor"
    ;; each group's rank, each animal's mother, and the matriarch each matriline is
    ;; named for: what the catalogue generates the Southern Residents' and the Bigg's rows from
    ;; (salishsea decisions 070 and 123)
    "register.group_ranks" "register.parentage" "register.matriarchs"))
(define register-relations (map string->symbol register-tables))

;; The reference tables (salishsea decision 064, salish-9uu.2.1): providers,
;; organizations, collections, Maplify's collection rules, the enums' declared
;; orders, and how far each Orcasound hydrophone can hear (decision 077). Migrations wrote them and nothing in the app does, so they are checked-in
;; files under data/reference/ now, loaded into the snapshot database under the same
;; Postgres names by the reference task, and the derivation reads them unchanged.
(define reference-tables
  '("public.providers" "public.organizations" "public.collections"
    "maplify.collection_rule" "types.enums" "public.hydrophones"))
(define reference-relations (map string->symbol reference-tables))
;; Each table's file, as a declared input nobody in the graph writes.
(define reference-files
  '(reference/providers.tsv reference/organizations.tsv reference/collections.tsv
    reference/maplify-collection-rules.tsv reference/enums.tsv reference/hydrophones.tsv))

(define snapshot-input-relations (map string->symbol snapshot-input-tables))
;; Everything the derivations read besides the mirrors: what the snapshot copies from
;; the store, what the reference task loads from the files, and the register.
(define derivation-input-tables
  (append snapshot-input-tables reference-tables register-tables))
(define derivation-input-relations (map string->symbol derivation-input-tables))

;; The upstream sources as the build's own mirrors hold them (salish-xv35.9), which the
;; derivation reads in place of Postgres's copies (salishsea's derive/sources.sql).
;; iNaturalist's taxa too: the mirror holds those its observations reach AND those the
;; register names (fetched from the register's mappings, salish-xv35.9.3), and re-asks
;; upstream about a few of the longest-unchecked each run. iNaturalist's identifications
;; too: whether anyone but the observer agrees with an observation is derived from them
;; (salishsea decision 080), so a new identification alone re-derives the iNaturalist arm.
;; And its comments: the animals people name in them, and in identifications' remarks,
;; become identifier candidates (salish-4s42), so a new comment re-derives that arm too.
(define mirror-source-relations
  '(maplify_mirror.sightings
    inaturalist_mirror.observations inaturalist_mirror.observation_photos inaturalist_mirror.taxa
    inaturalist_mirror.identifications inaturalist_mirror.comments
    orcasound.bouts orcasound.bout_entities
    ;; the detections, for build.detections (decision 122); not their covered days
    orcasound_detections.detections orcasound_detections.feeds orcahello.detections))

;; What derive-occurrences reads: the mirrors for the three sources, the snapshot for the
;; rest, but not the identifications people assert here (public.identifications), which
;; only the profile links read; and the name guard's token, so a register that un-names
;; Maplify sightings stops the derivation. The register's classification is among them:
;; which of a bout's tags a more specific tag implies is read from it
;; (register_implies, in derive/sources.sql), and so which occurrences a bout gets.
(define occurrence-derivation-inputs
  (append (remq 'public.identifications derivation-input-relations)
          mirror-source-relations
          '(maplify-names-hold)))

;; The mirrors, as the derivations take them: maplify, inaturalist, orcasound.
(define MIRRORS
  (map path->string (list maplify-mirror inaturalist-mirror orcasound-mirror)))
;; And, for derive-occurrences alone, the two of Orcasound's detections after them: nothing
;; else reads a detection, so no other task depends on those files.
(define DETECTION-MIRRORS
  (append MIRRORS (map path->string (list orcasound-detections-mirror orcahello-mirror))))

;; The profile pages' link views, each twinned under build. by derive-profile-links
;; (salish-xv35.13); the pages read the twins.
(define profile-link-tables
  '("individual_occurrences" "group_occurrences" "ecotype_occurrences" "haulout_occurrences"))
(define profile-link-relations
  (for/list ([table (in-list profile-link-tables)])
    (string->symbol (string-append "build." table))))

;; What each kind of page reads: profiles.ts's INDIVIDUAL_TABLES and its siblings,
;; which load only these, so each task's inputs are exactly what it reads.
(define individual-page-relations
  (append (map snapshot-relation
               '("individuals" "designations" "nicknames" "parties" "social_groups"
                 "group_parents" "matriline_members" "animal_names"))
          '(build.individual_occurrences)))
(define matriline-page-relations
  (append (map snapshot-relation
               '("social_groups" "group_parents" "nicknames" "parties" "individuals"
                 "matriline_members"))
          '(build.group_occurrences)))
(define ecotype-page-relations
  (append (map snapshot-relation '("social_groups" "group_parents"))
          ;; group_occurrences: each matriline's reports, for its small map
          ;; (salishsea decision 067).
          '(build.ecotype_occurrences build.group_occurrences)))
(define haulout-page-relations
  (append (map snapshot-relation '("haulouts"))
          '(build.haulout_occurrences)))
;; What the animals pages read (salishsea decision 136, scripts/read-path/field-guide.ts):
;; every occurrence, which taxa are cetaceans or pinnipeds and how an ecotype reaches its
;; species, the species' common names, and the ecotypes with pages. Killer whale is listed
;; as its ecotypes (salishsea decision 135): their ranks, names and deprecations from the
;; register, and the reports their population pages count (build.ecotype_occurrences).
;; The guide's photos are checked against the iNaturalist mirror's (decision 081).
(define field-guide-relations
  (append '(build.occurrences build.ecotype_occurrences register.entities register.ancestor
            register.classification register.taxon_ancestor register.group_ranks register.names
            register.deprecations inaturalist_mirror.observations inaturalist_mirror.observation_photos)
          (map snapshot-relation '("animal_names" "social_groups"))))
;; With the group parents and the matriline members, which catalog-codes.json's roll-up of an
;; identifier to its topmost matriline reads (decision 029, amended 2026-11-25).
(define profile-index-relations
  (map snapshot-relation '("individuals" "designations" "social_groups" "group_parents" "matriline_members"
                           "haulouts" "animal_names")))

;; A kind's page task. Its code is profiles.ts's import closure (all the kinds'
;; templates, since one script renders them), the kind's Vite-built shell, and
;; Vite's manifest, which names the map island's files. The shell and the manifest are code here rather than artifacts
;; because the site build that writes dist/ is outside the graph (the image's, on
;; Fly), and the pages must rerun when either changes.
;;
;; The year the presence table ends on is the snapshot's, which is why
;; snapshot-year is an input: the Pacific year alone, not snapshot-meta's moment,
;; so a build in the same year that changed none of a kind's tables skips it
;; (salish-xv35.12) rather than rerunning it to identical bytes.
(define (profile-pages-task name kind relations output)
  (make-task name 'transform
             #:inputs (cons 'snapshot-year relations)
             #:outputs (list output)
             #:invoke (node-script/code "scripts/read-path/profiles.ts"
                                '("dist/profile.html" "dist/.vite/manifest.json")
                                (list kind SNAPSHOT-DB (path->string (in-checkout "dist"))))))

;; The organisations with a page (salishsea decision 153): each checked-in file of one's
;; content, so a new file needs no edit here. Git keeps no empty directory, so removing
;; the last file removes the directory: that is no files, not a graph that fails to load.
(define (organization-files-in dir)
  (if (directory-exists? dir)
      (for/list ([file (in-list (directory-list dir))]
                 #:when (regexp-match? #rx"[.]json$" (path->string file)))
        (string-append "data/organizations/" (path->string file)))
      '()))
(define organization-files (organization-files-in (in-checkout "data" "organizations")))

(define artifacts
  (list*
   ;; When the snapshot was taken, read before anything else. A separate relation
   ;; so that it moving on every build does not move the occurrences' digest:
   ;; the day files still cut off when the data hasn't changed.
   (make-artifact 'snapshot-meta 'db-relation)
   ;; The Pacific year it was taken in, all the profile pages read of when: moves
   ;; once a year where snapshot-meta moves every build (salish-xv35.12).
   (make-artifact 'snapshot-year 'db-relation)
   ;; The UTC day it was taken on, which the Darwin Core archive is dated by: moves once a
   ;; day, so the archive reruns when its data changes or the date does, not every build.
   (make-artifact 'snapshot-day 'db-relation)
   ;; The clock the day files' join may read (salishsea decision 134: a meet waits until a
   ;; branch has been quiet an hour): a row for each Pacific day that ended less than an
   ;; hour ago, today and yesterday until 01:00, holding the moment. Observed by day (below),
   ;; so today's key moves every build and occurrence-days rewrites that day alone; a day
   ;; whose key leaves is rewritten once more, with no clock.
   (make-artifact 'snapshot.day_clock 'db-relation)
   ;; Where each group reported or heard lately may be (salishsea decision 149): one file,
   ;; rewritten only when its forecasts differ. The build's moment chooses the groups it
   ;; holds and is not written in it.
   (make-artifact 'forecasts.json 'file)
   ;; When the forecasts task last finished: forecasts.json can stay unchanged for hours, so
   ;; its age says nothing. The stretches' and the brief's markers are built.json inside their
   ;; directories; this artifact is a single file, so its marker is a second file beside it.
   ;; Declared so that every file the task writes is an output of it. No task reads it.
   (make-artifact 'forecasts-built.json 'file)
   ;; The Darwin Core archive GBIF crawls (salish-xv35.9): the zip, its GeoParquet
   ;; sidecar and their checksums, at /dwca/ as the nightly workflow published them.
   (make-artifact 'dwca 'dir)
   ;; One JSON array per Pacific day, newest first — what fetchOccurrences gets
   ;; for that day with no region selected. Store-keyed on the occurrences by day
   ;; (ADR 0016): a file per key of the relation, so a save rewrites the one day it
   ;; touched (occurrence-days is a partial task) and a day that empties is pruned.
   (make-artifact 'days 'dir #:keyed-by (store-keyed 'build.occurrences "{}.json"))
   ;; An empty day file, [], for each recent day with no occurrences (salishsea
   ;; salish-518u): the Fly app serves one when days/ has none, so a quiet morning is
   ;; not a 404. Beside days/ rather than in it, which holds exactly its keys.
   (make-artifact 'quiet-days 'dir)
   ;; One file per Pacific day with Orcasound detections: the day's stretches, the
   ;; hydrophones that heard them and each detection as a tuple (salishsea decision 125,
   ;; salish-fizm.4), and built.json, which says when the task last ran. Beside days/ rather
   ;; than in it: the day file is a list of occurrences and a detection is not one. Every day is
   ;; computed each run and only a file that differs is written: build.detections is replaced
   ;; whole by derive-occurrences and not observed by day, so no run can be told which days moved.
   (make-artifact 'stretches 'dir)
   ;; The day in brief's file for each Pacific month (salishsea decision 138): what each
   ;; day's reports name, and in each region the days since each was last reported there,
   ;; and built.json. Every month is computed each run and only a file that differs is
   ;; written, as stretches/ is: a report arriving late for one day changes later days' gaps.
   (make-artifact 'brief 'dir)
   ;; The calendar's day counts, one file per Pacific month, per region — what
   ;; Supabase's occurrence_days RPC returned (decision 056).
   (make-artifact 'calendar 'dir)
   ;; Which day each occurrence is on, sharded by a hash of its id, so a ?o=
   ;; link opens without asking the database (decision 056).
   (make-artifact 'ids 'dir)
   ;; Where an old-form Maplify id (maplify:<number>) now lives, sharded by a hash of
   ;; the old id, for the numbers one source uses (decision 112). Written by the same
   ;; task as ids/, from the same occurrences.
   (make-artifact 'aliases 'dir)
   ;; What the last build covered (salish-t3g.4): the frontend reads a missing
   ;; day file as empty only for a covered day, and watches it for new builds.
   ;; It changes every build by design, since the snapshot time does.
   (make-artifact 'manifest.json 'file)
   ;; Each subject's page as HTML, and beside it the sighting links its map loads
   ;; (decision 057), one dir per kind: profiles/individuals/ and its siblings,
   ;; never profiles/ itself, so no kind's extent holds another's.
   (make-artifact 'individual-pages 'dir)
   (make-artifact 'matriline-pages 'dir)
   (make-artifact 'ecotype-pages 'dir)
   (make-artifact 'pod-pages 'dir)
   (make-artifact 'haulout-pages 'dir)
   ;; The organisations' pages (salishsea decision 153): profiles/organizations/.
   (make-artifact 'organization-pages 'dir)
   ;; Every contributor's figures (salishsea decision 153), in the private directory.
   (make-artifact 'contributor-figures.json 'file)
   ;; Each animal's and matriline's encounters, the day's travel segments that hold a
   ;; report of it, summarized for its timeline in the sidebar (salishsea decision 098):
   ;; encounters/individuals/ and encounters/matrilines/.
   (make-artifact 'encounters 'dir)
   ;; Where the profiles live, for what finds them rather than renders them
   ;; (salishsea decision 057, step 5): each designation, folded, to its page —
   ;; the redirect server on Fly answers legacy /individuals/T65A links from it —
   ;; and the sitemap, Vite's own entries with every published profile after them.
   (make-artifact 'redirects.json 'file)
   (make-artifact 'sitemap.xml 'file)
   ;; The rows the map's sighting cards link designations from (T065A to her
   ;; page), so the map finds those links in a file rather than asking a database.
   (make-artifact 'catalog-codes.json 'file)
   ;; The register's names for every entity, which the report form's species menu reads
   ;; (salishsea decision 065: the map asks no database).
   (make-artifact 'animal-names.json 'file)
   ;; The animals pages (salishsea decision 136): an overview, and every cetacean and
   ;; pinniped species with its reports and a small map beside its field marks and photos.
   (make-artifact 'animals.html 'file)
   (make-artifact 'whales.html 'file)
   (make-artifact 'pinnipeds.html 'file)
   ;; What the site's search field finds (salishsea GH #640): every animal, matriline,
   ;; population and haul-out site with a page, and each animal's newest report.
   (make-artifact 'search-index.json 'file)
   ;; What the profile pages show of the catalogue (salishsea decision 057). All of
   ;; what the snapshot writes is declared, including the relations no page reads yet.
   (append
    (for/list ([name (in-list catalogue-relations)])
      (make-artifact name 'db-relation))
    ;; What the occurrences are derived from (decision 061). Derived, like the rest
    ;; of the snapshot: the write API's store, the register's release or the checked-in
    ;; files hold the originals.
    (for/list ([name (in-list derivation-input-relations)])
      (make-artifact name 'db-relation))
    ;; The catalogue's and the reference tables' files (decision 064, salish-9uu.2.3):
    ;; ours, checked in, edited by a curator's pull request, so producerless and
    ;; forward-only like the allow-list below.
    (for/list ([name (in-list (append catalogue-files reference-files))])
      (make-artifact name 'file #:provenance 'authoritative))
    ;; The sources as the build fetches them itself: Orcasound's bouts (salish-xv35.6);
    ;; every sighting Maplify returned for each window, in the map's scope or not, and the
    ;; days fetched (salish-xv35.7); every iNaturalist observation in the fetch box, its
    ;; photos, who identified it as what and what anyone wrote on it, the taxa they
    ;; reach, the days reconciled and how far the changes sweep has read (salish-xv35.8).
    (for/list ([name (in-list (append orcasound-relations orcasound-detections-relations orcahello-relations
                                      maplify-relations inaturalist-relations))])
      (make-artifact name 'db-relation))
    (list
     ;; The occurrences as the build derives them (salish-xv35.2): id, observed_at
     ;; and the document to_jsonb would write. Written into the snapshot file, under
     ;; build., beside what it was derived from. What every published file reads
     ;; (salish-xv35.9).
     (make-artifact 'build.occurrences 'db-relation)
     ;; Orcasound's detections marked as whales, with what each claims and whether a moderator
     ;; or a confirmed bout confirms or rejects it (salishsea decision 122, salish-fizm.1).
     ;; Derived by derive-occurrences beside the occurrences, and read by nothing yet: no file
     ;; the site serves depends on it.
     (make-artifact 'build.detections 'db-relation)
     ;; That every Maplify name the last passing build resolved still resolves in the
     ;; register the build was given.
     (make-artifact 'maplify-names-hold 'token)
     ;; The guard's baseline: every Maplify (name, scientific name) pair a passing build
     ;; has named, and to what (salish-xv35.9.2). Checked in (data/maplify-names.json,
     ;; salishsea decision 083), so a change to it is a reviewed pull request and the
     ;; volume holds nothing the build cannot get again: producerless and forward-only,
     ;; like the allow-list below. Until 083 the gate wrote it beside the mirrors, where
     ;; five days of volume snapshots were its only copies.
     (make-artifact 'maplify-names.json 'file #:provenance 'authoritative)
     ;; What the baseline should become, written by the gate on a pass and served as
     ;; /status/maplify-names.json: this build's answers plus the named pairs the mirror
     ;; no longer holds. Derived — a lost one is rewritten by the next pass — and a pull
     ;; request copies it over the baseline (scripts/read-path/refresh-maplify-names.ts).
     (make-artifact 'status/maplify-names.json 'file)
     ;; The pairs a curator has accepted as un-named (data/maplify-unnamed.tsv): a
     ;; checked-in decision record, written by a person with git, that the guard reads
     ;; — so an acceptance clears the hold by a declared input moving. Producerless and
     ;; forward-only: ADR 0013's other 'authoritative arm.
     (make-artifact 'maplify-unnamed.tsv 'file #:provenance 'authoritative)
     ;; The basemap's style as the site uses it (src/basemap-style.json): checked in, moved
     ;; to a new basemap version by a pull request (scripts/update-basemap.ts). It names the
     ;; water regions' list, which the derivation names each occurrence's place from.
     (make-artifact 'basemap-style.json 'file #:provenance 'authoritative)
     ;; That list (salish-fwyt.2), fetched beside the mirrors from the URL the style names,
     ;; which is named for its contents: derived from the style, so a lost copy is fetched again.
     (make-artifact 'water-regions.json 'file)
     ;; The basemap's OpenStreetMap place list, fetched with it, which says where the
     ;; landmarks named from OpenStreetMap are (decision 100).
     (make-artifact 'places-osm.json 'file)
     ;; And its list of the parks on the shore, which place the park landmarks (decision 119).
     ;; The site's search never reads it.
     (make-artifact 'places-parks.json 'file)
     ;; The basemap's water mask (decision 028), fetched from the URLs the style names under
     ;; salishsea:water, named for their contents: derived from the style, so a lost copy is
     ;; fetched again. The join measures distance by sea on it (salish-20u7.3).
     (make-artifact 'water-mask.png 'file)
     (make-artifact 'water-mask.json 'file)
     ;; The landmarks a card may name (decision 100): checked in, proposed from the reports
     ;; by scripts/propose-landmarks.ts and reviewed in a pull request.
     (make-artifact 'reference/landmarks.tsv 'file #:provenance 'authoritative)
     ;; Which register release the build holds (salish-9uu.2.2).
     (make-artifact 'register.edition 'db-relation)
     ;; Which individual or matriline each designation an occurrence names means
     ;; (salish-xv35.3), as the build derives it.
     (make-artifact 'build.occurrence_identifier_candidates 'db-relation)
     ;; The registered animals each occurrence names (salishsea decision 134), from the
     ;; individuals' profile links, with the occurrence's time: observed by Pacific day, as
     ;; the occurrences are, so a change to which animals a report names rewrites its day.
     (make-artifact 'build.occurrence_animals 'db-relation))
    ;; Which sightings each individual, matriline, ecotype and haul-out site was seen
    ;; in (salish-xv35.13), as the build derives them: one relation per view twinned,
    ;; each holding documents in the shape of the snapshot's copy of that view.
    (for/list ([name (in-list profile-link-relations)])
      (make-artifact name 'db-relation)))))

(define tasks
  (list
   (make-task 'snapshot 'boundary
              #:outputs (list* 'snapshot-meta 'snapshot-year 'snapshot-day 'snapshot.day_clock
                               snapshot-input-relations)
              #:invoke (snapshot-script "snapshot.ts"))
   ;; The reference tables from their checked-in files (decision 064): a transform, not
   ;; a boundary, since its inputs are declared files. Into the snapshot database, which
   ;; the snapshot attaches rather than recreates, so neither erases the other's tables.
   (make-task 'reference 'transform
              #:inputs reference-files
              #:outputs reference-relations
              #:invoke (snapshot-script "reference.ts"))
   ;; Each day's reports are joined into travel segments here (decision 111), with the
   ;; distance measured by sea on the water mask (decision 063, amended): a new mask
   ;; reruns it. The join is also told each report's registered animals and, for a day
   ;; that ended less than an hour ago, the build's clock (decision 134), each observed by
   ;; day, so a change to either names the days to rewrite as the occurrences do. Today's
   ;; is rewritten every build, since its clock moves. The animals come from the profile
   ;; links, so the day files wait on derive-identifier-candidates, derive-profile-links
   ;; and derive-occurrence-animals: a failure there holds new reports off the map.
   (make-task 'occurrence-days 'transform
              #:inputs '(build.occurrences build.occurrence_animals snapshot.day_clock
                         water-mask.png water-mask.json)
              #:outputs '(days)
              #:invoke (node-script/code "scripts/read-path/occurrence-days.ts"
                                 '()
                                 (list SNAPSHOT-DB
                                       "--water-mask"
                                       (path->string water-mask-png)
                                       (path->string water-mask-json))))
   ;; Reads the snapshot's moment for the day it covers through, so it runs every
   ;; build; a query over one column and at most thirty tiny files. Not a manifest
   ;; input: the frontend reads a missing covered day as empty anyway, so a failure
   ;; here must not hold the map's files back.
   (make-task 'quiet-days 'transform
              #:inputs '(build.occurrences snapshot-meta)
              #:outputs '(quiet-days)
              #:invoke (snapshot-script "quiet-days.ts"))
   ;; A hydrophone's day as stretches of detections (salishsea decision 125). Reads the
   ;; detections the derivation writes beside the occurrences (so a Maplify or iNaturalist
   ;; change or a save does not rerun it), the hydrophones' ranges, the register's ancestry, which says what species a
   ;; taxon is of, and the water mask, which the overlap of two hydrophones' ranges is
   ;; measured on by sea. snapshot-day makes it run at least daily, as the archive does, so
   ;; that the age of stretches/built.json tells the heartbeat the task is failing (it is
   ;; not a manifest input, because a failure here must not hold the map's files back;
   ;; fly/build.sh still orders it before the manifest, with `--first stretches`).
   ;; A day with no file is answered with an empty one by the Fly app's Caddy.
   (make-task 'stretches 'transform
              #:inputs '(build.detections public.hydrophones
                         register.entities register.ancestor snapshot-day
                         water-mask.png water-mask.json)
              #:outputs '(stretches)
              #:invoke (node-script/code "scripts/read-path/stretches.ts"
                                 '()
                                 (list SNAPSHOT-DB
                                       "--water-mask"
                                       (path->string water-mask-png)
                                       (path->string water-mask-json))))
   ;; The forecasts (salishsea decision 149): for each head of a track in the current days'
   ;; files, and each hydrophone and species in their stretch files, last reported or heard
   ;; no more than the last horizon before the build's clock, the model in
   ;; src/forecast-model.ts, on the water mask. The clock moves every build, so this runs in
   ;; every build; with nothing that recent it does not load the mask's picture. The
   ;; species' names give a hydrophone's species its travel speed. Not a manifest
   ;; input: a shade is less important than a report, so a failure here must not hold the
   ;; map's files back, and the browser asks for the file each minute rather than after a
   ;; new manifest. It writes forecasts-built.json last on every run, so that a failure
   ;; that stops the file being made shows in the marker's age.
   (make-task 'forecasts 'transform
              #:inputs (list 'days 'stretches 'snapshot.day_clock (snapshot-relation "animal_names")
                             'water-mask.png 'water-mask.json)
              #:outputs '(forecasts.json forecasts-built.json)
              #:invoke (node-script/code "scripts/read-path/forecasts.ts"
                                 '()
                                 (list SNAPSHOT-DB
                                       "--water-mask"
                                       (path->string water-mask-png)
                                       (path->string water-mask-json))))
   ;; The day in brief (salishsea decision 138): what each report names, through the
   ;; register's ancestry and the reports' standing claims, and the gaps per region.
   ;; Not a manifest input, for the stretches' reason: the map and the list are right
   ;; without it, and a failure here must not hold the map's files back. snapshot-day
   ;; runs it daily, so the age of brief/built.json tells the heartbeat it is failing.
   (make-task 'brief 'transform
              #:inputs (append '(build.occurrences build.ecotype_occurrences build.group_occurrences
                                 register.entities register.ancestor register.classification
                                 register.group_ranks register.deprecations snapshot-day)
                               (map snapshot-relation '("social_groups" "animal_names")))
              #:outputs '(brief)
              #:invoke (snapshot-script "brief.ts"))
   ;; The regions are the map's own, so the files they come from are code.
   ;; snapshot-day runs it at least daily, so a new month has its file, empty until
   ;; the month's first sighting, from its first build.
   (make-task 'calendar 'transform
              #:inputs '(build.occurrences snapshot-day)
              #:outputs '(calendar)
              #:invoke (snapshot-script "calendar.ts"))
   ;; The shard hash is shared with the browser, so it is code: change it and
   ;; every id moves, which must rebuild the index.
   (make-task 'occurrence-ids 'transform
              #:inputs '(build.occurrences)
              #:outputs '(ids aliases)
              #:invoke (snapshot-script "occurrence-ids.ts"))
   ;; The profile pages: the shared templates filled from the snapshot, inside
   ;; the shell Vite built (salishsea decision 057).
   (profile-pages-task 'individual-pages "individuals"
                       individual-page-relations 'individual-pages)
   (profile-pages-task 'matriline-pages "matrilines"
                       matriline-page-relations 'matriline-pages)
   ;; Population pages, at /populations/ since salishsea decision 070 (they were
   ;; /ecotypes/); the task keeps its name.
   (profile-pages-task 'ecotype-pages "populations"
                       ecotype-page-relations 'ecotype-pages)
   ;; A Southern Resident pod's page (salishsea decision 070): a population's a level
   ;; down, from the same tables and in the same shell.
   (profile-pages-task 'pod-pages "pods"
                       ecotype-page-relations 'pod-pages)
   (profile-pages-task 'haulout-pages "haulouts"
                       haulout-page-relations 'haulout-pages)
   ;; The organisation pages (salishsea decision 153). Their figures and names are read
   ;; from the Darwin Core archive the build writes, so a page and the data download agree;
   ;; so they rerun when the archive does. Their content is each organisation's checked-in
   ;; file and the list of corrections to credited names, both code, as the field guide is.
   ;; Not a manifest input: nothing on the map reads them, so a failure must not hold the
   ;; map's files back. Nothing on the site links to the pages yet.
   (make-task 'organization-pages 'transform
              #:inputs '(dwca reference/organizations.tsv reference/collections.tsv)
              #:outputs '(organization-pages)
              #:invoke (node-script/code "scripts/read-path/organizations.ts"
                                 (append '("data/credit-corrections.json" "data/reference/organizations.tsv"
                                           "data/reference/collections.tsv"
                                           "dist/profile.html" "dist/.vite/manifest.json")
                                         organization-files)
                                 (list (path->string (in-checkout "dist")))))
   ;; Each contributor's figures (salishsea decision 153, scripts/read-path/contributor-figures.ts):
   ;; which animals the sightings they entered report, and which name an individual; where
   ;; and in which years; and their photos. The species, and a killer whale's ecotype, as the
   ;; animals pages decide them. Not one of the manifest's inputs, so a failure here leaves
   ;; the map's files alone and the last figures in place.
   (make-task 'contributor-figures 'transform
              #:inputs (append '(build.occurrences build.occurrence_identifier_candidates build.ecotype_occurrences
                                 public.contributors register.entities register.ancestor register.deprecations
                                 register.classification register.taxon_ancestor register.group_ranks register.names)
                               (map snapshot-relation '("animal_names" "social_groups")))
              #:outputs '(contributor-figures.json)
              #:invoke (node-script/code "scripts/read-path/contributor-figures.ts"
                                 '("scripts/read-path/derive/shared.sql")
                                 (list SNAPSHOT-DB (path->string contributor-figures-file))))
   ;; The animals pages: their code is field-guide.ts's import closure and their Vite-built
   ;; shell, as a profile kind's is, and the checked-in field guide is code too, so an edit
   ;; to it reruns the task. It reads every occurrence, so it reruns whenever they change.
   ;; Not a manifest input: nothing on the map reads the pages, so a failure here leaves
   ;; them a build behind and must not hold the map's files back, as with the encounters.
   (make-task 'field-guide-pages 'transform
              #:inputs field-guide-relations
              #:outputs '(animals.html whales.html pinnipeds.html)
              #:invoke (node-script/code "scripts/read-path/field-guide.ts"
                                 '("dist/field-guide.html" "scripts/read-path/derive/shared.sql"
                                   "data/field-guide/entries.json" "data/field-guide/lengths.tsv"
                                   "data/reading.json"
                                   ;; which names the search field's island, the pages' one script
                                   "dist/.vite/manifest.json")
                                 (list SNAPSHOT-DB (path->string inaturalist-mirror)
                                       (path->string (in-checkout "dist")))))
   ;; A subject's encounters (salishsea decision 098): the day files of each day a subject
   ;; was reported on, grouped by the segment the build gave each report, as the map groups
   ;; them, so the timelines match the map by construction. It reruns when a day file or
   ;; the links change; a day file rewritten to the same bytes moves nothing. Not a manifest
   ;; input: a failure leaves the timelines a build behind and must not hold the map's files
   ;; back. The matrilines' members say which matrilines' timelines a calf's first report
   ;; marks (salish-fwyt.4.2).
   (make-task 'encounters 'transform
              #:inputs (append (map snapshot-relation '("individuals" "social_groups" "matriline_members"))
                               '(days build.individual_occurrences build.group_occurrences))
              #:outputs '(encounters)
              #:invoke (snapshot-script "encounters.ts"))
   ;; The search field's index (salishsea GH #640). Its own task, not the profile
   ;; index's: it carries each animal's newest report, so it moves with every build
   ;; that brings one, while the profile index cuts off when the catalogue holds still.
   ;; Not a manifest input: a failed index leaves search a build behind, and must not
   ;; hold the map's files back.
   (make-task 'search-index 'transform
              #:inputs (append (map snapshot-relation '("individuals" "designations" "nicknames" "social_groups"
                                                        "group_parents" "matriline_members" "haulouts"))
                               '(register.names register.ancestor
                                 build.individual_occurrences build.group_occurrences build.ecotype_occurrences))
              #:outputs '(search-index.json)
              ;; The map's hydrophones are found too, read from the checked-in asset, so a
              ;; regenerated asset reruns the task as a code change would.
              #:invoke (snapshot-script "search-index.ts"))
   ;; No snapshot-meta: nothing here depends on when the snapshot was taken, so
   ;; unlike the pages this cuts off whenever the catalogue holds still. Vite's
   ;; sitemap is code, like the pages' shells, for the same reason.
   (make-task 'profile-index 'transform
              #:inputs profile-index-relations
              #:outputs '(redirects.json sitemap.xml catalog-codes.json animal-names.json)
              #:invoke (node-script/code "scripts/read-path/profile-index.ts"
                                 '("dist/sitemap.xml")
                                 (list SNAPSHOT-DB (path->string (in-checkout "dist")))))
   ;; The register from its newest release (decision 064, salish-9uu.2.2): a probe of
   ;; which tag is newest every run, a fetch only when it moved. An edition that would
   ;; un-name a Maplify pair the held edition names is refused before it is adopted — the
   ;; Maplify mirror's pairs and the curator's allow-list are the inputs that question
   ;; reads — and so is an edition the catalogue task would fail on (decision 123): the
   ;; checked-in catalogue files and the reference tables are what that check reads. Either
   ;; way the build goes on with the edition it holds, the run log and heartbeat saying
   ;; why. The name guard below stays as the backstop.
   (make-task 'ingest-register 'boundary
              #:inputs (append '(maplify_mirror.sightings maplify-unnamed.tsv) catalogue-files reference-files)
              #:outputs (cons 'register.edition register-relations)
              #:invoke (node-script/code "scripts/read-path/ingest-register.ts"
                                 '()
                                 (list REGISTER-DB (path->string maplify-mirror)
                                       "--allow" (path->string (build-path SALISHSEA "data" "maplify-unnamed.tsv")))))
   ;; A register edition that loses a name would quietly drop every Maplify sighting
   ;; that used it, since the derivation resolves names from the register it is given.
   ;; This fails when the build's own rule can no longer name a pair the last passing
   ;; build named (its baseline, the checked-in data/maplify-names.json), before the derivation, so the last
   ;; good files stand. Only pairs the mirror still holds count: a sighting Maplify no
   ;; longer returns isn't on the map to lose. ingest-register asks the same question
   ;; of an edition before adopting it (above), so this is the backstop.
   (make-task 'maplify-names 'gate
              #:inputs '(maplify_mirror.sightings register.entities register.names
                         register.ancestor register.deprecations maplify-names.json maplify-unnamed.tsv)
              #:outputs '(maplify-names-hold status/maplify-names.json)
              #:invoke (node-script/code "scripts/read-path/check-maplify-names.ts"
                                 '()
                                 (list SNAPSHOT-DB (path->string maplify-mirror)
                                       "--baseline" (path->string (build-path SALISHSEA "data" "maplify-names.json"))
                                       "--allow" (path->string (build-path SALISHSEA "data" "maplify-unnamed.tsv")))))
   ;; Each occurrence's place is the basemap water region its point is in (salish-fwyt.2),
   ;; and its landmark the nearest name reporters use (decision 100), placed by the
   ;; basemap's OpenStreetMap list where the name is OpenStreetMap's: the lists the style
   ;; names, fetched once for each basemap version the site moves to.
   (make-task 'water-regions 'transform
              #:inputs '(basemap-style.json)
              #:outputs '(water-regions.json places-osm.json places-parks.json)
              #:invoke (node-script/code "scripts/read-path/fetch-water-regions.ts"
                                 '()
                                 (list (path->string (in-checkout "src" "basemap-style.json"))
                                       (path->string water-regions-file)
                                       (path->string places-osm-file)
                                       (path->string places-parks-file))))
   ;; The basemap's water mask, from the URLs the same style names (basemap decision 028):
   ;; once for each basemap version the site moves to. A style that names none makes the
   ;; script exit 1 (see its header), so a build from before the mask fails here and no
   ;; day is joined by a mask that is not there.
   (make-task 'water-mask 'transform
              #:inputs '(basemap-style.json)
              #:outputs '(water-mask.png water-mask.json)
              #:invoke (node-script/code "scripts/read-path/fetch-water-mask.ts"
                                 '()
                                 (list (path->string (in-checkout "src" "basemap-style.json"))
                                       (path->string water-mask-png)
                                       (path->string water-mask-json))))
   ;; The five per-source Postgres views behind derived.occurrences, as DuckDB SQL
   ;; (salishsea decision 061), reading Maplify, iNaturalist and Orcasound from the
   ;; build's mirrors (salish-xv35.9) through derive/sources.sql. What each sighting's
   ;; text says is read in node first by src/sighting-text.ts, the module the browser
   ;; runs (salishsea decision 105), and so is Maplify's entity resolution, which is the
   ;; ingest's own resolveEntity over the register's name index (salish-xv35.11). The
   ;; code list is the script's import closure, which holds the SQL files too: the script
   ;; reads each by a literal path (ts-imports.rkt).
   (make-task 'derive-occurrences 'transform
              #:inputs (append occurrence-derivation-inputs
                               '(water-regions.json places-osm.json places-parks.json reference/landmarks.tsv
                                 ;; a Maplify point's accuracy and an iNaturalist cetacean's floor, by distance from land
                                 water-mask.png water-mask.json))
              #:outputs '(build.occurrences build.detections)
              #:invoke (node-script/code "scripts/read-path/derive-occurrences.ts"
                                 '()
                                 (append (list* SNAPSHOT-DB DETECTION-MIRRORS)
                                         (list "--regions" (path->string water-regions-file)
                                               "--landmarks"
                                               (path->string (in-checkout "data" "reference" "landmarks.tsv"))
                                               (path->string places-osm-file)
                                               (path->string places-parks-file)
                                               "--water-mask"
                                               (path->string water-mask-png)
                                               (path->string water-mask-json)))))
   ;; Postgres's derived.identifier_candidates as DuckDB SQL: each designation an
   ;; occurrence names, paired with the catalogue's individual, matriline, pod or population (an
   ;; ecotype or a community) it resolves to. Reads the
   ;; occurrences the build derived, so it is a port of the whole chain;
   ;; register.fold's twin is in the SQL, read rather than imported.
   (make-task 'derive-identifier-candidates 'transform
              #:inputs '(build.occurrences social-groups-snapshot designations-snapshot)
              #:outputs '(build.occurrence_identifier_candidates)
              #:invoke (snapshot-script "derive-identifier-candidates.ts"))
   ;; Each occurrence's registered animals (salishsea decision 134), for the day files' join:
   ;; the individuals each occurrence's profile links name, a claim present and not rejected,
   ;; as the animals' pages link them. Its own task, so a build whose links changed no
   ;; report's animals moves nothing the day files read.
   (make-task 'derive-occurrence-animals 'transform
              #:inputs '(build.occurrences build.individual_occurrences individuals-snapshot)
              #:outputs '(build.occurrence_animals)
              #:invoke (snapshot-script "derive-occurrence-animals.ts"))
   ;; The catalogue from the register and its checked-in files (salish-9uu.2.3, decision 123),
   ;; with what Postgres derived computed here: the folded codes, and each individual's vitals
   ;; from the register.
   (make-task 'catalogue 'transform
              ;; types.enums: the vocabularies its files are held to, as Postgres's enum
              ;; types held its columns (with its NOT NULLs, uniques, foreign keys, CHECKs)
              ;; and the register's entities, ancestry, deprecations, group ranks, mothers
              ;; and matriarchs: what the Southern Residents' and the Bigg's rows are generated from
              ;; (salishsea decisions 070 and 123, salish-lzi.3, salish-1deu)
              #:inputs (append catalogue-files '(register.vitals register.current_status register.status_dates types.enums
                                                 register.entities register.ancestor register.deprecations
                                                 register.group_ranks register.parentage register.matriarchs))
              #:outputs catalogue-file-relations
              #:invoke (snapshot-script "catalogue.ts"))
   ;; The catalogue's three views over the register (salish-9uu.2.3): ported from Postgres's,
   ;; over the release the build fetched and the catalogue's own rows, written under the
   ;; snapshot's names. iNaturalist's taxa come from the mirror.
   (make-task 'derive-catalogue 'transform
              #:inputs '(register.entities register.names register.mappings register.ancestor
                         register.deprecations inaturalist_mirror.taxa types.enums
                         individuals-snapshot social-groups-snapshot)
              #:outputs catalogue-view-relations
              #:invoke (node-script/code "scripts/read-path/derive-catalogue.ts"
                                 '("scripts/read-path/derive/catalogue.sql" "scripts/read-path/derive/inaturalist-names.sql"
                                   "scripts/read-path/derive/lookups.sql"
                                   "scripts/read-path/derive/shared.sql")
                                 (list SNAPSHOT-DB (path->string inaturalist-mirror))))
   ;; The four views a profile page's map reads (salish-xv35.13), as DuckDB SQL over the
   ;; occurrences and candidates the build derived, the identifications people assert,
   ;; Orcasound's bout entities (from its mirror) and the catalogue. A haul-out report's distance is
   ;; PostGIS's spheroidal one, measured in node with GeographicLib, which PostGIS
   ;; calls, rather than with DuckDB's spatial extension on a machine whose memory is
   ;; budgeted (decision 091).
   (make-task 'derive-profile-links 'transform
              #:inputs '(build.occurrences build.occurrence_identifier_candidates
                         public.identifications orcasound.bout_entities
                         register.entities register.deprecations register.ancestor
                         register.names register.mappings
                         ;; read by register_implies, in derive/sources.sql (salish-3ppo)
                         register.classification register.taxon_ancestor
                         inaturalist_mirror.taxa
                         individuals-snapshot social-groups-snapshot matriline-members-snapshot
                         haulouts-snapshot)
              #:outputs profile-link-relations
              #:invoke (node-script/code "scripts/read-path/derive-profile-links.ts"
                                 '("scripts/read-path/derive/haulout-nearby.sql" "scripts/read-path/derive/inaturalist-names.sql"
                                   "scripts/read-path/derive/profile-links.sql"
                                   "scripts/read-path/derive/shared.sql")
                                 (list* SNAPSHOT-DB MIRRORS)))
   ;; Orcasound's whole corpus, fetched by the build (salishsea decision 061, step B):
   ;; the fetch shell and pure core in scripts/ingest/, written to a SQLite
   ;; mirror whole and atomically, nothing written unless the fetch is complete. A fetch that
   ;; fails leaves the mirror as it was and exits 0, recording the failure in the run log
   ;; beside the mirrors (ingest-runs.ts), so a source being down never stops the build
   ;; publishing everything else; the same holds for Maplify and iNaturalist below. It
   ;; reports through the boundary receipt whether the corpus changed.
   (make-task 'ingest-orcasound 'boundary
              #:outputs orcasound-relations
              #:invoke (node-script/code "scripts/read-path/ingest-orcasound.ts"
                                 '()
                                 (list (path->string orcasound-mirror))))
   ;; Orcasound's detections (salishsea decision 122, salish-fizm.5.4): what changed on
   ;; orcasite since the newest change the SQLite mirror holds, written as orcasite now states
   ;; it, a hidden detection as its tombstone; once a day every detection, deleting what an
   ;; admin deleted.
   (make-task 'ingest-orcasound-detections 'boundary
              #:outputs orcasound-detections-relations
              #:invoke (node-script/code "scripts/read-path/ingest-orcasound-detections.ts"
                                 '()
                                 (list (path->string orcasound-detections-mirror))))
   ;; OrcaHello's detections and its moderators' answers, upserted a UTC day at a time on a
   ;; schedule the mirror itself keeps (its API falls over under load, so it is never asked
   ;; faster than the schedule allows, whatever this build's tick) and never deleted from.
   (make-task 'ingest-orcahello 'boundary
              #:outputs orcahello-relations
              #:invoke (node-script/code "scripts/read-path/ingest-orcahello.ts"
                                 '()
                                 (list (path->string orcahello-mirror))))
   ;; Maplify's windows, fetched by the build (salishsea decision 061, salish-xv35.7): the
   ;; thirty days ending today and one older month for anti-entropy (salish-xv35.15),
   ;; each reconciled into a SQLite mirror in one transaction, nothing written unless the
   ;; response parses whole. Everything Maplify returned is kept;
   ;; which sightings are in the map's scope is the derivation's call (Peter, 2026-10-02).
   ;; A backfill is the same script with a start and end, run by hand.
   (make-task 'ingest-maplify 'boundary
              #:outputs maplify-relations
              #:invoke (node-script/code "scripts/read-path/ingest-maplify.ts"
                                 '()
                                 (list (path->string maplify-mirror))))
   ;; iNaturalist, fetched by the build (salishsea decision 061, salish-xv35.8): what changed
   ;; since the last run (updated_since, which is how a late upload arrives), the last ten
   ;; days and one older month reconciled for deletions, every observation in the fetch box
   ;; kept with its photos and the taxa it reaches. A handful of requests a run, a second
   ;; apart, within iNaturalist's asked-for pace. A backfill is the same script with a start
   ;; and end, run by hand. It also keeps the mirror's taxa whole and current
   ;; (salish-xv35.9.3): every taxon the register's mappings name is fetched with its
   ;; ancestors — so the register is an input, and this boundary runs after ingest-register —
   ;; and a handful of the longest-unchecked are re-asked of upstream each run.
   (make-task 'ingest-inaturalist 'boundary
              #:inputs '(register.mappings)
              #:outputs inaturalist-relations
              #:invoke (node-script/code "scripts/read-path/ingest-inaturalist.ts"
                                 '()
                                 (list (path->string inaturalist-mirror) "--register" REGISTER-DB)))
   ;; The Darwin Core archive (salish-xv35.9), which a nightly workflow built from
   ;; Postgres's dwc views until Postgres stopped ingesting Maplify. derive/dwc.sql's
   ;; twins of those views, over the same lookups and Maplify resolution the occurrences
   ;; use, written by the nightly's own archive writer after the nightly's own checks.
   ;; Behind the name guard, like the occurrences: a register that un-names Maplify
   ;; sightings would drop them from the archive too. It reads Maplify and native
   ;; sightings only (iNaturalist publishes to GBIF itself), so its mirror is not an
   ;; input. Dated by the snapshot's day.
   ;; build.occurrences for each record's locality, the water region the occurrences
   ;; step named (decision 099, rights policy §7.4), and for the codes and direction its
   ;; text names, as that step read them (decision 105)
   (make-task 'dwca 'transform
              #:inputs '(snapshot-day maplify-names-hold build.occurrences
                         maplify_mirror.sightings maplify.collection_rule
                         inaturalist_mirror.taxa
                         public.observations public.observation_photos public.contributors
                         public.providers public.collections public.organizations
                         register.entities register.names register.mappings register.ancestor
                         register.deprecations register.classification types.enums)
              #:outputs '(dwca)
              #:invoke (node-script/code "scripts/read-path/dwca.ts"
                                 '("scripts/read-path/derive/dwc.sql"
                                   "scripts/read-path/derive/inaturalist-names.sql"
                                   "scripts/read-path/derive/lookups.sql" "scripts/read-path/derive/maplify-collection.sql"
                                   "scripts/read-path/derive/shared.sql")
                                 (list* SNAPSHOT-DB MIRRORS)))
   ;; Takes days, calendar, ids, aliases, the profile pages and the profile index's
   ;; files as inputs only for their ORDER: the manifest must never claim a build whose
   ;; copies of these are not yet in place, and a failure to write one must leave the
   ;; last manifest standing. It reads none of them. The other exports are not inputs,
   ;; so it does not wait for them, and fly/build.sh runs them after it
   ;; (`--first manifest.json`, salish-1xod), except the stretches, which it runs
   ;; before it (`--first stretches`).
   (make-task 'manifest 'transform
              #:inputs '(snapshot-meta days calendar ids aliases
                         individual-pages matriline-pages ecotype-pages pod-pages haulout-pages
                         redirects.json sitemap.xml catalog-codes.json animal-names.json)
              #:outputs '(manifest.json)
              #:invoke (snapshot-script "manifest.ts"))))

;; --- Two graphs from one list (st-mxr.1.2) ------------------------------------
;; Stelis's one-writer unit is the state dir: the history is numbered from the line
;; before, a prune rewrites the log beside itself, and the relation observer holds a
;; digest until a task in the same process writes the relation. So a build that must
;; run beside another needs a state dir of its own, which is a graph of its own.
;; salishsea has two writers: the six ingests, which pull the sources every five
;; minutes (network-bound, long, light), and everything from the snapshot on, which
;; a save runs too (CPU- and memory-bound, short). The INGEST graph holds the six
;; boundaries and what they read and write; the DERIVE graph holds the rest, and
;; reads what the ingests wrote as UPSTREAM leaves — somebody else's data,
;; snapshotted in, with no producer here (ADR 0013). Same names, same tables, same
;; digests on both sides, so a later reader can follow a why across the cut by
;; content (st-mxr.1.3). One authored task list, partitioned, so a task cannot
;; belong to neither graph or to both.
;;
;; The register has its own file (register-db, salish-vedj), so no ingest opens the
;; snapshot file, and salishsea runs the ingest graph outside the lock the derive
;; graph builds under (salish-uh0y): a save's build never waits for an ingest.
(define ingest-task-names
  '(ingest-maplify ingest-orcasound ingest-orcasound-detections ingest-orcahello ingest-inaturalist ingest-register))
(define (ingest-task? t) (memq (task-name t) ingest-task-names))
(define ingest-tasks (filter ingest-task? tasks))
(define derive-tasks (filter (lambda (t) (not (ingest-task? t))) tasks))
;; What crosses the cut: every relation an ingest produces.
(define handed-over-relations
  (for*/list ([t (in-list ingest-tasks)] [o (in-list (task-outputs t))]) o))
;; An ingest graph artifact is one an ingest task reads or writes; the derive graph's
;; are the rest, plus the handed-over relations re-declared as upstream leaves.
(define ingest-artifact-names
  (for*/list ([t (in-list ingest-tasks)] [a (in-list (append (task-inputs t) (task-outputs t)))]) a))
(define (artifact-named n) (findf (lambda (a) (eq? (artifact-name a) n)) artifacts))
(define ingest-artifacts
  (for/list ([n (in-list (remove-duplicates ingest-artifact-names))]) (artifact-named n)))
(define derive-artifacts
  (for/list ([a (in-list artifacts)])
    (if (memq (artifact-name a) handed-over-relations)
        (make-artifact (artifact-name a) (artifact-kind a) #:provenance 'upstream
                       #:keyed-by (artifact-keyed-by a))
        a)))

(define salishsea-graph (build-graph derive-tasks derive-artifacts))
(define salishsea-ingest-graph (build-graph ingest-tasks ingest-artifacts))

;; --- Where artifacts live, and how relations are addressed ------------------

(define (salishsea-path artifact export-dir)
  (case artifact
    [(days) (build-path export-dir "days")]
    [(quiet-days) (build-path export-dir "quiet-days")]
    [(stretches) (build-path export-dir "stretches")]
    [(brief) (build-path export-dir "brief")]
    [(manifest.json) (build-path export-dir "manifest.json")]
    [(forecasts.json) (build-path export-dir "forecasts.json")]
    [(forecasts-built.json) (build-path export-dir "forecasts-built.json")]
    [(calendar) (build-path export-dir "calendar")]
    [(ids) (build-path export-dir "ids")]
    [(aliases) (build-path export-dir "aliases")]
    [(individual-pages) (build-path export-dir "profiles" "individuals")]
    [(matriline-pages) (build-path export-dir "profiles" "matrilines")]
    [(ecotype-pages) (build-path export-dir "profiles" "populations")]
    [(pod-pages) (build-path export-dir "profiles" "pods")]
    [(haulout-pages) (build-path export-dir "profiles" "haulouts")]
    [(organization-pages) (build-path export-dir "profiles" "organizations")]
    [(contributor-figures.json) contributor-figures-file]
    [(encounters) (build-path export-dir "encounters")]
    [(redirects.json) (build-path export-dir "redirects.json")]
    [(sitemap.xml) (build-path export-dir "sitemap.xml")]
    [(catalog-codes.json) (build-path export-dir "catalog-codes.json")]
    [(animal-names.json) (build-path export-dir "animal-names.json")]
    [(animals.html) (build-path export-dir "animals.html")]
    [(whales.html) (build-path export-dir "whales.html")]
    [(pinnipeds.html) (build-path export-dir "pinnipeds.html")]
    [(search-index.json) (build-path export-dir "search-index.json")]
    [(dwca) (build-path export-dir "dwca")]
    [(maplify-names.json) (build-path SALISHSEA "data" "maplify-names.json")]
    [(status/maplify-names.json) (build-path mirror-dir "maplify-names.json")]
    [(maplify-unnamed.tsv) (build-path SALISHSEA "data" "maplify-unnamed.tsv")]
    [(basemap-style.json) (build-path SALISHSEA "src" "basemap-style.json")]
    [(water-regions.json) water-regions-file]
    [(places-osm.json) places-osm-file]
    [(places-parks.json) places-parks-file]
    [(water-mask.png) water-mask-png]
    [(water-mask.json) water-mask-json]
    [(reference/landmarks.tsv) (build-path SALISHSEA "data" "reference" "landmarks.tsv")]
    [(catalogue/designations.tsv) (build-path SALISHSEA "data" "catalogue" "designations.tsv")]
    [(catalogue/nicknames.tsv) (build-path SALISHSEA "data" "catalogue" "nicknames.tsv")]
    [(catalogue/parties.tsv) (build-path SALISHSEA "data" "catalogue" "parties.tsv")]
    [(catalogue/haulouts.tsv) (build-path SALISHSEA "data" "catalogue" "haulouts.tsv")]
    [(reference/providers.tsv) (build-path SALISHSEA "data" "reference" "providers.tsv")]
    [(reference/organizations.tsv) (build-path SALISHSEA "data" "reference" "organizations.tsv")]
    [(reference/collections.tsv) (build-path SALISHSEA "data" "reference" "collections.tsv")]
    [(reference/maplify-collection-rules.tsv) (build-path SALISHSEA "data" "reference" "maplify-collection-rules.tsv")]
    [(reference/enums.tsv) (build-path SALISHSEA "data" "reference" "enums.tsv")]
    [(reference/hydrophones.tsv) (build-path SALISHSEA "data" "reference" "hydrophones.tsv")]
    [else #f]))

(define (relation-tables artifact)
  (case artifact
    [(snapshot-meta) '("snapshot.meta")]
    [(snapshot-year) '("snapshot.year")]
    [(snapshot-day) '("snapshot.day")]
    [(snapshot.day_clock) '("snapshot.day_clock")]
    [else
     (cond
       [(or (memq artifact derivation-input-relations)
            (memq artifact orcasound-relations)
            (memq artifact orcasound-detections-relations)
            (memq artifact orcahello-relations)
            (memq artifact maplify-relations)
            (memq artifact inaturalist-relations)
            (memq artifact '(build.occurrences build.detections build.occurrence_identifier_candidates
                             build.occurrence_animals register.edition))
            (memq artifact profile-link-relations))
        (list (symbol->string artifact))]
       [else
        (for/first ([table (in-list catalogue-tables)]
                    #:when (eq? artifact (snapshot-relation table)))
          (list (string-append "snapshot." table)))])]))

;; The database a relation lives in: a mirror's SQLite file, attached under its source's
;; name (relation-digest's sqlite-db), the register's DuckDB file attached as `register'
;; (duckdb-db), or the snapshot. #f when the file isn't there yet.
(define (relation-db artifact)
  (cond
    [(memq artifact orcasound-relations) (sqlite-db orcasound-mirror "orcasound")]
    [(memq artifact orcasound-detections-relations) (sqlite-db orcasound-detections-mirror "orcasound_detections")]
    [(memq artifact orcahello-relations) (sqlite-db orcahello-mirror "orcahello")]
    [(memq artifact maplify-relations) (sqlite-db maplify-mirror "maplify_mirror")]
    [(memq artifact inaturalist-relations) (sqlite-db inaturalist-mirror "inaturalist_mirror")]
    [(or (memq artifact register-relations) (eq? artifact 'register.edition))
     (duckdb-db register-db "register")]
    [(file-exists? snapshot-db) snapshot-db]
    [else #f]))
;; A relation's digest and its per-column parts, for every relation of a database in
;; one batch, held until a task writes the relation (st-ml9.6): the snapshot's ~45
;; relations cost two DuckDB launches, where asking one relation at a time cost about
;; four launches each, every one opening the 330 MB file.
;;
;; A batch leaves out what a boundary still to run will rewrite (st-3jv). The first
;; relation question of a build is `reference's cached-output check, before the
;; snapshot boundary has run, and it used to digest the snapshot's ~25 relations
;; (7–10 s of `reference deciding') only for the snapshot to rewrite them and the
;; observer to digest them again (4–5 s of `snapshot observing'). A boundary always
;; runs (cache.rkt), so its outputs are pending until it has written them in this
;; process; written.rkt's generation is the same fact the observer already holds
;; answers by.
;;
;; One observer per graph (st-mxr.1.2): what is pending depends on which graph's
;; boundaries are still to run, and the derive graph's handed-over relations have no
;; producer there, so they are observed in the first batch like any leaf.
;;
;; `columns-wanted?' says whose per-column digests a batch should compute (st-mxr.6).
;; The engine reads a relation's columns only when it has no per-key map for it, so
;; the derive graph says no for the relations it records by key (keyed-relations,
;; below): on build.occurrences the columns cost as much as the row digest, twice in
;; the build a saved sighting starts. If a key read fails, the engine asks for the
;; columns and the observer computes them then. The ingest graph records no relation
;; by key, so it keeps every relation's columns.
(define (make-resolvers g #:columns-wanted? [columns-wanted? (lambda (_) #t)])
  (define (boundary-pending? relation)
    (define producer (producer-of g relation))
    (and producer
         (eq? 'boundary (task-kind (hash-ref (graph-tasks g) producer)))
         (zero? (write-generation relation))))
  (make-relation-observer
   (for/list ([(name a) (in-hash (graph-artifacts g))]
              #:when (eq? (artifact-kind a) 'db-relation))
     name)
   relation-db
   relation-tables
   #:pending? boundary-pending?
   #:columns-wanted? columns-wanted?))
(define-values (resolve-relation resolve-relation-columns)
  ;; keyed-relations is defined below; the predicate is only called during a build
  (make-resolvers salishsea-graph
                  #:columns-wanted? (lambda (relation) (not (hash-ref keyed-relations relation #f)))))
(define-values (resolve-ingest-relation resolve-ingest-relation-columns)
  (make-resolvers salishsea-ingest-graph))

;; --- Relations observed by a key (ADR 0016) ------------------------------------
;; build.occurrences by Pacific day: the grain the day files are written at, so the
;; engine can say which days a save moved and occurrence-days can rewrite those
;; alone. The key expression is a hand copy of salishsea's one Pacific day
;; (scripts/read-path/pacific-day.ts's dayOf('observed_at'), which occurrence-days and
;; the other day-keyed scripts import, salish-9uu.8.3); pacific-day.test.ts checks that
;; this is that copy, and the store-keyed identity check on days/ catches the two
;; giving different days. The per-key map is the relation's per-part observation in place of
;; its per-column one (cache.rkt's artifact-key-parts), recorded by derive-occurrences
;; and read live by occurrence-days's decision; held, like the observer's answers,
;; until a task writes the relation.
(define OCCURRENCE-DAY "strftime(timezone('America/Los_Angeles', observed_at), '%Y-%m-%d')")

;; What the profile pages read, by the subject each row is about (st-wn4), so that
;; `--history individual-pages:<id>.html` can name WHICH rows moved a page and not
;; only which relation: key-blame recurses into an input only when it has a per-key
;; timeline. The key is the subject's id as the row carries it (an individual's,
;; a group's, a haul-out's), not the page's file name: key-blame never maps one
;; artifact's keys onto another's, so a page's answer names every row of its inputs
;; that moved in that build. A page reads its relatives' rows too, so that is the
;; honest answer rather than a narrower one. A relationship row (a group's parent,
;; an individual's memberships) is keyed by the subject it describes: the child
;; group, the member. Nicknames name an individual or a group, never both, so their
;; key says which.
;;
;; Every one of these is a single `doc' column, the row in the shape Postgres's to_jsonb wrote,
;; so a key is a field of it. Observed only when the
;; producer writes the relation, one DuckDB launch each: 30-100 ms on salishsea's
;; Fly machine, 2026-10-25.
(define (doc-field f) (format "json_extract_string(doc, '$.~a')" f))
(define page-subject-keys
  `((individuals-snapshot . ,(doc-field "id"))
    (designations-snapshot . ,(doc-field "individual_id"))
    (nicknames-snapshot
     . ,(format "coalesce('individual:' || ~a, 'group:' || ~a)"
                (doc-field "individual_id") (doc-field "social_group_id")))
    (parties-snapshot . ,(doc-field "id"))
    (social-groups-snapshot . ,(doc-field "id"))
    (group-parents-snapshot . ,(doc-field "group_id"))
    (matriline-members-snapshot . ,(doc-field "individual_id"))
    (animal-names-snapshot . ,(doc-field "entity_id"))
    (haulouts-snapshot . ,(doc-field "id"))
    (build.individual_occurrences . ,(doc-field "individual_id"))
    (build.group_occurrences . ,(doc-field "social_group_id"))
    (build.ecotype_occurrences . ,(doc-field "ecotype_id"))
    (build.haulout_occurrences . ,(doc-field "haulout_id"))))

;; artifact -> (qualified table . key expression)
(define keyed-relations
  (for/fold ([h (hash 'build.occurrences (cons "build.occurrences" OCCURRENCE-DAY)
                      ;; the two other inputs occurrence-days is told the days of (salishsea
                      ;; decision 134): each report's animals by the occurrence's day, and
                      ;; the build's clock by the day it is for
                      'build.occurrence_animals (cons "build.occurrence_animals" OCCURRENCE-DAY)
                      'snapshot.day_clock (cons "snapshot.day_clock" "day"))])
            ([p (in-list page-subject-keys)])
    (hash-set h (car p) (cons (car (relation-tables (car p))) (cdr p)))))
(define keyed-memo (make-hasheq))   ; artifact -> (generation . pairs)
(define (salishsea-resolve-store-keys artifact)
  (define spec (hash-ref keyed-relations artifact #f))
  (and spec
       (let ([gen (write-generation artifact)]
             [held (hash-ref keyed-memo artifact #f)])
         (cond
           [(and held (= (car held) gen)) (cdr held)]
           [else
            (define keys (and (file-exists? snapshot-db)
                              (relation-keys snapshot-db (car spec) (cdr spec))))
            ;; an unreadable relation (no snapshot file yet) is asked again next time
            (when keys (hash-set! keyed-memo artifact (cons gen keys)))
            keys]))))

;; --- Build clock (ADR 0004) -------------------------------------------------
;; The committer date of the checkout's HEAD, as for beeatlas; an already-set
;; SOURCE_DATE_EPOCH wins. No script reads it yet, but every task gets the clock
;; and the history records it.
(define (salishsea-source-date-epoch)
  (define (epoch? s) (and s (regexp-match? #px"^[0-9]+$" s)))
  (define preset (getenv "SOURCE_DATE_EPOCH"))
  (cond
    [(epoch? preset) preset]
    [else
     (define out
       (with-output-to-string
         (lambda ()
           (parameterize ([current-error-port (open-output-nowhere)])
             (system* (find-executable-path "git")
                      "-C" SALISHSEA "log" "-1" "--format=%ct")))))
     (define trimmed (string-trim out))
     (if (epoch? trimmed)
         trimmed
         (error 'salishsea-source-date-epoch
                "could not read git committer date for ~a" SALISHSEA))]))

;; State defaults into the checkout (st-7f4, decided for new projects 2026-09-27):
;; there is no existing timeline to strand, so the default can mean "this
;; project's" from the first build. salishsea gitignores .stelis/.
(define salishsea-project
  (make-project 'salishsea
                #:graph salishsea-graph
                #:runtimes salishsea-runtimes
                #:path salishsea-path
                #:resolve-relation resolve-relation
                #:resolve-relation-columns resolve-relation-columns
                #:resolve-store-keys salishsea-resolve-store-keys
                ;; Rebuilt per key (st-pd1 / ADR 0016): occurrence-days writes only the
                ;; days the occurrences' per-day delta names, and prunes the emptied.
                #:partial-tasks '(occurrence-days)
                ;; Told which inputs changed (ADR 0015): the occurrences derivation is
                ;; one source arm per input group, written one source at a time, so a
                ;; save — the store's tables — recomputes the native arm alone
                ;; (salish-9uu.8.1). The candidates and the profile links read
                ;; build.occurrences as ONE input, so the hint cannot tell them which
                ;; source moved; they wait for the relation to be observed by its source
                ;; column (st-6d2.2), when STELIS_REBUILD_KEYS can name it.
                #:incremental-tasks '(derive-occurrences)
                #:source-date-epoch salishsea-source-date-epoch
                #:checkout (string->path SALISHSEA)
                #:checkout-env "SALISHSEA_DIR"
                #:default-state-dir (in-checkout ".stelis")
                ;; Thirty days (Peter, 2026-10-02): at a build every few minutes the
                ;; whole timeline would fill the Fly volume within months (st-ml9.7).
                #:history-retention (* 30 24 60 60)
                ;; Nothing publishes salishsea's build log, and at a build every five
                ;; minutes rendering it cost ~6 s of each; --render-log draws it when
                ;; someone wants to read it.
                #:build-log-after-build? #f
                #:databases (list snapshot-db-binding)))

;; The ingest graph as a project of its own (st-mxr.1.2): `--project salishsea-ingest`.
;; Its state dir must differ from the derive graph's — the engine refuses a state dir
;; holding another project's builds (st-z1c) — so a host that sets STELIS_STATE_DIR
;; sets a different one for this project's builds. Nothing here is partial or
;; incremental: an ingest writes its mirror whole or reconciles it itself.
(define salishsea-ingest-project
  (make-project 'salishsea-ingest
                #:graph salishsea-ingest-graph
                #:runtimes salishsea-runtimes
                #:path salishsea-path
                #:resolve-relation resolve-ingest-relation
                #:resolve-relation-columns resolve-ingest-relation-columns
                #:source-date-epoch salishsea-source-date-epoch
                #:checkout (string->path SALISHSEA)
                #:checkout-env "SALISHSEA_DIR"
                #:default-state-dir (in-checkout ".stelis-ingest")
                #:history-retention (* 30 24 60 60)
                ;; no database: no ingest opens the snapshot file (salish-vedj)
                #:build-log-after-build? #f))
