# ADR-0008: Use a Modular Monolith First

## Status

Accepted

## Context

The Workspace has several natural subsystem boundaries: core objects, DOCX processing, mail/archive integration, search/indexing, AI orchestration, GitHub/external artifact synchronization, and workers.

However, prematurely turning every boundary into a deployed microservice would add operational complexity before the model is proven.

## Decision

Use a modular monolith first, with clear package/module boundaries and service boundaries in the design.

Initial boundaries include:

- Workspace Core
- DOCX processing
- mail/archive processing
- search/indexing
- AI orchestration
- GitHub/external artifact synchronization
- background workers

## Consequences

This supports rapid prototyping and simpler deployment while preserving the ability to split services later.

Subsystems should communicate through explicit internal interfaces. Canonical external boundaries, especially between Next.js BFF and Workspace Core, are still defined by OpenAPI.
