# ADR-0003: Use OpenAPI as the Boundary Between UI/BFF and Workspace Core

## Status

Accepted

## Context

NENA is an OpenAPI-oriented organization. The Workspace architecture separates the React/Next.js UI and backend-for-frontend layer from the Go-based Workspace Core service.

A hard interface boundary is needed to prevent UI code from becoming the canonical system brain or bypassing workflow and change-record rules.

## Decision

Use OpenAPI as the formal interface definition between the Next.js BFF and the Go Workspace Core service.

The OpenAPI definitions should describe canonical Workspace operations, not merely expose database CRUD.

Examples:

- Create Contribution
- Link Contribution to Section
- Open Review
- Resolve Comment
- Record Meeting Attendance
- Create Agenda Item
- Record Minutes Entry
- Advance Document Workflow State
- Generate Focused Edit Package
- Import Edited Package
- Record Disposition

## Consequences

All canonical mutations should flow through Workspace Core.

This enables:

- consistent authorization
- consistent object change records
- stable contracts between layers
- easier testing
- client generation
- AI/tool integration through supported APIs
- less risk that UI code bypasses semantic rules

OpenAPI specs should be handcrafted initially, consistent with NENA practice.
