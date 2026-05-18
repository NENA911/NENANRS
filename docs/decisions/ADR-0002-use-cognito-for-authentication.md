# ADR-0002: Use Amazon Cognito for Authentication

## Status

Accepted

## Context

The Workspace needs user authentication, account recovery, password handling, MFA support, and possible federation support. Building custom authentication is unnecessary risk.

Authentication and authorization are separate concerns.

Authentication answers: who is this user?

Authorization answers: what can this user do in this Workspace context?

## Decision

Use Amazon Cognito for authentication.

The Workspace Core service remains responsible for authorization decisions based on Workspace data, including:

- NDG membership
- Working group membership
- chair/editor/admin/superuser roles
- voting status
- authorized observer status
- object visibility
- workflow permissions

## Consequences

Cognito handles identity-provider mechanics, login, password reset, MFA, and related authentication concerns.

Workspace Core must not delegate Workspace-specific authorization to Cognito groups alone. Cognito authenticates the user; Workspace Core authorizes the action.

This keeps the authorization model aligned with the Workspace object model and WG-scoped access rules.
