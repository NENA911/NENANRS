# ADR-0011: Treat Derived Stores as Rebuildable

## Status

Accepted

## Context

The Workspace will likely maintain derived indexes and projections for search, semantic retrieval, graph traversal, AI assistance, notifications, and consistency checks.

These derived views should not become competing sources of truth.

## Decision

Treat derived stores as disposable and rebuildable.

Canonical truth remains in:

- PostgreSQL
- object storage
- canonical semantic metadata

Derived stores may include:

- full-text indexes
- vector indexes
- relationship projections
- AI retrieval indexes
- search optimization structures
- notification/indexing queues

## Consequences

System design should support rebuilding derived stores from canonical data.

This reduces corruption risk and keeps the architecture understandable.

Derived stores may be optimized for usefulness and performance, but not relied on as authoritative process state.
