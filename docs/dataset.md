# Dataset provenance and preparation

| Adapter | Input |
|---|---|
| `cic-original` | CIC-IDS2017 MachineLearningCSV release from the Canadian Institute for Cybersecurity, UNB |
| `wtmc2021-final` | WTMC 2021 final regenerated CSV edition, updated 24 November 2021 |

UNB makes the data available to researchers and requests citation of Iman Sharafaldin, Arash Habibi Lashkari and Ali A. Ghorbani, “Toward Generating a New Intrusion Detection Dataset and Intrusion Traffic Characterization,” ICISSP 2018. Access is through the publisher page, which may ask the downloader for contact information. [UNB release and usage notes](https://www.unb.ca/cic/datasets/ids-2017.html)

The WTMC authors document changes to flow termination and ground-truth labels, including “Attempted” categories. The research page requests citation of Gints Engelen, Vera Rimmer and Wouter Joosen, “Troubleshooting an Intrusion Detection Dataset: the CICIDS2017 Case Study,” IEEE SPW, 2021, DOI 10.1109/SPW53761.2021.00009. This adapter targets the 2021 archive on that page. [WTMC release notes](https://intrusion-detection.distrinet-research.be/WTMC2021/tools_datasets.html) · [Research code](https://github.com/GintsEngelen/WTMC2021-Code)

Keep the two editions in distinct folders. The repository excludes source CSVs, private uploads, held-out samples, and generated artifact bundles. Before redistributing derived files, confirm the terms of the selected edition and preserve its citation. Artifact metrics can include some held-out feature values used for error inspection.

The loader normalizes whitespace, punctuation and known column aliases. It requires a label and consistent eligible feature sets between files. CSV parsing is chunked. The full run retains the normalized numeric feature frame in memory for global deduplication and splitting. The subset run uses uniform seeded row sampling before deduplication and records the input-wide data quality counts alongside subset-specific duplicate and class counts.

Missing and non-finite numeric values are counted separately. Remaining invalid training values are marked missing and eligible features are imputed with training medians. Runtime CSV analysis accepts explicit missing-value markers and rejects invalid numeric strings or rows with no valid numeric features. Repeated model-input feature vectors are collapsed. When a repeated vector carries inconsistent labels, all members of that group are excluded. In a subset run this check applies within the sample.

The model uses an allowlist of duration, packet sizes and counts, transfer rates, arrival intervals, flag counts, and active/idle statistics. Ports, IP addresses, flow identifiers, timestamps, protocols and capture filenames are excluded from inference. Their association with scheduled services and capture days could produce shortcuts in this benchmark. Any available runtime metadata is stored separately, and only timezone-aware ISO timestamps participate in timeline and correlation calculations.

The label adapter discovers actual classes in the data. It groups single-source denial-of-service variants into DoS and FTP/SSH Patator into Brute Force, and preserves DDoS separately. Web variants map to Web Attack. Corrected “Attempted” rows are excluded because the modeled positive class targets labeled effective flows. Unsupported actual labels are excluded from runtime supervised metrics and are reported separately.

Capture-aware splitting is attempted when all classes span at least three files. Otherwise a seeded train/validation/test split is stratified by deduplicated flows, with at least one validation and one test row per supported class. Labels with fewer than three distinct rows are recorded as excluded. The fallback measures within-capture performance and can preserve capture-specific structure. The exact split, overlap, class counts and selection mode are exported in `dataset.json`. An independent evaluation on contemporary authorized data is required to support claims about generalization.
