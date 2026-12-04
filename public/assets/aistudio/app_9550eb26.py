import csv
import io
import json
import os
import re
import sqlite3
from datetime import datetime, timedelta, timezone
from flask import Flask, jsonify, render_template, request
from openpyxl import load_workbook

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB upload cap

DB_PATH = os.path.join(os.path.dirname(__file__), "reports.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS report_batches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_name TEXT NOT NULL,
                sheet_name TEXT NOT NULL,
                uploaded_at TEXT NOT NULL,
                row_count INTEGER NOT NULL,
                column_count INTEGER NOT NULL,
                columns_json TEXT NOT NULL,
                rows_json TEXT NOT NULL
            )
            """
        )


def classify_column(header: str, values: list) -> tuple[str, str]:
    h = header.strip().lower()
    if re.search(r"^(pw|pwd|pass|passcode|password|pin|secret)$|(password|passcode|\bpw\b)", h):
        return "credential", "Credential / PW"
    if re.search(r"(^name$|full_?name|first_?name|last_?name|user_?name|employee|staff|client)", h):
        return "identity", "Identity / Name"
    if re.search(r"(email|phone|mobile|contact|address)", h):
        return "contact", "Contact"
    if re.search(r"(date|time|timestamp|created|month|year|submitted)", h):
        return "temporal", "Date / Time"
    if re.search(r"(status|state|stage|result|verified)", h):
        return "status", "Status"
    if re.search(r"(dept|department|team|region|category|role|group)", h):
        return "category", "Group / Category"

    non_null = [v for v in values if v is not None and str(v).strip() != ""]
    if non_null:
        num_count = sum(1 for v in non_null if isinstance(v, (int, float)))
        if num_count / len(non_null) >= 0.75:
            return "numeric", "Metric / Amount"
    return "text", "General Text"


def parse_uploaded_file(file_storage):
    filename = file_storage.filename or "upload.xlsx"
    lower = filename.lower()

    if lower.endswith(".csv"):
        text = file_storage.read().decode("utf-8-sig")
        reader = list(csv.reader(io.StringIO(text)))
        if len(reader) < 2:
            raise ValueError("CSV must include a header row and at least one data row.")
        raw_headers = [h.strip() or f"Column {i+1}" for i, h in enumerate(reader[0])]
        raw_rows = reader[1:]
        sheet_name = "Sheet1"
    elif lower.endswith(".xlsx"):
        wb = load_workbook(filename=io.BytesIO(file_storage.read()), data_only=True)
        ws = wb.active
        sheet_name = ws.title
        all_rows = list(ws.iter_rows(values_only=True))
        if len(all_rows) < 2:
            raise ValueError("Excel sheet must include a header row and at least one data row.")
        raw_headers = [str(h).strip() if h is not None else f"Column {i+1}" for i, h in enumerate(all_rows[0])]
        raw_rows = all_rows[1:]
    else:
        raise ValueError("Unsupported format. Please upload .xlsx or .csv.")

    keys = [re.sub(r"[^a-z0-9]+", "_", h.lower()).strip("_") or f"col_{i+1}" for i, h in enumerate(raw_headers)]
    rows = []
    for idx, row_vals in enumerate(raw_rows, start=1):
        cells = {}
        has_val = False
        for k, val in zip(keys, row_vals):
            if val is not None and str(val).strip() != "":
                has_val = True
                cells[k] = val.isoformat()[:10] if hasattr(val, "isoformat") else val
            else:
                cells[k] = None
        if has_val:
            rows.append({"rowIndex": idx, "cells": cells})

    columns = []
    for k, label in zip(keys, raw_headers):
        col_vals = [r["cells"].get(k) for r in rows]
        cat, cat_label = classify_column(label, col_vals)
        columns.append(
            {
                "key": k,
                "label": label,
                "category": cat,
                "categoryLabel": cat_label,
                "nonEmptyCount": sum(1 for v in col_vals if v is not None),
                "uniqueCount": len({str(v) for v in col_vals if v is not None}),
            }
        )

    return {
        "fileName": filename,
        "sheetName": sheet_name,
        "rowCount": len(rows),
        "columnCount": len(columns),
        "columns": columns,
        "rows": rows,
    }


@app.route("/")
def dashboard_page():
    return render_template("index.html")


@app.route("/reports")
def reports_page():
    return render_template("reports.html")


@app.route("/api/dashboard", methods=["GET"])
def api_dashboard():
    init_db()
    with get_db() as conn:
        records = conn.execute("SELECT * FROM report_batches ORDER BY id DESC").fetchall()

    now = datetime.now(timezone.utc).date()
    today_str = now.isoformat()
    week_dates = {(now - timedelta(days=i)).isoformat() for i in range(7)}
    month_dates = {(now - timedelta(days=i)).isoformat() for i in range(30)}

    today_batches = [r for r in records if r["uploaded_at"][:10] == today_str]
    week_batches = [r for r in records if r["uploaded_at"][:10] in week_dates]
    month_batches = [r for r in records if r["uploaded_at"][:10] in month_dates]

    return jsonify(
        {
            "todayCount": len(today_batches),
            "todayRows": sum(r["row_count"] for r in today_batches),
            "weekCount": len(week_batches),
            "weekRows": sum(r["row_count"] for r in week_batches),
            "monthCount": len(month_batches),
            "monthRows": sum(r["row_count"] for r in month_batches),
            "recentBatches": [
                {
                    "id": r["id"],
                    "fileName": r["file_name"],
                    "sheetName": r["sheet_name"],
                    "uploadedAt": r["uploaded_at"],
                    "rowCount": r["row_count"],
                    "columnCount": r["column_count"],
                }
                for r in records[:10]
            ],
        }
    )


@app.route("/api/batches", methods=["GET"])
def api_batches():
    init_db()
    with get_db() as conn:
        records = conn.execute("SELECT * FROM report_batches ORDER BY id DESC").fetchall()
    return jsonify(
        [
            {
                "id": r["id"],
                "fileName": r["file_name"],
                "sheetName": r["sheet_name"],
                "uploadedAt": r["uploaded_at"],
                "rowCount": r["row_count"],
                "columnCount": r["column_count"],
                "columns": json.loads(r["columns_json"]),
                "rows": json.loads(r["rows_json"]),
            }
            for r in records
        ]
    )


@app.route("/api/upload", methods=["POST"])
def api_upload():
    init_db()
    if "file" not in request.files:
        return jsonify({"error": "No file part provided"}), 400
    f = request.files["file"]
    if not f.filename:
        return jsonify({"error": "Empty filename"}), 400
    try:
        parsed = parse_uploaded_file(f)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    uploaded_at = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO report_batches
            (file_name, sheet_name, uploaded_at, row_count, column_count, columns_json, rows_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                parsed["fileName"],
                parsed["sheetName"],
                uploaded_at,
                parsed["rowCount"],
                parsed["columnCount"],
                json.dumps(parsed["columns"]),
                json.dumps(parsed["rows"]),
            ),
        )
        batch_id = cur.lastrowid

    return jsonify({"id": batch_id, "uploadedAt": uploaded_at, **parsed}), 201


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=5001, debug=False)
