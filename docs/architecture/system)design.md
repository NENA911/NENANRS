# NENA Workspace Structured Document Architecture Notes

## Core Direction

The Workspace should be a semantic standards-engineering system that produces traditional publication artifacts, not merely a document repository. It must preserve NENA's real working practices: Microsoft Word editing, email-centric collaboration, WG-scoped transparency, human editorial control, ANSI evidence, and long-term retention.

The published artifacts may remain DOCX/PDF, but the system should internally model standards work as linked semantic objects: documents, sections, contributions, issues, change sets, reviews, comments, meetings, agenda items, minutes, action items, email threads, external artifacts, references, and object change records.

## Contribution as a First-Class Object

A Contribution is not just a file. It is a tracked proposal, change, discussion item, or input that may originate from email, uploaded text, a ballot comment, a meeting discussion, an issue, inline proposed text, or external interoperability feedback.

Each Contribution should have a stable ID, title/summary, originator, source type, source artifact linkage, associated WG, associated document/section, status, disposition history, linked discussions, linked ballots/comments, linked revisions, and traceability to resulting text.

The document is not the contribution. The document may contain, reflect, or result from one or more contributions.

## Issues, Contributions, and Change Sets

An Issue is a first-class object distinct from a Contribution.

- Issue = problem, question, discrepancy, or work item requiring resolution
- Contribution = proposed input/change that may help resolve an issue
- Change Set = proposed set of edits intended to merge into a document or artifact baseline

Typical flow:

Issue -> one or more Contributions -> one or more Change Sets -> merged document/artifact changes -> Issue resolution

Issues may originate from explicit user creation, email discussion, meeting discussion, ballot/review comments, YAML/schema mismatch, editor observation, interoperability feedback, cross-reference inconsistency, or defined-term inconsistency.

Change Sets are the Workspace analog of GitHub pull requests. They may include document edits, YAML/schema edits, explanatory text, linked Issues, linked Contributions, related ballot comments, and external artifact updates.

Branch-like semantics exist internally: baseline revision as branch point, focused edit package as working branch, imported edits as proposed merge, and merged tracked-change master as merge result. These should not be exposed to ordinary users as Git concepts.

## Word and Semantic Representation

Word remains the practical editing environment for NENA standards. NENA should not assume IETF-style Markdown/Git-native authoring.

The Workspace should maintain two synchronized representations:

- Word document: user-facing editing/publication artifact
- Semantic representation: structured equivalent used for linkage, validation, traceability, search, automation, and consistency checking

The semantic representation must preserve the same words, punctuation, ordering, table contents, table structure, and cross-reference semantics. It is not a summary.

A first-class semantic equivalence checker should verify that the Word and semantic representations match. It should compare section text, paragraph ordering, cross-reference targets, table contents, table structure, captions, numbering, and references. This comparator may not be user-facing, but it is architecturally critical.

Semantic-side editing should initially be tightly constrained to operations that can be reliably rendered back into Word. Arbitrary semantic edits should wait until round-trip fidelity is proven.

The canonical rich-text representation is likely to be markdown-ish: flexible and readable, without forcing NENA to author standards in Markdown or bastardizing the format. Tables, references, and object links may need explicit structured extensions.

## DOCX Processing and Focused Edit Packages

DOCX processing is expected to be one of the hardest technical areas and should be a distinct subsystem boundary.

Required capabilities include DOCX parsing, structure extraction, style preservation, cross-reference preservation, tracked-change handling, focused edit package generation, tracked-change merge reconstruction, and publication artifact generation.

Focused edit packages formalize an existing contributor pattern: start with the full baseline DOCX, preserve numbering and references, remove unrelated sections, and edit only target sections. The Workspace should generate these packages with preserved styles, headings, references, and optional frozen/read-only context.

## Tracked Changes Merge Requirement

Tracked changes in the generated merged master DOCX are mandatory.

Workflow:

1. Freeze baseline master DOCX.
2. Generate focused edit package.
3. Contributor edits with track changes enabled.
4. Workspace imports edited package.
5. Workspace reconstructs change set against baseline.
6. Workspace emits merged master DOCX with tracked changes.
7. Human editor reviews/accepts/rejects in Word.

The contributor DOCX is evidence of proposed edits, not the new master. Merge should apply a reconstructed change set to the baseline to reduce numbering corruption, style corruption, broken references, and whole-section overwrite problems.

## Meetings, Agendas, Minutes, and Action Items

Meetings are first-class objects. A Meeting has calendar information, owning WG/subgroup, agenda, minutes, attendance record, and links to documents, contributions, ballot comments, and email discussions.

Agenda Items should be durable objects and may persist across meetings. They may originate from an email, Contribution, Issue, ballot comment/range, Action Item, or manual entry. Agenda Items may link to Contributions, Issues, Documents, Sections, Ballot Comments, Email Threads, Action Items, and prior meetings/minutes.

The Workspace should include agenda/minutes tooling. It should assist with:

- creating agenda items from email threads, Contributions, Issues, or comment ranges
- carrying agenda items forward across meetings
- generating minutes entries from agenda items
- recording decisions, dispositions, and unfinished work
- creating or updating Action Items
- linking minutes to affected Contributions, Issues, Comments, and document sections

Some WGs use the agenda as a rolling task list. The system should support that without making agendas unreadably large, using deferred/parking-lot sections, carry-forward markers, priority indicators, “expected this meeting” vs. “future work,” filtering/collapsing, and automatic carry-forward suggestions.

Action Items should be structured, lightweight, queryable objects with ID, description, owner, due date, status, originating meeting/agenda item, related contribution/issue/comment/section, and completion notes.

## Ballots, Reviews, Comments, and Dispositions

Ballots and review comments are core process objects. Ballots are managed by WG chairs, and results/comments/dispositions must be retained for ANSI evidence.

Each document/review should have a stable numbered comment sequence, such as Comment 23 of STA-103.1. Agenda items may refer to comment ranges, especially for ballot resolution meetings.

Comments should preserve text, commenter, review/ballot context, target document/section, proposed change if supplied, disposition, rationale, related discussion, resulting contribution/change set, and final affected text where applicable.

Recirculation is another review cycle, usually limited to changed text. Appeals/formal objections are rare and may remain mostly manual, but the Workspace must preserve enough evidence to support them.

## Mail System

Email is foundational, not merely notification. It supports WG discussion, contribution discussion, meeting announcements, ballot announcements, review coordination, comment discussion, workflow reminders, and the historical process record.

Every WG/subgroup should have a mailing list. List membership generally derives from WG membership. Users may suppress delivery while remaining WG members. List mail is archived, searchable, threaded, and linkable to Workspace objects.

The mail system should preserve original message structure where practical, threading headers, attachments, timestamps, and sender information. Subject-prefix tagging such as [WGNAME] is acceptable.

Archives should support full-text search, thread reconstruction, attachment indexing, linkage to Contributions, Issues, Meetings, Agenda Items, Ballot Comments, Documents, and Action Items, chronological browsing, and relationship traversal.

Email-to-Workspace promotion should be explicit: promote thread to Issue, promote attachment to Contribution, link thread to section, create Action Item, or create Agenda Item. It should not automatically convert arbitrary mail into structured objects.

## Email Privacy and Optional Forwarding

Default model: real email addresses are visible to authenticated NDG members, not public/non-member views. Users may optionally enable Workspace forwarding aliases.

If forwarding is enabled:

- Workspace exposes alias instead of real address.
- Messages to alias are forwarded to the user’s real email.
- Replies from the user route back through the Workspace forwarder.
- Recipient sees the Workspace forwarding address, not the user’s private/external email.
- The privacy policy must explicitly describe this optional mode.

WG mailing-list traffic remains archived. Direct/private alias-routed communication is not part of the official WG process record and should not be archived as such.

## Attachments and Uploaded Files

Email attachments are immutable as part of archived email. A later email attachment should generally be treated as a separate attachment, not automatically as a new version of a prior attachment.

The system should support extraction, indexing where possible, security scanning, linkage to originating email, and promotion into formal Workspace objects when appropriate. Promotion can include attachment-to-Contribution, attachment-to-Issue, attachment-to-Meeting/Agenda Item, or attachment-to-Change Set.

Open questions remain: when an attachment becomes a managed file, how deeply attachments are parsed beyond indexing, whether attachment-derived files get independent lifecycle, and how duplicate/revised attachments are recognized.

## External Artifacts, YAML/OpenAPI, and GitHub

NENA uses GitHub for YAML/OpenAPI artifacts. The Workspace should link Issues, Contributions, Change Sets, GitHub Issues, GitHub PRs, repositories, branches, commits, tags, and YAML/OpenAPI artifacts.

External Artifact Bindings may connect a document, section, interface/API identifier, YAML/OpenAPI artifact, GitHub repo, branch/tag/commit, GitHub PR, related Issue, related Contribution, related Change Set, and verification status.

The Workspace should detect or warn about drift:

- document changes affecting APIs without corresponding YAML changes
- YAML changes lacking associated document changes
- published text mismatching GitHub main
- outdated linked schema versions
- orphaned YAML PRs
- document references to obsolete artifact versions

These checks should initially be advisory. Later, some may become workflow gates with explicit waiver/override and rationale.

YAML artifacts may be owned by one WG while another WG proposes changes via branch/PR. The owning WG reviews/accepts/rejects/negotiates the change. Workspace links the result to documents, issues, contributions, and change sets.

Document releases and YAML releases must remain aligned. A document references a specific YAML version, commit, tag, or release. Future release bundles/release trains should not be precluded.

## Glossary and Defined Terms

NENA has a master glossary maintained externally through a governance process. The Workspace should approach glossary integration cautiously.

Initial capabilities should assist rather than take over: link document terms to glossary entries, identify possible undefined terms, identify inconsistent term usage, help prepare glossary change proposals, and track document references to glossary terms.

## Tables, Figures, and Diagrams

Tables should be treated as structured semantic content where practical: rows, columns, cells, headings, captions, cell spans, and references. Complex table constructs may be restricted if they damage round-trip fidelity.

Figures and diagrams are different. The Workspace should not initially attempt to extract reliable semantic meaning from diagrams. It should support numbering, captions, cross-references, replacement/version history, and links to source artifacts where available. Diagrams may be treated as opaque visual artifacts.

## Search and Semantic Health

Search is central. The system should support full-text search, semantic/AI-assisted search, vector similarity, domain-scoped search, contribution search, issue search, comment search, email archive search, cross-reference traversal, and glossary/defined-term search.

Search domains should be explicit: entire Workspace, WG, document, baseline draft, review draft, published documents, contributions, issues, ballot comments, email discussions, minutes, action items, glossary terms, etc. Simple searches should be simple; advanced searches should be possible.

Semantic health tooling is likely a killer feature. Advisory checks may include undefined terms, inconsistent defined-term usage, orphaned/broken/obsolete references, duplicate/conflicting normative statements, stale YAML/document relationships, unresolved TODO-like text, sections with unresolved issues/comments, and text inconsistent with external artifacts.

## AI Assistance and Governance

AI should be introduced incrementally and cautiously. It should operate against bounded contexts, structured retrieval, semantic object linkage, constrained prompts, and explicit source grounding.

Likely uses: semantic retrieval, summarization, issue discovery, contribution linkage, discussion/rationale discovery, glossary/defined-term analysis, consistency checking, merge assistance, and “have all issues been addressed?” analysis.

AI should not become authoritative process truth. It should not autonomously approve workflow gates, silently author normative text, or generate authoritative ballot dispositions. AI-authored or substantially AI-assisted text may require labeling/provenance; policy remains open.

Audit should focus on source objects used, suggestions produced, human acceptance/rejection/modification, and resulting persisted object changes—not opaque AI reasoning.

## Access Control and Visibility

Access is primarily role-based and WG-scoped. WG members generally see everything in the WG: drafts, contributions, comments/dispositions, archives, meeting agendas/minutes, ballots, action items, and discussion history.

Chairs/admins gain control capabilities, not broad hidden content access. A chair’s controls are scoped to their WG. Audit logs and sensitive administrative operations are admin/superuser-only.

Visibility scopes:

- Public: published/public review artifacts
- NDG-member-visible: all-committee review drafts, some calendars/schedules, organization notices
- WG-visible: active standards-development content
- Administrative-only: audit logs, permissions, repair/recovery operations, some membership admin data

## Administration, Repair, Retention, and Operations

Administrative functions include user invitation/onboarding, membership management, WG assignment, role assignment, organization affiliation, email delivery management, access recovery, account deactivation/reactivation, duplicate account handling, mailing list management, and notification policy management.

Superuser repair functions include relinking contributions, repairing broken email/thread associations, reassigning ownership/editorship, undoing accidental deletion, restoring prior revisions, resolving duplicate contributions, correcting workflow state, overriding locks, repairing cross-reference metadata, and recovering from failed import/merge operations.

All privileged actions should be auditable.

NENA tends to retain essentially all standards-development data indefinitely. Formal deletion/pruning can be deferred. Deletion should generally be soft, auditable, recoverable, and historically traceable.

The Workspace is not five-nines infrastructure. Hours of downtime are painful but survivable; days are unacceptable. Priorities: backups, restore procedures, audit-log integrity, security, monitoring/alerting, bounced email handling, stale account management, and operational maintainability.

## Voting, Membership, and Workflow Gates

Users have name, email/contact preferences, organization affiliation, membership status, WG memberships, and roles. Organizations primarily matter for voting.

Membership/voting states include Authorized Observer, Member, Voting Member, and Alternate Voting Member. Chairs/admins manage these manually.

Workflow gates include WG review initiated by chairs, ballot authorizing broader review, public/all-committee review, resolution of all comments, and advancement to process review/publication. Forward progress requires satisfying gates. Backward/retraction operations must remain possible.

## Object Change Records and Audit Records

Most history should be object change records, not just security audit logs. Object change records capture object creation, field changes, status changes, relationship changes, revision creation, comment disposition changes, contribution-section links, meeting minutes added, and action item completion.

Privileged audit records capture permission changes, role changes, superuser repair actions, workflow overrides, object restoration, account activation/deactivation, and membership/voting status changes.

Object change records should generally be visible according to the object they describe. Privileged audit records are admin/superuser scoped.

## Technology Stack and Service Boundaries

Current implementation direction:

- AWS deployment environment
- Amazon Cognito for authentication
- React/Next.js frontend and backend-for-frontend layer
- Go-based Workspace Core for canonical object management and authoritative mutations
- OpenAPI as the formal boundary between Next.js BFF and Go Core
- PostgreSQL as canonical data store
- PostgreSQL full-text search plus pgvector as initial search/vector approach
- Derived search/vector indexes later if needed
- Object storage for files, DOCX artifacts, attachments, generated outputs
- Modular monolith first with clear service/module boundaries
- Likely monorepo with TypeScript and Go areas clearly separated
- DOCX processing as distinct subsystem boundary
- Mail/archive processing as distinct subsystem boundary
- Search/indexing as distinct subsystem boundary
- GitHub/external artifact synchronization as distinct subsystem boundary
- AI orchestration through Workspace Core APIs, not direct DB/UI access

Cognito authenticates users. Workspace Core authorizes actions based on Workspace roles, WG membership, voting status, chair/editor/admin permissions, and object visibility rules.

All canonical mutations should flow through Workspace Core. Next.js must not directly mutate canonical state. OpenAPI should describe domain operations, not merely database-shaped CRUD: Create Contribution, Link Contribution to Section, Open Review, Resolve Comment, Record Meeting Attendance, Create Action Item, Advance Workflow, Generate Focused Edit Package, Import Edited Package, Record Disposition.

Derived stores are disposable and rebuildable from PostgreSQL, object storage, and canonical metadata. Search abstraction should allow later replacement/augmentation by OpenSearch, Meilisearch, Typesense, or another derived search engine.

Migration tooling can be deferred as a build item, but legacy importability should remain a schema/design consideration. Before freezing v1 object model, import a small legacy sample to expose bad assumptions.

## Export, Reconstruction, and Portability

The Workspace should never become a trap. NENA must be able to export documents, semantic metadata, contribution history, issue history, ballot/comment records, meeting/minutes/action-item records, object change records, audit records, and artifacts. It must be able to reconstruct publication artifacts and rebuild derived indexes.

## Prototype Strategy

Development should proceed through prototypes rather than a rigid up-front specification:

1. Canonical object/API prototype
2. DOCX decomposition/reconstruction
3. Focused edit package generation
4. Tracked-change merge reconstruction
5. Contribution/Issue/Change Set traceability
6. Mail/archive/threading/linkage prototype
7. YAML/OpenAPI drift detection prototype
8. Semantic health tooling prototype

The tracked-change merge prototype is the major go/no-go for full semantic structured editing. If it fails, the fallback is still a highly valuable standards-aware document/workflow management system.
