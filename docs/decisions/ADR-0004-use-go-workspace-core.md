# ADR-0004: Use Go for Workspace Core

## Status

Accepted

## Context

The Workspace Core owns the canonical object model and authoritative mutations. It must provide consistent authorization, object change recording, workflow gates, and stable APIs.

The UI layer should not own core Workspace semantics.

## Decision

Implement Workspace Core as a Go-based service.

Workspace Core owns:

- canonical object management
- authorization
- workflow gates
- object change records
- privileged audit records
- core OpenAPI implementation
- integration points for derived stores and worker processes

## Consequences

Go provides a stable, maintainable substrate for the core service while keeping core semantics separate from the TypeScript/Next.js UI layer.

The Go service should initially be implemented as part of a modular monolith, with clean internal boundaries that can be split later if needed.
