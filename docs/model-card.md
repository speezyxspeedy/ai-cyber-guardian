# AI Cyber Guardian model card

**Intended use.** Local academic demonstration and analyst education using recorded, authorized flow summaries.

**Architecture.** A Keras dense network with hidden widths 256 / 128 / 64 / 32, ReLU, batch normalization, dropout, and final class logits. CPU inference applies softmax. Temperature scaling uses validation logits. Malicious probability sums the trained non-benign class probabilities.

**Version and inputs.** Read the bundle’s `manifest.json` for the exact version, training date, label mapping order, feature order, hyperparameters, and calibration parameter. The JSON preprocessing stores fitted training medians, means, standard deviations, and reference quantiles. Standardized values are clipped to ±30.

**Model evaluation.** `metrics.json` contains training curves, a held-out test comparison, false-positive and false-negative rates, calibration bins, CPU timing measurements for the training host, and example errors. `dataset.json` describes split composition and data quality. Development subset measurements are scoped to the chosen subset.

**Risk policy.** The initial score is 100 times the calibrated probability of a non-benign class. It is multiplied by 0.8 for Port Scan and Brute Force, or 1.0 otherwise. Thresholds are 20, 45, 70, and 90 for Low, Medium, High, and Critical. Informational covers values below 20. Priority combines 0.85 times risk, up to 10 points for confidence, and up to 5 for same-class destination matches within the configured time window and analysis session. These are educational heuristics.

**Review threshold.** The training script chooses the lowest tested validation confidence threshold with at least 90% retained accuracy and 50% coverage. If those criteria are unmet, a 0.70 policy fallback is used. Workspace settings can override it. The class probability, review state, risk score and analyst incident status represent separate fields.

**Explainability.** Integrated Gradients uses the standardized training mean as reference and integrates gradients of the selected calibrated class probability along 32 steps. Global importance is mean absolute attribution for up to 128 sampled test flows. Contributions are conditional and can shift with correlated inputs and the chosen reference.

**Limitations.** The benchmark is from a staged 2017 network. Minority categories may be poorly represented, and held-capture coverage depends on the release. Confidence can drift with changed traffic distributions. Thresholds and organizational impacts need operational validation. Human review remains central. [TensorFlow class imbalance tutorial](https://www.tensorflow.org/tutorials/structured_data/imbalanced_data) · [Scikit-learn calibration](https://scikit-learn.org/stable/modules/calibration.html) · [NIST SP 800-61r3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
