#!/usr/bin/env python3
"""A tiny, dependency-free todo web server with a JSON API."""

from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DB_PATH = Path(os.environ.get("TODO_DB_PATH", ROOT / "data" / "todos.db"))
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.execute(
        """CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            completed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    return db


def task_json(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "description": row["description"],
        "completed": bool(row["completed"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "Daylight/1.0"

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    def send_json(self, value: object, status: int = 200) -> None:
        payload = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 1_000_000:
                raise ValueError("Request body is too large")
            value = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(value, dict):
                raise ValueError("Expected a JSON object")
            return value
        except (ValueError, json.JSONDecodeError) as exc:
            raise ValueError("Invalid JSON request body") from exc

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/tasks":
            params = parse_qs(parsed.query)
            search = params.get("q", [""])[0].strip()
            status = params.get("status", ["all"])[0]
            where, values = [], []
            if status == "active":
                where.append("completed = 0")
            elif status == "completed":
                where.append("completed = 1")
            if search:
                where.append("(title LIKE ? OR description LIKE ?)")
                values.extend((f"%{search}%", f"%{search}%"))
            clause = f"WHERE {' AND '.join(where)}" if where else ""
            with connect() as db:
                rows = db.execute(
                    f"SELECT * FROM tasks {clause} ORDER BY completed ASC, created_at DESC, id DESC", values
                ).fetchall()
            return self.send_json({"tasks": [task_json(row) for row in rows]})
        if parsed.path == "/api/stats":
            with connect() as db:
                counts = db.execute(
                    "SELECT COUNT(*) AS total, SUM(completed = 0) AS active, SUM(completed = 1) AS completed FROM tasks"
                ).fetchone()
            return self.send_json({key: counts[key] or 0 for key in ("total", "active", "completed")})
        if parsed.path.startswith("/api/"):
            return self.send_json({"error": "Not found"}, 404)
        return self.serve_static(parsed.path)

    def do_POST(self) -> None:
        if urlparse(self.path).path != "/api/tasks":
            return self.send_json({"error": "Not found"}, 404)
        try:
            payload = self.read_json()
            title = str(payload.get("title", "")).strip()
            description = str(payload.get("description", "")).strip()
            if not title:
                return self.send_json({"error": "A task title is required"}, 400)
            if len(title) > 160 or len(description) > 2000:
                return self.send_json({"error": "Title or description is too long"}, 400)
            timestamp = now()
            with connect() as db:
                cursor = db.execute(
                    "INSERT INTO tasks (title, description, created_at, updated_at) VALUES (?, ?, ?, ?)",
                    (title, description, timestamp, timestamp),
                )
                row = db.execute("SELECT * FROM tasks WHERE id = ?", (cursor.lastrowid,)).fetchone()
            return self.send_json({"task": task_json(row)}, 201)
        except ValueError as exc:
            return self.send_json({"error": str(exc)}, 400)

    def do_PATCH(self) -> None:
        task_id = self.task_id()
        if task_id is None:
            return self.send_json({"error": "Not found"}, 404)
        try:
            payload = self.read_json()
            allowed = {"title", "description", "completed"}
            if not payload or not set(payload).issubset(allowed):
                return self.send_json({"error": "Provide title, description, or completed"}, 400)
            with connect() as db:
                row = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
                if row is None:
                    return self.send_json({"error": "Task not found"}, 404)
                title = str(payload.get("title", row["title"])).strip()
                description = str(payload.get("description", row["description"])).strip()
                completed = payload.get("completed", bool(row["completed"]))
                if not title:
                    return self.send_json({"error": "A task title is required"}, 400)
                if len(title) > 160 or len(description) > 2000:
                    return self.send_json({"error": "Title or description is too long"}, 400)
                if not isinstance(completed, bool):
                    return self.send_json({"error": "completed must be true or false"}, 400)
                db.execute(
                    "UPDATE tasks SET title = ?, description = ?, completed = ?, updated_at = ? WHERE id = ?",
                    (title, description, int(completed), now(), task_id),
                )
                updated = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            return self.send_json({"task": task_json(updated)})
        except ValueError as exc:
            return self.send_json({"error": str(exc)}, 400)

    def do_DELETE(self) -> None:
        task_id = self.task_id()
        if task_id is None:
            return self.send_json({"error": "Not found"}, 404)
        with connect() as db:
            cursor = db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        if cursor.rowcount == 0:
            return self.send_json({"error": "Task not found"}, 404)
        self.send_response(204)
        self.end_headers()

    def task_id(self) -> int | None:
        pieces = urlparse(self.path).path.strip("/").split("/")
        if len(pieces) != 3 or pieces[:2] != ["api", "tasks"]:
            return None
        try:
            return int(pieces[2])
        except ValueError:
            return None

    def serve_static(self, path: str) -> None:
        relative = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (STATIC / relative).resolve()
        if STATIC.resolve() not in target.parents and target != STATIC.resolve():
            return self.send_json({"error": "Not found"}, 404)
        if not target.is_file():
            return self.send_json({"error": "Not found"}, 404)
        content_type = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8",
            ".svg": "image/svg+xml",
        }.get(target.suffix, "application/octet-stream")
        payload = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    with connect():
        pass
    print(f"Daylight is ready at http://{HOST}:{PORT}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
