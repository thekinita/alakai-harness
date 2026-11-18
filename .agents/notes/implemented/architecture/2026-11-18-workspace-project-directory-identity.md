# Agent Note: Workspace project directory identity

Status: implemented

## Problem

The Workspace registry accounts for Sessions by durable Workspace ID and canonical directory spelling. A manually registered child project needs a distinct identity because its directory may be removed, replaced, or reachable through another spelling. Filesystem enforcement also needs to distinguish a recent verification from authority to perform an operation later.

## Decision

The [Workspace registry](../../../../packages/workspace/workspace/README.md#registered-child-projects) records child projects and their directory identities in a separate storage domain. Existing Session accounting keeps its Workspace IDs and persistence format. The first successful verification establishes the physical identity baseline for an existing Workspace. Later scope resolution compares observations against that baseline and the stored project identity. The browser receives a display projection through the authorized Workspace API.

## Alternatives considered

- Canonical path equality gives a consistent label for a location. A replacement directory can keep that label, so the registry also checks filesystem identity.
- Storing the child project in the Workspace Session account would combine two lifecycles. The project registration and Session history have separate storage and ownership.

## Consequences

The first baseline describes the directory observed during verification. An existing registration has no earlier physical identity to compare against. A Host operation that consumes a verified scope must validate membership and bind the filesystem access to the directory identity at use. The browser projection carries no execution authority.
