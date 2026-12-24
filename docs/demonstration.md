# User manual and jury demonstration

## Analyst workflow

- **Command Center** shows model readiness, aggregate prediction counts, risk, activity, throughput and recent alerts. The date and session selectors filter analysis records.
- **Detection Lab** validates one CSV at a time. Inspect its preview, row warnings and shift indicators before starting inference. Ground-truth metrics appear only for recognized labels supplied in the upload.
- **Traffic Monitor** supports search, class, severity, uncertainty and session filters. Export the filtered flows or select Inspect to view model and recorded evidence.
- **Traffic Replay** processes a selected validated recording in paced batches. Pause, resume, stop, adjust speed, or reset with a fresh replay session. Results are stored separately from upload analysis.
- **Threat Investigations** shows prioritized alerts and cases. Open a case from a flow, assign it, record notes, and choose a status. The timeline groups timestamped alerts when the original recording supplies sufficient metadata.
- **Explainable AI**, **Model Intelligence**, **Dataset Explorer**, and **Failure Inspector** provide individual attributions, test results, quality statistics and representative errors.
- **Security Assistant** answers structured local questions. Select a stored flow to include prediction context.
- **Incident Reports** generates a snapshot with PDF and CSV download options.
- **Settings** displays readiness and adjusts uncertainty, replay defaults, correlation window, appearance and upload retention.

## Presentation outline

1. Problem, threat model and offline scope.
2. Dataset provenance, correction history and leakage controls.
3. Model training, baselines, held-out evaluation and calibration.
4. Live demonstration with an authorized held-out CSV.
5. Explainability, incident workflow and error analysis.
6. Limitations and evidence needed for future deployment.

## Five-minute demonstration and video script

| Time | Screen | Narration and action |
|---|---|---|
| 0:00–0:35 | Command Center and Model Intelligence | “This workspace analyzes previously recorded flow summaries. Here is the loaded model version, dataset edition and held-out evaluation. The split and benchmark results are stored with the artifact.” |
| 0:35–1:25 | Detection Lab | Upload the held-out sample, validate it, note any rejected rows, then run inference. “These flow classifications are produced by the saved TensorFlow model. Available reference labels are compared after inference.” |
| 1:25–2:05 | Replay and Command Center | Select the validated recording, start playback, and show prediction counters changing. “The same inference engine processes these recorded rows in paced batches.” |
| 2:05–3:05 | Traffic Monitor and Explainable AI | Inspect a flagged or uncertain row. Explain probability, risk, and the largest signed feature contributions. “The attributions show changes in the model’s class probability relative to its training reference.” |
| 3:05–3:55 | Investigations and Failure Inspector | Open a case, add a note and acknowledge it. Show one measured held-out failure or uncertain example. “The analyst records a separate disposition after reviewing supporting evidence.” |
| 3:55–4:40 | Model Intelligence and Incident Reports | Show comparison with the baselines, highlight macro F1 and a false-alarm measure, and export a PDF. “These measurements describe this dataset edition and test split.” |
| 4:40–5:00 | Command Center | “The system combines reproducible inference, confidence calibration, and a traceable analyst workflow for recorded data.” |

Before recording, confirm the artifact bundle loads and the held-out sample validates. Use an authorized sample whose anonymized columns can be displayed in the video. An optional subset run should be identified on screen and in narration.

## Technical viva

1. **What is a network flow?** A summary of related packets over a time window, represented by counts, lengths, timings and protocol metadata.
2. **Why use flow summaries?** They provide structured behavior signals at lower storage and processing cost than packet captures.
3. **Which features are excluded?** IPs, ports, identifiers, protocol metadata, timestamps, ground truth and filenames.
4. **Why omit ports?** They can encode service schedules and dataset-specific label shortcuts.
5. **Which dataset editions are supported?** The original UNB machine-learning CSVs and the 2021 final regenerated WTMC release.
6. **Why use edition-specific ingestion?** Flow construction and labeling differences change the distribution and interpretation.
7. **What happens to corrected Attempted labels?** They are counted and excluded from the effective-flow classification experiment.
8. **How are strings and infinity handled?** Training parsing makes them missing and records counts. Runtime rejects malformed numeric strings and treats explicit missing markers as missing.
9. **How is imputation fitted?** Only finite training values contribute to each median. The fitted median is applied to later data.
10. **How are duplicate vectors handled?** Duplicate vectors share one representative. Conflicting-label groups are dropped.
11. **Why split by capture when feasible?** A held-out capture reduces shared environmental artifacts.
12. **Why could capture splitting be infeasible?** Some labels appear during a single scheduled capture window.
13. **Which partitions guide training?** Training fits the model, validation drives checkpointing and calibration, and test provides held-out metrics.
14. **How does the model address imbalance?** Inverse-frequency class weights are computed on the training partition.
15. **Why use a majority baseline?** It quantifies performance achievable using only the most frequent training label.
16. **Why use macro F1?** It gives each class the same weight when averaging.
17. **What is weighted F1?** It averages per-class F1 scores using the number of reference examples per class.
18. **How do binary and multiclass predictions relate?** Non-benign probabilities sum to a binary malicious probability. The reported binary confusion matrix maps the winning multiclass label to benign or malicious.
19. **What is temperature scaling?** Divide logits by a positive scalar fitted on validation labels, then apply softmax.
20. **Does temperature scaling change the winning label?** Positive temperature scaling preserves logit order.
21. **What is confidence calibration?** It compares predicted confidence with how often similarly confident predictions are correct.
22. **How does review routing work?** Predictions below the saved or configured confidence threshold are marked Requires Review.
23. **How does risk differ from confidence?** Risk uses non-benign probability and policy impact. Confidence measures the winning class probability.
24. **What is Integrated Gradients?** It integrates the target output’s input gradients along the line from a reference input to the observed flow.
25. **What does a negative contribution mean?** Relative to the chosen reference, that feature contributes toward decreasing the selected class probability along the integration path.
26. **How is global importance measured?** By the mean absolute individual contribution across a seeded test sample.
27. **How does replay update the UI?** Committed predictions advance an SSE revision that causes displayed queries to refresh.
28. **How are incident decisions preserved?** SQLite transactions persist case status, notes, audit events and feedback.
29. **What is a drift signal here?** An upload feature whose distribution shows many observations outside training quantiles or a large change in missingness.
30. **What is threat correlation based on?** The same analysis, destination, predicted class, and nearby timezone-aware recorded timestamps.
31. **How is an export protected against spreadsheet formulas?** User-controlled values beginning with formula markers are prefixed with an apostrophe.
32. **What remains before operational adoption?** Contemporary independent validation, production data governance, authenticated analyst access, and operational threshold testing.
