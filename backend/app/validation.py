"""Resource-bounded CSV parsing and consistent model-input validation."""
import csv
from datetime import datetime, timezone
import io
import math
import re
from pathlib import PurePath

import numpy as np

from ml.data import META, column, label
from backend.app.storage import MAX_ROWS


def timestamp(value):
    if not value:
        return None
    try:
        recorded = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if recorded.tzinfo is not None:
            return recorded.astimezone(timezone.utc).isoformat()
    except ValueError:
        pass
    return None


def normalize(values, features):
    clean = {}
    for key, value in values.items():
        name = column(key)
        if name in clean:
            raise ValueError("Ambiguous column names.")
        clean[name] = value
    missing = [f for f in features if f not in clean]
    if missing:
        raise ValueError("Missing required features: " + ", ".join(missing))
    vector = []
    for name in features:
        value = clean[name]
        if value is None or str(value).strip().lower() in {"", "na", "nan", "n/a", "null", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"}:
            vector.append(None)
        else:
            try:
                number = float(value)
            except (TypeError, ValueError, OverflowError) as exc:
                raise ValueError(f"Invalid numeric value in {name}.") from exc
            if isinstance(value, bool) or not math.isfinite(number) or abs(number) > 1e30:
                raise ValueError(f"Invalid numeric value in {name}.")
            vector.append(number)
    if all(v is None for v in vector):
        raise ValueError("The flow has no usable numeric features.")
    meta = {k: str(clean[k]).strip()[:150] for k in META if clean.get(k) not in (None, "")}
    recorded = timestamp(meta.get("timestamp"))
    if recorded:
        meta["recorded_utc"] = recorded
    actual = label(str(clean.get("label") or "")[:80]) or None
    return {"values": vector, "meta": meta, "actual": actual}


def parse_csv(filename, payload, features, reference):
    safe_name = re.sub(r"[^a-zA-Z0-9_. -]", "_", PurePath(filename.replace("\\","/")).name)[:120]
    if not filename.lower().endswith(".csv") or b"\x00" in payload:
        raise ValueError("Select a text CSV file.")
    try:
        text = payload.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = payload.decode("cp1252", errors="replace")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    headers = next(reader, [])
    names = [column(name) for name in headers]
    if not 1 <= len(headers) <= 256 or any(len(name)>150 or not name for name in names):
        raise ValueError("CSV header is invalid.")
    if len(set(names)) != len(names):
        raise ValueError("CSV header has duplicate normalized columns.")
    missing = sorted(set(features) - set(names))
    if missing:
        raise ValueError("Missing required features: " + ", ".join(missing))
    rows, warnings, rejected = [], [], 0
    for i, row in enumerate(reader, start=2):
        if i > MAX_ROWS + 1:
            raise ValueError(f"CSV exceeds the {MAX_ROWS:,}-row limit.")
        try:
            if len(row) != len(headers):
                raise ValueError("Wrong number of columns.")
            rows.append(normalize(dict(zip(headers,row)),features))
        except ValueError as error:
            rejected += 1
            if len(warnings) < 20:
                warnings.append(f"Row {i}. {error}")
    if not rows:
        raise ValueError("CSV has no valid flows. " + " ".join(warnings[:1]))
    drift = []
    if len(rows) >= 30:
        matrix = np.asarray([r["values"] for r in rows], dtype=float)
        for i, name in enumerate(features):
            values = matrix[:,i]
            values = values[np.isfinite(values)]
            q = reference[name]["quantiles"]
            missing_delta = (1-len(values)/len(rows)) - reference[name]["missing_fraction"]
            if len(values):
                median = float(np.median(values))
                outside = float(np.mean((values < q[0]) | (values > q[-1])))
                if outside > .3 or missing_delta > .2:
                    drift.append({"feature":name,"outside_fraction":outside,"upload_median":median,
                                  "training_median":q[2],"missing_increase":missing_delta})
            elif missing_delta > .2:
                drift.append({"feature":name,"outside_fraction":None,"upload_median":None,
                              "training_median":q[2],"missing_increase":missing_delta})
    return safe_name, rows, rejected, warnings, drift
