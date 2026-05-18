# NRS Modernization Design

## Purpose

Re-implement the NENA Registry System (NRS) on modern tools while preserving the public machine-facing contract of the current registry site closely enough that existing consumers can continue fetching registry XML without code changes.

The current system is patterned after IANA registries. Public registry URLs return XML documents that are styled in browsers using XSL. Those XML documents are the authoritative registry artifacts, not merely an API representation.

## Current System Observations

The root registry is served at:

`http://technet.nena.org/nrs/registry/_registries.xml`

The current public artifact pattern is:

- `/{registry-token}.xml`: authoritative registry document
- `/{registry-token}.xsd`: schema for entries in that registry
- `/{registry-token}.xsl`: browser rendering stylesheet
- `_nrs.xsd`: shared registry wrapper schema
- `_nrs.xsl`: shared browser rendering stylesheet

Each registry XML document has:

- XML declaration using UTF-8
- `xml-stylesheet` processing instruction pointing to a sibling `.xsl`
- root `<registry>` element in `urn:nena:xml:namespace:nrs`
- shared `<options>`, `<details>`, and `<entries>` sections
- per-registry entry namespace, such as `urn:nena:xml:namespace:nrs.EIDD-ReasonForIssue`
- `xsi:schemaLocation` that references both `_nrs.xsd` and the registry-specific `.xsd`

The root registry currently lists 52 registry records:

- 48 published registries
- 4 unpublished/system registries

Entry schemas vary by registry. Common columns include `Value`, `Description`, `Reference`, and `Date`, but some registries use columns such as `Name`, `Purpose`, `URI`, `Contact-vCard`, `StatusCode`, `Source`, `Category`, and others.

At least one current XML file appears malformed and should be corrected during import rather than preserved exactly.

## Goals

- Preserve existing public registry paths unless there is a strong reason to change them.
- Preserve XML compatibility for automated consumers that fetch registries during CI/CD or at runtime.
- Fix malformed XML and validate generated artifacts before publication.
- Provide a modern maintenance UI.
- Support unpublished registries as internal-only records.
- Support batched edits, where multiple changes can be staged and then published atomically.
- Allow registry columns to evolve over time.
- Allow creation of new registries.
- Keep human-readable browser rendering, but the appearance may change.
- Provide an optional JSON representation for modern consumers.

## Non-Goals

- Byte-for-byte preservation of existing XML formatting.
- Preserving malformed XML.
- Keeping the current browser appearance exactly.
- Making unpublished registries publicly reachable by guessing a URL.

## Compatibility Contract

The public compatibility target should be "same practical contract", not byte-for-byte identity.

Public XML should preserve:

- Existing token-based URLs where feasible.
- XML root structure: `<registry>`, `<options>`, `<details>`, `<entries>`.
- Existing NRS namespace: `urn:nena:xml:namespace:nrs`.
- Per-registry entry namespaces.
- Registry metadata fields and names.
- Entry element names and ordering.
- Date text formats already present in entries where feasible.
- Relative stylesheet and schema references.
- `Content-Type` appropriate for XML.

Public XML may change:

- Whitespace and indentation.
- HTTP server headers.
- ETags and `Last-Modified` generation.
- Browser-rendered appearance.
- Malformed XML, which should be repaired.

Recommended compatibility rule:

> A conforming XML parser should be able to consume the new documents using the same element names, namespaces, paths, and schema references as the current system.

The production canonical public path can remain:

`technet.nena.org/nrs/registry/...`

Before release, the replacement system should be tested extensively on a separate staging path or hostname. Cutover should only happen after compatibility tests show that automated consumers can fetch and parse the generated XML from the staging location.

## Architecture Recommendation

Use a publish-artifact architecture:

1. Admin UI writes draft changes to an application data store.
2. Users make a simple single-row change or create/select a larger batch.
3. Edits are staged until publication.
4. Users preview the affected registry or registries exactly as they will be published, including XSL-rendered browser views.
5. Publishing validates the change set.
6. The system generates static public artifacts: XML, XSD, XSL, and JSON.
7. The generated artifacts are deployed to public hosting.

This separates authoring from serving. Public registry reads are static, fast, cacheable, and robust, while admin operations can use a richer application stack.

The system should not force visible batch mechanics onto the common case. The most common operation is expected to be "add one row to one registry and publish it"; that workflow should be direct and low-friction. Explicit batches are most useful when several registries need to be created together, when initial contents are being loaded, or when a column is added and every row needs a value for that new column.

## Public Serving Model

The public site should serve generated static artifacts under a path compatible with:

`/nrs/registry/{token}.xml`

Recommended behavior:

- Published registries return `200`.
- Unpublished registries return `404` on the public site.
- Public XML, XSD, and XSL files are generated from the same published snapshot.
- A publish operation is atomic from the perspective of public readers.
- Each published snapshot receives a version, timestamp, and audit record.

If DNS allows it, the preferred migration is to point the existing hostname or path to the new public artifact host:

`technet.nena.org/nrs/registry/...`

If the hostname cannot be retained, use redirects only after assessing automated consumer behavior. Some consumers may not follow redirects correctly.

## Hosting Options

### Option A: Split Static Public Site + Managed Admin App

Public artifacts are hosted as static files. The admin UI and application data store are hosted separately.

Pros:

- Strong compatibility for automated XML consumers.
- Low public serving cost.
- Easy CDN/cache behavior.
- Admin system can be secured separately.

Cons:

- Requires deployment/publishing integration between admin app and static host.

This is the recommended direction.

### Option B: Single VPS or Application Host

One server hosts the admin app, application data store, and public XML endpoints.

Pros:

- Operationally simple at small scale.
- Easier to prototype.

Cons:

- Public registry availability depends on the app stack.
- More security exposure because admin and public serving share infrastructure.

### Option C: Hostinger-Only Deployment

Use Hostinger for public hosting and, if supported, admin app hosting.

Pros:

- Aligns with existing volunteer operational familiarity.
- Suitable for static generated artifacts.
- Can host a full React/Next.js app or similar deployment if the selected Hostinger plan supports the needed runtime.

Cons:

- Need to verify support for the desired app runtime, data store, backups, access control, deployment automation, TLS, and atomic publish.

Hostinger may be a good public artifact host. It should not be assumed to be the best admin application host until runtime and deployment needs are confirmed.

Hostinger is the preferred baseline because the current technical volunteer has operational familiarity with it and has successfully hosted several non-website services there. NENA itself does not currently have Hostinger experience.

The main NENA website is maintained by a contractor, and getting changes made there may be slow or difficult. The desired deployment should avoid depending on that site for normal operation. Ideally, NENA only needs to provide DNS for an `nrs` hostname or equivalent canonical path that points to the new registry system.

The target Hostinger environment is expected to be a low-cost, multi-site VPS-like plan. There is no separately managed database service by default; there is a space limit, but current registry data is small enough that storage should not be a near-term issue. The implementation plan should verify whether Hostinger can comfortably support both:

- static public artifact hosting for XML/XSD/XSL/JSON
- the authenticated admin UI, application data store, backups, and deployment automation

If Hostinger cannot meet the admin application requirements cleanly, the fallback should keep public artifacts on Hostinger while hosting the admin app and data store elsewhere.

Other possible hosting alternatives include AWS, Google Cloud, Hetzner, or another low-cost provider. NENA preferences should be explored once the technical shape is clearer.

## JSON Representation

XML remains the compatibility contract. JSON should be added as a modern convenience representation, not as a replacement during initial migration.

Recommended JSON paths:

- `/nrs/registry/{token}.json`
- `/nrs/registry/_registries.json`

JSON should be generated from the same published snapshot as XML so the two representations cannot drift.

Registry names and column names are defined by standards and must be preserved. Other JSON field names should be normalized for modern consumers.

Recommended JSON shape:

```json
{
  "token": "EIDD-ReasonForIssue",
  "title": "Reason for Issue",
  "created": "2016-12-30",
  "lastUpdated": "2017-01-03",
  "parentRegistry": "",
  "managementPolicy": "Expert Review & Specification Required",
  "description": "...",
  "notes": "...",
  "columns": ["Value", "Description", "Reference", "Date"],
  "entries": [
    {
      "Value": "CallAnswered",
      "Description": "An emergency call was answered by an agent.",
      "Reference": "APCO/NENA ANS 2.105.1-2017",
      "Date": "01/03/2017"
    }
  ]
}
```

This shape normalizes wrapper metadata such as `lastUpdated` and `parentRegistry`, while preserving standard-defined registry column names inside `columns` and `entries`.

## Data Model

Core entities:

- `registry`
- `registry_column`
- `registry_row`
- `registry_cell`
- `batch`
- `batch_change`
- `published_snapshot`
- `user`
- `audit_event`

The data store should be chosen for the actual scale. PostgreSQL is familiar and robust, but the current registry dataset is very small, and even a 10x increase would remain small. SQLite may be sufficient and operationally simpler on a low-cost Hostinger deployment if backup, restore, concurrency, and deployment workflows are designed carefully.

The design should keep the persistence layer boring and replaceable. PostgreSQL remains a good option if hosting, concurrent admin usage, or operational preferences make it worthwhile.

### Registry

Fields:

- token
- title
- created date
- last-updated date
- parent registry token
- management policy
- description
- notes
- publish status
- system registry flag
- entry namespace
- display/order metadata

### Registry Column

Fields:

- registry id
- element name
- display label
- required flag
- order
- data type
- validation rules
- active flag

Column names map directly to XML element names, so renaming or deleting columns is a compatibility-sensitive operation.

### Registry Row

Fields:

- registry id
- row order
- active/deleted flag
- created metadata
- updated metadata

### Registry Cell

Fields:

- row id
- column id
- string value

Values should be stored as text and validated according to column rules at publish time. This keeps the model flexible enough for current and future registry shapes.

## Roles And Permissions

### Admin

Admins can:

- create batches
- add new rows to existing registries
- add new columns to existing registries
- create new registries
- edit changes within their own active batches
- publish their own batches

Admins cannot:

- edit already-published rows outside a new batch
- delete rows
- delete columns
- rename existing columns
- delete registries
- directly modify already published snapshots

Once a batch is published, its changes become part of the published registry state. After that point, only superusers can modify those published records.

### Superuser

Superusers can:

- full CRUD on registries
- full CRUD on rows
- full CRUD on columns
- publish any batch
- rollback or republish prior snapshots
- manage users and permissions

Destructive or compatibility-sensitive actions should require confirmation:

- deleting a registry
- unpublishing a registry
- deleting a column
- renaming a column
- deleting rows
- changing registry token
- changing entry namespace
- publishing a batch with validation warnings
- rolling back a published snapshot

## Batch Publishing Workflow

1. User starts a simple change or explicit batch.
2. User makes one or more edits.
3. System records each edit as staged until publish.
4. User previews generated XML/XSD/XSL/JSON.
5. User previews the affected registry or registries using the XSL-rendered browser view.
6. System validates generated artifacts.
7. User publishes the change set.
8. System writes a published snapshot.
9. System deploys public artifacts atomically.
10. Batch or simple change is closed and audit events are recorded.

Admins are allowed to publish their own batches. Publication still requires validation, preview, and an explicit publish action.

## Validation

Publish should run:

- XML well-formedness validation.
- Shared `_nrs.xsd` validation.
- Registry-specific XSD validation.
- Column name validation for XML element compatibility.
- Duplicate key checks, where a registry has a natural key such as `Value`, `Name`, or `StatusCode`.
- Parent registry existence checks.
- Public/private visibility checks.

Warnings should include:

- changes to existing public column names
- changes to registry token
- removal of previously published values
- unusual date format
- empty cells in required columns

## Import Strategy

1. Fetch current root registry XML.
2. Enumerate every registry token.
3. Fetch `.xml`, `.xsd`, and `.xsl` for each token.
4. Parse well-formed XML into the internal model.
5. For malformed XML, create an import repair record and manually correct the artifact.
6. Preserve current tokens, namespaces, metadata, row order, column order, and values.
7. Generate new XML/XSD/XSL from the imported model.
8. Diff generated artifacts against current artifacts.
9. Classify differences as acceptable formatting changes, intentional repairs, or import bugs.
10. Publish an initial baseline snapshot.

The import should keep the original fetched artifacts as source evidence.

## UI Requirements

Primary UI areas:

- registry list
- registry detail
- add row
- entry table editor
- column editor
- batch workspace
- publish preview
- validation report
- audit history
- user management for superusers

Registry list should show:

- token
- title
- published status
- last updated
- parent registry
- number of rows
- active batch status

Registry detail should support:

- editing metadata
- browsing/searching rows
- adding one row through a primary, simple workflow
- adding columns
- previewing XML/XSD/XSL/JSON
- previewing the XSL-rendered public view
- viewing published history

The "add row" path should be optimized as a first-class workflow: choose registry, enter row values, validate, preview, and publish. Users should not have to understand batch mechanics for this common operation, even if the system represents the change internally as a one-change batch.

The UI should make compatibility-sensitive operations visually distinct and confirmation-gated.

## Technology Direction

A good default stack:

- TypeScript application
- SQLite or PostgreSQL, selected after confirming deployment constraints
- server-side XML generation using a deterministic serializer
- static artifact publishing
- object storage or Git-backed artifact history
- CI validation for generated XML/XSD/XSL

Candidate implementation shapes:

- Next.js or Remix for admin UI and server actions/API
- SQLite with Litestream-style backups, or PostgreSQL with Prisma or Drizzle
- static artifact deployment to Hostinger, S3-compatible storage, Cloudflare Pages, or another static host
- GitHub Actions or app-triggered deployment for publish operations

The exact stack should be selected after confirming hosting constraints and NENA operational preferences.

## Security And Operations

Required:

- HTTPS for public and admin traffic.
- Admin authentication.
- Role-based authorization.
- Audit log for every change.
- Backups for the application data store and artifacts.
- Ability to restore a prior published snapshot.
- No public access to unpublished registry artifacts.

Recommended:

- SSO if NENA has an existing identity provider; current assumption is that NENA may not have one, pending verification.
- Separate public and admin domains.
- Immutable published artifacts.
- Monitoring for public artifact availability.
- Scheduled validation of public XML.

Ownership:

- NENA ultimately owns the system and its data.
- The current technical volunteer owns operations and incident response during the initial phase.
- NENA owns DNS and backups.

## Open Questions

1. What staging hostname or path should be used before production cutover?
2. Does NENA have an existing identity provider or member/admin login that should be used?
3. Should every publish create a public version archive, or only retain internal historical snapshots?
4. Should XSL remain XSLT 1.0 for the public viewing URL, or can a modern rendered public view replace it while XML remains in the canonical location?
5. What exact Hostinger plan/runtime/storage capabilities are available for this project?
6. Is SQLite sufficient for the admin data store, given backup/restore requirements, or is PostgreSQL still preferred?
7. Which alternatives should be considered if Hostinger is not sufficient for the admin app?

## Recommended Next Steps

1. Confirm the compatibility contract.
2. Choose the staging hostname or path.
3. Verify Hostinger runtime, storage, backup, and deployment capabilities.
4. Choose the initial hosting and data-store architecture.
5. Build an importer/profiler for the existing registries.
6. Generate a baseline imported dataset and repaired XML set.
7. Produce a detailed implementation plan with milestones.
8. Implement the admin UI and publishing pipeline.
9. Run parallel validation against the current site.
10. Cut over DNS/path routing.
