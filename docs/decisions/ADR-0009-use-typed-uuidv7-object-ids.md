# ADR-0009: Use Typed UUIDv7 Object IDs

## Status

Accepted

## Context

Workspace objects need globally unique, durable identities. IDs should be readable enough to aid debugging, routing, logs, URLs, and link validation.

Timestamps alone are unsafe under concurrency.

## Decision

Use typed object IDs with an object-prefix and UUIDv7 identifier.

Format:

```text
<prefix>_<uuidv7>
```

Examples:

```text
usr_...
wg_...
doc_...
rev_...
sec_...
issue_...
contrib_...
chg_...
mtg_...
ag_...
cmt_...
ballot_...
email_...
thread_...
artifact_...
```

UUIDv7 is preferred because it provides global uniqueness with useful time ordering.

## Consequences

Typed prefixes make IDs easier to read, route, validate, and debug.

The prefix is helpful but not authoritative by itself. The database, API, and application logic must still store and enforce object type and relationship rules.

Some objects may also have human-readable aliases, such as Contribution C-2026-014 or Comment 23 of STA-103.1.
