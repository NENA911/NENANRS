# NRS Modernization Implementation Plan

## Phase 0: Decisions And Access

Resolve the few decisions that affect architecture:

- staging hostname or path
- Hostinger plan capabilities
- application data-store choice, likely SQLite or PostgreSQL
- authentication approach
- backup ownership
- DNS/cutover ownership

Deliverables:

- confirmed staging URL
- confirmed production URL strategy
- selected application stack
- selected data store and backup/restore approach
- selected deployment process

## Phase 1: Registry Import And Profiling

Build a repeatable importer for the current NRS artifacts.

Tasks:

- fetch `_registries.xml`
- enumerate registry tokens
- fetch `.xml`, `.xsd`, and `.xsl` for every registry
- store original fetched artifacts unchanged
- parse well-formed XML into an internal model
- flag malformed XML for repair
- identify columns, row counts, namespaces, parent registries, and publish status
- generate an import report

Deliverables:

- source artifact archive
- import report
- list of XML repairs required
- normalized seed dataset

## Phase 2: Artifact Generator

Build deterministic generation for public artifacts.

Tasks:

- generate shared `_nrs.xsd`
- generate root `_registries.xml`
- generate registry-specific `.xml`
- generate registry-specific `.xsd`
- generate registry-specific `.xsl`
- generate optional `.json`
- preserve legacy-compatible paths and namespaces
- validate generated XML against generated schemas
- diff generated artifacts against imported originals

Deliverables:

- generated XML/XSD/XSL/JSON artifact set
- compatibility diff report
- validation report

## Phase 3: Data Model And Admin Backend

Implement the authoring system.

Tasks:

- create data-store schema for registries, columns, rows, cells, batches, snapshots, users, and audit events
- import the seed dataset
- implement role-based access control
- implement the simple single-row change lifecycle
- implement batch lifecycle
- implement validation service
- implement publish service
- implement artifact deployment interface

Deliverables:

- working backend API
- imported seed data store
- publishable baseline snapshot
- audit log coverage

## Phase 4: Admin UI

Build the maintenance interface.

Tasks:

- login/session UI
- registry list
- registry detail
- primary add-row workflow
- row table editor
- column editor
- new registry flow
- batch workspace
- publish preview
- XSL-rendered public preview
- validation report
- audit history
- superuser confirmations for destructive operations

Deliverables:

- simple Admin workflow for adding one row and publishing
- Admin workflow for creating, editing, and publishing batches
- Superuser workflow for full CRUD and recovery actions
- preview of XML/XSD/XSL/JSON and XSL-rendered public view before publish

## Phase 5: Staging Deployment

Deploy to a non-production path or hostname.

Tasks:

- deploy admin UI
- deploy application data store
- deploy generated static artifacts
- configure staging URLs
- run smoke tests
- run XML compatibility tests
- run JSON availability tests
- test unpublished registry access returns `404`
- test batch publish updates staging artifacts atomically

Deliverables:

- staging environment
- staging test report
- known issue list

## Phase 6: Compatibility Testing

Validate against the existing public system and expected automated usage.

Tasks:

- compare every current XML URL to generated staging XML
- verify XML parser compatibility
- verify schema references resolve
- verify stylesheet references resolve
- test common command-line consumers such as `curl`, XML parsers, and CI-style fetches
- test browser rendering
- test cache and content-type behavior
- test malformed legacy XML repairs

Deliverables:

- compatibility matrix
- approved intentional differences list
- release readiness signoff

## Phase 7: Production Cutover

Move the canonical path after staging signoff.

Tasks:

- freeze legacy updates
- perform final import or reconcile changes
- publish final baseline snapshot
- update DNS or routing
- verify canonical XML paths
- verify JSON paths
- monitor access logs and errors
- keep rollback plan ready

Deliverables:

- canonical production release
- rollback instructions
- post-cutover validation report

## Phase 8: Post-Launch Enhancements

Add capabilities that are useful but not required for cutover.

Candidates:

- public submission workflow
- normalized JSON API
- public version archive
- webhooks for registry changes
- richer validation rules per registry
- CSV export/import
- automated scheduled validation of public artifacts
- documentation for automated consumers

## Initial Milestone Proposal

Milestone 1 should prove the hard part before UI work expands:

1. Import all current registries.
2. Repair malformed XML.
3. Generate XML/XSD/XSL/JSON.
4. Serve the generated artifacts locally or on a staging path.
5. Produce a compatibility diff report.

After that, the Admin UI can be built against a proven data model and artifact generator.
