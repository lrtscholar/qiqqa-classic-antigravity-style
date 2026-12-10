# Folio Studio local API and MCP server

Folio Studio can answer questions about your library from other programs on the same computer: scripts (the local HTTP API) and AI assistants such as Claude Desktop or Claude Code (the MCP server, `folio-cli mcp`). Both are desktop only, both are off until you turn them on, and nothing leaves your computer: the API listens on 127.0.0.1 only and the MCP server talks only to that address.

## Turn it on

1. Open Configuration (Shift+F1) > "12. Search, feeds and integrations".
2. Tick **Turn on the local API**. It is read-only.
3. Only if you want assistants to add tags and notes, tick **Allow write**. Write access covers adding tags to an item and adding a note linked to an item. Nothing can delete or change existing data.
4. Folio must be running. The API is served by the connector server on port 23119.

Every request needs the connector token (the same token the browser extension uses). The settings section can show and copy it. Send it as `X-Folio-Token: <token>` or `Authorization: Bearer <token>`. Requests that carry an `Origin` header (that is, from a web page) are refused, so websites you visit cannot read your library.

## MCP server (Claude Desktop, Claude Code, other MCP clients)

`folio-cli mcp` is a Model Context Protocol server over stdio (JSON-RPC 2.0, protocol versions 2025-06-18, 2025-03-26 and 2024-11-05). It forwards each tool call to the local API.

**Claude Code**

```
claude mcp add folio-studio -- folio-cli mcp
```

**Claude Desktop** (Settings > Developer > Edit config, then restart Claude Desktop):

```json
{
  "mcpServers": {
    "folio-studio": { "command": "folio-cli", "args": ["mcp"] }
  }
}
```

Use the full path to `folio-cli` if it is not on your PATH. The settings section has buttons that copy both snippets.

**Token.** The server finds the token in this order: `--token <token>`, the `FOLIO_TOKEN` environment variable, then `browser_connector.json` in the app's data folder (`--data-dir <folder>` overrides the default: `%APPDATA%\org.foliostudio.desktop` on Windows, `~/Library/Application Support/org.foliostudio.desktop` on macOS, `$XDG_DATA_HOME/org.foliostudio.desktop` or `~/.local/share/org.foliostudio.desktop` on Linux). `--addr` changes the connector address. It must be a loopback address.

### Tools

| Tool | What it does |
|---|---|
| `search_library` | Searches the library. `query`, optional `mode` (`titleCreatorYear`, `all` (default), `everything` (adds PDF full text, with page and snippet)), `limit`, `collection` (id or name of a collection or saved search) and `tag`. |
| `get_item` | Full metadata of one item as CSL-JSON plus Folio fields (citation key, tags, reading stage, collections, attachment). |
| `get_fulltext_passages` | Passages from the PDFs' text that match a query, with item id and page. Optional `id` limits it to one item. |
| `get_annotations` | Highlights and box notes on an item (quoted text, comment, tags, page) and the notes linked to it. |
| `list_collections` | Collections (with parent ids and item counts) and saved searches. |
| `format_citation` | Formats items as a bibliography or in-text citation in an installed CSL style (`ids`, optional `style`, `locale`, `mode`, `format`). |
| `add_note` | Only listed when **Allow write** is on. Adds a Markdown note linked to the item, in Notes > 00 Inbox / Fleeting. |
| `add_tag` | Only listed when **Allow write** is on. Adds tags to an item. |

Tool errors (for example the API is off, a wrong token, or an unknown item id) come back as tool results with `isError: true` and a message in plain words, so the assistant can tell you what to change.

## Local HTTP API

All endpoints return JSON. `GET /api/` describes the API and says whether write access is on.

| Request | Answer |
|---|---|
| `GET /api/collections` | Collections and saved searches |
| `GET /api/items?q=&mode=titleCreatorYear\|all\|everything&limit=&collection=&tag=` | Matching items (with `fullText` page and snippet in Everything mode) |
| `GET /api/items/{id}` | One item (CSL-JSON plus a `folio` object) |
| `GET /api/items/{id}/annotations` | Annotations |
| `GET /api/items/{id}/notes` | Comment and linked notes |
| `GET /api/fulltext?q=&item=&limit=` | Full-text passages with page numbers |
| `GET /api/bibliography?items=a,b&style=&locale=&format=text\|html&mode=bibliography\|citation` | Formatted entries |
| `GET /api/export?format=bibtex\|biblatex\|csljson\|ris&items=a,b&collection=&tag=` | Export text |
| `POST /api/items/{id}/tags` with `{"tags": ["a", "b"]}` | Adds tags (needs **Allow write**) |
| `POST /api/items/{id}/notes` with `{"text": "..."}` | Adds a linked note (needs **Allow write**) |

Examples:

```
T=<your token>
curl -s -H "X-Folio-Token: $T" "http://127.0.0.1:23119/api/items?q=soil%20carbon&mode=everything&limit=5"
curl -s -H "X-Folio-Token: $T" "http://127.0.0.1:23119/api/bibliography?items=ID1,ID2&style=apa"
curl -s -H "X-Folio-Token: $T" -H "Content-Type: application/json" \
     -d '{"tags":["to-read"]}' "http://127.0.0.1:23119/api/items/ID1/tags"
```

Errors use HTTP status codes with `{"error": CODE, "message": "..."}`: 401 (missing or wrong token), 403 `LOCAL_API_OFF`, 403 `WRITE_NOT_ALLOWED`, 403 `FORBIDDEN` (request from a web page), 404 `NOT_FOUND`, 413 (body over 256 KB), 415 (body not JSON), 503 (Folio's window did not answer within 30 s, or the full-text index cannot be searched).

## How it works

The connector server (`crates/folio-app/src/local_api.rs`) checks the token, the switches and every parameter, then passes a typed request to the app window, which answers from the library it has loaded (`apps/desktop/src/local_api_core.ts`, `main_local_api.ts`). `folio-cli mcp` (`apps/cli/src/mcp.rs`) is a small JSON-RPC 2.0 server with no extra dependencies that calls those endpoints.
