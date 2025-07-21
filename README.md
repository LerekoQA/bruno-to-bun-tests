# DeepAlert Management REST API Prototype

A prototype for replacing the existing `management_rest_server` API with a more modern and performant REST API for DeepAlert's user, organisation, site and alert rule management system, built with **Bun**, **Hono**, **Drizzle**, and **Zod**.

## Overview
This prototype serves as the backend API for managing users, organisations, and role-based permissions within the DeepAlert platform. Currently, this is designed to work alongside the legacy API, but the intent is to eventually replace it completely and rely an DeepAPI for more complex requests.

### Tech Stack

- **Runtime**: [Bun](https://bun.sh/)
- **Framework**: [Hono](https://hono.dev/)
- **Database**: PostgreSQL with [Drizzle ORM](https://orm.drizzle.team/)
- **Validation**: [Zod](https://zod.dev/)
- **Testing**: Bun's built-in test runner
- **API Testing**: [Bruno](https://www.usebruno.com/) for API collection management



### **Authentication & Authorization**
- JWT-based authentication (using the same payloads as `management_rest_server`)
- No login handling or token refresh implemented, this is still handled by the legacy API
- Role-based access control (RBAC) with granular permissions
- Support for Create, Read, Update, Delete permissions per resource
- Organisational hierarchy with inherited permissions based on org tree

###  **Security Features**
- Middleware-based request validation
- Zod schema validation for type safety
- Permission guards for resource access control


## Project Structure

```
src/
├── db/                 # Database schemas, DTOs, queries, and utilities
├── guards/             # Access control guards
├── middleware/         # Request middleware (auth, validation, etc.)
├── models/             # Other data models and permission definitions
├── routes/             # API route handlers
├── tests/              # Unit and integration tests
└── util/               # Utility functions and helpers

bruno/                  # Bruno collection for API testing
```

## Getting Started

### Prerequisites
- [Bun](https://bun.sh/) installed
- PostgreSQL database with some data from staging
- Redis instance (for caching queries, limited to sub-org query at the moment)

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   bun install
   ```

3. Set up environment variables:
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

4. Configure your environment:
   ```env
   DA_DB_CONNECTION_STRING=postgresql://postgres:<password>@localhost:5432/postgres
   DA_REDIS_URL=redis://localhost:6379
   DA_JWT_SECRET_KEY=<your_secret_key>
   ```

### Development

```bash
# Start development server with hot reload
bun run dev

# Start without hot reload
bun run start

# Run tests
bun test

# Format code
bun run reformat

# Lint code
bun run lint

# Type check
bun run typecheck
```

### API Testing

The project includes a Bruno API collection for testing:

```bash
# Run API tests
bun run bruno
```
Alternatively you can grab the collection from the repo and use the Bruno application:

[<img src="https://fetch.usebruno.com/button.svg" alt="Fetch in Bruno" style="width: 130px; height: 30px;" width="128" height="32">](https://fetch.usebruno.com?url=https%3A%2F%2Fgithub.com%2Fdeepalertai%2Fmanagement_rest_prototype.git "target=_blank rel=noopener noreferrer")

## API Endpoints
Very few endpoints have been implemented so far. They're all under the default base path of `/api/v2.0`. 
Endpoints _must_ either perform a resource check (`canAccessOrg`, `canAccessUser`, etc.) or explicitly bypass the check with the `bypassResourceCheck` middleware.

### Public Endpoints
- `GET /public/alive` - Health check endpoint

### User Management
- `GET /users?orgId=<orgId>` - List users belonging to an organisation 
  - `includeDisabled=true` - Include all users in the response
- `POST /users` - Create a new user. Users must be created with an associated organisation and role, supplied via `orgId` and `roleId` fields in the request body.
- `GET /users/:userId` - Get details for a specific user
  - `verbose=true` - Returns all non-sensitive fields
- `PUT /users/:userId` - Update user information

### Organisation Management
- `GET /orgs?orgId=<orgId>` - List sub-organisations of an organisation
  - `includeSubOrgs=true` - Include nested sub-organisations in the response, rather than just direct children
  - `includeDisabled=true` - Include all organisations in the response
- `POST /orgs` - Create a new organisation. Body requires a `parentOrgId` field to establish organisational hierarchy
- `GET /orgs/:orgId` - Get detailed information for a specific organisation
- `PUT /orgs/:orgId` - Update organisation information

## Permission System

The API implements a RBAC system. The user's roles are determined from the incoming JWT, and permissions are generated based on the list of roles.

- **Resources**: `user`, `org`, `site`
- **Permissions**: `create`, `read`, `update`, `delete`,
- **Roles**: Configurable via `default-permissions.json`. In future we could push this configuration via an admin endpoint or make use of a secret manager for fetching the role config

### Permission Inheritance
- `*` permission grants all other permissions for a resource
- `create`, `update`, and `delete` permissions automatically grant `read` permission

## Release Workflow

The project uses a three-stage release workflow managed with GitHub Actions.

### Workflow Overview

| Stage     | Trigger                                | Action                                                                 |
|-----------|----------------------------------------|------------------------------------------------------------------------|
| Dev       | Push to `dev` branch                   | Builds Docker image, restarts **staging** deployments       |
| Preprod   | Push to `release-*` branches           | Builds Docker image, restarts **preprod** deployments       |
| Prod      | Push of `v*.*.*` tags                  | Builds Docker image only, tags it with the release version             |

### Makefile Targets
For convenience and consistency the following commands are available:

- `make preprod-release`  
  - Preprod cutoff from `dev`  
  - Generate version from the previous release tag, or takes user input (e.g. `1.0.0`)  
  - Creates and pushes the `release-<version>` branch  
  - Triggers the `preprod.yml` workflow

- `make prod-release`  
  - Generate the version tag from the branch name (e.g. `release-1.0.1` → `v1.0.1`)  
  - Creates and pushes the tag on confirmation
  - Triggers the `prod.yml` workflow