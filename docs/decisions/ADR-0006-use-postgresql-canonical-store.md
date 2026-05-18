# ADR-0006: Use PostgreSQL as the Canonical Data Store

## Status

Accepted

## Context

The Workspace has a rich semantic object model with many relationships, workflow states, object histories, and authorization rules. A relational canonical store fits this well.

The system operates at human scale. Data volumes are meaningful but not hyperscale.

## Decision

Use PostgreSQL as the canonical system of record.

PostgreSQL stores:

- canonical objects
- relationships
- workflow state
- memberships and roles
- identity/version metadata
- object change records
- privileged audit records
- semantic linkage metadata

## Consequences

PostgreSQL provides transactional consistency and a strong foundation for the object model.

Graph-like traversal should be supported through relational links, indexes, and derived projections rather than by making a graph database the primary store.

Derived stores may exist, but PostgreSQL remains the authoritative source of truth.
