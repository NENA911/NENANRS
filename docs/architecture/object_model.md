# NENA Workspace Object Model

## Purpose

This document defines the conceptual object model for the NENA Workspace. It is not initially a database schema, API specification, or implementation model. The goal is to identify the durable semantic objects in the system, their relationships, ownership, lifecycle states, visibility rules, and identity rules.

---

# Foundational Principles

## Semantic First

The Workspace is a semantic standards-engineering system, not merely a file repository. Objects represent standards-development concepts such as documents, sections, contributions, issues, change sets, meetings, agenda items, comments, ballots, email discussions, and external artifacts.

## Word-Compatible, Not Word-Defined

Microsoft Word remains the primary editing environment. However, the Workspace object model should not be defined by Word internals. Word documents are user-facing editing/publication artifacts. The Workspace maintains semantic objects underneath.

## Human-Scale System

The system should optimize for correctness, traceability, usability, maintainability, exportability, and rebuildability, not hyperscale throughput.

## Object Change Records

Most persistent state changes should generate object change records. These are process history, not merely security audit logs.

---

# Identity Model

## Globally Unique Typed IDs

All durable first-class objects should have globally unique IDs. IDs should include an object-type prefix followed by a globally unique, time-sortable identifier.

Recommended form:

```text
<prefix>_<uuidv7>
```

Examples:

```text
usr_018f6b8c-...
wg_018f6b8c-...
doc_018f6b8c-...
sec_018f6b8c-...
rev_018f6b8c-...
contrib_018f6b8c-...
issue_018f6b8c-...
chg_018f6b8c-...
mtg_018f6b8c-...
ag_018f6b8c-...
act_018f6b8c-...
cmt_018f6b8c-...
ballot_018f6b8c-...
review_018f6b8c-...
email_018f6b8c-...
thread_018f6b8c-...
file_018f6b8c-...
artifact_018f6b8c-...
```

UUIDv7 is preferred because it provides global uniqueness with useful time ordering. Timestamps alone are not sufficient because concurrency makes timestamp-only identity unsafe.

## Prefixes Are Helpful, Not Sufficient

The typed prefix helps readability, debugging, URL design, validation, routing, common link-handling code, and AI/tool grounding. However, the prefix must not be the only type check. The database, API, and application logic should still store and enforce the actual object type.

## Human-Readable Aliases

Some objects also need human-readable aliases, such as Contribution C-2026-014, Comment 23 of STA-103.1 review, STA-010, Section 5.3.2, or Issue I-2026-007. Aliases are for humans. Stable internal IDs are for the system.

## Revision Identity

Objects with versioned content should have immutable revision identities. Revision IDs may also use typed UUIDv7 IDs. A revision should be immutable once created. Mutable objects should point to current/latest revisions where appropriate.

---

# Link Model

## Object Links

Many Workspace objects are connected through explicit links. A generic link has:

- source object ID
- target object ID
- link type
- optional metadata
- created by
- created at

Example:

```text
source_object_id: contrib_...
target_object_id: sec_...
link_type: proposes_change_to
```

## Link Type Validation

Link rules should be explicit. Examples:

- Contribution may propose_change_to Section
- Issue may be_discussed_by AgendaItem
- AgendaItem may generate ActionItem
- BallotComment may be_resolved_by ChangeSet
- ExternalArtifactBinding may bind Section to GitHubArtifact

The system should validate that a link type is allowed between the source and target object types. Typed IDs make common validation easier, but schema/application logic remains authoritative.

## Link Direction

Links should have a canonical direction even when the UI shows both directions. Example: Contribution proposes_change_to Section. The section page can still show “Contributions affecting this section.” Canonical direction avoids duplicate or inconsistent relationship semantics.

## Link Visibility

A link should generally be visible only if the viewer can see both linked objects.

---

# Document vs. DocumentRevision

Document and DocumentRevision are separate because they answer different questions.

A Document is the continuing standards artifact, such as STA-010, STA-103.1, or a WG standard under development. A Document has long-lived identity across many drafts, reviews, approvals, publications, errata, and supersessions.

A DocumentRevision is a specific immutable state of that Document, such as a baseline draft, review draft, ballot/review candidate, published version, tracked-change merge output, or historical revision.

This distinction allows the Workspace to say:

- Show the current state of STA-010.
- Show the version of STA-010 that was sent to public review.
- Show the exact revision that Comment 23 was filed against.
- Show the exact revision that produced this published PDF.

The Document is mutable process identity. The DocumentRevision is immutable historical evidence.

---

# Reference Model

The initial term “Reference” is too broad. The Workspace needs to distinguish several kinds of references.

## Internal Document Reference

A reference from one part of a document to another part of the same document, such as a section reference, figure reference, or table note reference. These references should ideally target stable internal object IDs rather than rendered section numbers.

## Cross-Document Reference

A reference from one document to another NENA document or section of another NENA document. These references may target a Document, DocumentRevision, Section, or Section within a specific DocumentRevision. The correct target depends on whether the reference is intended to float to the current version or point to a fixed published revision.

## External Reference

A reference to an external non-NENA document or authority, such as an RFC, statute, regulation, external standard, or external specification.

## External Artifact Reference

A reference to a machine-readable or implementation artifact, such as a YAML/OpenAPI file, GitHub repository, GitHub commit/tag/release, schema artifact, or generated example. External Artifact Bindings may use or extend this reference mechanism, but artifact references deserve explicit modeling because they participate in drift detection and release alignment.

## Reference Objects

Rather than one monolithic Reference concept, the model should likely use a common reference abstraction with typed subtypes:

- InternalReference
- CrossDocumentReference
- ExternalReference
- ExternalArtifactReference

Common fields may include id, source object, target type, target object or external target, reference text as rendered, reference intent, fixed vs floating target behavior, and verification status.

---

# Meeting Votes

Meetings need a lightweight vote object distinct from formal document ballots. A MeetingVote records an in-meeting poll, straw poll, consensus check, or head-count vote. This is simpler than a formal Ballot.

A MeetingVote may include:

- id
- meeting id
- agenda item id if applicable
- question/motion text
- options
- counts per option
- eligible/present voter context if needed
- result/decision summary
- recorded by
- recorded at

Typical examples include approving minutes, accepting proposed wording, choosing among options, recording consensus level, or determining whether to continue discussion.

A MeetingVote is usually based on participants present at the meeting. It should not be confused with a formal Ballot that has eligibility, quorum, voting-member rules, review workflow consequences, and ANSI evidence implications.

---

# Mailman Identity Bridge

Mailman will have its own notions of users, addresses, subscriptions, lists, and delivery preferences. The Workspace needs a bridge between Mailman identity and Workspace identity.

This bridge may be a data structure rather than a first-class user-facing object.

Possible object/data structures:

- MailIdentity
- MailmanUserMapping
- MailingListSubscription

The bridge should map Workspace User, email addresses, optional forwarding aliases, Mailman user/member identity, mailing list subscriptions, delivery enabled/suppressed state, bounce state, and address verification state.

The Workspace User remains the canonical person identity. Mailman identity is integration state that must be synchronized and audited enough to support operations and troubleshooting.

---

# Object Categories

## Identity and Membership

- User
- Organization
- WorkingGroup
- Subgroup
- RoleAssignment
- Membership

## Document and Semantic Content

- Document
- DocumentRevision
- Section
- InternalReference
- CrossDocumentReference
- ExternalReference
- ExternalArtifactReference
- Table
- Figure
- Requirement
- GlossaryTermReference

## Work Management

- Issue
- Contribution
- ChangeSet
- ActionItem

## Meetings

- Meeting
- AgendaItem
- MinutesEntry
- AttendanceRecord
- MeetingVote
- Decision

## Reviews, Ballots, and Comments

- Review
- Ballot
- Vote
- Comment
- Disposition
- AppealRecord

## Mail and Files

- EmailMessage
- EmailThread
- MailingList
- MailIdentity / MailmanUserMapping
- MailingListSubscription
- Attachment
- ManagedFile

## External Artifacts

- ExternalArtifact
- ExternalArtifactBinding
- GitHubRepository
- GitHubPullRequest
- GitHubIssue
- ArtifactVersion

## System History

- ObjectChangeRecord
- PrivilegedAuditRecord
- NotificationEvent
- DerivedIndexRecord

---

# Prototype 0 Object Set

Recommended Prototype 0 objects:

- User
- Organization
- WorkingGroup
- Document
- DocumentRevision
- Section
- Issue
- Contribution
- ChangeSet
- Meeting
- AgendaItem
- MinutesEntry
- MeetingVote
- EmailThread
- EmailMessage
- Ballot
- Vote
- ObjectLink
- ObjectChangeRecord

Optional Prototype 0 objects if easy:

- Comment
- Review
- ExternalArtifactBinding

Deferred objects:

- Requirement
- GlossaryTermReference
- GitHubPullRequest
- AppealRecord
- SemanticHealthCheck
- ActionItem

Ballot may be appropriate for Prototype 0 because it is relatively simple and process-visible. ActionItem can be deferred because little else initially depends on it being a structured object. Meeting minutes can still record action-item text before the structured ActionItem object is implemented.

---

# Agenda and Minutes Versioning

Because agendas and minutes are reconstructed from database objects, the Workspace must preserve the exact version of agenda content associated with each meeting.

Minutes are simpler: there is one minutes object/set for each meeting.

Agenda items are more dynamic. They are work items that may change because of meeting discussion, may be carried forward, may be deferred, or may be waiting for another object such as a revised contribution.

The system must be able to answer:

- What agenda was sent before the meeting?
- What agenda was current when the meeting started?
- What agenda items were actually discussed?
- What minutes were recorded for the meeting?
- What minutes were approved or finalized?
- What agenda content existed at a particular time?

## Agenda Snapshot

A Meeting should have an associated AgendaSnapshot or equivalent revision identity. The snapshot records the agenda as it existed for that meeting.

It should include:

- meeting id
- agenda revision id
- ordered agenda items
- agenda item text/context as used for that meeting
- links to related objects at that time
- published/sent timestamp if applicable
- current/final agenda timestamp if different

AgendaItem objects may continue to evolve, but the Meeting must retain the version that applied to that meeting.

## Minutes Object

Minutes are unique per meeting. A Meeting has one associated minutes object/set, although the minutes may have draft/revised/final states.

The system should preserve draft minutes, revised minutes, approved/final minutes if applicable, timestamps, editor/author of changes, and associated agenda item versions discussed in the meeting.

MinutesEntries may be edited after the meeting, but prior versions should remain recoverable.

As a practical matter, a minutes entry often becomes the basis for the next agenda item version.

Example:

Initial agenda item:

- “Discuss Randy’s contribution dd44a.”

Minutes entry:

- “Discussed the contribution. The proposed error states are missing several items. Randy agreed to revise the contribution.”

Next agenda item version:

- “Randy contribution dd44a: error states missing several items; Randy agreed to update. Revised contribution is <link>.”

## Carry-Forward, Deferral, and Supersession

When an AgendaItem is carried forward, the next meeting should not simply reuse the same mutable text without history.

Example:

- AgendaItem A v1 appears on Meeting N agenda.
- MinutesEntry records partial progress.
- AgendaItem A v2 is created from the minutes entry.
- If the revised contribution is available, v2 may appear on Meeting N+1 agenda.
- If the revised contribution is not yet available, v2 may be deferred until the revision is uploaded.
- v2 links back to v1 and the MinutesEntry that caused the update.

Useful agenda item statuses may include:

- current / scheduled for meeting
- discussed
- carried forward
- waiting for revised contribution
- deferred
- blocked
- completed

A deferred or waiting agenda item remains part of the work record but is not necessarily placed on the next meeting agenda.

## Implementation Note

Possible implementation approaches:

- immutable AgendaSnapshot records for the exact meeting agenda
- versioned AgendaItem records
- one Minutes object/set per Meeting, with draft/revised/final history
- versioned MinutesEntry records where needed
- object-change records sufficient to explain evolution
- a hybrid approach using snapshots for meeting agendas and change records for history

For meeting-process evidence, explicit agenda snapshots are likely safer and easier to reason about than relying only on replaying object-change history. Minutes are unique per meeting, but versions of the minutes should still be recoverable.

---

# Core Objects

## User

A User is an individual person with access to the Workspace. Users may be NDG members, WG members, chairs, editors, administrators, authorized observers, voting members, or alternate voting members depending on memberships and role assignments.

Key fields include id, display name, legal/full name if needed, email address, optional forwarding alias, organization affiliation, account status, contact preferences, created at, and updated at.

Relationships include Organization, Memberships in WorkingGroups, RoleAssignments, Contributions, Issues, ActionItems, Meetings, and Votes.

## Organization

An Organization represents an affiliation used primarily for voting and directory context. Organizations should not be over-modeled as general collaboration objects unless future requirements justify it.

## WorkingGroup

A WorkingGroup is a standards-development group within NENA. Most visibility and collaboration scope is based on WG membership. WG members generally see all WG content. Chairs have additional controls but not necessarily broader visibility into ordinary content.

## Document

A Document is a standards artifact under development or published by a WG. A Document is not simply a DOCX file. It is a semantic object with revisions, sections, references, review history, and publication state.

Lifecycle states:

- baseline draft
- review draft
- review period closed
- comment adjudication
- approved
- published
- superseded
- withdrawn

After a review period closes, the document may enter comment adjudication while comments are being resolved. From comment adjudication, the next state may be another review, approval/publication processing, or return to baseline editing depending on the outcome of comment resolution.

## DocumentRevision

A DocumentRevision is an immutable version of a Document. It may correspond to baseline working draft, review draft, approved document, published document, or generated tracked-change merge output. Once created, a DocumentRevision should not be modified.

## Section

A Section is a semantic subdivision of a Document. Human-visible numbering is generated. Internal section identity is stable. Section numbers are not stable identity.

## Issue

An Issue represents a problem, question, discrepancy, or work item requiring resolution. It is distinct from a Contribution.

Lifecycle states:

- open
- assigned
- under discussion
- proposed resolution
- resolved
- closed
- deferred

## Contribution

A Contribution is a proposed input, change, or discussion entity intended to influence standards work. It may originate as email, uploaded file, meeting discussion, proposed text, review comment, or external feedback.

Key fields include id, human alias, title, summary, submitter, owning WorkingGroup, associated Document, status, disposition, source type, source object/link, created at, and updated at.

The source type identifies the kind of originating artifact: email, uploaded file, meeting, agenda item, minutes entry, ballot comment, review comment, or manual creation.

The source object/link points to the actual source object: EmailMessage or EmailThread, ManagedFile or Attachment, Meeting, AgendaItem, MinutesEntry, Comment, or Review.

If a contribution has multiple sources, the primary source may be recorded on the Contribution and additional sources represented through ObjectLinks.

Lifecycle states:

- submitted
- triaged
- under discussion
- proposed text available
- accepted
- accepted with modification
- rejected
- deferred
- withdrawn
- incorporated
- closed

## ChangeSet

A ChangeSet is a proposed mergeable set of changes against a baseline document or external artifact. It is the Workspace analog of a pull request.

Lifecycle states:

- draft
- submitted
- under review
- changes requested
- accepted
- merged
- rejected
- withdrawn

## Meeting

A Meeting is a scheduled WG/subgroup event with agenda, attendance, minutes, and related semantic objects.

Lifecycle states:

- scheduled
- in progress
- completed
- canceled

## AgendaItem

An AgendaItem is a durable item for discussion in a Meeting.

AgendaItems are not merely text containers. They are relationship hubs in the semantic standards-development graph.

AgendaItems may connect Contributions, Issues, EmailThreads, Comments, ChangeSets, DocumentRevisions, Sections, ExternalArtifacts, prior/future AgendaItems, MeetingVotes, Decisions, and ActionItems.

A common workflow is:

1. A Contribution creates or motivates an AgendaItem.
2. The AgendaItem is discussed in a Meeting.
3. The MinutesEntry records progress, decisions, and needed follow-up.
4. The contributor or another participant agrees to revise text or take another action.
5. A new or updated AgendaItem is created for the next meeting reflecting the current state.

AgendaItems should participate in typed semantic relationships rather than only embedding references in freeform text.

Examples:

- AgendaItem discusses Contribution
- AgendaItem discusses Issue
- AgendaItem reviews Comment range
- AgendaItem reviews revised Contribution
- AgendaItem continues prior AgendaItem
- AgendaItem results_in MinutesEntry
- AgendaItem schedules follow-up work

## MinutesEntry

A MinutesEntry records what happened for a Meeting or AgendaItem.

MinutesEntries are also relationship hubs rather than simple narrative text. They connect meeting discussion to resulting semantic state changes.

Examples:

- discussion of a Contribution
- agreement on needed revisions
- partial resolution of an Issue
- disposition of Comments
- approval or rejection of proposed text
- authorization of a ChangeSet
- carry-forward of unresolved work

MinutesEntries should participate in typed semantic relationships.

Examples:

- MinutesEntry records_discussion_of Contribution
- MinutesEntry records_resolution_of Comment
- MinutesEntry directs_revision_of Contribution
- MinutesEntry authorizes ChangeSet
- MinutesEntry defers AgendaItem
- MinutesEntry creates ActionItem
- MinutesEntry affects DocumentRevision

## ActionItem

An ActionItem is a structured follow-up task. ActionItem is deferred from Prototype 0 but remains useful later.

## EmailThread

An EmailThread represents a reconstructed email discussion thread. It may discuss Issues, Contributions, AgendaItems, Comments, or Sections.

## EmailMessage

An EmailMessage is an archived email message. Archived email messages should be immutable.

## ObjectChangeRecord

An ObjectChangeRecord records normal semantic changes to Workspace objects. It is part of process history, not merely security audit.

Examples:

- Contribution linked to Section
- Issue status changed
- Comment disposition recorded
- Meeting minutes added

---

# Open Questions

## Rich Text Representation

The canonical internal representation of rich document text remains TBD. Likely direction: markdown-ish structured representation with explicit objects for references, tables, and semantic links where plain Markdown is too weak.

## Legal Semantic Edits

The set of semantic-side edits that are allowed before Word rendering is proven reliable should be deferred. This must be resolved through DOCX/semantic equivalence prototypes.

## Attachment Lifecycle

Attachment promotion/versioning rules remain open.

## Glossary Ownership

Initial integration should assist with glossary references without assuming the Workspace owns the master glossary process.

## Requirement Objects

Requirement extraction should not dominate initial design because NENA currently does not heavily use explicit requirement-management workflows.
