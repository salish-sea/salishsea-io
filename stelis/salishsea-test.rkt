#lang racket/base

;; The salishsea graph as authored (st-ml9.2). Pure: nothing here launches a
;; task or needs a checkout — build-graph's own integrity checks already ran when
;; the module loaded, so this pins the SHAPE: what the day files depend on, and
;; that the project value carries the graph the CLI will select.

(require rackunit
         racket/file
         racket/list
         racket/set
         stelis/model
         stelis/project
         (except-in "salishsea.rkt" project))   ; `project' here is the struct from stelis/project

(define (inputs-of task) (task-inputs (hash-ref (graph-tasks salishsea-graph) task)))
(define (outputs-of task) (task-outputs (hash-ref (graph-tasks salishsea-graph) task)))
(define (ingest-inputs-of task) (task-inputs (hash-ref (graph-tasks salishsea-ingest-graph) task)))

;; --- two graphs from one list (st-mxr.1.2) --------------------------------------
;; The six ingests are a graph and a project of their own, so their builds can have a
;; state dir of their own; everything from the snapshot on is the other. Every authored
;; task is in exactly one.
(check-equal? (sort (hash-keys (graph-tasks salishsea-ingest-graph)) symbol<?)
              (sort ingest-task-names symbol<?))
(for ([t (in-list ingest-task-names)])
  (check-false (hash-ref (graph-tasks salishsea-graph) t #f) (format "~a is not in the derive graph" t)))
(check-eq? (project-graph salishsea-ingest-project) salishsea-ingest-graph)
;; What crosses the cut is produced by a boundary on the ingest side and read as an
;; upstream leaf on the derive side, under the same name and kind — the property a
;; reader following a why across the cut by content rests on (st-mxr.1.3).
(check-not-false (memq 'maplify_mirror.sightings handed-over-relations))
(check-not-false (memq 'register.names handed-over-relations))
(for ([r (in-list handed-over-relations)])
  (define producer (producer-of salishsea-ingest-graph r))
  (check-not-false producer (format "~a is produced on the ingest side" r))
  (check-eq? (task-kind (hash-ref (graph-tasks salishsea-ingest-graph) producer)) 'boundary)
  (define here (hash-ref (graph-artifacts salishsea-graph) r #f))
  (when here   ; a handed-over relation nothing derived reads is simply absent
    (check-false (producer-of salishsea-graph r) (format "~a has no producer on the derive side" r))
    (check-eq? (artifact-provenance here) 'upstream (format "~a is upstream there" r))
    (check-eq? (artifact-kind here) (artifact-kind (hash-ref (graph-artifacts salishsea-ingest-graph) r)))))
;; the two projects cannot share a state dir (st-z1c), so their defaults differ
(check-not-equal? (project-default-state-dir salishsea-project)
                  (project-default-state-dir salishsea-ingest-project))

;; Since salishsea's step 3 (decision 061, salish-xv35.9) the published files read the
;; occurrences the build derives, from its own mirrors of Maplify, iNaturalist and
;; Orcasound and the snapshot of the write API's store. The ingests themselves are
;; the other graph's, so here the mirrors are leaves.
(define-values (ordered pruned) (plan salishsea-graph 'days))
(check-equal? ordered '(maplify-names reference snapshot water-mask water-regions catalogue derive-occurrences
                        derive-catalogue derive-identifier-candidates derive-profile-links
                        derive-occurrence-animals occurrence-days)
              (string-append "the day files need the name guard, the reference files, the snapshot, "
                             "the water mask (the join's distance by sea, salish-20u7.3), the water regions "
                             "(each occurrence's place, salish-fwyt.2) and the derivation; and, for each "
                             "report's registered animals (decision 134), the catalogue, its register views, "
                             "the candidates and the profile links; "
                             "the mirrors and the register arrive from the ingest graph"))
(check-equal? (set-count pruned) 19
              (string-append "the calendar, the id index, the pages, the animals pages, the encounters, the profile index, "
                             "the search index, the quiet days, the stretches, the forecasts, the day in brief, the manifest and the "
                             "Darwin Core archive with the organisation pages that read it, and the contributors' figures, are off the path to days"))

;; The catalogue's views over the register are the build's (salishsea decision 064,
;; salish-9uu.2.3): derive-catalogue produces them under the snapshot's names, from the
;; register the build fetched and the catalogue's own rows; the catalogue task writes the rest.
(for ([v (in-list '(group-parents-snapshot matriline-members-snapshot animal-names-snapshot))])
  (check-eq? (producer-of salishsea-graph v) 'derive-catalogue (format "~a is derived" v)))
(for ([v (in-list '(individuals-snapshot designations-snapshot social-groups-snapshot
                    nicknames-snapshot parties-snapshot haulouts-snapshot))])
  (check-eq? (producer-of salishsea-graph v) 'catalogue (format "~a comes from the catalogue task" v)))
(for ([file (in-list (filter (lambda (a) (regexp-match? #rx"^catalogue/" (symbol->string a)))
                             (inputs-of 'catalogue)))])
  (check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) file)) 'authoritative)
  (check-false (producer-of salishsea-graph file)))
;; Happywhale is out of the build until a live feed is prioritized (salish-zclv): its
;; frozen file was the one input whose source could not serve it again.
(check-false (hash-ref (graph-tasks salishsea-graph) 'happywhale #f) "no task loads Happywhale")
(check-false (hash-ref (graph-artifacts salishsea-graph) 'happywhale.encounters #f) "no relation holds it")
(check-not-false (memq 'register.vitals (inputs-of 'catalogue))
                 "an individual's vitals are the register's")
(check-not-false (memq 'register.status_dates (inputs-of 'catalogue))
                 "the year of a death is the register's")
;; The Southern Residents' and the Bigg's rows are generated from the register (salishsea
;; decisions 070 and 123), so the individuals and the social groups have no checked-in file.
(for ([f (in-list '(catalogue/individuals.tsv catalogue/social-groups.tsv))])
  (check-false (memq f (inputs-of 'catalogue)) (format "~a is generated, not checked in" f)))
(for ([t (in-list '(register.entities register.ancestor register.deprecations
                    register.group_ranks register.parentage register.matriarchs))])
  (check-not-false (memq t (inputs-of 'catalogue)) (format "the catalogue generates rows from ~a" t)))
(check-false (for/or ([o (in-list (task-outputs (hash-ref (graph-tasks salishsea-graph) 'snapshot)))])
               (regexp-match? #rx"-snapshot$" (symbol->string o)))
             "the snapshot copies none of the catalogue")
(check-not-false (memq 'register.ancestor (inputs-of 'derive-catalogue)))
(check-equal? (inputs-of 'occurrence-ids) '(build.occurrences)
              "every occurrence export reads the build's occurrences, and nothing of Postgres's answer")
;; The calendar runs daily too, so a new month has its file before its first sighting.
(check-equal? (inputs-of 'calendar) '(build.occurrences snapshot-day)
              "the calendar reads the build's occurrences, and runs at least daily")
;; The day files join each day into segments by sea (decision 063, amended), so they read the
;; water mask too; and each report's registered animals and the build's clock (decision 134),
;; which the branching rule reads.
(check-equal? (inputs-of 'occurrence-days)
              '(build.occurrences build.occurrence_animals snapshot.day_clock water-mask.png water-mask.json)
              "the day files read the build's occurrences, each report's animals, the build's clock and the water mask")
;; Both are observed by Pacific day, as the occurrences are, so a change to either names the
;; days for occurrence-days to rewrite rather than rewriting every day.
(for ([in (in-list '(build.occurrence_animals snapshot.day_clock))])
  (check-not-false (hash-ref salishsea-keyed-relations in #f) (format "~a is keyed, by day" in)))
(check-equal? (cdr (hash-ref salishsea-keyed-relations 'build.occurrence_animals))
              (cdr (hash-ref salishsea-keyed-relations 'build.occurrences))
              "a report's animals are keyed by the occurrence's Pacific day, as the occurrences are")
(check-eq? (producer-of salishsea-graph 'snapshot.day_clock) 'snapshot "the snapshot writes the clock")
(check-equal? (sort (inputs-of 'derive-occurrence-animals) symbol<?)
              '(build.individual_occurrences build.occurrences individuals-snapshot)
              "a report's animals are its individuals' profile links, with the occurrence's time")
(check-eq? (producer-of salishsea-graph 'water-mask.png) 'water-mask)
(check-eq? (producer-of salishsea-graph 'water-mask.json) 'water-mask)

(define-values (manifest-plan _p) (plan salishsea-graph 'manifest.json))

;; The derivation reads the mirrors in place of Postgres's copies of the three sources.
(for ([mirrored (in-list '(maplify_mirror.sightings inaturalist_mirror.observations
                           inaturalist_mirror.observation_photos inaturalist_mirror.taxa
                           inaturalist_mirror.identifications inaturalist_mirror.comments
                           orcasound.bouts orcasound.bout_entities))])
  (check-not-false (memq mirrored (inputs-of 'derive-occurrences))
                   (format "the derivation reads ~a" mirrored)))
(for ([postgres (in-list '(maplify.sightings inaturalist.observations inaturalist.observation_photos
                           public.acoustic_bouts public.acoustic_bout_entities))])
  (check-false (memq postgres (inputs-of 'derive-occurrences))
               (format "and not Postgres's ~a" postgres)))
(check-false (memq 'inaturalist.taxa (inputs-of 'derive-occurrences))
             "nor Postgres's taxa: the mirror holds every taxon the register names (salish-xv35.9.3)")
(check-false (for/or ([t (in-list '(derive-profile-links dwca))]) (memq 'inaturalist.taxa (inputs-of t)))
             "and neither do the links or the archive")
(check-not-false (memq 'types.enums (inputs-of 'derive-occurrences))
                 "two of the views compare enums by their declared order")
;; Which of a bout's tags a more specific one implies is read from the register's taxonomy
;; (register_implies, in salishsea's derive/sources.sql), so it decides which occurrences
;; a bout gets. The profile links use the same view (salish-3ppo).
(for* ([task (in-list '(derive-occurrences derive-profile-links))]
       [t (in-list '(register.classification register.taxon_ancestor))])
  (check-not-false (memq t (inputs-of task)) (format "~a reads ~a" task t)))

;; The reference tables are checked-in files (salishsea decision 064): the reference task
;; produces them, from declared files nobody in the graph writes, and the snapshot no longer
;; reads them from Postgres.
(for ([table (in-list '(public.providers public.organizations public.collections
                        maplify.collection_rule types.enums public.hydrophones))])
  (check-eq? (producer-of salishsea-graph table) 'reference
             (format "~a comes from its checked-in file" table))
  (check-not-false (memq table (inputs-of 'derive-occurrences))
                   (format "and the derivation still reads ~a" table)))
(for ([file (in-list (inputs-of 'reference))])
  (check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) file)) 'authoritative
             (format "~a is ours and forward-only" file))
  (check-false (producer-of salishsea-graph file) (format "~a is written by a curator with git" file)))
(check-equal? (length (inputs-of 'reference)) 6)
(check-false (memq 'public.identifications (inputs-of 'derive-occurrences))
             "the occurrences don't read the identifications; only the links do")

;; The name guard: a register that un-names a Maplify sighting the last passing build named stops the
;; derivation, so the last good files stay published.
(check-not-false (memq 'maplify-names-hold (inputs-of 'derive-occurrences))
                 "the derivation waits on the guard")
;; The water regions name each occurrence's place (salish-fwyt.2): fetched from the URL the
;; checked-in style names, so a pull request moving the site to a new basemap version is
;; what moves them, and every arm reads them (derive-occurrences.ts's ARM_INPUTS lists them
;; under none, so a new list re-derives every arm).
(check-not-false (memq 'water-regions.json (inputs-of 'derive-occurrences)))
(check-eq? (producer-of salishsea-graph 'water-regions.json) 'water-regions)
;; The water mask sets the accuracy of a Maplify point (salish-quqf.10) and the floor on an
;; iNaturalist cetacean's (salish-quqf.2), so both arms read it and a new mask re-derives every
;; arm (derive-occurrences.ts's ARM_INPUTS lists it under neither); it is fetched before the
;; derivation runs.
(check-not-false (memq 'water-mask.png (inputs-of 'derive-occurrences)))
(check-not-false (memq 'water-mask.json (inputs-of 'derive-occurrences)))
(check-eq? (producer-of salishsea-graph 'water-mask.png) 'water-mask)
;; The archive names each record's water region, as its locality, from the derived
;; occurrences (rights policy §7.4), so a new regions list rewrites it too.
(check-not-false (memq 'build.occurrences (inputs-of 'dwca)))
;; The landmarks (decision 100): the checked-in list, placed by the OpenStreetMap list
;; that the same task fetches, and read by every arm likewise.
(check-not-false (memq 'reference/landmarks.tsv (inputs-of 'derive-occurrences)))
(check-not-false (memq 'places-osm.json (inputs-of 'derive-occurrences)))
(check-eq? (producer-of salishsea-graph 'places-osm.json) 'water-regions)
;; and the shore parks' list (decision 119), fetched by the same task.
(check-not-false (memq 'places-parks.json (inputs-of 'derive-occurrences)))
(check-eq? (producer-of salishsea-graph 'places-parks.json) 'water-regions)
(check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) 'reference/landmarks.tsv)) 'authoritative)
(check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) 'basemap-style.json)) 'authoritative)
(define-values (guard-plan _gp) (plan salishsea-graph 'maplify-names-hold))
(check-equal? guard-plan '(maplify-names)
              "the guard reads the register the ingest graph fetched, for the pairs the mirror holds")
(define-values (ingest-order _ip) (plan salishsea-ingest-graph 'inaturalist_mirror.taxa))
(check-equal? ingest-order '(ingest-maplify ingest-register ingest-inaturalist)
              (string-append "the register follows Maplify's ingest, whose pairs it must not un-name, "
                             "and iNaturalist's follows the register, which names the taxa it fetches"))

;; The register is the build's own fetch (salishsea decision 064), not Postgres's copy: the
;; ingest-register boundary produces every register relation, and the snapshot none.
(for ([r (in-list '(register.entities register.names register.mappings register.ancestor
                    register.deprecations register.classification register.edition))])
  (check-eq? (producer-of salishsea-ingest-graph r) 'ingest-register (format "~a comes from the release" r)))
(check-equal? (ingest-inputs-of 'ingest-register)
              '(maplify_mirror.sightings maplify-unnamed.tsv
                catalogue/designations.tsv catalogue/nicknames.tsv catalogue/parties.tsv catalogue/haulouts.tsv
                reference/providers.tsv reference/organizations.tsv reference/collections.tsv
                reference/maplify-collection-rules.tsv reference/enums.tsv reference/hydrophones.tsv)
              (string-append "it judges a new edition by the Maplify pairs and the curator's allow-list, "
                             "and by the checked-in catalogue the catalogue task would load (decision 123)"))
(check-eq? (task-kind (hash-ref (graph-tasks salishsea-ingest-graph) 'ingest-register)) 'boundary)
(check-equal? (task-kind (hash-ref (graph-tasks salishsea-graph) 'maplify-names)) 'gate)
;; its baseline is a checked-in file (salishsea decision 083), changed by a pull request
;; and never by the gate: producerless and forward-only like the allow-list, and an input
(check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) 'maplify-names.json))
           'authoritative)
(check-false (producer-of salishsea-graph 'maplify-names.json) "the baseline lives in git")
(check-not-false (memq 'maplify-names.json (inputs-of 'maplify-names)) "and the gate judges against it")
;; what the baseline should become is the gate's own derived report, served for the refresh
(check-eq? (producer-of salishsea-graph 'status/maplify-names.json) 'maplify-names)
(check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) 'status/maplify-names.json))
           'derived)
;; and the curator's allow-list is its input: a checked-in file nobody in the graph writes,
;; declared so an acceptance clears the hold by a declared input moving
(check-not-false (memq 'maplify-unnamed.tsv (inputs-of 'maplify-names)))
(check-eq? (artifact-provenance (hash-ref (graph-artifacts salishsea-graph) 'maplify-unnamed.tsv))
           'authoritative)
(check-false (producer-of salishsea-graph 'maplify-unnamed.tsv) "written by a person with git, not a task")

;; Nothing compares the build's derivation with Postgres's any more.
(for ([retired (in-list '(occurrences-agreement identifier-candidates-agreement profile-links-agreement))])
  (check-false (hash-ref (graph-tasks salishsea-graph) retired #f)
               (format "~a is retired at the cutover" retired)))
(check-false (hash-ref (graph-artifacts salishsea-graph) 'occurrences-snapshot #f)
             "the snapshot no longer reads Postgres's occurrences")

;; The profile pages' link views (salish-xv35.13): derived from the build's own
;; occurrences and candidates, and what the pages read.
(define-values (links-plan _lp) (plan salishsea-graph 'build.individual_occurrences))
(check-true (let ([at (lambda (t) (index-of links-plan t))])
              (< (at 'derive-occurrences) (at 'derive-identifier-candidates) (at 'derive-profile-links)))
            "the links are a port of the whole chain, not of the last view alone")
(check-not-false (memq 'public.identifications (inputs-of 'derive-profile-links))
                 "what people assert overrides what a sighting's text suggests")
(for ([named (in-list '(register.names register.mappings))])
  (check-not-false (memq named (inputs-of 'derive-profile-links))
                   (format "a haul-out page names species as the register does, from ~a" named)))
(check-not-false (memq 'orcasound.bout_entities (inputs-of 'derive-profile-links))
                 "a bout's animals come from the Orcasound mirror")

;; The three sources' ingests: each a boundary of its own, reading its upstream — and, for
;; iNaturalist, the register's mappings, which name the taxa it must hold beyond those
;; its observations reach (salish-xv35.9.3).
(for ([ingest (in-list '(ingest-orcasound ingest-maplify))])
  (check-equal? (ingest-inputs-of ingest) '() (format "~a reads only its upstream" ingest))
  (check-equal? (task-kind (hash-ref (graph-tasks salishsea-ingest-graph) ingest)) 'boundary))
(check-equal? (ingest-inputs-of 'ingest-inaturalist) '(register.mappings)
              "ingest-inaturalist reads its upstream and the register's mappings, nothing else")
(check-equal? (task-kind (hash-ref (graph-tasks salishsea-ingest-graph) 'ingest-inaturalist)) 'boundary)
;; Orcasound's detections (salishsea decision 122, salish-fizm.1): two more ingests, each a
;; boundary of its own reading only its upstream, whose mirrors derive-occurrences reads to write
;; build.detections beside build.occurrences. In this first version nothing publishes from the
;; detections: no other task reads a detection mirror or build.detections, so no file the site
;; serves can change with one.
(for ([ingest (in-list '(ingest-orcasound-detections ingest-orcahello))])
  (check-equal? (ingest-inputs-of ingest) '() (format "~a reads only its upstream" ingest))
  (check-equal? (task-kind (hash-ref (graph-tasks salishsea-ingest-graph) ingest)) 'boundary))
(check-eq? (producer-of salishsea-ingest-graph 'orcasound_detections.detections) 'ingest-orcasound-detections)
(check-eq? (producer-of salishsea-ingest-graph 'orcasound_detections.feeds) 'ingest-orcasound-detections)
(check-eq? (producer-of salishsea-ingest-graph 'orcahello.detections) 'ingest-orcahello)
(for ([mirrored (in-list '(orcasound_detections.detections orcasound_detections.feeds orcahello.detections))])
  (check-not-false (memq mirrored (inputs-of 'derive-occurrences)) (format "the derivation reads ~a" mirrored))
  (check-not-false (memq mirrored handed-over-relations) (format "~a crosses from the ingest graph" mirrored))
  (for ([(name t) (in-hash (graph-tasks salishsea-graph))] #:unless (eq? name 'derive-occurrences))
    (check-false (memq mirrored (task-inputs t)) (format "~a does not read ~a" name mirrored))))
(check-not-false (memq 'build.detections (outputs-of 'derive-occurrences)))
(for ([(name t) (in-hash (graph-tasks salishsea-graph))])
  (unless (eq? name 'stretches)
    (check-false (memq 'build.detections (task-inputs t)) (format "~a does not read build.detections" name))))
;; (but the stretches, decision 125, salish-fizm.4) and the day files still wait on the derivation that writes it, no more
(check-not-false (memq 'derive-occurrences ordered))
(check-false (hash-ref (graph-tasks salishsea-graph) 'maplify-overlap #f)
             "the Maplify overlap report retired with Postgres's Maplify ingest (salish-xv35.9)")
(check-false (memq 'maplify.sightings (inputs-of 'maplify-names))
             "the name guard judges against its own baseline, not Postgres's answer")
(for ([retired (in-list '(orcasound-overlap inaturalist-overlap))])
  (check-false (hash-ref (graph-tasks salishsea-graph) retired #f)
               (format "~a retired with Postgres's ingest of its source (salish-xv35.9)" retired)))
(for ([unread (in-list '(inaturalist.observations inaturalist.observation_photos
                         public.acoustic_bouts public.acoustic_bout_entities))])
  (check-false (hash-ref (graph-artifacts salishsea-graph) unread #f)
               (format "the snapshot no longer reads Postgres's ~a" unread)))

(check-equal? (last manifest-plan) 'manifest
              "the manifest comes after every export it waits for, so it never claims a build whose files aren't in place")
(for ([export (in-list '(calendar ecotype-pages haulout-pages individual-pages matriline-pages pod-pages
                         occurrence-days occurrence-ids profile-index))])
  (check-not-false (memq export manifest-plan) (format "the manifest waits on ~a" export)))

(for ([pages (in-list '(individual-pages matriline-pages ecotype-pages pod-pages haulout-pages))])
  (check-not-false (memq 'snapshot-year (inputs-of pages))
                   "the presence table's newest year is the snapshot's, so that year is an input")
  (check-false (memq 'snapshot-meta (inputs-of pages))
               "but not the moment it was taken, which moves every build: a no-op build skips the pages"))
;; The animals pages read every occurrence, the register's lineage to know a cetacean or a pinniped,
;; what lists killer whale as its ecotypes (decision 135), and the mirror's photos, which the guide's
;; are checked against (decision 136). A failure there must not hold the map's files back.
(check-equal? (sort (inputs-of 'field-guide-pages) symbol<?)
              '(animal-names-snapshot build.ecotype_occurrences build.occurrences
                inaturalist_mirror.observation_photos inaturalist_mirror.observations register.ancestor
                register.classification register.deprecations register.entities register.group_ranks
                register.names register.taxon_ancestor social-groups-snapshot)
              "the animals pages' inputs are what field-guide.ts reads")
(check-false (memq 'field-guide-pages manifest-plan) "the manifest doesn't wait on the animals pages")
(check-not-false (memq 'register.taxon_ancestor
                       (task-outputs (hash-ref (graph-tasks salishsea-ingest-graph) 'ingest-register)))
                 "the build loads the register's taxon lineage")
;; A subject's encounters are the day files' groups that hold a report of it (decision 098), so
;; they read the day files, not the occurrences, and join nothing again; a failure there must not
;; hold the map's files back. The matrilines' members say whose timelines a calf's first report
;; marks (salish-fwyt.4.2).
(check-equal? (sort (inputs-of 'encounters) symbol<?)
              '(build.group_occurrences build.individual_occurrences days individuals-snapshot
                matriline-members-snapshot social-groups-snapshot)
              "the encounters' inputs are what encounters.ts reads")
(check-false (memq 'encounters manifest-plan) "the manifest doesn't wait on the encounters")
;; An organisation's page (salishsea decision 153) counts its figures and names from the
;; archive, so that the page and the download agree; a failure there holds nothing back.
(check-equal? (sort (inputs-of 'organization-pages) symbol<?)
              '(dwca reference/collections.tsv reference/organizations.tsv)
              "an organisation page's inputs are the archive and the reference tables")
(check-false (memq 'organization-pages manifest-plan) "the manifest doesn't wait on the organisation pages")
(check-equal? ((project-path salishsea-project) 'organization-pages (string->path "/x"))
              (string->path "/x/profiles/organizations")
              "they sit beside the other kinds' pages, where Caddy serves prerendered pages from")
;; Removing the last organisation's file removes its directory too, which must list no
;; files rather than stop the graph loading.
(define organizations-dir (make-temporary-file "organizations~a" 'directory))
(check-equal? (organization-files-in (build-path organizations-dir "missing")) '()
              "no directory, no organisations")
(check-equal? (organization-files-in organizations-dir) '() "an empty directory, none")
(for ([name (in-list '("an-organisation.json" "notes.txt"))])
  (call-with-output-file (build-path organizations-dir name) void))
(check-equal? (organization-files-in organizations-dir) '("data/organizations/an-organisation.json")
              "one for each file of content")
(delete-directory/files organizations-dir)
;; Each contributor's figures (salishsea decision 153) are private until their contributor
;; publishes their page, and everything under the export directory is public.
(check-equal? (sort (inputs-of 'contributor-figures) symbol<?)
              '(animal-names-snapshot build.ecotype_occurrences build.occurrence_identifier_candidates
                build.occurrences public.contributors register.ancestor register.classification
                register.deprecations register.entities register.group_ranks register.names
                register.taxon_ancestor social-groups-snapshot)
              "the contributors' figures' inputs are what contributor-figures.ts reads")
(check-eq? (producer-of salishsea-graph 'contributor-figures.json) 'contributor-figures)
(check-false (memq 'contributor-figures manifest-plan) "the manifest doesn't wait on the contributors' figures")
(for ([(name t) (in-hash (graph-tasks salishsea-graph))])
  (check-false (memq 'contributor-figures.json (task-inputs t)) (format "~a does not read the figures" name)))
(define (figures-path export-dir)
  ((project-path salishsea-project) 'contributor-figures.json (string->path export-dir)))
(check-equal? (figures-path "/data/export") (figures-path "/x")
              "where the figures go does not follow the export directory")
(check-false (regexp-match? #rx"^/x/" (path->string (figures-path "/x")))
             "the figures are not under the export directory")
;; The script writes where the graph says the artifact is.
(check-not-false (member (path->string (figures-path "/x"))
                         (recipe-args (task-invoke (hash-ref (graph-tasks salishsea-graph) 'contributor-figures)))))
;; The ecotype's links pooled, and each matriline's for its small map (decision 067).
(check-equal? (sort (inputs-of 'ecotype-pages) symbol<?)
              '(build.ecotype_occurrences build.group_occurrences group-parents-snapshot snapshot-year
                social-groups-snapshot)
              "a kind's inputs are the tables profiles.ts loads for it, its links the build's own")
(check-equal? (inputs-of 'pod-pages) (inputs-of 'ecotype-pages)
              "a pod's page is a population's a level down, read from the same tables")
(check-equal? (sort (inputs-of 'haulout-pages) symbol<?)
              '(build.haulout_occurrences haulouts-snapshot snapshot-year)
              "a haul-out page reads the sites and their reports: the register holds no places")
(check-false (memq 'snapshot-meta (inputs-of 'profile-index))
             "the redirects and the sitemap don't depend on when the snapshot was taken, so they cut off")

;; The Darwin Core archive (salish-xv35.9): behind the name guard, dated by the day, and
;; reading no source it doesn't publish.
(check-not-false (memq 'maplify-names-hold (inputs-of 'dwca)) "a register that un-names sightings stops the archive too")
(check-not-false (memq 'snapshot-day (inputs-of 'dwca)) "dated by the snapshot's day")
(check-false (memq 'snapshot-meta (inputs-of 'dwca)) "not the moment, which moves every build")
(check-false (memq 'inaturalist_mirror.observations (inputs-of 'dwca))
             "iNaturalist publishes to GBIF itself, so the archive doesn't read it")
(check-equal? ((project-path salishsea-project) 'dwca (string->path "/x")) (string->path "/x/dwca"))

(check-equal? (task-kind (hash-ref (graph-tasks salishsea-graph) 'snapshot)) 'boundary
              "the snapshot asks the store every build — it cannot know otherwise")

(check-eq? (project-graph salishsea-project) salishsea-graph)
(check-equal? (project-name salishsea-project) 'salishsea
              "the key written into every build record")
(check-true (absolute-path? (project-default-state-dir salishsea-project))
            "a new project's state defaults into its checkout, not the shell's cwd")
(check-equal? ((project-path salishsea-project) 'days (string->path "/x"))
              (string->path "/x/days")
              "the day files land under EXPORT_DIR")
(check-equal? ((project-path salishsea-project) 'individual-pages (string->path "/x"))
              (string->path "/x/profiles/individuals")
              "one kind of profile per dir, so the other kinds land beside it, not inside it")
(check-equal? ((project-path salishsea-project) 'matriline-pages (string->path "/x"))
              (string->path "/x/profiles/matrilines"))

;; The search field's index (salishsea GH #640): its own task, reading each subject's
;; reports for its newest, and kept off the manifest's inputs so a failure can't hold
;; the map's files back.
(check-eq? (producer-of salishsea-graph 'search-index.json) 'search-index)
(for ([r (in-list '(build.individual_occurrences build.group_occurrences build.ecotype_occurrences
                    register.names individuals-snapshot nicknames-snapshot))])
  (check-not-false (memq r (inputs-of 'search-index)) (format "the search index reads ~a" r)))
(check-false (memq 'search-index.json (inputs-of 'manifest)))
(check-equal? (sort (inputs-of 'quiet-days) symbol<?) '(build.occurrences snapshot-meta)
              "the quiet days are the covered day's window less the days with occurrences")
(check-false (memq 'quiet-days (inputs-of 'manifest))
             "a missing covered day already reads as empty, so the quiet days don't hold the manifest back")

;; A hydrophone's day as stretches (salishsea decision 125): the detections the derivation
;; writes, the bouts among the occurrences, the hydrophones' ranges and the register's
;; ancestry. Beside days/, replaced whole, and off the manifest's inputs so a failure can't
;; hold the map's files back (a day with no file reads as no stretches).
(check-equal? (sort (inputs-of 'stretches) symbol<?)
              '(build.detections public.hydrophones register.ancestor register.entities
                snapshot-day water-mask.json water-mask.png)
              "the stretches' inputs are what stretches.ts reads, and build.occurrences is not one: a save does not rerun it")
(check-eq? (producer-of salishsea-graph 'build.detections) 'derive-occurrences)
(check-eq? (producer-of salishsea-graph 'stretches) 'stretches)
(check-false (memq 'stretches manifest-plan) "the manifest doesn't wait on the stretches")
(check-equal? ((project-path salishsea-project) 'stretches (string->path "/x"))
              (string->path "/x/stretches")
              "the stretches are a directory beside days/, in the export")

;; The forecasts (salishsea decision 149): the current days' day files and stretch files,
;; the build's clock, which says which days those are and which groups are recent enough,
;; the species' names and the water mask. Off the manifest's inputs.
(check-equal? (sort (inputs-of 'forecasts) symbol<?)
              '(animal-names-snapshot days snapshot.day_clock stretches water-mask.json water-mask.png)
              "the forecasts' inputs are what forecasts.ts reads")
(check-eq? (producer-of salishsea-graph 'forecasts.json) 'forecasts)
(check-false (memq 'forecasts manifest-plan) "the manifest doesn't wait on the forecasts")
(check-equal? ((project-path salishsea-project) 'forecasts.json (string->path "/x"))
              (string->path "/x/forecasts.json")
              "the forecasts are a file at the top of the export")
(check-eq? (producer-of salishsea-graph 'forecasts-built.json) 'forecasts)
(check-equal? ((project-path salishsea-project) 'forecasts-built.json (string->path "/x"))
              (string->path "/x/forecasts-built.json")
              "the marker the heartbeat reads sits beside the forecasts")
(for ([(name t) (in-hash (graph-tasks salishsea-graph))])
  (check-false (memq 'forecasts-built.json (task-inputs t)) (format "~a does not read the marker" name)))

;; The day in brief (salishsea decision 138): what each report names and the gaps per
;; region, read from the occurrences, the two link tables, the register's ranks and
;; ancestry and the catalogue's group ids and common names. Off the manifest's inputs,
;; as the stretches are, and run daily so its marker's age means something.
(check-equal? (sort (inputs-of 'brief) symbol<?)
              '(animal-names-snapshot build.ecotype_occurrences build.group_occurrences build.occurrences
                register.ancestor register.classification register.deprecations register.entities
                register.group_ranks snapshot-day social-groups-snapshot)
              "the brief's inputs are what brief.ts reads")
(check-eq? (producer-of salishsea-graph 'brief) 'brief)
(check-false (memq 'brief manifest-plan) "the manifest doesn't wait on the day in brief")
(check-equal? ((project-path salishsea-project) 'brief (string->path "/x"))
              (string->path "/x/brief")
              "the day in brief is a directory beside days/, in the export")

;; Provenance that reaches a page's rows (st-wn4): key-blame recurses into an input only
;; when it has a per-key timeline, so every relation a page reads is keyed, or the
;; answer for that page stops at the relation's name. A relation added to a page task
;; must be given a key (salishsea-keys-test.rkt checks what each key is).
(for* ([pages (in-list '(individual-pages matriline-pages ecotype-pages pod-pages haulout-pages))]
       [in (in-list (inputs-of pages))]
       #:unless (eq? in 'snapshot-year))
  (check-not-false (hash-ref salishsea-keyed-relations in #f)
                   (format "~a reads ~a, which is keyed" pages in)))

;; salishsea's scripts are handed the snapshot's path and find the register beside it,
;; as register-file.ts's registerFile does: mirrors/register.duckdb in the snapshot's
;; directory (salish-vedj). The graph must observe that same file, or a build would
;; record the digest of one register and derive from another.
(let-values ([(dir _name _must-be-dir?) (split-path salishsea-snapshot-db)])
  (check-equal? salishsea-register-db (build-path dir "mirrors" "register.duckdb")
                "the register file is mirrors/register.duckdb beside the snapshot"))

;; No ingest is handed the snapshot file (salish-uh0y): salishsea runs the ingest graph
;; outside the lock the derive graph builds under, and DuckDB lets one process open the
;; snapshot for writing with nobody else opening it meanwhile, so an ingest that opened
;; it would fail, or make a derive task fail, whenever the two builds overlap.
(for ([(name t) (in-hash (graph-tasks salishsea-ingest-graph))])
  (define inv (task-invoke t))
  (check-false (and (recipe? inv)
                    (member (path->string salishsea-snapshot-db)
                            (map (lambda (a) (if (path? a) (path->string a) a)) (recipe-args inv))))
               (format "~a is not handed the snapshot file" name)))
