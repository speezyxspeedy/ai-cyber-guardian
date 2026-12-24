# AI Cyber Guardian

**Detect. Understand. Defend.**

AI Cyber Guardian analyzes authorized recorded network-flow CSVs with TensorFlow. The local Security Operations Center connects classification, calibrated confidence, Integrated Gradients, analyst investigations and report generation. The dashboard shows stored predictions and measured evaluation artifacts.

## Windows 10 and 11 setup

Install 64-bit Python 3.12 and Node.js 22.12+ or 24 LTS. Run these commands in PowerShell from the repository root.

```powershell
py -3.12 -m venv .venv
& ./.venv/Scripts/python.exe -m pip install --upgrade pip
& ./.venv/Scripts/python.exe -m pip install -r requirements.lock
Copy-Item .env.example .env
& ./.venv/Scripts/python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

FastAPI creates the SQLite tables on first start in `runtime/guardian.sqlite`. Install the frontend dependencies and start the UI from a second terminal.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open [the Command Center](http://127.0.0.1:5173) or the [interactive API documentation](http://127.0.0.1:8000/docs). When a trusted trained bundle is absent the application shows **Model Not Trained**. The dashboard, health checks, settings, and reports can open in that state.

## Acquire data and train the model

1. Download one authorized release and extract its CSV files to a dedicated folder. For the original release, obtain `MachineLearningCSV.zip` through the [UNB dataset page](https://www.unb.ca/cic/datasets/ids-2017.html). For the corrected release, use the final 24 November 2021 dataset linked on the [WTMC tools and datasets page](https://intrusion-detection.distrinet-research.be/WTMC2021/tools_datasets.html).
2. From the project root, train using the matching adapter. The command below trains a development subset and writes a local sample from its untouched test split. Use the sample option only if your dataset usage terms permit it. For a final run, omit `--limit`, increase the epoch budget, and use a new output directory.

```powershell
& ./.venv/Scripts/python.exe -m ml.train --data data/raw/wtmc2021 --version wtmc2021-final --output ml/artifacts --limit 30000 --epochs 6 --sample data/samples/heldout.csv
```

For UNB original CSVs, use `--data data/raw/original --version cic-original`. Training creates a new bundle directory and refuses to overwrite existing artifacts. Set `GUARDIAN_ARTIFACTS` in `.env` to select another bundle, then restart FastAPI and Streamlit. Keep bundles under local control. The backend loads the trusted `.keras` model and JSON preprocessing parameters. For Colab, use [the research notebook](ml/notebooks/AI_Cyber_Guardian_Research.ipynb).

## Analyze and investigate

1. Verify the model version and split details in **Model Intelligence**.
2. In **Detection Lab**, select a held-out CSV, validate it, then run inference.
3. In **Traffic Replay**, select that upload and start offline replay. Watch the Command Center and alerts update as recorded flows are processed.
4. Inspect a flow, check its signed Integrated Gradients values, and open an investigation. Add a note and record feedback.
5. Use **Failure Inspector** for stored test-set mistakes and **Incident Reports** to generate PDF and CSV exports. The CSV export from **Traffic Monitor** includes individual detections.

## Streamlit, production build, and Docker

```powershell
& ./.venv/Scripts/python.exe -m streamlit run streamlit_demo/app.py --server.address 127.0.0.1

Set-Location frontend
npm.cmd run build
Set-Location ..
& ./.venv/Scripts/python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

For the built frontend, open [http://127.0.0.1:8000](http://127.0.0.1:8000). Keep the backend on loopback and use one server worker. A Docker alternative is `docker compose up --build` from the repository root. Build or place the artifact bundle first, and keep it mounted read-only. Docker persists its SQLite database in a named volume.

## Tests

```powershell
& ./.venv/Scripts/python.exe -m pytest backend/tests -q
Set-Location frontend
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
```

The automated backend integration test trains a tiny TensorFlow fixture inside a temporary test directory. Browser tests use an installed Google Chrome and an isolated SQLite database. Set `GUARDIAN_BROWSER=msedge` to use Microsoft Edge. To run the trained browser workflow, set `GUARDIAN_BROWSER_ARTIFACTS` and `GUARDIAN_TEST_SAMPLE` to absolute paths before running the browser suite. Published benchmark measurements must come from a documented dataset run.

## Project guide

- [Academic report and architecture](docs/research.md)
- [Dataset documentation](docs/dataset.md)
- [Model card](docs/model-card.md)
- [API and local operations](docs/api.md)
- [Jury presentation, user manual and viva](docs/demonstration.md)
