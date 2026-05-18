# ADR-0001: Use AWS as the Initial Deployment Platform

## Status

Accepted

## Context

The Workspace needs a practical, maintainable deployment environment. The system is not a five-nines emergency-services platform, but it does need reliable daily operation, backups, restoration capability, security controls, object storage, managed database options, and operational simplicity.

The project has selected AWS as the initial deployment environment.

## Decision

Use AWS as the initial deployment platform for the NENA Workspace.

Initial AWS-aligned assumptions include:

- Amazon Cognito for authentication
- PostgreSQL-compatible managed database, likely Amazon RDS or Aurora PostgreSQL
- S3-compatible object storage for DOCX files, attachments, generated artifacts, and exports
- AWS-native deployment, monitoring, backup, and operational tooling where practical

## Consequences

This decision simplifies early infrastructure choices and aligns authentication, storage, and database decisions around a single cloud environment.

The architecture should avoid unnecessary AWS lock-in where reasonable, but portability is not the primary optimization in early prototypes.

The system should still preserve exportability of data and artifacts so that NENA is not trapped by any implementation choice.
