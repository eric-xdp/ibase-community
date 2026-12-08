# Ibase Community Ecosystem

Public plugin SDK, Spec v2.2+ schema, and community plugin discovery index for Ibase.

## Contents

- `packages/plugin-sdk/` — `@ibase/plugin-sdk` zero-dependency Node 24 CLI (`init-workspace`, `create`, `validate`, `pack`, `build-feed`, `dev`), runtime helpers, testing harness, and JSON Schema.
- `registry/community-index.json` — Public community plugin / skill / MCP discovery catalog.

## Quick Start (Zero Client Source Required)

```bash
# Initialize a new plugin workspace (Node 24+)
node packages/plugin-sdk/bin/ibase-plugin.mjs init-workspace my-plugins --name "My Plugin Workspace" --first-plugin demo-suite --first-name "Demo Suite"
```
