# Sketchbox

A local editor for static wireframe prototypes, designed for both people and AI agents. Pages are stored as JSON and can be edited through the web UI or MCP. By default, the service listens only on `127.0.0.1` and requires no authentication.

See the [development guide](docs/development.md) and [deployment guide for Debian and Podman](docs/deployment.md).

## Interface

Example Sketchbox interface:

![Sketchbox interface in English](docs/images/sketchbox-interface-en.png)

## Technologies

| Area | Technologies |
| --- | --- |
| UI | React, TypeScript, Tailwind CSS, Vite |
| Backend | Go |
| Storage | JSON documents and a SQLite index |
| API | HTTP, WebSocket, JSON-RPC 2.0, MCP Streamable HTTP |
| UI embedding | Vite assets embedded in the Go binary |

## CLI and MCP

### CLI

- `sketchbox [-config <path>]` — start the service.
- `sketchbox export -o <path> <page-id>` — export a page as JSON.
- `sketchbox service install|uninstall` — install or remove the user systemd service and desktop application shortcut on Linux.

### MCP

MCP endpoint: <http://127.0.0.1:8080/mcp>.

- Projects: `list_projects`, `create_project`.
- Pages: `list_pages`, `get_page`, `create_page`, `mutate_page`.
- Catalog: `get_component_catalog`.
- Prompt: `implement_page`.
- Resource: `sketchbox://guide/authoring`.

`mutate_page` adds, updates, moves, and deletes components and groups. See the [configuration guide](docs/configuration.md) and [MCP authoring guide](internal/transport/handlers/mcp/authoring.md) for details.

## Configuration and startup example

Create `config.unic`:

```unic
port 8080;
listen_host "127.0.0.1";
mcp_enabled true;
# allowed_origins ["http://localhost:8080"];
```

Start the binary with this file:

```sh
./sketchbox -config ./config.unic
```

See [docs/configuration.md](docs/configuration.md) for all settings and `Origin` rules.

## Data directories

The `sketchbox` data directory is inside the current user's system configuration directory:

| OS | Path |
| --- | --- |
| Linux | `${XDG_CONFIG_HOME:-$HOME/.config}/sketchbox` |
| macOS | `$HOME/Library/Application Support/sketchbox` |
| Windows | `%AppData%\sketchbox` |
| Podman Compose | `/var/lib/sketchbox` inside the container |

`pages/` contains the JSON documents, which are the source of truth. `index.sqlite` is a derived index that can be rebuilt from the documents. `config.unic` is stored in the same directory. Stop the service before backing up the entire `sketchbox` directory to get a consistent snapshot.

## License

Sketchbox is distributed under the [GNU GPL-3.0](LICENSE). Third-party dependencies retain their own licenses.
