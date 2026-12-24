"""Train once against one explicitly selected CIC-IDS2017 CSV edition."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
from time import perf_counter
from uuid import uuid4

import joblib
import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from scipy.special import logsumexp, softmax
from sklearn import metrics
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_selection import SelectKBest, f_classif
from sklearn.linear_model import LogisticRegression
from sklearn.utils.class_weight import compute_class_weight

from ml.data import VERSIONS, fit_preprocessing, load_dataset, split_dataset, transform
from ml.engine import integrated_gradients


def save(directory, name, value):
    (directory / name).write_text(json.dumps(value, indent=2, allow_nan=False), encoding="utf-8")


def calibration(y, p):
    confidence, correct = p.max(axis=1), p.argmax(axis=1) == y
    bins = []
    for i in range(10):
        mask = (confidence >= i/10) & ((confidence < (i+1)/10) if i < 9 else (confidence <= 1))
        if mask.any():
            bins.append({"confidence": float(confidence[mask].mean()),
                         "accuracy": float(correct[mask].mean()), "count": int(mask.sum())})
    return {"log_loss": metrics.log_loss(y, p, labels=np.arange(p.shape[1])),
            "ece": sum(abs(b["confidence"]-b["accuracy"])*b["count"] for b in bins)/len(y),
            "bins": bins}


def summarize(y, p, labels, benign):
    predicted = p.argmax(axis=1)
    malicious = y != benign
    score = 1 - p[:, benign]
    tn, fp, fn, tp = metrics.confusion_matrix(malicious, predicted != benign, labels=[False, True]).ravel()
    matrix = metrics.confusion_matrix(y, predicted, labels=range(len(labels)))
    report = metrics.classification_report(y, predicted, labels=range(len(labels)), target_names=labels,
                                          output_dict=True, zero_division=0)
    result = {"accuracy": report["accuracy"] if "accuracy" in report else metrics.accuracy_score(y, predicted),
              "macro_precision": report["macro avg"]["precision"], "macro_recall": report["macro avg"]["recall"],
              "macro_f1": report["macro avg"]["f1-score"], "weighted_f1": report["weighted avg"]["f1-score"],
              "fpr": float(fp/(tn+fp)) if tn+fp else None, "fnr": float(fn/(fn+tp)) if fn+tp else None,
              "confusion_matrix": matrix.tolist(), "classes": {name: report[name] for name in labels},
              "false_positives": int(fp), "false_negatives": int(fn)}
    if malicious.any() and not malicious.all():
        fpr, tpr, _ = metrics.roc_curve(malicious, score)
        precision, recall, _ = metrics.precision_recall_curve(malicious, score)
        def points(x, y):
            index = np.linspace(0, len(x)-1, min(300, len(x)), dtype=int)
            return [{"x": float(x[i]), "y": float(y[i])} for i in index]
        result.update(roc_auc=metrics.roc_auc_score(malicious, score),
                      pr_auc=metrics.auc(recall, precision), average_precision=metrics.average_precision_score(malicious, score),
                      roc_curve=points(fpr,tpr), pr_curve=points(recall[::-1],precision[::-1]))
    return result


def benchmark(predict, matrix):
    predict(matrix[:1])
    start = perf_counter()
    for _ in range(10):
        predict(matrix[:1])
    latency = (perf_counter() - start) * 100
    start = perf_counter()
    result = np.concatenate([predict(matrix[i:i+512]) for i in range(0, len(matrix), 512)])
    return result, {"latency_ms": latency, "flows_per_second": len(matrix)/max(perf_counter()-start, 1e-9)}


def validation_ablations(x_train, y_train, x_val, y_val, seed):
    selector = SelectKBest(f_classif,k=max(1,x_train.shape[1]//2)).fit(x_train,y_train)
    result = {}
    for name, weights, train_x, val_x in [
        ("Unweighted",None,x_train,x_val),("Balanced","balanced",x_train,x_val),
        ("Balanced · selected features","balanced",selector.transform(x_train),selector.transform(x_val))
    ]:
        model = LogisticRegression(max_iter=200,class_weight=weights,random_state=seed)
        model.fit(train_x,y_train)
        result[name] = {"macro_f1":metrics.f1_score(y_val,model.predict(val_x),average="macro",zero_division=0),
                        "features":train_x.shape[1]}
    return result


def destination_port_audit(train, validation):
    field = "destination_port_audit"
    if field not in train or train[field].notna().sum()==0:
        return None
    known = train.dropna(subset=[field])
    counts = known.groupby([field,"label"]).size().rename("count").reset_index()
    lookup = counts.sort_values("count",ascending=False).drop_duplicates(field).set_index(field)["label"]
    mapped = validation[field].map(lookup)
    labels = mapped.fillna(train.label.value_counts().index[0])
    return {"validation_macro_f1":metrics.f1_score(validation.label,labels,average="macro",zero_division=0),
            "recognized_port_fraction":float(mapped.notna().mean()),
            "validation_rows":len(validation)}


def held_capture(data, candidates, val_captures, test_captures, seed):
    # This is a separate experiment with one capture held out in full.
    for capture in sorted(test_captures, key=lambda name: -int((data.capture==name).sum())):
        fit = data[~data.capture.isin([capture,*val_captures])]
        holdout = data[data.capture==capture]
        labels = sorted(fit.label.unique())
        if len(labels)<2 or "Benign" not in labels:
            continue
        eligible = holdout[holdout.label.isin(labels)]
        if len(eligible.label.unique())<2:
            continue
        prep = fit_preprocessing(fit,candidates)
        inputs = prep["features"]
        model = LogisticRegression(max_iter=200,class_weight="balanced",random_state=seed)
        model.fit(transform(fit[inputs],prep),fit.label)
        prediction = model.predict(transform(eligible[inputs],prep))
        return {"capture":capture,"fit_rows":len(fit),"evaluated_rows":len(eligible),
                "unsupported_rows":len(holdout)-len(eligible),
                "unsupported_classes":sorted(set(holdout.label)-set(labels)),
                "macro_f1":metrics.f1_score(eligible.label,prediction,average="macro",zero_division=0)}
    return None


def train(paths, version, output, epochs=25, limit=None, seed=42, sample=None, unweighted=False):
    import tensorflow as tf
    tf.keras.utils.set_random_seed(seed)
    tf.config.experimental.enable_op_determinism()
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        raise ValueError("Choose a new output directory for each model version.")
    print(f"Reading {len(paths)} {version} captures ({'subset up to ' + str(limit) if limit else 'full run'}).",flush=True)
    data, candidates, quality = load_dataset(paths, version, limit)
    cleaned_counts = data.label.value_counts().to_dict()
    data, train_idx, val_idx, test_idx, split, rare = split_dataset(data, seed)
    raw_train, raw_val, raw_test = (data.iloc[part] for part in (train_idx, val_idx, test_idx))
    print(f"Split: {split}. Train={len(train_idx):,}, validation={len(val_idx):,}, test={len(test_idx):,}.",flush=True)
    prep = fit_preprocessing(raw_train, candidates)
    features = prep["features"]
    classes = sorted(raw_train.label.unique())
    mapping = {name: i for i, name in enumerate(classes)}
    x_train, x_val, x_test = (transform(raw[features], prep) for raw in (raw_train, raw_val, raw_test))
    y_train, y_val, y_test = (raw.label.map(mapping).to_numpy(dtype="int32") for raw in (raw_train, raw_val, raw_test))
    weights = compute_class_weight("balanced", classes=np.arange(len(classes)), y=y_train)
    model = tf.keras.Sequential([
        tf.keras.Input(shape=(len(features),)), tf.keras.layers.Dense(256),
        tf.keras.layers.BatchNormalization(), tf.keras.layers.ReLU(), tf.keras.layers.Dropout(.25),
        tf.keras.layers.Dense(128), tf.keras.layers.BatchNormalization(), tf.keras.layers.ReLU(),
        tf.keras.layers.Dropout(.2), tf.keras.layers.Dense(64, activation="relu"),
        tf.keras.layers.Dense(32, activation="relu"), tf.keras.layers.Dense(len(classes))
    ])
    model.compile(optimizer=tf.keras.optimizers.Adam(.001),
                  loss=tf.keras.losses.SparseCategoricalCrossentropy(from_logits=True), metrics=["accuracy"])

    with tempfile.TemporaryDirectory(dir=output.parent) as temporary:
        root = Path(temporary)
        bundle = root / "bundle"
        bundle.mkdir()
        checkpoint = bundle / "best.keras"
        history = model.fit(x_train, y_train, validation_data=(x_val, y_val), epochs=epochs, batch_size=512,
                            class_weight=None if unweighted else dict(enumerate(weights)),
                            callbacks=[tf.keras.callbacks.EarlyStopping(patience=5),
                                       tf.keras.callbacks.ModelCheckpoint(checkpoint, save_best_only=True),
                                       tf.keras.callbacks.ReduceLROnPlateau(patience=2)], verbose=2).history
        model = tf.keras.models.load_model(checkpoint, compile=False, safe_mode=True)
        val_logits = np.concatenate([model(x_val[i:i+512], training=False).numpy() for i in range(0,len(x_val),512)])
        def loss(t):
            scaled = val_logits / t
            return np.mean(logsumexp(scaled, axis=1) - scaled[np.arange(len(y_val)), y_val])
        temperature = float(minimize_scalar(loss, bounds=(.05, 20), method="bounded").x)
        val_p = softmax(val_logits/temperature, axis=1)
        confidence, correct = val_p.max(axis=1), val_p.argmax(axis=1) == y_val
        thresholds = []
        for threshold in np.linspace(.4,.95,12):
            keep = confidence >= threshold
            if keep.mean() >= .5 and correct[keep].mean() >= .9:
                thresholds.append(float(threshold))
        review = min(thresholds, default=.7)
        def predict(matrix):
            return model(matrix, training=False).numpy()
        logits, timing = benchmark(predict, x_test)
        test_p = softmax(logits/temperature, axis=1)
        benign = mapping["Benign"]
        comparison = {"TensorFlow": summarize(y_test, test_p, classes, benign) | timing |
                      {"model_bytes": checkpoint.stat().st_size}}
        for name, baseline in {
            "Majority class": DummyClassifier(strategy="most_frequent"),
            "Logistic regression": LogisticRegression(max_iter=200, class_weight=None if unweighted else "balanced", random_state=seed),
            "Random forest": RandomForestClassifier(n_estimators=80, max_depth=18, min_samples_leaf=3,
                                                     class_weight=None if unweighted else "balanced", n_jobs=2, random_state=seed)
        }.items():
            baseline.fit(x_train,y_train)
            probabilities, timing = benchmark(baseline.predict_proba, x_test)
            model_file = root / "baseline.joblib"
            joblib.dump(baseline, model_file, compress=3)
            comparison[name] = summarize(y_test, probabilities, classes, benign) | timing | {"model_bytes": model_file.stat().st_size}
        idx = np.random.default_rng(seed).choice(len(x_test), min(len(x_test),128), replace=False)
        predicted = test_p.argmax(axis=1)
        attrs = integrated_gradients(model, x_test[idx], predicted[idx], temperature)
        importance = sorted(zip(features, np.abs(attrs).mean(axis=0)), key=lambda item: -item[1])
        errors = []
        for kind, mask in {
            "False positive": (y_test == benign) & (predicted != benign),
            "False negative": (y_test != benign) & (predicted == benign),
            "Uncertain": test_p.max(axis=1) < review,
            "Multiclass error": (predicted != y_test) & (y_test != benign) & (predicted != benign),
            "Minority-class error": (predicted != y_test) & np.isin(y_test, [mapping[c] for c in raw_train.label.value_counts().nsmallest(max(1, len(classes)//3)).index])
        }.items():
            for i in np.flatnonzero(mask)[:30]:
                errors.append({"kind":kind, "test_row":int(i+1), "actual":classes[y_test[i]], "predicted":classes[predicted[i]],
                               "confidence":float(test_p[i].max()),
                               "features":{f: (float(raw_test.iloc[i][f]) if pd.notna(raw_test.iloc[i][f]) else None) for f in features}})
        manifest = {"version":uuid4().hex[:12], "trained_at":datetime.now(timezone.utc).isoformat(),
                    "dataset_version":version, "classes":classes, "features":features, "temperature":temperature,
                    "review_threshold":review, "review_selection":"Validation accuracy ≥90% at ≥50% coverage" if thresholds else "Policy fallback of 0.70",
                    "seed":seed, "epochs_requested":epochs, "subset_limit":limit,
                    "class_weights":None if unweighted else dict(zip(classes,weights.tolist())),
                    "architecture":[256,128,64,32,len(classes)], "optimizer":"Adam (0.001)",
                    "limitations":["Predictions are hypotheses for analyst review.", "CIC-IDS2017 is a staged 2017 capture.",
                                   "Capture overlap can inflate within-dataset estimates." if split != "capture-grouped" else "Capture-held evaluation is still within one benchmark."]}
        quality.update(features=len(features), class_distribution=cleaned_counts, exclusions=rare,
                       constant_features=prep["excluded_constant"], split_strategy=split,
                       splits={k:{"rows":len(x),"captures":sorted(x.capture.unique()),"classes":x.label.value_counts().to_dict()}
                               for k,x in zip(("train","validation","test"),(raw_train,raw_val,raw_test))},
                       correlation=json.loads(raw_train[features].corr().to_json()), distributions=prep["reference"])
        save(bundle,"manifest.json",manifest)
        save(bundle,"preprocessing.json",prep)
        save(bundle,"dataset.json",quality)
        save(bundle,"metrics.json",{"partition":"test","test_rows":len(x_test),"comparison":comparison,"history":history,
                                   "calibration":{"raw":calibration(y_test,softmax(logits,axis=1)), "calibrated":calibration(y_test,test_p)},
                                   "validation_ablations":validation_ablations(x_train,y_train,x_val,y_val,seed),
                                   "destination_port_audit":destination_port_audit(raw_train,raw_val),
                                   "held_capture":held_capture(data,candidates,set(raw_val.capture)-set(raw_train.capture),set(raw_test.capture),seed),
                                   "failures":errors, "global_attribution_count":len(idx),
                                   "global_importance":[{"feature":f,"importance":float(v)} for f,v in importance]})
        (bundle/"MODEL_CARD.md").write_text(f"# AI Cyber Guardian {manifest['version']}\n\n"
            f"Dataset edition: {version}. Split: {split}. Training mode: {'subset' if limit else 'all supplied CSV rows'}.\n\n"
            "Intended for local analyst education on recorded flows. See metrics.json for held-out results. "
            "The confidence model and risk policy require validation before operational use.\n", encoding="utf-8")
        bundle.rename(output.resolve())
    if sample:
        sample = Path(sample)
        sample.parent.mkdir(parents=True, exist_ok=True)
        example = raw_test.sample(min(len(raw_test),500),random_state=seed)
        example[[*features,"label"]].to_csv(sample,index=False)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--version", choices=VERSIONS, required=True)
    parser.add_argument("--output", type=Path, default=Path("ml/artifacts"))
    parser.add_argument("--epochs", type=int, default=25)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--sample", type=Path, help="Write held-out feature CSV only when usage terms permit.")
    parser.add_argument("--unweighted", action="store_true")
    options = parser.parse_args()
    paths = sorted(options.data.rglob("*.csv")) if options.data.is_dir() else [options.data]
    manifest = train(paths,options.version,options.output,options.epochs,options.limit,options.seed,options.sample,options.unweighted)
    print(json.dumps(manifest,indent=2,ensure_ascii=True))
