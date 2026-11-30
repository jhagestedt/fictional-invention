# Daylight

A calm, polished todo app served by a small Python web server, with a JSON API and persistent SQLite storage. No package installation or frontend build step is required.

## Run it

```sh
python3 server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Tasks are stored in `data/todos.db` and survive restarts. Set `HOST`, `PORT`, or `TODO_DB_PATH` to change the bind address, port, or database file. For example:

```sh
HOST=0.0.0.0 PORT=8080 TODO_DB_PATH=/var/lib/daylight/todos.db python3 server.py
```

## API

All request and response bodies use JSON. Task objects contain `id`, `title`, `description`, `completed`, `created_at`, and `updated_at`.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/tasks` | List tasks. Optional `status=all\|active\|completed` and `q=search term` query parameters. |
| `POST` | `/api/tasks` | Create a task with `{"title":"...","description":"..."}`. |
| `PATCH` | `/api/tasks/{id}` | Update `title`, `description`, and/or `completed`. |
| `DELETE` | `/api/tasks/{id}` | Delete a task. |
| `GET` | `/api/stats` | Get `total`, `active`, and `completed` counts. |

Example:

```sh
curl -X POST http://127.0.0.1:8000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"title":"Plan the week","description":"Pick three priorities"}'
```

The database is local to the server, so this starter app is intended for a trusted local network or personal use. Add authentication and HTTPS before exposing it publicly.
