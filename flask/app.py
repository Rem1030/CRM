import base64
import csv
import io
import json
import math
import os
import re
import sqlite3
import urllib.error
import urllib.request
import zlib
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from itertools import chain, islice

from flask import Flask, Response, jsonify, render_template, request, send_file

try:
    from dotenv import load_dotenv
except ImportError:
    def load_dotenv(dotenv_path=None):
        if not dotenv_path or not os.path.isfile(dotenv_path):
            return False
        try:
            with open(dotenv_path, "r", encoding="utf-8") as fh:
                for raw_line in fh:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip('"').strip("'")
                    if k and k not in os.environ:
                        os.environ[k] = v
            return True
        except OSError:
            return False

try:
    from openpyxl import Workbook, load_workbook
    HAS_OPENPYXL = True
except ImportError:
    Workbook = None
    load_workbook = None
    HAS_OPENPYXL = False

try:
    import xlrd
    HAS_XLRD = True
except ImportError:
    HAS_XLRD = False

try:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    HAS_REPORTLAB = True
except ImportError:
    HAS_REPORTLAB = False

try:
    from google import genai
    from google.genai import types as genai_types
    HAS_GENAI = True
except ImportError:
    HAS_GENAI = False

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = 120 * 1024 * 1024  # 120 MB cap for 126k+ row workbooks

DB_PATH = os.path.join(os.path.dirname(__file__), "reports.db")
PREFERRED_SHEET_NAMES = {"raw data", "raw_data", "data", "notifications"}

REVISED_CATEGORIES = [
    {
        "id": "step1_sla_timing",
        "stepNumber": 1,
        "columnRange": "Col A–I",
        "label": "1. Area, Status & SLA Timing",
        "shortLabel": "A–I · SLA Timing",
        "description": "Area, Status 2, Request Age, Elapsed to Closure, Date today, Priorit Based SLA, Required End SLA, SLA Adherence, DUE DATE.",
        "accentHex": "#4F46E5",
    },
    {
        "id": "step2_work_priority",
        "stepNumber": 2,
        "columnRange": "Col J–O",
        "label": "2. Work Center, Coding & Priority",
        "shortLabel": "J–O · WorkCtr",
        "description": "Sort field, Main WorkCtr, Planner group, Notifictn type, Coding code txt, Priority.",
        "accentHex": "#0D9488",
    },
    {
        "id": "step3_notif_details",
        "stepNumber": 3,
        "columnRange": "Col P–S",
        "label": "3. Notification Dates & Details",
        "shortLabel": "P–S · Notification",
        "description": "Notif.date, Completn date, Notification, Description.",
        "accentHex": "#0284C7",
    },
    {
        "id": "step4_equip_personnel",
        "stepNumber": 4,
        "columnRange": "Col T–AA",
        "label": "4. System, Equipment & Personnel",
        "shortLabel": "T–AA · Equipment",
        "description": "System status, User status, Equipment, Description2, Created by, Reported by, PartnerResp., DescEmpl.Resp..",
        "accentHex": "#7C3AED",
    },
    {
        "id": "step5_ageing_summary",
        "stepNumber": 5,
        "columnRange": "Col AB–AN",
        "label": "5. Procurement, Ageing & Year",
        "shortLabel": "AB–AN · Ageing & Year",
        "description": "Lead Time Consumption, SLA DUE DATE IN, Procurement Status, Incomplete Status, Year, SLA Status, PRF Age, PRF Description, Age Difference, Month, Ageing, Column1, Year2.",
        "accentHex": "#D97706",
    },
]

CATEGORY_MAP = {c["id"]: c for c in REVISED_CATEGORIES}

SYSTEM_GUIDE_PROMPT = """You are the LedgerGrid Ops Assistant — a concise, friendly, practical guide embedded inside the LedgerGrid Operations web application.
Your job is to advise and guide the user through the system clearly using short steps or bullet points.

Key system facts to guide users accurately:
1. Workspace & Pivots:
   - Opens empty by default so no mock or cached rows clutter the screen.
   - Upload any .xlsx, .xls, or .csv workbook (including 13,000 to 126,000+ rows across 40 columns A–AN) via "Upload Excel / CSV" or drag-and-drop.
   - Multi-sheet Excel workbooks automatically pick the "Raw Data" sheet if present.
   - Data Grid displays all columns A–AN in exact Excel order, 500 rows per batch, with "Next 500", "Prev 500", and "Jump to row #".
   - Sequential A–AN category filter tabs: (1) Area, Status & SLA Timing A–I, (2) WorkCtr, Coding & Priority J–O, (3) Notif Dates & Details P–S, (4) System, Equip & Personnel T–AA, (5) Procurement, Ageing & Year AB–AN.
   - Converted Pivot Summary Tables (WorkCtr × SLA, Priority × SLA, Priority × Ageing, Planner × Coding, Custom Pivot) fold overflow rows/columns cleanly so Row Totals, Column Totals, and Grand Total reconcile 100%.
   - Charts below pivots show Monthly Intake & Closure (Line), Category Volume & SLA Split (Bar), Weekly ISO-Week Operations, and Monthly SLA Adherence %. Multi-year workbooks default graphs to the latest year in the uploaded sheet so long 2015–2025 ranges do not crowd the view; users can switch Year Scope anytime.
2. History & Exports:
   - Shows saved uploads grouped by Today, Past 7 Days, and Past 30 Days, plus Static Comparison Bar and Dynamic Timeline charts, and Batch-to-Batch Diff Comparison.
   - Supports "Print PDF" and "Convert to Excel Report" (3 tabs: Monthly Report Data, Weekly & Monthly Trends, Raw Data) plus opening any saved batch back into Workspace.
3. Personal Information:
   - Accessible from the sidebar. Users can save their Name, Role, Department, Email, Phone, Employee ID, Notes, upload a profile photo (displayed in the circular badge at the bottom of the sidebar), and store personal reference files in their local vault.
4. Keep answers direct, plain-spoken, and under ~160 words unless the user asks for deep detail."""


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
                rows_json TEXT NOT NULL,
                rows_blob BLOB
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS user_profile (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                full_name TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT '',
                department TEXT NOT NULL DEFAULT '',
                employee_id TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                photo_data_url TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT ''
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS personal_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size INTEGER NOT NULL,
                data_url TEXT NOT NULL,
                uploaded_at TEXT NOT NULL
            )
            """
        )
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(report_batches)").fetchall()}
        if "rows_blob" not in cols:
            conn.execute("ALTER TABLE report_batches ADD COLUMN rows_blob BLOB")


def serialize_rows(rows: list) -> tuple[str, bytes]:
    raw_bytes = json.dumps(rows, separators=(",", ":"), allow_nan=False).encode("utf-8")
    return "[]", zlib.compress(raw_bytes, level=6)


def deserialize_rows(record) -> list:
    blob = record["rows_blob"] if "rows_blob" in record.keys() else None
    if blob:
        return json.loads(zlib.decompress(blob).decode("utf-8"))
    raw = record["rows_json"] or "[]"
    return json.loads(raw)


def normalize_header_key(header: str, index: int) -> str:
    clean = re.sub(r"[^a-z0-9]+", "_", str(header or "").strip().lower()).strip("_")
    return clean or f"col_{index + 1}"


def classify_column(header: str, sample_values: list) -> dict:
    h = str(header or "").strip().lower()
    category = "step5_ageing_summary"
    is_date = False
    is_numeric_hint = False

    if re.search(r"^(area|status\s*2|request\s*age|elapsed\s*to\s*closure|date\s*today|priorit\s*based\s*sla|required\s*end\s*sla|sla\s*adherence|due\s*date)$", h):
        category = "step1_sla_timing"
        if re.search(r"^(request\s*age|elapsed\s*to\s*closure|priorit\s*based\s*sla|required\s*end\s*sla)$", h):
            is_numeric_hint = True
        if re.search(r"^(date\s*today|due\s*date)$", h):
            is_date = True
    elif re.search(r"^(sort\s*field|main\s*workctr|planner\s*group|notifictn\s*type|coding\s*code\s*txt|priority)$", h) or re.search(
        r"(sort\s*field|work\s*ctr|workcenter|planner\s*group|notifictn|coding\s*code|^priority$)", h
    ):
        category = "step2_work_priority"
    elif re.search(r"^(notif\.?\s*date|completn\s*date|completion\s*date|notification|description)$", h):
        category = "step3_notif_details"
        if "date" in h:
            is_date = True
    elif re.search(r"^(system\s*status|user\s*status|equipment|description2|created\s*by|reported\s*by|partner\s*resp\.?|descempl\.?\s*resp\.?)$", h) or re.search(
        r"(system\s*status|user\s*status|equipment|description\s*2|created\s*by|reported\s*by|partner\s*resp|descempl)", h
    ):
        category = "step4_equip_personnel"
    elif re.search(r"(lead\s*time|sla\s*due\s*date|procurement|incomplete|sla\s*status|prf\s*age|prf\s*description|age\s*difference|ageing|aging|column1|^year2?$|^month$)", h):
        category = "step5_ageing_summary"
        if re.search(r"(lead\s*time|sla\s*due\s*date|prf\s*age|age\s*difference|^year2?$|^month$)", h):
            is_numeric_hint = True
    elif re.search(r"(area|elapsed|request\s*age|adherence|due\s*date)", h):
        category = "step1_sla_timing"
    elif re.search(r"(dept|department|team|category|group|type|priority)", h):
        category = "step2_work_priority"
    elif re.search(r"(date|time|notif|desc)", h):
        category = "step3_notif_details"
        if re.search(r"(date|time)", h):
            is_date = True
    elif re.search(r"(user|staff|employee|owner|system|equip|name)", h):
        category = "step4_equip_personnel"

    non_empty = [v for v in (sample_values or []) if v is not None and str(v).strip() != ""][:200]
    is_numeric = is_numeric_hint
    if not is_numeric and non_empty and not is_date:
        num_matches = sum(
            1
            for v in non_empty
            if isinstance(v, (int, float)) or re.match(r"^-?\d+(\.\d+)?$", str(v).strip())
        )
        if num_matches / len(non_empty) >= 0.75 and not re.search(r"(notification|equipment|sort\s*field|due\s*date)", h):
            is_numeric = True

    return {
        "category": category,
        "categoryLabel": CATEGORY_MAP[category]["label"],
        "isNumeric": is_numeric,
        "isDate": is_date,
    }


def format_excel_serial_date(serial: float):
    if not isinstance(serial, (int, float)) or not math.isfinite(serial) or serial < 1 or serial > 100000:
        return None
    whole_days = int(math.floor(serial + 1e-9))
    dt = datetime(1899, 12, 30) + timedelta(days=whole_days)
    return f"{dt.month}/{dt.day}/{dt.year}"


def clean_cell_value(val, header_lower: str):
    if val is None:
        return None
    if isinstance(val, bool):
        return str(val)
    if re.search(r"^due\s*date$", header_lower):
        if isinstance(val, float):
            if math.isnan(val) or math.isinf(val):
                return None
            if val.is_integer():
                val = int(val)
        s = str(val).strip()
        if s == "0":
            return "00000000"
        return s or None
    if hasattr(val, "year") and hasattr(val, "month") and hasattr(val, "day"):
        return f"{val.month}/{val.day}/{val.year}"
    if hasattr(val, "hour") and hasattr(val, "minute") and not hasattr(val, "year"):
        return val.strftime("%H:%M:%S")
    if isinstance(val, (int, float)):
        if isinstance(val, float):
            if math.isnan(val) or math.isinf(val):
                return None
            val = int(val) if val.is_integer() else round(val, 2)
        if re.search(r"(notif\.?\s*date|completn\s*date|completion\s*date|date\s*today)", header_lower) and 20000 < val < 80000:
            return format_excel_serial_date(val)
        return val
    text = str(val).strip()
    return text if text != "" else None


def _extract_header_and_stream(row_iter):
    head_rows = list(islice(row_iter, 15))
    if not head_rows:
        raise ValueError("Uploaded sheet must include a header row and at least one data row.")

    header_idx = None
    first_non_empty_idx = None
    for idx, r in enumerate(head_rows):
        if not r:
            continue
        non_empty = sum(1 for cell in r if cell is not None and str(cell).strip() != "")
        if non_empty >= 1 and first_non_empty_idx is None:
            first_non_empty_idx = idx
        if non_empty >= 2:
            header_idx = idx
            break

    if header_idx is None:
        header_idx = first_non_empty_idx
    if header_idx is None:
        raise ValueError("Uploaded sheet must include a header row and at least one data row.")

    header_list = list(head_rows[header_idx])
    while len(header_list) > 1 and (header_list[-1] is None or str(header_list[-1]).strip() == ""):
        header_list.pop()

    raw_headers = [
        str(h).strip() if h is not None and str(h).strip() != "" else f"Column {i + 1}"
        for i, h in enumerate(header_list)
    ]
    data_stream = chain(head_rows[header_idx + 1:], row_iter)
    return raw_headers, data_stream


def parse_uploaded_file(file_storage):
    filename = file_storage.filename or "upload.xlsx"
    lower = filename.lower()
    wb = None

    if lower.endswith(".csv"):
        raw_bytes = file_storage.read()
        try:
            text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw_bytes.decode("cp1252", errors="replace")
        reader = csv.reader(io.StringIO(text))
        raw_headers, raw_rows = _extract_header_and_stream(reader)
        sheet_name = "Sheet1"
    elif lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        if not HAS_OPENPYXL:
            raise ValueError("Excel .xlsx/.xlsm parsing requires openpyxl. Install dependencies with `pip install -r requirements.txt`.")
        file_bytes = file_storage.read()
        wb = load_workbook(filename=io.BytesIO(file_bytes), read_only=True, data_only=True)
        if not wb.sheetnames:
            wb.close()
            raise ValueError("The uploaded workbook contains no sheets.")

        ws = wb.active
        for name in wb.sheetnames:
            if name.strip().lower() in PREFERRED_SHEET_NAMES:
                ws = wb[name]
                break
        else:
            best_ws = ws
            best_rows = -1
            for name in wb.sheetnames:
                candidate = wb[name]
                if hasattr(candidate, "reset_dimensions"):
                    candidate.reset_dimensions()
                max_r = candidate.max_row or 0
                if max_r == 0:
                    preview = list(islice(candidate.iter_rows(values_only=True), 5))
                    max_r = len(preview)
                if max_r > best_rows:
                    best_rows = max_r
                    best_ws = candidate
            ws = best_ws

        if hasattr(ws, "reset_dimensions"):
            ws.reset_dimensions()
        sheet_name = ws.title
        row_iter = ws.iter_rows(values_only=True)
        raw_headers, raw_rows = _extract_header_and_stream(row_iter)
    elif lower.endswith(".xls"):
        if not HAS_XLRD:
            raise ValueError("Legacy .xls binary format requires xlrd. Install xlrd or save as .xlsx/.csv.")
        file_bytes = file_storage.read()
        book = xlrd.open_workbook(file_contents=file_bytes)
        sheet = book.sheet_by_index(0)
        for name in book.sheet_names():
            if name.strip().lower() in PREFERRED_SHEET_NAMES:
                sheet = book.sheet_by_name(name)
                break
        else:
            if book.nsheets > 1:
                sheet = max((book.sheet_by_index(i) for i in range(book.nsheets)), key=lambda s: s.nrows)
        sheet_name = sheet.name
        def iter_xls_rows():
            for r in range(sheet.nrows):
                vals = []
                for c in range(sheet.ncols):
                    cell = sheet.cell(r, c)
                    if cell.ctype == xlrd.XL_CELL_DATE:
                        dt_tuple = xlrd.xldate_as_tuple(cell.value, book.datemode)
                        vals.append(f"{dt_tuple[1]}/{dt_tuple[2]}/{dt_tuple[0]}")
                    else:
                        vals.append(cell.value)
                yield vals
        raw_headers, raw_rows = _extract_header_and_stream(iter_xls_rows())
    else:
        raise ValueError("Unsupported format. Please upload .xlsx, .xlsm, .xls, or .csv.")

    col_count = len(raw_headers)
    used_keys = set()
    keys = []
    for i, h in enumerate(raw_headers):
        base_key = normalize_header_key(h, i)
        key = base_key
        suffix = 2
        while key in used_keys:
            key = f"{base_key}_{suffix}"
            suffix += 1
        used_keys.add(key)
        keys.append(key)

    header_lowers = [h.lower() for h in raw_headers]
    rows = []
    try:
        for row_vals in raw_rows:
            if not row_vals:
                continue
            cells = {}
            has_val = False
            for c in range(col_count):
                val = row_vals[c] if c < len(row_vals) else None
                cleaned = clean_cell_value(val, header_lowers[c])
                cells[keys[c]] = cleaned
                if cleaned is not None:
                    has_val = True
            if has_val:
                rows.append({"rowIndex": len(rows) + 1, "cells": cells})
    finally:
        if wb is not None:
            wb.close()

    if not rows:
        raise ValueError("No populated data rows were found in the uploaded sheet.")

    columns = []
    for k, label in zip(keys, raw_headers):
        col_vals = [r["cells"].get(k) for r in rows]
        non_empty = [v for v in col_vals if v is not None]
        meta = classify_column(label, non_empty[:200])
        columns.append(
            {
                "key": k,
                "label": label,
                "category": meta["category"],
                "categoryLabel": meta["categoryLabel"],
                "isNumeric": meta["isNumeric"],
                "isDate": meta["isDate"],
                "nonEmptyCount": len(non_empty),
                "uniqueCount": len({str(v) for v in non_empty[:5000]}),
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


def parse_flexible_date(val):
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        formatted = format_excel_serial_date(val)
        if formatted:
            val = formatted
        else:
            return None
    s = str(val).strip()
    if not s or s == "00000000" or s == "—":
        return None
    if re.match(r"^\d{8}$", s):
        try:
            dt = datetime.strptime(s, "%Y%m%d").date()
            if 1990 <= dt.year <= 2100:
                return dt
        except ValueError:
            return None
    slash_match = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})", s)
    if slash_match:
        m = int(slash_match.group(1))
        d = int(slash_match.group(2))
        y = int(slash_match.group(3))
        if y < 100:
            y += 2000
        if 1990 <= y <= 2100 and 1 <= m <= 12 and 1 <= d <= 31:
            try:
                return datetime(y, m, d).date()
            except ValueError:
                return None
    iso_match = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if iso_match:
        y = int(iso_match.group(1))
        m = int(iso_match.group(2))
        d = int(iso_match.group(3))
        if 1990 <= y <= 2100 and 1 <= m <= 12 and 1 <= d <= 31:
            try:
                return datetime(y, m, d).date()
            except ValueError:
                return None
    return None


def to_num(val):
    if val is None or val == "" or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
            return None
        return float(val)
    try:
        num = float(str(val).replace(",", "").strip())
        if math.isnan(num) or math.isinf(num):
            return None
        return num
    except ValueError:
        return None


def find_col_key(columns: list, patterns: list[str]):
    for pat in patterns:
        for col in columns:
            if re.search(pat, col["label"].strip().lower()):
                return col["key"]
    return None


def resolve_keys(columns: list) -> dict:
    return {
        "workCenterKey": find_col_key(columns, [r"^main\s*workctr$", r"work\s*ctr", r"workcenter", r"dept|department|category|group"]),
        "priorityKey": find_col_key(columns, [r"^priority$", r"priorit"]),
        "slaStatusKey": find_col_key(columns, [r"^sla\s*status$", r"sla\s*adherence"]),
        "status2Key": find_col_key(columns, [r"^status\s*2$", r"^status$", r"^user\s*status$"]),
        "ageingKey": find_col_key(columns, [r"^ageing$", r"^aging$"]),
        "plannerKey": find_col_key(columns, [r"^planner\s*group$", r"planner"]),
        "codingKey": find_col_key(columns, [r"^coding\s*code\s*txt$", r"coding", r"^notifictn\s*type$"]),
        "areaKey": find_col_key(columns, [r"^area$", r"region|site"]),
        "elapsedKey": find_col_key(columns, [r"^elapsed\s*to\s*closure$", r"elapsed", r"lead\s*time"]),
        "requestAgeKey": find_col_key(columns, [r"^request\s*age$", r"^prf\s*age$"]),
        "notifDateKey": find_col_key(columns, [r"^notif\.?\s*date$", r"created", r"^date$"]),
        "completnDateKey": find_col_key(columns, [r"^completn\s*date$", r"completion\s*date"]),
        "yearKey": find_col_key(columns, [r"^year$", r"^year2$"]),
        "monthKey": find_col_key(columns, [r"^month$"]),
        "notificationKey": find_col_key(columns, [r"^notification$", r"^id$"]),
        "descriptionKey": find_col_key(columns, [r"^description$", r"^description2$"]),
        "reportedByKey": find_col_key(columns, [r"^reported\s*by$"]),
        "createdByKey": find_col_key(columns, [r"^created\s*by$"]),
    }


def classify_outcome(row_cells: dict, keys: dict) -> tuple[bool, bool, bool]:
    st = str(row_cells.get(keys["status2Key"]) or "").strip().lower() if keys["status2Key"] else ""
    sla = str(row_cells.get(keys["slaStatusKey"]) or "").strip().lower() if keys["slaStatusKey"] else ""
    is_closed = ("closed" in st or "comp" in st or "done" in st) or bool(
        keys["completnDateKey"] and row_cells.get(keys["completnDateKey"])
    )
    is_overdue = "overdue" in sla or "breach" in sla or "late" in sla
    is_on_time = (not is_overdue) and ("on time" in sla or "met" in sla or "adher" in sla or "within" in sla)
    return is_closed, is_overdue, is_on_time


def build_pivot(
    rows: list,
    row_key: str,
    col_key: str,
    keys: dict,
    row_label: str,
    col_label: str,
    metric_mode: str = "count",
) -> dict:
    is_avg = metric_mode != "count"
    metric_label = "Count" if metric_mode == "count" else ("Avg Elapsed (d)" if metric_mode == "avgElapsed" else "Avg Request Age (d)")
    if not row_key or not rows:
        return {
            "rowFieldLabel": row_label,
            "colFieldLabel": col_label,
            "metricLabel": metric_label,
            "isAverageMetric": is_avg,
            "colValues": ["Total"],
            "rows": [],
            "colTotals": {"Total": 0},
            "grandTotal": 0,
        }

    col_freq = defaultdict(int)
    col_metric_sum = defaultdict(float)
    col_metric_cnt = defaultdict(int)
    grouped = {}
    grand_m_sum = 0.0
    grand_m_cnt = 0

    for r in rows:
        cells = r["cells"]
        rv_raw = cells.get(row_key)
        rv = str(rv_raw).strip() if rv_raw is not None and str(rv_raw).strip() != "" else "(Blank)"
        cv_raw = cells.get(col_key) if col_key else "Total"
        cv = str(cv_raw).strip() if cv_raw is not None and str(cv_raw).strip() != "" else "(Blank)"

        col_freq[cv] += 1
        if rv not in grouped:
            grouped[rv] = {
                "counts": defaultdict(int),
                "m_sum": defaultdict(float),
                "m_cnt": defaultdict(int),
                "row_m_sum": 0.0,
                "row_m_cnt": 0,
                "total": 0,
                "overdue": 0,
                "el_sum": 0.0,
                "el_cnt": 0,
            }
        g = grouped[rv]
        g["counts"][cv] += 1
        g["total"] += 1
        _, is_ov, _ = classify_outcome(cells, keys)
        if is_ov:
            g["overdue"] += 1

        el = to_num(cells.get(keys["elapsedKey"])) if keys["elapsedKey"] else None
        if el is not None:
            g["el_sum"] += el
            g["el_cnt"] += 1

        age_val = to_num(cells.get(keys["requestAgeKey"])) if keys["requestAgeKey"] else None
        m_val = el if metric_mode == "avgElapsed" else (age_val if metric_mode == "avgAge" else 1.0)
        if m_val is not None:
            g["m_sum"][cv] += m_val
            g["m_cnt"][cv] += 1
            g["row_m_sum"] += m_val
            g["row_m_cnt"] += 1
            col_metric_sum[cv] += m_val
            col_metric_cnt[cv] += 1
            grand_m_sum += m_val
            grand_m_cnt += 1

    sorted_cols = [
        k
        for k, _ in sorted(
            col_freq.items(),
            key=lambda x: (1 if x[0] == "(Blank)" else 0, -x[1], x[0]),
        )
    ]
    top_cols = sorted_cols[:7] if len(sorted_cols) > 8 else sorted_cols
    has_other_cols = len(sorted_cols) > 8
    col_values = [*top_cols, "Other Columns"] if has_other_cols else top_cols
    overflow_cols = set(sorted_cols[7:]) if has_other_cols else set()

    sorted_groups = sorted(grouped.items(), key=lambda x: (-x[1]["total"], x[0]))
    if len(sorted_groups) <= 40:
        top_groups = sorted_groups
    else:
        top_groups = sorted_groups[:39]
        other_g = {
            "counts": defaultdict(int),
            "m_sum": defaultdict(float),
            "m_cnt": defaultdict(int),
            "row_m_sum": 0.0,
            "row_m_cnt": 0,
            "total": 0,
            "overdue": 0,
            "el_sum": 0.0,
            "el_cnt": 0,
        }
        for _, g in sorted_groups[39:]:
            other_g["total"] += g["total"]
            other_g["overdue"] += g["overdue"]
            other_g["el_sum"] += g["el_sum"]
            other_g["el_cnt"] += g["el_cnt"]
            other_g["row_m_sum"] += g["row_m_sum"]
            other_g["row_m_cnt"] += g["row_m_cnt"]
            for ck, cnt in g["counts"].items():
                other_g["counts"][ck] += cnt
            for ck, ms in g["m_sum"].items():
                other_g["m_sum"][ck] += ms
            for ck, mc in g["m_cnt"].items():
                other_g["m_cnt"][ck] += mc
        top_groups.append((f"Other ({len(sorted_groups) - 39} groups)", other_g))

    grand_total = round(grand_m_sum / grand_m_cnt, 1) if (is_avg and grand_m_cnt) else (0 if is_avg else len(rows))
    col_totals = {cv: 0 for cv in col_values}
    pivot_rows = []

    for rv, g in top_groups:
        row_cells = {}
        for cv in col_values:
            if cv == "Other Columns":
                if is_avg:
                    ms = sum(g["m_sum"][oc] for oc in overflow_cols)
                    mc = sum(g["m_cnt"][oc] for oc in overflow_cols)
                    row_cells[cv] = round(ms / mc, 1) if mc else 0.0
                else:
                    row_cells[cv] = sum(g["counts"][oc] for oc in overflow_cols)
            elif is_avg:
                mc = g["m_cnt"][cv]
                row_cells[cv] = round(g["m_sum"][cv] / mc, 1) if mc else 0.0
            else:
                row_cells[cv] = g["counts"][cv]
                col_totals[cv] += row_cells[cv]

        row_total_val = round(g["row_m_sum"] / g["row_m_cnt"], 1) if (is_avg and g["row_m_cnt"]) else (0 if is_avg else g["total"])
        pivot_rows.append(
            {
                "rowValue": rv,
                "cells": row_cells,
                "total": row_total_val,
                "sharePct": round((g["total"] / len(rows)) * 100, 1) if rows else 0.0,
                "overdueCount": g["overdue"],
                "overdueRate": round((g["overdue"] / g["total"]) * 100, 1) if g["total"] else 0.0,
                "avgElapsed": round(g["el_sum"] / g["el_cnt"], 1) if g["el_cnt"] else 0.0,
            }
        )

    if is_avg:
        for cv in col_values:
            if cv == "Other Columns":
                ms = sum(col_metric_sum[oc] for oc in overflow_cols)
                mc = sum(col_metric_cnt[oc] for oc in overflow_cols)
                col_totals[cv] = round(ms / mc, 1) if mc else 0.0
            else:
                mc = col_metric_cnt[cv]
                col_totals[cv] = round(col_metric_sum[cv] / mc, 1) if mc else 0.0

    return {
        "rowFieldLabel": row_label,
        "colFieldLabel": col_label,
        "metricLabel": metric_label,
        "isAverageMetric": is_avg,
        "colValues": col_values,
        "rows": pivot_rows,
        "colTotals": col_totals,
        "grandTotal": grand_total,
    }


def build_bar_series(rows: list, group_key: str, keys: dict) -> list:
    if not group_key:
        return []
    grouped = {}
    for r in rows:
        cells = r["cells"]
        raw = cells.get(group_key)
        name = str(raw).strip() if raw is not None and str(raw).strip() != "" else "(Blank)"
        if name not in grouped:
            grouped[name] = {"total": 0, "onTime": 0, "overdue": 0, "other": 0, "el_sum": 0.0, "el_cnt": 0}
        rec = grouped[name]
        rec["total"] += 1
        _, is_ov, is_on = classify_outcome(cells, keys)
        if is_ov:
            rec["overdue"] += 1
        elif is_on:
            rec["onTime"] += 1
        else:
            rec["other"] += 1
        el = to_num(cells.get(keys["elapsedKey"])) if keys["elapsedKey"] else None
        if el is not None:
            rec["el_sum"] += el
            rec["el_cnt"] += 1

    out = []
    for name, rec in sorted(grouped.items(), key=lambda x: -x[1]["total"])[:12]:
        denom = rec["onTime"] + rec["overdue"]
        out.append(
            {
                "name": name,
                "total": rec["total"],
                "onTime": rec["onTime"],
                "overdue": rec["overdue"],
                "other": rec["other"],
                "avgElapsed": round(rec["el_sum"] / rec["el_cnt"], 1) if rec["el_cnt"] else 0.0,
                "compliancePct": round((rec["onTime"] / denom) * 100, 1) if denom else 0.0,
            }
        )
    return out


def compute_analytics_from_data(columns: list, all_rows: list, year_filter: str = "ALL") -> dict:
    keys = resolve_keys(columns)

    years = set()
    for r in all_rows:
        yr = None
        if keys["notifDateKey"]:
            dt = parse_flexible_date(r["cells"].get(keys["notifDateKey"]))
            if dt:
                yr = str(dt.year)
        if not yr and keys["yearKey"] and r["cells"].get(keys["yearKey"]):
            yr = str(r["cells"][keys["yearKey"]]).strip()
        if yr and re.match(r"^\d{4}$", yr):
            years.add(yr)
    available_years = sorted(years, reverse=True)

    if year_filter == "ALL":
        rows = all_rows
    else:
        rows = []
        for r in all_rows:
            matched_yr = None
            if keys["notifDateKey"]:
                dt = parse_flexible_date(r["cells"].get(keys["notifDateKey"]))
                if dt:
                    matched_yr = str(dt.year)
            if not matched_yr and keys["yearKey"] and r["cells"].get(keys["yearKey"]):
                matched_yr = str(r["cells"][keys["yearKey"]]).strip()
            if matched_yr == year_filter:
                rows.append(r)

    closed_cnt = 0
    overdue_cnt = 0
    on_time_cnt = 0
    el_sum, el_cnt = 0.0, 0
    age_sum, age_cnt = 0.0, 0

    daily = {}
    monthly = {}
    weekly = {}

    for r in rows:
        cells = r["cells"]
        is_closed, is_ov, is_on = classify_outcome(cells, keys)
        if is_closed:
            closed_cnt += 1
        if is_ov:
            overdue_cnt += 1
        elif is_on:
            on_time_cnt += 1

        el = to_num(cells.get(keys["elapsedKey"])) if keys["elapsedKey"] else None
        if el is not None:
            el_sum += el
            el_cnt += 1

        age = to_num(cells.get(keys["requestAgeKey"])) if keys["requestAgeKey"] else None
        if age is not None:
            age_sum += age
            age_cnt += 1

        dt = parse_flexible_date(cells.get(keys["notifDateKey"])) if keys["notifDateKey"] else None
        if not dt and keys["completnDateKey"]:
            dt = parse_flexible_date(cells.get(keys["completnDateKey"]))
        if not dt and keys["yearKey"] and keys["monthKey"]:
            yv = to_num(cells.get(keys["yearKey"]))
            mv = to_num(cells.get(keys["monthKey"]))
            if yv and mv and 1900 <= int(yv) <= 2100 and 1 <= int(mv) <= 12:
                dt = datetime(int(yv), int(mv), 1).date()

        if dt:
            d_key = dt.strftime("%Y-%m-%d")
            d_label = f"{dt.strftime('%b')} {dt.day}"
            if d_key not in daily:
                daily[d_key] = {"label": d_label, "total": 0, "closed": 0, "overdue": 0, "onTime": 0, "el_sum": 0.0, "el_cnt": 0}
            de = daily[d_key]
            de["total"] += 1
            if is_closed:
                de["closed"] += 1
            if is_ov:
                de["overdue"] += 1
            elif is_on:
                de["onTime"] += 1
            if el is not None:
                de["el_sum"] += el
                de["el_cnt"] += 1

            m_key = f"{dt.year}-{dt.month:02d}"
            m_label = dt.strftime("%b %Y")
            if m_key not in monthly:
                monthly[m_key] = {"label": m_label, "total": 0, "closed": 0, "overdue": 0, "onTime": 0, "el_sum": 0.0, "el_cnt": 0}
            me = monthly[m_key]
            me["total"] += 1
            if is_closed:
                me["closed"] += 1
            if is_ov:
                me["overdue"] += 1
            elif is_on:
                me["onTime"] += 1
            if el is not None:
                me["el_sum"] += el
                me["el_cnt"] += 1

            iso_yr, iso_wk, _ = dt.isocalendar()
            w_key = f"{iso_yr}-W{iso_wk:02d}"
            monday = dt - timedelta(days=dt.weekday())
            w_label = f"W{iso_wk:02d} ({monday.strftime('%b')} {monday.day})"
            if w_key not in weekly:
                weekly[w_key] = {"label": w_label, "total": 0, "closed": 0, "overdue": 0, "onTime": 0, "el_sum": 0.0, "el_cnt": 0}
            we = weekly[w_key]
            we["total"] += 1
            if is_closed:
                we["closed"] += 1
            if is_ov:
                we["overdue"] += 1
            elif is_on:
                we["onTime"] += 1
            if el is not None:
                we["el_sum"] += el
                we["el_cnt"] += 1

    def finalize_series(bucket: dict) -> list:
        out = []
        for k in sorted(bucket.keys()):
            v = bucket[k]
            denom = v["onTime"] + v["overdue"]
            out.append(
                {
                    "key": k,
                    "label": v["label"],
                    "total": v["total"],
                    "closed": v["closed"],
                    "overdue": v["overdue"],
                    "onTime": v["onTime"],
                    "slaCompliancePct": round((v["onTime"] / denom) * 100, 1) if denom else 0.0,
                    "avgElapsed": round(v["el_sum"] / v["el_cnt"], 1) if v["el_cnt"] else 0.0,
                }
            )
        return out

    sla_denom = on_time_cnt + overdue_cnt
    return {
        "totalRows": len(all_rows),
        "filteredRows": len(rows),
        "closedCount": closed_cnt,
        "openCount": len(rows) - closed_cnt,
        "overdueCount": overdue_cnt,
        "onTimeCount": on_time_cnt,
        "slaCompliancePct": round((on_time_cnt / sla_denom) * 100, 1) if sla_denom else 0.0,
        "avgElapsedDays": round(el_sum / el_cnt, 1) if el_cnt else 0.0,
        "avgRequestAge": round(age_sum / age_cnt, 1) if age_cnt else 0.0,
        "availableYears": available_years,
        "dailySeries": finalize_series(daily),
        "monthlySeries": finalize_series(monthly),
        "weeklySeries": finalize_series(weekly),
        "workCenterBars": build_bar_series(rows, keys["workCenterKey"], keys),
        "priorityBars": build_bar_series(rows, keys["priorityKey"], keys),
        "ageingBars": build_bar_series(rows, keys["ageingKey"], keys),
        "workCenterPivot": build_pivot(rows, keys["workCenterKey"], keys["slaStatusKey"], keys, "Main WorkCtr", "SLA Status"),
        "prioritySlaPivot": build_pivot(rows, keys["priorityKey"], keys["slaStatusKey"], keys, "Priority", "SLA Status"),
        "priorityAgeingPivot": build_pivot(rows, keys["priorityKey"], keys["ageingKey"], keys, "Priority", "Ageing"),
        "plannerCodingPivot": build_pivot(rows, keys["plannerKey"], keys["codingKey"], keys, "Planner group", "Coding code txt"),
    }


def compute_analytics(batch_record, year_filter: str = "ALL") -> dict:
    columns = json.loads(batch_record["columns_json"])
    all_rows = deserialize_rows(batch_record)
    return compute_analytics_from_data(columns, all_rows, year_filter=year_filter)


def extract_filter_options(columns: list, rows: list) -> dict:
    keys = resolve_keys(columns)
    areas, wcs, prios, slas, statuses, creators = set(), set(), set(), set(), set(), set()
    for r in rows:
        cells = r["cells"]
        if keys["areaKey"] and cells.get(keys["areaKey"]):
            areas.add(str(cells[keys["areaKey"]]))
        if keys["workCenterKey"] and cells.get(keys["workCenterKey"]):
            wcs.add(str(cells[keys["workCenterKey"]]))
        if keys["priorityKey"] and cells.get(keys["priorityKey"]):
            prios.add(str(cells[keys["priorityKey"]]))
        if keys["slaStatusKey"] and cells.get(keys["slaStatusKey"]):
            slas.add(str(cells[keys["slaStatusKey"]]))
        if keys["status2Key"] and cells.get(keys["status2Key"]):
            statuses.add(str(cells[keys["status2Key"]]))
        if keys["createdByKey"] and cells.get(keys["createdByKey"]):
            creators.add(str(cells[keys["createdByKey"]]))
    return {
        "areas": sorted(areas),
        "workCenters": sorted(wcs),
        "priorities": sorted(prios),
        "slaStatuses": sorted(slas),
        "statuses": sorted(statuses),
        "createdByList": sorted(creators)[:150],
    }


def apply_filters_and_sort(columns: list, rows: list, args) -> tuple[list, str]:
    keys = resolve_keys(columns)
    q = (args.get("q") or "").strip().lower()
    area = (args.get("area") or "ALL").strip()
    workctr = (args.get("workctr") or "ALL").strip()
    priority = (args.get("priority") or "ALL").strip()
    status2 = (args.get("status2") or "ALL").strip()
    sla = (args.get("sla") or "ALL").strip()
    created_by = (args.get("created_by") or "ALL").strip()

    parts = []
    if area != "ALL":
        parts.append(f"Area={area}")
    if workctr != "ALL":
        parts.append(f"WorkCtr={workctr}")
    if priority != "ALL":
        parts.append(f"Priority={priority}")
    if status2 != "ALL":
        parts.append(f"Status={status2}")
    if sla != "ALL":
        parts.append(f"SLA={sla}")
    if created_by != "ALL":
        parts.append(f"CreatedBy={created_by}")
    if q:
        parts.append(f'Search="{q}"')

    if not parts:
        matched = rows
    else:
        matched = []
        for r in rows:
            cells = r["cells"]
            if area != "ALL" and keys["areaKey"] and str(cells.get(keys["areaKey"]) or "") != area:
                continue
            if workctr != "ALL" and keys["workCenterKey"] and str(cells.get(keys["workCenterKey"]) or "") != workctr:
                continue
            if priority != "ALL" and keys["priorityKey"] and str(cells.get(keys["priorityKey"]) or "") != priority:
                continue
            if created_by != "ALL" and keys["createdByKey"] and str(cells.get(keys["createdByKey"]) or "") != created_by:
                continue
            if sla != "ALL" and keys["slaStatusKey"] and str(cells.get(keys["slaStatusKey"]) or "").upper() != sla.upper():
                continue
            if status2 != "ALL" and keys["status2Key"] and str(cells.get(keys["status2Key"]) or "").lower() != status2.lower():
                continue
            if q:
                if not any(v is not None and q in str(v).lower() for v in cells.values()):
                    continue
            matched.append(r)

    sort1 = (args.get("sort1") or "ROW_INDEX").strip()
    dir1 = (args.get("dir1") or "asc").strip().lower()
    sort2 = (args.get("sort2") or "NONE").strip()
    dir2 = (args.get("dir2") or "asc").strip().lower()

    if sort1 == "ROW_INDEX" and dir1 == "asc" and sort2 == "NONE":
        return matched, " · ".join(parts)

    col_map = {c["key"]: c for c in columns}

    def sort_key_fn(key_name: str, descending: bool):
        meta = col_map.get(key_name)
        def extractor(row):
            if key_name == "ROW_INDEX":
                val = row["rowIndex"]
                return (0, -val if descending else val)
            raw = row["cells"].get(key_name)
            is_empty = raw is None or str(raw).strip() == ""
            if is_empty:
                return (1, 0)
            if meta and meta.get("isDate"):
                dt = parse_flexible_date(raw)
                if dt:
                    ord_val = dt.toordinal()
                    return (0, -ord_val if descending else ord_val)
            if (meta and meta.get("isNumeric")) or isinstance(raw, (int, float)):
                num = to_num(raw)
                if num is not None:
                    return (0, -num if descending else num)
            s = str(raw).lower()
            return (0, tuple(-ord(ch) for ch in s[:24]) if descending else s)
        return extractor

    sorted_rows = list(matched)
    sorted_rows.sort(key=lambda r: r["rowIndex"])
    if sort2 != "NONE":
        sorted_rows.sort(key=sort_key_fn(sort2, dir2 == "desc"))
    sorted_rows.sort(key=sort_key_fn(sort1, dir1 == "desc"))

    summary_parts = list(parts)
    if sort1 != "ROW_INDEX" or dir1 != "asc":
        label1 = col_map.get(sort1, {}).get("label", sort1)
        summary_parts.append(f"Sort={label1} ({dir1.upper()})")

    return sorted_rows, " · ".join(summary_parts)


def compute_batch_diff_data(base_rec, targ_rec) -> dict:
    base_cols = json.loads(base_rec["columns_json"])
    targ_cols = json.loads(targ_rec["columns_json"])
    base_rows = deserialize_rows(base_rec)
    targ_rows = deserialize_rows(targ_rec)

    base_an = compute_analytics_from_data(base_cols, base_rows, "ALL")
    targ_an = compute_analytics_from_data(targ_cols, targ_rows, "ALL")

    base_keys = resolve_keys(base_cols)
    targ_keys = resolve_keys(targ_cols)

    has_notif = bool(base_keys["notificationKey"] and targ_keys["notificationKey"])
    added = removed = newly_closed = newly_overdue = unchanged = 0
    if has_notif:
        base_map = {}
        for r in base_rows:
            nid = str(r["cells"].get(base_keys["notificationKey"]) or "").strip()
            if not nid:
                continue
            is_c, is_ov, _ = classify_outcome(r["cells"], base_keys)
            base_map[nid] = (is_c, is_ov)
        seen = set()
        for r in targ_rows:
            nid = str(r["cells"].get(targ_keys["notificationKey"]) or "").strip()
            if not nid:
                continue
            seen.add(nid)
            is_c, is_ov, _ = classify_outcome(r["cells"], targ_keys)
            prev = base_map.get(nid)
            if prev is None:
                added += 1
            else:
                if not prev[0] and is_c:
                    newly_closed += 1
                if not prev[1] and is_ov:
                    newly_overdue += 1
                if prev[0] == is_c and prev[1] == is_ov:
                    unchanged += 1
        removed = sum(1 for nid in base_map if nid not in seen)

    base_wc = {w["name"]: w for w in base_an["workCenterBars"]}
    targ_wc = {w["name"]: w for w in targ_an["workCenterBars"]}
    wc_names = sorted(
        set(base_wc.keys()) | set(targ_wc.keys()),
        key=lambda n: max((targ_wc.get(n) or {}).get("total", 0), (base_wc.get(n) or {}).get("total", 0)),
        reverse=True,
    )[:12]

    wc_diffs = []
    for name in wc_names:
        b = base_wc.get(name, {})
        t = targ_wc.get(name, {})
        bt, tt = b.get("total", 0), t.get("total", 0)
        bo, to = b.get("overdue", 0), t.get("overdue", 0)
        bc, tc = b.get("compliancePct", 0.0), t.get("compliancePct", 0.0)
        wc_diffs.append({
            "name": name,
            "baselineTotal": bt,
            "targetTotal": tt,
            "deltaTotal": tt - bt,
            "baselineOverdue": bo,
            "targetOverdue": to,
            "deltaOverdue": to - bo,
            "baselineCompliancePct": bc,
            "targetCompliancePct": tc,
            "deltaCompliancePct": round(tc - bc, 1),
        })

    return {
        "baselineFileName": base_rec["file_name"],
        "targetFileName": targ_rec["file_name"],
        "baselineTotal": base_an["totalRows"],
        "targetTotal": targ_an["totalRows"],
        "deltaTotal": targ_an["totalRows"] - base_an["totalRows"],
        "baselineClosed": base_an["closedCount"],
        "targetClosed": targ_an["closedCount"],
        "deltaClosed": targ_an["closedCount"] - base_an["closedCount"],
        "baselineOpen": base_an["openCount"],
        "targetOpen": targ_an["openCount"],
        "deltaOpen": targ_an["openCount"] - base_an["openCount"],
        "baselineOverdue": base_an["overdueCount"],
        "targetOverdue": targ_an["overdueCount"],
        "deltaOverdue": targ_an["overdueCount"] - base_an["overdueCount"],
        "baselineCompliancePct": base_an["slaCompliancePct"],
        "targetCompliancePct": targ_an["slaCompliancePct"],
        "deltaCompliancePct": round(targ_an["slaCompliancePct"] - base_an["slaCompliancePct"], 1),
        "hasNotificationIds": has_notif,
        "addedNotifications": added,
        "removedNotifications": removed,
        "newlyClosedCount": newly_closed,
        "newlyOverdueCount": newly_overdue,
        "unchangedCount": unchanged,
        "workCenterDiffs": wc_diffs,
    }


def serialize_batch_meta(record, include_summary: bool = False) -> dict:
    cols = json.loads(record["columns_json"])
    item = {
        "id": str(record["id"]),
        "fileName": record["file_name"],
        "sheetName": record["sheet_name"],
        "uploadedAt": record["uploaded_at"],
        "rowCount": record["row_count"],
        "columnCount": record["column_count"],
        "columns": cols,
    }
    if include_summary:
        an = compute_analytics(record, "ALL")
        item["summary"] = {
            "totalRows": an["totalRows"],
            "closedCount": an["closedCount"],
            "openCount": an["openCount"],
            "onTimeCount": an["onTimeCount"],
            "overdueCount": an["overdueCount"],
            "slaCompliancePct": an["slaCompliancePct"],
            "avgElapsedDays": an["avgElapsedDays"],
            "avgRequestAge": an["avgRequestAge"],
        }
    return item


# ---------------------------------------------------------------------------
# Page Routes (serve unified shell with initial section)
# ---------------------------------------------------------------------------

@app.route("/")
@app.route("/workspace")
def page_workspace():
    return render_template("index.html", initial_section="workspace")


@app.route("/history")
def page_history():
    return render_template("index.html", initial_section="history")


@app.route("/manual")
def page_manual():
    return render_template("index.html", initial_section="manual")


@app.route("/profile")
def page_profile():
    return render_template("index.html", initial_section="profile")


# ---------------------------------------------------------------------------
# Batch & Analytics API
# ---------------------------------------------------------------------------

@app.route("/api/upload", methods=["POST"])
def api_upload():
    init_db()
    if "file" not in request.files:
        return jsonify({"error": "No file part found in request."}), 400
    f = request.files["file"]
    if not f or not f.filename:
        return jsonify({"error": "Please choose an Excel (.xlsx/.xlsm/.xls) or CSV file."}), 400

    try:
        parsed = parse_uploaded_file(f)
    except ValueError as err:
        return jsonify({"error": str(err)}), 400
    except Exception as err:
        return jsonify({"error": f"Unable to parse spreadsheet file: {err}"}), 400

    uploaded_at = datetime.now(timezone.utc).isoformat()
    cols_json = json.dumps(parsed["columns"])
    rows_json, rows_blob = serialize_rows(parsed["rows"])

    with get_db() as conn:
        conn.execute(
            """
            DELETE FROM report_batches
            WHERE LOWER(TRIM(file_name)) = LOWER(TRIM(?))
              AND LOWER(TRIM(sheet_name)) = LOWER(TRIM(?))
              AND row_count = ?
            """,
            (parsed["fileName"], parsed["sheetName"], parsed["rowCount"]),
        )
        cur = conn.execute(
            """
            INSERT INTO report_batches (file_name, sheet_name, uploaded_at, row_count, column_count, columns_json, rows_json, rows_blob)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                parsed["fileName"],
                parsed["sheetName"],
                uploaded_at,
                parsed["rowCount"],
                parsed["columnCount"],
                cols_json,
                rows_json,
                rows_blob,
            ),
        )
        batch_id = cur.lastrowid

    analytics = compute_analytics_from_data(parsed["columns"], parsed["rows"], "ALL")
    return jsonify({
        "batch": {
            "id": str(batch_id),
            "fileName": parsed["fileName"],
            "sheetName": parsed["sheetName"],
            "uploadedAt": uploaded_at,
            "rowCount": parsed["rowCount"],
            "columnCount": parsed["columnCount"],
            "columns": parsed["columns"],
        },
        "analytics": analytics,
    }), 201


@app.route("/api/batches", methods=["GET"])
def api_batches():
    init_db()
    include_summary = request.args.get("summary") == "1"
    with get_db() as conn:
        records = conn.execute("SELECT * FROM report_batches ORDER BY id DESC").fetchall()

    seen_sigs = set()
    out = []
    for r in records:
        sig = (r["file_name"].strip().lower(), r["sheet_name"].strip().lower(), r["row_count"])
        if sig in seen_sigs:
            continue
        seen_sigs.add(sig)
        out.append(serialize_batch_meta(r, include_summary=include_summary))
    return jsonify(out)


@app.route("/api/batches/<int:batch_id>", methods=["GET"])
def api_batch_detail(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404
    year_filter = (request.args.get("year") or "ALL").strip()
    meta = serialize_batch_meta(rec, include_summary=False)
    analytics = compute_analytics(rec, year_filter=year_filter)
    return jsonify({"batch": meta, "analytics": analytics})


@app.route("/api/batches/<int:batch_id>", methods=["DELETE"])
def api_delete_batch(batch_id: int):
    init_db()
    with get_db() as conn:
        conn.execute("DELETE FROM report_batches WHERE id = ?", (batch_id,))
    return jsonify({"deleted": str(batch_id)})


@app.route("/api/batches/<int:batch_id>/rows", methods=["GET"])
def api_batch_rows(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404

    all_rows = deserialize_rows(rec)
    columns = json.loads(rec["columns_json"])

    category = (request.args.get("category") or "all").strip()
    page = max(1, int(request.args.get("page") or 1))
    page_size = min(2000, max(50, int(request.args.get("page_size") or 500)))

    filtered, filter_summary = apply_filters_and_sort(columns, all_rows, request.args)
    filter_options = extract_filter_options(columns, all_rows)

    total_filtered = len(filtered)
    total_pages = max(1, (total_filtered + page_size - 1) // page_size)
    if page > total_pages:
        page = total_pages
    start = (page - 1) * page_size
    end = start + page_size
    page_rows = filtered[start:end]

    visible_cols = columns if category == "all" else [c for c in columns if c["category"] == category]

    return jsonify({
        "batchId": str(batch_id),
        "totalRows": len(all_rows),
        "filteredRows": total_filtered,
        "filterSummary": filter_summary,
        "filterOptions": filter_options,
        "page": page,
        "pageSize": page_size,
        "totalPages": total_pages,
        "columns": visible_cols,
        "allColumns": columns,
        "rows": page_rows,
    })


@app.route("/api/batches/<int:batch_id>/analytics", methods=["GET"])
def api_batch_analytics(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404
    year_filter = (request.args.get("year") or "ALL").strip()
    return jsonify(compute_analytics(rec, year_filter=year_filter))


@app.route("/api/batches/<int:batch_id>/custom-pivot", methods=["GET"])
def api_custom_pivot(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404

    columns = json.loads(rec["columns_json"])
    rows = deserialize_rows(rec)
    keys = resolve_keys(columns)
    row_key = request.args.get("rowKey") or keys["workCenterKey"] or (columns[0]["key"] if columns else "")
    col_key = request.args.get("colKey") or keys["slaStatusKey"] or (columns[1]["key"] if len(columns) > 1 else "")
    metric = request.args.get("metric") or "count"
    col_labels = {c["key"]: c["label"] for c in columns}
    return jsonify(
        build_pivot(
            rows,
            row_key,
            col_key,
            keys,
            col_labels.get(row_key, row_key),
            col_labels.get(col_key, col_key),
            metric_mode=metric,
        )
    )


@app.route("/api/batches/diff", methods=["GET"])
def api_batches_diff():
    init_db()
    base_id = request.args.get("base", type=int)
    target_id = request.args.get("target", type=int)
    if not base_id or not target_id:
        return jsonify({"error": "Both base and target batch IDs are required."}), 400

    with get_db() as conn:
        base_rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (base_id,)).fetchone()
        targ_rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (target_id,)).fetchone()
    if not base_rec or not targ_rec:
        return jsonify({"error": "Selected batch not found."}), 404

    return jsonify(compute_batch_diff_data(base_rec, targ_rec))


def _append_pivot_sheet_rows(rows_out: list, pivot: dict):
    rows_out.append([f"Pivot: {pivot['rowFieldLabel']} × {pivot['colFieldLabel']} ({pivot['metricLabel']})"])
    rows_out.append([pivot["rowFieldLabel"], *pivot["colValues"], "Row Total", "% of Total", "Overdue %"])
    for r in pivot["rows"]:
        rows_out.append([
            r["rowValue"],
            *[r["cells"].get(cv, 0) for cv in pivot["colValues"]],
            r["total"],
            f"{r['sharePct']}%",
            f"{r['overdueRate']}%",
        ])
    rows_out.append([
        "Grand Total",
        *[pivot["colTotals"].get(cv, 0) for cv in pivot["colValues"]],
        pivot["grandTotal"],
        "100.0%",
        "",
    ])


@app.route("/api/batches/<int:batch_id>/export/excel", methods=["GET"])
def api_export_excel(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404

    if not HAS_OPENPYXL:
        return jsonify({"error": "Install openpyxl (`pip install -r requirements.txt`) for Excel export."}), 500

    columns = json.loads(rec["columns_json"])
    all_rows = deserialize_rows(rec)
    rows, filter_summary = apply_filters_and_sort(columns, all_rows, request.args)
    analytics = compute_analytics_from_data(columns, rows, year_filter="ALL")

    wb = Workbook(write_only=True)

    ws_summary = wb.create_sheet("Monthly Report Data")
    summary_rows = [
        ["LedgerGrid Operations — Filtered Report Data" if filter_summary else "LedgerGrid Operations — Monthly Report Data"],
        ["Source File", rec["file_name"], "Sheet", rec["sheet_name"], "Uploaded At", rec["uploaded_at"]],
        *( [["Active Filter Scope", filter_summary]] if filter_summary else [] ),
        ["Items", analytics["totalRows"], "Closed", analytics["closedCount"], "Open Backlog", analytics["openCount"]],
        ["On Time SLA", analytics["onTimeCount"], "Overdue SLA", analytics["overdueCount"], "SLA Compliance %", analytics["slaCompliancePct"]],
        ["Avg Elapsed to Closure (days)", analytics["avgElapsedDays"], "Avg Request Age (days)", analytics["avgRequestAge"]],
        [],
    ]
    _append_pivot_sheet_rows(summary_rows, analytics["workCenterPivot"])
    summary_rows.append([])
    _append_pivot_sheet_rows(summary_rows, analytics["prioritySlaPivot"])
    summary_rows.append([])
    _append_pivot_sheet_rows(summary_rows, analytics["priorityAgeingPivot"])
    for sr in summary_rows:
        ws_summary.append(sr)

    ws_trends = wb.create_sheet("Weekly & Monthly Trends")
    ws_trends.append(["Monthly Trend Breakdown"])
    ws_trends.append(["Period Key", "Month", "Total Intake", "Closed", "On Time", "Overdue", "SLA Compliance %", "Avg Elapsed (d)"])
    for m in analytics["monthlySeries"]:
        ws_trends.append([m["key"], m["label"], m["total"], m["closed"], m["onTime"], m["overdue"], m["slaCompliancePct"], m["avgElapsed"]])
    ws_trends.append([])
    ws_trends.append(["Weekly Trend Breakdown (ISO Week)"])
    ws_trends.append(["Week Key", "Week Label", "Total Intake", "Closed", "On Time", "Overdue", "SLA Compliance %", "Avg Elapsed (d)"])
    for w in analytics["weeklySeries"]:
        ws_trends.append([w["key"], w["label"], w["total"], w["closed"], w["onTime"], w["overdue"], w["slaCompliancePct"], w["avgElapsed"]])

    ws_raw = wb.create_sheet("Raw Data")
    ws_raw.append([c["label"] for c in columns])
    col_keys = [c["key"] for c in columns]
    for r in rows:
        ws_raw.append([r["cells"].get(k) if r["cells"].get(k) is not None else "" for k in col_keys])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    safe_base = re.sub(r"\.[^.]+$", "", rec["file_name"])
    suffix = "Filtered_Report" if filter_summary else "Converted_Report"
    return send_file(
        output,
        as_attachment=True,
        download_name=f"{safe_base}_{suffix}.xlsx",
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.route("/api/batches/<int:batch_id>/export/pdf", methods=["GET"])
def api_export_pdf(batch_id: int):
    init_db()
    with get_db() as conn:
        rec = conn.execute("SELECT * FROM report_batches WHERE id = ?", (batch_id,)).fetchone()
    if not rec:
        return jsonify({"error": "Batch not found."}), 404
    if not HAS_REPORTLAB:
        return jsonify({"error": "Install reportlab (`pip install reportlab`) for server-side PDF export."}), 500

    columns = json.loads(rec["columns_json"])
    all_rows = deserialize_rows(rec)
    rows, filter_summary = apply_filters_and_sort(columns, all_rows, request.args)
    analytics = compute_analytics_from_data(columns, rows, year_filter="ALL")
    keys = resolve_keys(columns)

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), leftMargin=32, rightMargin=32, topMargin=32, bottomMargin=32)
    styles = getSampleStyleSheet()
    title_text = (
        f"LedgerGrid Filtered Report — {rec['file_name']}"
        if filter_summary
        else f"LedgerGrid Operations Report — {rec['file_name']}"
    )
    scope_line = f" | Scope: {filter_summary}" if filter_summary else ""
    elements = [
        Paragraph(f"<b>{title_text}</b>", styles["Title"]),
        Paragraph(
            f"Sheet: {rec['sheet_name']} | Items: {len(rows):,} | Columns: {rec['column_count']}{scope_line} | Generated: {datetime.now().strftime('%Y-%m-%d %H:%M')}",
            styles["Normal"],
        ),
        Spacer(1, 14),
    ]

    kpi_table = Table([
        ["Items", "Closed Orders", "Open Backlog", "On Time SLA", "Overdue SLA", "SLA Compliance", "Avg Elapsed (d)"],
        [
            f"{analytics['totalRows']:,}",
            f"{analytics['closedCount']:,}",
            f"{analytics['openCount']:,}",
            f"{analytics['onTimeCount']:,}",
            f"{analytics['overdueCount']:,}",
            f"{analytics['slaCompliancePct']}%",
            f"{analytics['avgElapsedDays']} d",
        ],
    ])
    kpi_table.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#09090B")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D4D4D8")),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("PADDING", (0, 0), (-1, -1), 6),
        ])
    )
    elements.append(kpi_table)
    elements.append(Spacer(1, 16))

    wc = analytics["workCenterPivot"]
    if wc["rows"]:
        elements.append(Paragraph("<b>Pivot Summary — Main WorkCtr × SLA Status</b>", styles["Heading3"]))
        wc_data = [[wc["rowFieldLabel"], *wc["colValues"], "Row Total", "% of Total", "Overdue %"]]
        for pr in wc["rows"]:
            wc_data.append([
                pr["rowValue"],
                *[f"{pr['cells'].get(cv, 0):,}" for cv in wc["colValues"]],
                f"{pr['total']:,}",
                f"{pr['sharePct']}%",
                f"{pr['overdueRate']}%",
            ])
        wc_data.append([
            "Grand Total",
            *[f"{wc['colTotals'].get(cv, 0):,}" for cv in wc["colValues"]],
            f"{wc['grandTotal']:,}",
            "100.0%",
            "—",
        ])
        wc_tbl = Table(wc_data)
        wc_tbl.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#18181B")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F4F4F5")),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D4D4D8")),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("PADDING", (0, 0), (-1, -1), 4),
            ])
        )
        elements.append(wc_tbl)
        elements.append(Spacer(1, 16))

    if analytics["monthlySeries"]:
        elements.append(Paragraph("<b>Monthly Trend Summary (Latest Periods)</b>", styles["Heading3"]))
        m_data = [["Month", "Total Intake", "Closed", "On Time", "Overdue", "SLA Compliance %", "Avg Elapsed (d)"]]
        for m in analytics["monthlySeries"][-18:]:
            m_data.append([
                m["label"],
                f"{m['total']:,}",
                f"{m['closed']:,}",
                f"{m['onTime']:,}",
                f"{m['overdue']:,}",
                f"{m['slaCompliancePct']}%",
                str(m["avgElapsed"]),
            ])
        m_tbl = Table(m_data)
        m_tbl.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#27272A")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D4D4D8")),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("PADDING", (0, 0), (-1, -1), 4),
            ])
        )
        elements.append(m_tbl)

    elements.append(PageBreak())
    preview_count = min(120, len(rows))
    elements.append(Paragraph(f"<b>Work Order Records (First {preview_count} of {len(rows):,} Items)</b>", styles["Heading3"]))
    preview_cols = [
        (keys["notificationKey"] or (columns[0]["key"] if columns else None), "Notification"),
        (keys["areaKey"], "Area"),
        (keys["workCenterKey"], "WorkCtr"),
        (keys["priorityKey"], "Priority"),
        (keys["status2Key"], "Status 2"),
        (keys["slaStatusKey"], "SLA Status"),
        (keys["elapsedKey"], "Elapsed"),
        (keys["notifDateKey"], "Notif.date"),
        (keys["descriptionKey"], "Description"),
    ]
    preview_cols = [(k, lbl) for k, lbl in preview_cols if k]
    rec_data = [[lbl for _, lbl in preview_cols]]
    for r in rows[:120]:
        rec_data.append([str(r["cells"].get(k) if r["cells"].get(k) is not None else "—")[:48] for k, _ in preview_cols])
    rec_tbl = Table(rec_data, repeatRows=1)
    rec_tbl.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#09090B")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E4E4E7")),
            ("FONTSIZE", (0, 0), (-1, -1), 7),
            ("PADDING", (0, 0), (-1, -1), 3),
        ])
    )
    elements.append(rec_tbl)

    doc.build(elements)
    buffer.seek(0)
    safe_base = re.sub(r"\.[^.]+$", "", rec["file_name"])
    suffix = "Filtered_Report" if filter_summary else "Monthly_Report"
    return send_file(
        buffer,
        as_attachment=True,
        download_name=f"{safe_base}_{suffix}.pdf",
        mimetype="application/pdf",
    )


# ---------------------------------------------------------------------------
# Profile & Personal Files API
# ---------------------------------------------------------------------------

@app.route("/api/profile", methods=["GET", "POST"])
def api_profile():
    init_db()
    if request.method == "GET":
        with get_db() as conn:
            row = conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone()
        if not row:
            return jsonify({
                "id": "primary_user",
                "fullName": "",
                "role": "",
                "department": "",
                "employeeId": "",
                "email": "",
                "phone": "",
                "notes": "",
                "photoDataUrl": "",
                "updatedAt": "",
            })
        return jsonify({
            "id": "primary_user",
            "fullName": row["full_name"],
            "role": row["role"],
            "department": row["department"],
            "employeeId": row["employee_id"],
            "email": row["email"],
            "phone": row["phone"],
            "notes": row["notes"],
            "photoDataUrl": row["photo_data_url"],
            "updatedAt": row["updated_at"],
        })

    data = request.get_json(silent=True) or {}
    updated_at = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO user_profile (id, full_name, role, department, employee_id, email, phone, notes, photo_data_url, updated_at)
            VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                full_name=excluded.full_name,
                role=excluded.role,
                department=excluded.department,
                employee_id=excluded.employee_id,
                email=excluded.email,
                phone=excluded.phone,
                notes=excluded.notes,
                photo_data_url=excluded.photo_data_url,
                updated_at=excluded.updated_at
            """,
            (
                str(data.get("fullName") or ""),
                str(data.get("role") or ""),
                str(data.get("department") or ""),
                str(data.get("employeeId") or ""),
                str(data.get("email") or ""),
                str(data.get("phone") or ""),
                str(data.get("notes") or ""),
                str(data.get("photoDataUrl") or ""),
                updated_at,
            ),
        )
    return jsonify({**data, "id": "primary_user", "updatedAt": updated_at})


@app.route("/api/personal-files", methods=["GET", "POST"])
def api_personal_files():
    init_db()
    if request.method == "GET":
        with get_db() as conn:
            rows = conn.execute(
                "SELECT id, name, mime_type, size, data_url, uploaded_at FROM personal_files ORDER BY id DESC"
            ).fetchall()
        return jsonify([
            {
                "id": str(r["id"]),
                "name": r["name"],
                "mimeType": r["mime_type"],
                "size": r["size"],
                "dataUrl": r["data_url"],
                "uploadedAt": r["uploaded_at"],
            }
            for r in rows
        ])

    files = request.files.getlist("files")
    if not files:
        return jsonify({"error": "No files uploaded"}), 400
    saved = []
    uploaded_at = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        for f in files:
            raw = f.read()
            mime = f.mimetype or "application/octet-stream"
            b64 = base64.b64encode(raw).decode("ascii")
            data_url = f"data:{mime};base64,{b64}"
            cur = conn.execute(
                "INSERT INTO personal_files (name, mime_type, size, data_url, uploaded_at) VALUES (?, ?, ?, ?, ?)",
                (f.filename or "file", mime, len(raw), data_url, uploaded_at),
            )
            saved.append({
                "id": str(cur.lastrowid),
                "name": f.filename or "file",
                "mimeType": mime,
                "size": len(raw),
                "dataUrl": data_url,
                "uploadedAt": uploaded_at,
            })
    return jsonify(saved), 201


@app.route("/api/personal-files/<int:file_id>", methods=["DELETE"])
def api_delete_personal_file(file_id: int):
    init_db()
    with get_db() as conn:
        conn.execute("DELETE FROM personal_files WHERE id = ?", (file_id,))
    return jsonify({"deleted": str(file_id)})


# ---------------------------------------------------------------------------
# AI Helper API (server-side Gemini API with conversation context)
# ---------------------------------------------------------------------------

@app.route("/api/ai-helper", methods=["POST"])
def api_ai_helper():
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        return jsonify({"error": "Gemini API key is not configured in Settings > Secrets."}), 500

    data = request.get_json(silent=True) or {}
    message = str(data.get("message") or "").strip()
    if not message:
        return jsonify({"error": "Please type a question for the AI helper."}), 400

    raw_history = data.get("history") if isinstance(data.get("history"), list) else []
    history = [
        {"role": h["role"], "text": h["text"]}
        for h in raw_history
        if isinstance(h, dict) and isinstance(h.get("text"), str) and h.get("role") in ("user", "assistant")
    ][-6:]

    ctx = str(data.get("appContext") or "").strip()
    history_block = (
        "Recent conversation:\n" + "\n".join(f"{'User' if h['role'] == 'user' else 'Helper'}: {h['text']}" for h in history) + "\n\n"
        if history
        else ""
    )
    context_block = f"Current app context: {ctx}\n\n" if ctx else ""
    full_prompt = f"{context_block}{history_block}User question: {message}"

    if HAS_GENAI:
        try:
            client = genai.Client(api_key=api_key)
            resp = client.models.generate_content(
                model="gemini-4-hydrogen",
                contents=full_prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=SYSTEM_GUIDE_PROMPT,
                ),
            )
            reply = (resp.text or "").strip()
            if reply:
                return jsonify({"reply": reply})
            return jsonify({"error": "AI helper returned an empty response. Please try again."}), 502
        except Exception as err:
            err_msg = str(err)
            status = 403 if re.search(r"PERMISSION_DENIED|API_KEY_INVALID|403|400", err_msg, re.I) else 502
            return jsonify({"error": err_msg}), status

    # Direct REST fallback if google-genai package is unavailable
    payload = json.dumps({
        "system_instruction": {"parts": [{"text": SYSTEM_GUIDE_PROMPT}]},
        "contents": [{"parts": [{"text": full_prompt}]}],
    }).encode("utf-8")
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key={api_key}",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            reply = body["candidates"][0]["content"]["parts"][0]["text"].strip()
            if not reply:
                return jsonify({"error": "AI helper returned an empty response. Please try again."}), 502
            return jsonify({"reply": reply})
    except urllib.error.HTTPError as err:
        err_body = err.read().decode("utf-8", errors="replace")
        return jsonify({"error": err_body or f"Gemini API error ({err.code})"}), 403 if err.code in (400, 403) else 502
    except Exception as err:
        return jsonify({"error": str(err)}), 502


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "1") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
