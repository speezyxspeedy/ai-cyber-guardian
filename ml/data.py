"""CIC-IDS2017 CSV adapters and leakage-aware preprocessing."""
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

VERSIONS = ("cic-original", "wtmc2021-final")
META = {"flow_id", "source_ip", "destination_ip", "source_port", "destination_port", "protocol", "timestamp"}
ALIASES = {
    "src_ip": "source_ip", "dst_ip": "destination_ip", "src_port": "source_port",
    "dst_port": "destination_port", "source_address": "source_ip",
    "destination_address": "destination_ip", "tot_fwd_pkts": "total_fwd_packets",
    "tot_bwd_pkts": "total_backward_packets", "totlen_fwd_pkts": "total_length_of_fwd_packets",
    "totlen_bwd_pkts": "total_length_of_bwd_packets", "flow_byts_s": "flow_bytes_s",
    "flow_pkts_s": "flow_packets_s", "total_bwd_packets": "total_backward_packets",
    "total_fwd_packet": "total_fwd_packets", "total_backward_packet": "total_backward_packets",
    "total_length_of_fwd_packet": "total_length_of_fwd_packets",
    "total_length_of_bwd_packet": "total_length_of_bwd_packets",
    "cwr_flag_count": "cwe_flag_count",
}
for direction in ("fwd", "bwd"):
    for stat in ("max", "min", "mean", "std"):
        ALIASES[f"{direction}_pkt_len_{stat}"] = f"{direction}_packet_length_{stat}"
for stat in ("min", "max", "mean", "std", "var"):
    ALIASES[f"pkt_len_{stat}"] = f"packet_length_{'variance' if stat == 'var' else stat}"

FEATURE = re.compile(
    r"^(flow_(duration|bytes_s|packets_s)|total_(fwd|bwd|backward)_packets|"
    r"total_length_of_(fwd|bwd)_packets|((fwd|bwd)_)?(packet_length|iat)_(min|max|mean|std|variance|total)|"
    r"flow_iat_(min|max|mean|std)|((fwd|bwd)_)?(fin|syn|rst|psh|ack|urg|cwe|ece)_(flag_count|flags)|"
    r"(active|idle)_(min|max|mean|std)|(min|max)_packet_length|(fwd|bwd)_packets_s)$"
)


def column(value):
    name = re.sub(r"[^a-z0-9]+", "_", value.strip().lower().lstrip("\ufeff")).strip("_")
    return ALIASES.get(name, name)


def label(value):
    text = str(value).strip()
    key = text.casefold()
    if not text or key in {"nan", "none", "na"}:
        return ""
    if "attempted" in key:
        return "Attempted"
    if key == "benign":
        return "Benign"
    if key.startswith("ddos"):
        return "DDoS"
    if key.startswith("dos"):
        return "DoS"
    if "web attack" in key:
        return "Web Attack"
    if "patator" in key:
        return "Brute Force"
    if key.replace(" ", "") == "portscan":
        return "Port Scan"
    return {"bot": "Botnet", "infiltration": "Infiltration", "heartbleed": "Heartbleed"}.get(key, text)


def load_dataset(paths, version, limit=None, chunk_size=50000):
    if version not in VERSIONS or not paths:
        raise ValueError("Select one supported dataset version and at least one CSV.")
    if len({Path(p).name for p in paths}) != len(paths):
        raise ValueError("Capture filenames must be unique.")
    frames, invalid, missing, infinite = [], {}, {}, {}
    total, attempted, unlabeled = 0, 0, 0
    expected = None
    rng = np.random.default_rng(42)
    for path in paths:
        with pd.read_csv(path, chunksize=chunk_size, encoding="cp1252", encoding_errors="replace", low_memory=False) as reader:
            for batch in reader:
                batch.columns = [column(c) for c in batch.columns]
                if batch.columns.duplicated().any() or "label" not in batch:
                    raise ValueError(f"Ambiguous or missing label/header in {Path(path).name}.")
                features = sorted(c for c in batch if FEATURE.fullmatch(c))
                if not features or (expected is not None and expected != features):
                    raise ValueError("Flow features differ between files. Use one edition per run.")
                expected = features
                total += len(batch)
                labels = batch["label"].map(label)
                if version == "cic-original" and (labels == "Attempted").any():
                    raise ValueError("Attempted labels indicate a corrected release. Select wtmc2021-final explicitly.")
                attempted += int((labels == "Attempted").sum())
                unlabeled += int((labels == "").sum())
                numbers = batch[features].apply(pd.to_numeric, errors="coerce")
                for name in features:
                    is_missing = batch[name].isna()
                    is_infinite = np.isinf(numbers[name])
                    missing[name] = missing.get(name, 0) + int(is_missing.sum())
                    invalid[name] = invalid.get(name, 0) + int((numbers[name].isna() & ~is_missing).sum())
                    infinite[name] = infinite.get(name, 0) + int(is_infinite.sum())
                numbers = numbers.replace([np.inf, -np.inf], np.nan)
                if "destination_port" in batch:
                    numbers["destination_port_audit"] = pd.to_numeric(batch["destination_port"],errors="coerce")
                numbers["label"] = labels
                numbers["capture"] = Path(path).name
                if limit:
                    numbers["sample_key"] = rng.random(len(numbers))
                frames.append(numbers[~labels.isin(["", "Attempted"])])
                if limit:
                    frames = [pd.concat(frames, ignore_index=True).nsmallest(limit, "sample_key")]
    data = pd.concat(frames, ignore_index=True).drop(columns="sample_key", errors="ignore")
    if data.empty:
        raise ValueError("No eligible rows in the selected CSV files.")
    data["fingerprint"] = pd.util.hash_pandas_object(data[expected], index=False)
    conflicts = data.groupby("fingerprint")["label"].nunique().loc[lambda n: n > 1].index
    conflict_rows = int(data["fingerprint"].isin(conflicts).sum())
    clean = data[~data["fingerprint"].isin(conflicts)].drop_duplicates("fingerprint").reset_index(drop=True)
    quality = {"dataset_version": version, "input_records": total, "records": len(clean),
               "candidate_features": len(expected), "capture_files": [Path(p).name for p in paths],
               "subset_limit": limit, "missing": missing, "invalid": invalid, "infinite": infinite,
               "attempted_excluded": attempted, "unlabeled_excluded": unlabeled,
               "conflicting_groups": len(conflicts), "conflicting_rows": conflict_rows,
               "duplicates_removed": len(data) - conflict_rows - len(clean)}
    return clean, expected, quality


def split_dataset(data, seed):
    counts = data.label.value_counts()
    rare = counts[counts < 3].index.tolist()
    data = data[~data.label.isin(rare)].reset_index(drop=True)
    labels = set(data.label)
    if "Benign" not in labels or len(labels) < 2:
        raise ValueError("At least three distinct benign and malicious rows are needed per supported class.")
    groups = data.capture
    if groups.nunique() >= 3 and data.groupby("label").capture.nunique().min() >= 3:
        for train, other in GroupShuffleSplit(n_splits=20, test_size=.4, random_state=seed).split(data, groups=groups):
            if set(data.iloc[train].label) != labels:
                continue
            for val, test in GroupShuffleSplit(n_splits=12, test_size=.5, random_state=seed).split(
                data.iloc[other], groups=groups.iloc[other]
            ):
                if set(data.iloc[other[val]].label) == labels == set(data.iloc[other[test]].label):
                    return data, train, other[val], other[test], "capture-grouped", rare
    rng = np.random.default_rng(seed)
    parts = [[], [], []]
    for indices in data.groupby("label").indices.values():
        indices = rng.permutation(indices)
        held = max(1, round(.2 * len(indices)))
        for part, selection in zip(parts, (indices[2 * held:], indices[:held], indices[held:2 * held])):
            part.extend(selection)
    train, val, test = (rng.permutation(part) for part in parts)
    return data, train, val, test, "stratified distinct flows", rare


def fit_preprocessing(train, candidates):
    usable = train[candidates].nunique(dropna=True)
    features = usable[usable > 1].index.tolist()
    if not features:
        raise ValueError("Training partition has no non-constant flow features.")
    frame = train[features]
    median = frame.median()
    clean = frame.fillna(median)
    std = clean.std(ddof=0)
    return {"features": features, "median": median.tolist(), "mean": clean.mean().tolist(),
            "scale": std.tolist(), "excluded_constant": sorted(set(candidates) - set(features)),
            "reference": {name: {
                "quantiles": [float(v) for v in frame[name].quantile([.05, .25, .5, .75, .95])],
                "missing_fraction": float(frame[name].isna().mean())
            } for name in features}}


def transform(values, pipeline):
    matrix = np.asarray(values, dtype=np.float64)
    matrix = np.where(np.isfinite(matrix), matrix, pipeline["median"])
    return np.clip((matrix - pipeline["mean"]) / pipeline["scale"], -30, 30).astype("float32")
