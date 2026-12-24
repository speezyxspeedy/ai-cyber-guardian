# Academic project report

## Abstract

AI Cyber Guardian is an explainable network intrusion detection prototype for recorded CIC-IDS2017 flow data. It trains a TensorFlow multiclass classifier, benchmarks three classical models under a shared split, calibrates confidence using validation data, and presents resulting evidence to a local analyst. The application integrates data quality inspection, replay, signed feature attribution and persisted investigation decisions.

## Introduction and problem statement

Security analysts must triage high-volume flow records while avoiding false alarms and keeping enough context to defend decisions. Static rules can help identify known patterns. A learned classifier can complement those rules by estimating similarities to labeled benchmark behavior. Uncertainty, dataset shortcuts and partially represented classes limit what any isolated classifier can establish.

## Research objectives

1. Measure multiclass discrimination and binary false-alarm and miss rates under documented held-out splits.
2. Compare TensorFlow with majority class, regularized logistic regression and random forest.
3. Measure how validation temperature scaling changes held-out calibration.
4. Surface evidence and uncertainty for analyst-led investigation and repeatable academic demonstrations.

## Literature and proposed system

The UNB dataset introduced labeled flows from scheduled traffic in a controlled environment. Engelen, Rimmer and Joosen later investigated labeling and flow-construction issues and published regenerated data. Their findings motivate release-specific provenance and capture-aware evaluation. TensorFlow’s imbalance tutorial motivates weighting and separate train, validation and test processing. Scikit-learn’s calibration guidance motivates probability reliability evaluation. NIST SP 800-61r3 situates incident handling within risk management. [UNB CIC-IDS2017](https://www.unb.ca/cic/datasets/ids-2017.html) · [WTMC 2021 study](https://intrusion-detection.distrinet-research.be/WTMC2021/index.html) · [TensorFlow imbalance tutorial](https://www.tensorflow.org/tutorials/structured_data/imbalanced_data) · [Scikit-learn calibration](https://scikit-learn.org/stable/modules/calibration.html) · [NIST SP 800-61r3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)

## Requirements and system architecture

The application requires a local machine with Python, Node.js and sufficient RAM for the selected training run. The backend uses FastAPI, SQLAlchemy and SQLite. The Vite frontend uses React, TypeScript, Tailwind, Lucide and Recharts. A separate Streamlit application uses the same model bundle. The training and evaluation flow can run independently via the CLI or Colab.

```mermaid
flowchart LR
    D[Authorized CSV edition] --> T[Training and evaluation]
    T --> A[Trusted model bundle]
    C[Recorded CSV] --> V[Validation and preview]
    V --> F[FastAPI inference jobs]
    A --> F
    A --> P[Streamlit companion]
    F --> Q[(SQLite)]
    F --> E[SSE revisions]
    Q --> R[React SOC interface]
    E --> R
    Q --> X[Report generation]
```

## Data flow and use cases

```mermaid
flowchart TD
    Analyst --> Upload[Validate an authorized CSV]
    Upload --> Analyze[Analyze now or replay recording]
    Analyze --> Flow[Inspect confidence and signed attributions]
    Flow --> Review[Open and manage investigation]
    Review --> Export[Export evidence and incident status]
    Researcher --> Train[Train and compare models]
    Train --> Inspect[Inspect held-out failures and limitations]
    Inspect --> Analyst
```

## Activity diagram

```mermaid
flowchart TD
    A[Choose recording] --> B{CSV compatible?}
    B -- No --> C[Review validation feedback]
    B -- Yes --> D[Apply saved preprocessing]
    D --> E[Calculate calibrated class probabilities]
    E --> F[Store prediction, probability and risk]
    F --> G{Potential threat or uncertain?}
    G -- Yes --> H[Prioritize a review alert]
    G -- No --> I[Store in traffic monitor]
    H --> J[Analyst adds evidence and disposition]
    I --> K[Update workspace summary]
    J --> K
```

## Relational design

```mermaid
erDiagram
    UPLOADS ||--o{ ANALYSES : source
    ANALYSES ||--o{ FLOWS : contains
    FLOWS ||--o| ALERTS : flags
    FLOWS ||--o| INCIDENTS : supports
    INCIDENTS ||--o{ NOTES : records
    INCIDENTS ||--o{ AUDIT : logs
    FLOWS ||--o{ FEEDBACK : receives
    MODEL_VERSIONS ||--o{ FLOWS : identifies
```

Application settings and report snapshots have separate persistence. Model-version records carry manifest and evaluation JSON. See the [API documentation](api.md) for runtime and retention rules.

## Dataset and model methodology

The [dataset guide](dataset.md) documents source editions, leakage exclusions, deduplication and class mapping. Fit imputation, scaling, the class mapping and weights only from the training partition. The [model card](model-card.md) documents the dense architecture, threshold, risk policy and attribution reference.

Evaluation reports accuracy, macro precision/recall/F1, weighted F1, per-class results, ROC AUC, PR AUC, confusion counts, latency, throughput and model size. The TensorFlow checkpoint is selected on validation loss. Calibrated and raw confidence are compared over the same test data. Where coverage permits, group-aware evaluation holds out file captures. The row-stratified fallback should be interpreted as within-benchmark evaluation. A separate held-capture logistic model records unseen class coverage and scores eligible rows. Validation-only experiments compare class weighting and training-only ANOVA feature selection, and a destination-port lookup checks how much class signal the excluded field carries. Use the Failure Inspector to show false alerts, misses and errors in rare or uncertain classes.

## Results and discussion

The application and notebook read measured results from `metrics.json` and `dataset.json`. A published report should state the dataset release, list of input files, seed, split strategy, subset size, hardware for inference timing, calibration method and observed errors. The artifact is the reproducible record of the selected run. Full-dataset and external-network claims require separate measurements.

### Windows CPU development run

The 24 December 2026 run used the WTMC 2021 final regenerated CSVs, seed 42, a 50,000-row development sample before cleaning, and eight TensorFlow epochs. The dataset scan read 2,100,814 rows across five source files. Deduplication and conflict handling left 44,701 rows in the development sample. Exclusion of Heartbleed for insufficient distinct examples left 26,820 training, 8,940 validation and 8,940 test rows. Seven classes and 55 features were used. Capture-aware coverage was insufficient, so the primary results use a stratified split of distinct flows. [WTMC release](https://intrusion-detection.distrinet-research.be/WTMC2021/tools_datasets.html)

| Held-out model | Accuracy | Macro F1 | Binary false-positive rate | Binary false-negative rate |
|---|---:|---:|---:|---:|
| TensorFlow | 87.93% | 0.469 | 13.90% | 0.90% |
| Logistic regression | 97.16% | 0.581 | 3.20% | 0.37% |
| Random forest | 99.85% | 0.907 | 0.07% | 0.52% |
| Majority class | 85.07% | 0.131 | 0.00% | 100.00% |

Random forest led on macro F1 and false-positive rate for this split. Temperature scaling reduced TensorFlow test expected calibration error from 4.39% to 3.45%. The separate held-capture experiment found no eligible capture with at least two classes supported by its corresponding fit set. The high random-forest accuracy is a within-benchmark result. The subset contains very few Web Attack and Botnet examples, which limits conclusions about those categories.

## Security, limitations and future work

The application analyzes authorized CSV summaries locally. Upload limits, schema validation, safe Keras loading, parameterized queries, restricted origins and CSV formula protection narrow exposure. Evidence is stored locally and retention applies to uploaded inputs. Model risk and analyst disposition are independent. This prototype makes no operational intervention.

The present benchmark is staged and historically dated. Minority categories, label ambiguities, within-capture shortcuts and changes in network distributions can all change performance. The architecture supports investigating calibration, alternate thresholds and class-weight ablations. Additional independent validation, bounded write concurrency across multiple workers, analyst identity controls, and production data governance are future work.

## Conclusion

The prototype combines reproducible model development with a local investigation workflow. Its strongest demonstration is the trace from a held-out recorded row through a measured prediction and explanation to a separately documented analyst decision.
