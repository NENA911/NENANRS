# ADR-0007: Use PostgreSQL Full-Text Search and pgvector Initially

## Status

Accepted

## Context

Search is central to the Workspace. The system needs full-text search, scoped search, semantic search, and eventually AI-assisted retrieval.

However, the Workspace operates at human scale. Early prototypes do not need a heavyweight standalone search platform unless PostgreSQL proves insufficient.

## Decision

Use PostgreSQL full-text search and pgvector as the initial search/vector implementation.

Design the search abstraction so that OpenSearch, Meilisearch, Typesense, or another derived search service can be added later if needed.

## Consequences

This keeps early architecture simpler and more maintainable.

Search indexes and vector embeddings are derived data and should be rebuildable from canonical PostgreSQL data and object storage.

The search interface should support:

- scoped corpus search
- full-text search
- semantic/vector search
- hybrid search
- related object retrieval
- explainable results where practical
