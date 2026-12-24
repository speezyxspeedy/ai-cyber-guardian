"""AI Cyber Guardian local API. Run one Uvicorn worker for replay."""
import asyncio
import csv
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
import json
import logging
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import String, cast, func, or_, select, text, update
from sqlalchemy.exc import IntegrityError

from backend.app.operations import ACTIVE, Jobs, filter_flows, persist_batch, purge, summary
from backend.app.reporting import csv_download, pdf_report, report_rows
from backend.app.storage import (ALLOW_CROSS_SITE, ARTIFACTS, HOSTS, MAX_BYTES, MAX_ROWS, ORIGINS, Alert, Analysis, Audit, Feedback,
                                 Flow, Incident, ModelVersion, Note, Report, Session, Setting, Upload, engine, initialize, settings)
from backend.app.validation import normalize, parse_csv
from ml.engine import GuardianModel

log = logging.getLogger("guardian")
api = APIRouter(prefix="/api")


@asynccontextmanager
async def lifespan(app):
    initialize(engine)
    app.state.model = GuardianModel(ARTIFACTS)
    app.state.jobs = Jobs(app.state.model)
    app.state.upload_slots = asyncio.Semaphore(2)
    with Session.begin() as db:
        db.execute(update(Analysis).where(Analysis.status.in_(ACTIVE)).values(status="Interrupted"))
        model = app.state.model
        if model.model is not None and not db.get(ModelVersion,model.info["version"]):
            db.add(ModelVersion(id=model.info["version"],manifest=model.info,evaluation=artifact(model,"metrics.json") or {}))
        purge(db)
    yield
    tasks = tuple(app.state.jobs.tasks.values())
    if tasks:
        with app.state.jobs.lock, Session.begin() as db:
            db.execute(update(Analysis).where(Analysis.status.in_(ACTIVE)).values(status="Interrupted"))
        await asyncio.gather(*tasks,return_exceptions=True)


app = FastAPI(title="AI Cyber Guardian",version="1.0.0",lifespan=lifespan,docs_url=None,redoc_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=HOSTS)
app.add_middleware(CORSMiddleware,allow_origins=ORIGINS,allow_methods=["GET","POST","PATCH","DELETE"],allow_headers=["Content-Type"])


@app.middleware("http")
async def local_request(request, call_next):
    if request.method in {"POST","PATCH","DELETE"}:
        origin = request.headers.get("origin")
        cross_site = request.headers.get("sec-fetch-site") == "cross-site"
        if (origin and origin not in ORIGINS) or (cross_site and not (ALLOW_CROSS_SITE and origin in ORIGINS)):
            return JSONResponse({"detail":"Origin is outside the local workspace."}, status_code=403)
        length = request.headers.get("content-length","")
        if length and (not length.isdecimal() or len(length)>12 or int(length)>MAX_BYTES+65536):
            return JSONResponse({"detail":"Request exceeds the upload limit."}, status_code=413)
        if request.headers.get("transfer-encoding") and not ALLOW_CROSS_SITE:
            return JSONResponse({"detail":"Send a bounded request with Content-Length."}, status_code=411)
    if request.method == "POST" and request.url.path == "/api/datasets/upload":
        slots = request.app.state.upload_slots
        if slots.locked():
            return JSONResponse({"detail":"The CSV validation slots are busy. Try again shortly."},status_code=429)
        async with slots:
            response = await call_next(request)
    else:
        response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_, exc):
    return JSONResponse({"detail":[{"loc":error["loc"],"msg":error["msg"]} for error in exc.errors()]},status_code=422)


@app.exception_handler(Exception)
async def unexpected_error(_, exc):
    log.error("Request failed: %s",type(exc).__name__)
    return JSONResponse({"detail":"The local service could not complete this request."},status_code=500)


def artifact(model, name):
    try:
        return model.read(name)
    except (OSError,ValueError):
        return None


def ready(request):
    model = request.app.state.model
    if model.model is None:
        raise HTTPException(503,"Model Not Trained. Train or place a trusted artifact bundle and restart the backend.")
    return model


def get(db, entity, identity):
    record = db.get(entity,identity)
    if record is None:
        raise HTTPException(404,"Record not found.")
    return record


def info(request):
    model = request.app.state.model
    return {"ready":model.model is not None,"status":"Model ready" if model.model is not None else "Model Not Trained",
            "artifact_error":model.error,"metadata":model.info if model.model is not None else None}


@api.get("/health")
def health(request: Request):
    with Session() as db:
        db.execute(text("SELECT 1"))
    return {"status":"operational","database":"connected","mode":"local/offline",
            "max_upload_bytes":MAX_BYTES,"max_rows":MAX_ROWS,"model":info(request)}


@api.get("/model/info")
def model_info(request: Request):
    return info(request)


@api.get("/model/metrics")
def model_metrics(request: Request):
    return {"metrics":artifact(request.app.state.model,"metrics.json")}


@api.get("/dataset/summary")
def dataset_summary(request: Request):
    return {"dataset":artifact(request.app.state.model,"dataset.json")}


@api.get("/dashboard")
def dashboard(request: Request, session_id: str | None = None, start: date | None = None, end: date | None = None):
    if start and end and start > end:
        raise HTTPException(422,"Start date must precede end date.")
    with Session() as db:
        result = summary(db,filter_flows(session_id,start,end))
    metrics = artifact(request.app.state.model,"metrics.json") or {}
    tf = metrics.get("comparison",{}).get("TensorFlow",{})
    return result | {"model":info(request),"performance":{k:tf[k] for k in ("macro_f1","fpr","fnr") if k in tf}}


@api.get("/datasets")
def uploads():
    with Session() as db:
        return [upload.data(("rows",)) | {"valid":len(upload.rows)} for upload in
                db.scalars(select(Upload).order_by(Upload.created.desc()).limit(70))]


@api.post("/datasets/upload",status_code=201)
async def upload_csv(request: Request, file: Annotated[UploadFile, File()]):
    model = ready(request)
    try:
        payload = await file.read(MAX_BYTES+1)
    finally:
        await file.close()
    if len(payload)>MAX_BYTES:
        raise HTTPException(413,"CSV exceeds the upload size limit.")
    try:
        name,rows,rejected,warnings,drift = await asyncio.to_thread(
            parse_csv,file.filename or "",payload,model.features,model.pipeline["reference"])
    except (ValueError,csv.Error) as error:
        raise HTTPException(422,str(error)) from error
    with Session.begin() as db:
        record = Upload(filename=name,rows=rows,rejected=rejected,warnings=warnings,drift=drift,feature_schema=model.features)
        db.add(record)
        db.flush()
        return record.data(("rows",)) | {"valid":len(rows),"preview":rows[:5],"features":model.features}


@api.post("/datasets/sample",status_code=201)
async def upload_sample(request: Request):
    model = ready(request)
    sample = Path("data/samples/heldout.csv")
    if not sample.is_file():
        raise HTTPException(404,"Built-in sample CSV is not bundled in this environment.")
    payload = await asyncio.to_thread(sample.read_bytes)
    try:
        name,rows,rejected,warnings,drift = await asyncio.to_thread(
            parse_csv,"heldout.csv",payload,model.features,model.pipeline["reference"])
    except (ValueError,csv.Error) as error:
        raise HTTPException(422,str(error)) from error
    with Session.begin() as db:
        record = Upload(filename=name,rows=rows,rejected=rejected,warnings=warnings,drift=drift,feature_schema=model.features)
        db.add(record)
        db.flush()
        return record.data(("rows",)) | {"valid":len(rows),"preview":rows[:5],"features":model.features}


@api.delete("/datasets/{identity}",status_code=204)
def delete_upload(identity: str):
    with app.state.jobs.lock, Session.begin() as db:
        row = get(db,Upload,identity)
        active = db.scalar(select(Analysis.id).where(Analysis.upload_id==identity,Analysis.status.in_(ACTIVE)).limit(1))
        if active:
            raise HTTPException(409,"Stop the active analysis before deleting this upload.")
        db.delete(row)
        db.add(Audit(action="Deleted uploaded dataset"))
    return Response(status_code=204)


class Prediction(BaseModel):
    features: dict[str,Any] = Field(min_length=1,max_length=256)


class BatchPrediction(BaseModel):
    rows: list[Prediction] = Field(min_length=1,max_length=512)


def direct(request, payload, mode):
    model = ready(request)
    try:
        rows = [normalize(item.features,model.features) for item in payload]
        with Session.begin() as db:
            analysis = Analysis(mode=mode,status="Running",version=model.info["version"],total=len(rows))
            db.add(analysis)
            db.flush()
            flows = persist_batch(db,model,analysis,rows)
            result = {"analysis":analysis.data(),"flows":[row.data() for row in flows]}
        request.app.state.jobs.changed()
        return result
    except ValueError as error:
        raise HTTPException(422,str(error)) from error


@api.post("/predict",status_code=201)
def predict(request: Request, payload: Prediction):
    return direct(request,[payload],"single")


@api.post("/predict/batch",status_code=201)
def predict_batch(request: Request, payload: BatchPrediction):
    return direct(request,payload.rows,"batch")


class Analyze(BaseModel):
    upload_id: str = Field(min_length=32,max_length=32)


class ReplayStart(Analyze):
    speed: float | None = Field(default=None,ge=.25,le=8)


async def start_job(request, payload, mode):
    model = ready(request)
    jobs = request.app.state.jobs
    if len(jobs.tasks)>=2 or (mode=="replay" and any(speed is not None for speed in jobs.speed.values())):
        raise HTTPException(409,"An active job is using this processing slot.")
    with Session.begin() as db:
        upload = get(db,Upload,payload.upload_id)
        if upload.feature_schema != model.features:
            raise HTTPException(409,"Upload again with the currently loaded model.")
        speed = (payload.speed or settings(db)["replay_speed"]) if mode=="replay" else None
        job = Analysis(upload_id=upload.id,mode=mode,status="Running",total=len(upload.rows),version=model.info["version"])
        db.add(job)
        db.flush()
    jobs.launch(job.id,speed)
    return job.data()


@api.post("/analyses",status_code=202)
async def analyze(request: Request, payload: Analyze):
    return await start_job(request,payload,"upload")


@api.get("/analyses")
def analyses():
    with Session() as db:
        return [row.data() for row in db.scalars(select(Analysis).order_by(Analysis.created.desc()).limit(100))]


@api.get("/analyses/{identity}")
def analysis(identity: str):
    with Session() as db:
        obj = get(db,Analysis,identity)
        return obj.data() | {"summary":summary(db,filter_flows(identity))}


@api.post("/replay/start",status_code=202)
async def replay_start(request: Request, payload: ReplayStart):
    return await start_job(request,payload,"replay")


class ReplayControl(BaseModel):
    analysis_id: str = Field(min_length=32,max_length=32)
    speed: float | None = Field(default=None,ge=.25,le=8)


@api.get("/replay")
def replay_status(request: Request):
    with Session() as db:
        record = db.scalar(select(Analysis).where(Analysis.mode=="replay").order_by(
            Analysis.created.desc(),Analysis.id.desc()).limit(1))
        if not record:
            return None
        return record.data() | {"speed":request.app.state.jobs.speed.get(record.id)}


@api.post("/replay/{action}")
async def replay_action(request: Request, action: Literal["pause","resume","stop","reset","speed"], payload: ReplayControl):
    jobs = request.app.state.jobs
    new_replay = None
    with jobs.lock, Session.begin() as db:
        job = get(db,Analysis,payload.analysis_id)
        if job.mode != "replay":
            raise HTTPException(409,"The selected analysis is not a replay.")
        if action=="reset":
            if job.status in ACTIVE:
                raise HTTPException(409,"Stop the replay before resetting.")
            if not job.upload_id:
                raise HTTPException(409,"The replay source has expired.")
            new_replay = ReplayStart(upload_id=job.upload_id,speed=payload.speed)
        elif action=="speed":
            if job.status not in ACTIVE or payload.speed is None:
                raise HTTPException(409,"An active replay and playback speed are required.")
            jobs.speed[job.id] = payload.speed
        else:
            transitions = {"pause":(("Running",),"Paused"),"resume":(("Paused",),"Running"),
                           "stop":(ACTIVE,"Stopped")}
            allowed, status = transitions[action]
            if job.status not in allowed:
                raise HTTPException(409,"The replay is no longer in a compatible state.")
            job.status = status
    if new_replay:
        task = jobs.tasks.get(payload.analysis_id)
        if task:
            await task
        return await start_job(request,new_replay,"replay")
    jobs.changed()
    return job.data()


@api.get("/events")
async def events(request: Request):
    async def stream():
        version = -1
        jobs = request.app.state.jobs
        while not await request.is_disconnected():
            if jobs.revision != version:
                version = jobs.revision
                yield f"data: {json.dumps({'revision':version})}\n\n"
            else:
                yield ": keep-alive\n\n"
            await asyncio.sleep(.8)
    return StreamingResponse(stream(),media_type="text/event-stream",headers={"X-Accel-Buffering":"no"})


def flow_conditions(session_id, q, severity, classification, review, start, end):
    conditions = filter_flows(session_id,start,end)
    if severity:
        conditions.append(Flow.severity==severity)
    if classification:
        conditions.append(Flow.classification==classification)
    if review is not None:
        conditions.append(Flow.review==review)
    if q:
        conditions.append(or_(Flow.id.icontains(q,autoescape=True),Flow.classification.icontains(q,autoescape=True),
                              cast(Flow.metadata_fields,String).icontains(q,autoescape=True)))
    return conditions


@api.get("/flows")
def flows(session_id: str | None=None, q: str=Query("",max_length=120),
          severity: str | None=None, classification: str | None=None,review: bool | None=None,
          start: date | None=None,end: date | None=None,
          sort: Literal["recent","risk","confidence"]="recent",
          page: int=Query(1,ge=1,le=10000),size: int=Query(25,ge=1,le=100)):
    conditions = flow_conditions(session_id,q,severity,classification,review,start,end)
    order = {"recent":Flow.created,"risk":Flow.risk,"confidence":Flow.confidence}[sort]
    with Session() as db:
        items = db.execute(select(Flow,ModelVersion).outerjoin(ModelVersion,ModelVersion.id==Flow.model_version)
                           .where(*conditions).order_by(order.desc(),Flow.id.desc()).offset((page-1)*size).limit(size))
        fields = ("total_fwd_packets","total_backward_packets","flow_packets_s")
        output = []
        for item,version in items:
            values = dict(zip(version.manifest.get("features",[]),item.features)) if version else {}
            output.append(item.data(("features","probabilities")) |
                          {"packet_stats":{key:values[key] for key in fields if key in values}})
        return {"items":output,
                "total":db.scalar(select(func.count()).select_from(Flow).where(*conditions)),"page":page,"size":size}


@api.get("/flows/export")
def flow_export(session_id: str | None=None,q: str=Query("",max_length=120),severity: str | None=None,
                classification: str | None=None,review: bool | None=None,start: date | None=None,end: date | None=None):
    conditions = flow_conditions(session_id,q,severity,classification,review,start,end)
    fields = ("id","created","classification","severity","risk","confidence","actual","model_version")
    metadata = ("recorded_utc","source_ip","destination_ip","protocol")
    def stream():
        yield csv_download([*fields,*metadata],[])
        with Session() as db:
            rows = db.scalars(select(Flow).where(*conditions).order_by(Flow.created.desc()).execution_options(yield_per=500))
            batch = []
            for row in rows:
                batch.append([*(getattr(row,name) for name in fields),*(row.metadata_fields.get(name) for name in metadata)])
                if len(batch)==500:
                    yield csv_download(None,batch)
                    batch.clear()
            if batch:
                yield csv_download(None,batch)
    return StreamingResponse(stream(),media_type="text/csv",headers={"Content-Disposition":'attachment; filename="guardian-flows.csv"'})


@api.get("/flows/{identity}")
def flow(identity: str):
    with Session() as db:
        row = get(db,Flow,identity)
        version = db.get(ModelVersion,row.model_version)
        names = version.manifest.get("features",[]) if version else []
        return row.data(("features",)) | {"features":dict(zip(names,row.features))}


@api.get("/alerts")
def alerts():
    with Session() as db:
        rows = db.execute(select(Alert,Flow).join(Flow,Flow.id==Alert.flow_id)
                          .order_by(Alert.priority.desc(),Alert.created.desc()).limit(100))
        return [a.data() | {"flow":f.data(("features","probabilities"))} for a,f in rows]


@api.get("/timeline")
def timeline():
    with Session() as db:
        stamp = Flow.metadata_fields["recorded_utc"].as_string()
        rows = db.scalars(select(Flow).join(Alert).where(stamp.is_not(None)).order_by(stamp.desc()).limit(200)).all()
        minutes = settings(db)["correlation_minutes"]
        groups = {}
        timeline_rows = []
        for row in rows:
            event = row.data(("features","probabilities"))
            timeline_rows.append(event)
        for row in reversed(rows):
            recorded = datetime.fromisoformat(row.metadata_fields["recorded_utc"])
            endpoint = row.metadata_fields.get("destination_ip")
            if endpoint:
                key = (row.analysis_id,endpoint,row.classification)
                windows = groups.setdefault(key,[])
                if windows and recorded - datetime.fromisoformat(windows[-1]["start"]) <= timedelta(minutes=minutes):
                    windows[-1]["flows"].append(row.id)
                    windows[-1]["end"] = recorded.isoformat()
                else:
                    windows.append({"destination":endpoint,"classification":row.classification,"start":recorded.isoformat(),
                                    "end":recorded.isoformat(),"flows":[row.id]})
        return {"timeline":timeline_rows,"groups":[group for windows in groups.values() for group in windows if len(group["flows"])>1],
                "window_minutes":minutes}


@api.get("/incidents")
def incidents():
    with Session() as db:
        return [case.data() | {"flow":row.data(("features","probabilities"))} for case,row in db.execute(
            select(Incident,Flow).join(Flow,Flow.id==Incident.flow_id).order_by(Incident.created.desc()).limit(100))]


class IncidentCreate(BaseModel):
    flow_id: str = Field(min_length=32,max_length=32)


@api.post("/incidents",status_code=201)
def create_incident(request: Request,payload: IncidentCreate):
    try:
        with Session.begin() as db:
            get(db,Flow,payload.flow_id)
            case = db.scalar(select(Incident).where(Incident.flow_id==payload.flow_id))
            if case:
                return case.data()
            case = Incident(flow_id=payload.flow_id)
            db.add(case)
            db.flush()
            db.add(Audit(incident_id=case.id,action="Opened"))
        request.app.state.jobs.changed()
        return case.data()
    except IntegrityError:
        with Session() as db:
            case = db.scalar(select(Incident).where(Incident.flow_id==payload.flow_id))
            if case:
                return case.data()
        raise HTTPException(409,"The incident could not be created.")


@api.get("/incidents/{identity}")
def incident(identity: str):
    with Session() as db:
        case = get(db,Incident,identity)
        return case.data() | {"notes":[n.data() for n in db.scalars(select(Note).where(Note.incident_id==identity).order_by(Note.created))],
                              "history":[a.data() for a in db.scalars(select(Audit).where(Audit.incident_id==identity).order_by(Audit.created))]}


class IncidentPatch(BaseModel):
    action: Literal["acknowledge","assign","false_positive","resolve","reopen"]
    assigned_to: str | None = Field(default=None,max_length=100)

    @model_validator(mode="after")
    def validate_assignment(self):
        if self.action=="assign" and not (self.assigned_to or "").strip():
            raise ValueError("Provide an analyst name.")
        return self


@api.patch("/incidents/{identity}")
def update_incident(request: Request,identity: str,payload: IncidentPatch):
    status = {"acknowledge":"Acknowledged","assign":"In review","false_positive":"False positive",
              "resolve":"Resolved","reopen":"Open"}[payload.action]
    with Session.begin() as db:
        case = get(db,Incident,identity)
        if (case.status in {"Resolved","False positive"}) != (payload.action=="reopen"):
            raise HTTPException(409,"This action does not apply to the current incident status.")
        case.status = status
        if payload.action=="assign":
            case.assigned_to = payload.assigned_to.strip()
        db.add(Audit(incident_id=case.id,action=status))
        if payload.action=="false_positive":
            db.add(Feedback(flow_id=case.flow_id,opinion="False positive"))
    request.app.state.jobs.changed()
    return case.data()


class NoteBody(BaseModel):
    text: str = Field(min_length=1,max_length=2000)


@api.post("/incidents/{identity}/notes",status_code=201)
def add_note(identity: str,payload: NoteBody):
    if not payload.text.strip():
        raise HTTPException(422,"Provide a non-empty note.")
    with Session.begin() as db:
        get(db,Incident,identity)
        note = Note(incident_id=identity,text=payload.text.strip())
        db.add_all([note,Audit(incident_id=identity,action="Added investigation note")])
        db.flush()
        return note.data()


class FeedbackBody(BaseModel):
    opinion: Literal["Likely correct","False positive","Uncertain"]


@api.post("/flows/{identity}/feedback",status_code=201)
def feedback(identity: str,payload: FeedbackBody):
    with Session.begin() as db:
        get(db,Flow,identity)
        record = Feedback(flow_id=identity,opinion=payload.opinion)
        db.add(record)
        db.flush()
        return record.data()


@api.get("/explain/{identity}")
def explain(request: Request,identity: str):
    model = ready(request)
    with Session() as db:
        row = get(db,Flow,identity)
        if row.model_version!=model.info["version"]:
            raise HTTPException(409,"Use the matching model bundle to explain this prediction.")
        scores = model.explain(row.features,row.classification)
        names = ", ".join(part["feature"].replace("_"," ") for part in scores[:3] if part["contribution"] != 0)
        context = f"The largest signed contributions for {row.classification} came from {names}." if names else "The selected flow is close to the training-mean reference for this prediction."
        reference = model.pipeline["reference"]
        comparison = [{"feature":score["feature"],"value":score["value"],
                       "quantiles":reference[score["feature"]]["quantiles"]} for score in scores]
        return {"method":"Integrated Gradients","attributions":scores,"confidence":row.confidence,"comparison":comparison,
                "interpretation":context+" Compare the contributing features and independent telemetry during review."}


class AssistantQuestion(BaseModel):
    question: str = Field(min_length=1,max_length=1000)
    flow_id: str | None = None


CATEGORY_CONTEXT = {
    "Benign":"The model associated the flow with the benchmark's ordinary traffic class.",
    "DoS":"Denial of service describes impaired service availability.",
    "DDoS":"Distributed denial of service describes service disruption associated with multiple sources.",
    "Port Scan":"A port scan is a pattern of connections or attempts across multiple service endpoints.",
    "Brute Force":"This category describes repeated authentication attempts.",
    "Botnet":"This category describes traffic associated with coordinated, externally managed hosts.",
    "Web Attack":"This is a broad benchmark category for suspicious activity observed at a web application.",
    "Infiltration":"This benchmark category represents activity labeled as attempted or observed entry into the monitored environment.",
    "Heartbleed":"This category represents traffic labeled with a historical TLS implementation vulnerability."
}


@api.post("/assistant/query")
def assistant(request: Request,payload: AssistantQuestion):
    q = payload.question.casefold()
    if "ddos" in q or "denial of service" in q:
        answer = "DoS describes disruption of a service. DDoS is distributed across multiple sources. Review service availability telemetry and source diversity to distinguish the patterns."
    elif "evaluat" in q or "benchmark" in q:
        result = artifact(request.app.state.model,"metrics.json") or {}
        measured = result.get("comparison",{}).get("TensorFlow")
        answer = ("The held-out partition compares TensorFlow, logistic regression, random forest and the majority baseline. "
                  + (f"TensorFlow macro F1 was {measured['macro_f1']:.3f} over {result['test_rows']:,} held-out flows." if measured else
                     "Training and artifact export are required to show measured results."))
    elif "limit" in q:
        answer = "CIC-IDS2017 is a staged environment. Class coverage, capture overlap, and distribution changes can affect reliability. Use model probabilities and attributions as investigation evidence."
    elif payload.flow_id:
        value = flow(payload.flow_id)
        answer = (f"The selected flow was classified as {value['classification']} with {value['confidence']:.1%} calibrated confidence "
                  f"and a risk score of {value['risk']:.1f}/100. " + ("It was routed for review by the uncertainty threshold. " if value["review"] else ""))
        if any(word in q for word in ("why","explain","feature")):
            try:
                answer += explain(request,payload.flow_id)["interpretation"] + " "
            except HTTPException:
                answer += "The matching model bundle is required to compute its feature contributions. "
        context = CATEGORY_CONTEXT.get(value["classification"])
        if context:
            answer += context + " "
        answer += value["recommendation"]
    else:
        answer = "Choose an analyzed flow for prediction context and defensive guidance. You can also ask about DoS and DDoS, model evaluation, or system limitations."
    return {"answer":answer,"source":"Local knowledge base and saved analysis" if payload.flow_id else "Local knowledge base"}


class ReportFilter(BaseModel):
    session_id: str | None = None
    start: date | None = None
    end: date | None = None


@api.get("/reports")
def reports():
    with Session() as db:
        return [row.data() for row in db.scalars(select(Report).order_by(Report.created.desc()).limit(30))]


@api.post("/reports",status_code=201)
def create_report(request: Request,payload: ReportFilter):
    if payload.start and payload.end and payload.start>payload.end:
        raise HTTPException(422,"Start date must precede end date.")
    model = request.app.state.model
    result = artifact(model,"metrics.json") or {}
    performance = result.get("comparison",{}).get("TensorFlow",{})
    with Session.begin() as db:
        job = get(db,Analysis,payload.session_id) if payload.session_id else None
        if job and job.version != model.info.get("version"):
            version = db.get(ModelVersion,job.version)
            performance = version.evaluation.get("comparison",{}).get("TensorFlow",{}) if version else {}
        scope = filter_flows(payload.session_id,payload.start,payload.end)
        versions = list(db.scalars(select(Flow.model_version).where(*scope).distinct()))
        earliest,latest = db.execute(select(func.min(Flow.created),func.max(Flow.created)).where(*scope)).one()
        period = f"{earliest[:16]}–{latest[:16]} UTC" if earliest and latest else f"{payload.start or 'All dates'} through {payload.end or 'latest'}"
        high_risk = [{"id":f.id,"severity":f.severity,"classification":f.classification}
                     for f in db.scalars(select(Flow).where(*scope,Flow.severity.in_(("High","Critical")))
                                        .order_by(Flow.risk.desc(),Flow.created.desc()).limit(20))]
        if len(versions) > 1 or (versions and not job and versions[0] != model.info.get("version")):
            performance = {}
        report = Report(snapshot=summary(db,scope) | {
            "period":period.replace("T"," "),
            "high_risk_examples":high_risk,
            "version":", ".join(versions) or (job.version if job else model.info.get("version","Unavailable")),
            "metrics":{k:performance[k] for k in ("macro_f1","accuracy","fpr","fnr") if performance.get(k) is not None}})
        db.add(report)
        db.flush()
        return report.data()


@api.get("/reports/{identity}")
def report(identity: str, format: Literal["json","pdf","csv"]="json"):
    with Session() as db:
        record = get(db,Report,identity)
        if format=="json":
            return record.data()
        content = pdf_report(record) if format=="pdf" else csv_download(["Measure","Value"],report_rows(record))
        media = "application/pdf" if format=="pdf" else "text/csv"
        return Response(content,media_type=media,headers={
            "Content-Disposition":f'attachment; filename="guardian-{record.id[:10]}.{format}"'})


class SettingsBody(BaseModel):
    review_threshold: float | None = Field(default=None,ge=.05,le=1)
    replay_speed: float = Field(ge=.25,le=8)
    retention_days: int = Field(ge=1,le=365)
    correlation_minutes: int = Field(ge=1,le=120)
    appearance: Literal["midnight","contrast"]


@api.get("/settings")
def get_settings():
    with Session() as db:
        return settings(db)


@api.patch("/settings")
def save_settings(payload: SettingsBody):
    with Session.begin() as db:
        db.merge(Setting(id=1,values=payload.model_dump()))
        db.add(Audit(action="Updated workspace settings"))
    return payload


@api.post("/settings/purge")
def purge_uploads():
    with Session.begin() as db:
        return {"deleted":purge(db)}


app.include_router(api)


@app.get("/docs",include_in_schema=False)
def local_docs():
    return get_swagger_ui_html(openapi_url="/openapi.json",title="AI Cyber Guardian API",
                               swagger_js_url="/api/docs-assets/swagger-ui-bundle.js",
                               swagger_css_url="/api/docs-assets/swagger-ui.css",
                               swagger_favicon_url="/api/docs-assets/favicon-32x32.png")


@app.get("/api/docs-assets/{name}",include_in_schema=False)
def docs_asset(name: Literal["swagger-ui-bundle.js","swagger-ui.css","favicon-32x32.png"]):
    for directory in (Path("frontend/dist/docs-assets"),Path("frontend/node_modules/swagger-ui-dist")):
        source = directory / name
        if source.is_file():
            return FileResponse(source)
    raise HTTPException(503,"Install the frontend dependencies to use interactive documentation.")


dist = Path("frontend/dist")
if (dist/"index.html").exists():
    app.mount("/assets",StaticFiles(directory=dist/"assets"),name="assets")

    @app.get("/{path:path}",include_in_schema=False)
    def frontend(path: str):
        if path.startswith("api/"):
            raise HTTPException(404,"Endpoint not found.")
        return FileResponse(dist/"index.html")
