# ADR-0005: Use React/Next.js for UI and Backend-for-Frontend

## Status

Accepted

## Context

The Workspace UI is primarily navigation, workflow, search, review, traceability, and relationship exploration. It is not intended to replace Microsoft Word as the rich document editor.

A modern React-based UI is appropriate. Next.js can provide routing, application shell, authentication/session integration, and backend-for-frontend behavior.

## Decision

Use React/Next.js for the Workspace front end and backend-for-frontend layer.

Next.js may aggregate and shape data for UI needs, but it must not directly mutate canonical Workspace state except through the Workspace Core OpenAPI interface.

## Consequences

This supports rapid UI iteration while preserving a hard boundary around Workspace Core semantics.

The UI/BFF layer should be optimized for:

- information architecture
- discoverability
- workflow usability
- search UX
- reducing clutter
- linking related objects

The UI is not the source of truth.
