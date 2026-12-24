import asyncio
from datetime import datetime, timedelta, timezone
import logging
from threading import Lock
from time import perf_counter

from sqlalchemy import delete, func, select

from backend.app.storage import Alert, Analysis, Audit, Flow, Incident, Session, Upload, settings

log = logging.getLogger("guardian")
ACTIVE = ("Running", "Paused")
RECOMMENDATIONS = {
    "Benign": "Check related telemetry if other evidence indicates unusual activity.",
    "DoS": "Compare service capacity, request rates, and availability logs for the affected service.",
    "DDoS": "Review aggregate rates and source diversity with the network operations team.",
    "Port Scan": "Check authorized inventory jobs and review service access logs.",
    "Brute Force": "Review authentication failures and verify approved account activity.",
    "Botnet": "Correlate endpoint telemetry and review recurring outbound connections.",
    "Web Attack": "Review application and reverse proxy logs for the affected service.",
    "Infiltration": "Preserve endpoint and network logs for analyst-led investigation.",
    "Heartbleed": "Verify the affected service inventory and its patch status."
}


def score(model, rows, threshold):
    raw, calibrated = model.predict([row["values"] for row in rows])
    benign = model.classes.index("Benign")
    for row, raw_prob, probabilities in zip(rows, raw, calibrated):
        index = int(probabilities.argmax())
        category = model.classes[index]
        confidence = float(probabilities[index])
        malicious = float(1-probabilities[benign])
        impact = .8 if category in {"Port Scan", "Brute Force"} else 1.
        risk = round(100 * malicious * impact, 2)
        severity = next(name for floor,name in [(90,"Critical"),(70,"High"),(45,"Medium"),(20,"Low"),(0,"Informational")] if risk >= floor)
        yield Flow(metadata_fields=row["meta"], features=row["values"], classification=category,
                   severity=severity, risk=risk, confidence=confidence, raw_confidence=float(raw_prob[index]),
                   malicious_probability=malicious, probabilities=dict(zip(model.classes,probabilities.tolist())),
                   review=confidence < threshold, actual=row["actual"], model_version=model.info["version"],
                   recommendation=RECOMMENDATIONS.get(category,"Correlate the flow with independent service logs."))


def supervised(db, analysis_id, classes):
    labeled = db.execute(select(Flow.actual, Flow.classification, func.count()).where(
        Flow.analysis_id == analysis_id, Flow.actual.is_not(None)).group_by(Flow.actual,Flow.classification)).all()
    counts = [(a,p,n) for a,p,n in labeled if a in classes]
    known = sum(n for _,_,n in counts)
    if not known:
        return None
    return {"labeled_rows":known, "unsupported_labels":sum(n for _,_,n in labeled)-known,
            "accuracy":sum(n for a,p,n in counts if a == p)/known,
            "false_positives":sum(n for a,p,n in counts if a == "Benign" and p != "Benign"),
            "false_negatives":sum(n for a,p,n in counts if a != "Benign" and p == "Benign")}


def persist_batch(db, model, analysis, rows):
    config = settings(db)
    threshold = config["review_threshold"]
    if threshold is None:
        threshold = model.info["review_threshold"]
    start = perf_counter()
    flows = list(score(model, rows, threshold))
    analysis.elapsed += perf_counter() - start
    for flow in flows:
        flow.analysis_id = analysis.id
        db.add(flow)
    db.flush()
    for flow in flows:
        if flow.classification == "Benign" and not flow.review:
            continue
        meta = flow.metadata_fields
        endpoint = meta.get("destination_ip")
        if endpoint and meta.get("recorded_utc"):
            window = timedelta(minutes=config["correlation_minutes"])
            stamp = datetime.fromisoformat(meta["recorded_utc"])
            conditions = (Flow.analysis_id == analysis.id, Flow.classification == flow.classification,
                          Flow.metadata_fields["destination_ip"].as_string() == endpoint,
                          Flow.metadata_fields["recorded_utc"].as_string().between(
                              (stamp-window).isoformat(), (stamp+window).isoformat()))
            repeats = db.scalar(select(func.count()).where(*conditions))
        else:
            repeats = 1
        priority = min(100, round(.85*flow.risk + 10*flow.confidence + min(5,repeats-1),2))
        db.add(Alert(flow_id=flow.id, priority=priority))
    analysis.processed += len(flows)
    db.flush()
    if analysis.processed == analysis.total:
        analysis.status = "Complete"
        analysis.result = supervised(db, analysis.id, model.classes)
    return flows


class Jobs:
    def __init__(self, model):
        self.model = model
        self.tasks = {}
        self.speed = {}
        self.revision = 0
        self.lock = Lock()

    def changed(self):
        self.revision += 1

    def launch(self, identity, speed=None):
        self.speed[identity] = speed
        self.tasks[identity] = asyncio.create_task(self.run(identity))
        self.changed()

    def step(self, identity):
        with self.lock, Session.begin() as db:
            job = db.get(Analysis, identity)
            if not job or job.status != "Running":
                return job.status if job else "Stopped"
            upload = db.get(Upload, job.upload_id)
            if not upload:
                job.status = "Failed"
                return "Failed"
            speed = self.speed[identity]
            count = max(1,int(8*speed)) if speed is not None else 256
            persist_batch(db,self.model,job,upload.rows[job.processed:job.processed+count])
            return job.status

    async def run(self, identity):
        try:
            while True:
                state = await asyncio.to_thread(self.step,identity)
                self.changed()
                if state not in ACTIVE:
                    break
                await asyncio.sleep(.65 if self.speed[identity] is not None else .01)
        except Exception:
            log.exception("Analysis processing failed")
            with self.lock, Session.begin() as db:
                job = db.get(Analysis,identity)
                if job and job.status in ACTIVE:
                    job.status = "Failed"
            self.changed()
        finally:
            self.tasks.pop(identity,None)
            self.speed.pop(identity,None)


def filter_flows(session_id=None, start=None, end=None):
    conditions = []
    if session_id:
        conditions.append(Flow.analysis_id == session_id)
    if start:
        conditions.append(Flow.created >= start.isoformat())
    if end:
        conditions.append(Flow.created < (end+timedelta(days=1)).isoformat())
    return conditions


def summary(db, conditions):
    distribution = [{"name":value,"count":count} for value,count in db.execute(
        select(Flow.classification,func.count()).where(*conditions).group_by(Flow.classification)).all()]
    severity = [{"name":value,"count":count} for value,count in db.execute(
        select(Flow.severity,func.count()).where(*conditions).group_by(Flow.severity)).all()]
    statuses = [{"name":value,"count":count} for value,count in db.execute(select(Incident.status,func.count()).join(
        Flow,Flow.id==Incident.flow_id).where(*conditions).group_by(Incident.status)).all()]
    time_bucket = func.substr(Flow.created,1,19)
    activity = [{"time":time,"total":total,"benign":benign,"flagged":total-benign} for time,total,benign in db.execute(
        select(time_bucket,func.count(),func.count().filter(Flow.classification=="Benign"))
        .where(*conditions).group_by(time_bucket).order_by(time_bucket.desc()).limit(120)).all()][::-1]
    alerts = [{"id":row.id,"classification":row.classification,"severity":row.severity,
               "created":row.created,"priority":priority} for row,priority in db.execute(
        select(Flow,Alert.priority).join(Alert).where(*conditions).order_by(Alert.created.desc(),Alert.priority.desc()).limit(6))]
    total = sum(row["count"] for row in distribution)
    benign = next((row["count"] for row in distribution if row["name"]=="Benign"),0)
    session_ids = select(Flow.analysis_id).where(*conditions).distinct()
    analyzed,elapsed = db.execute(select(func.sum(Analysis.processed),func.sum(Analysis.elapsed))
                                  .where(Analysis.id.in_(session_ids))).one()
    return {"total":total,"benign":benign,"flagged":total-benign,
            "high_risk":sum(row["count"] for row in severity if row["name"] in {"High","Critical"}),
            "unresolved":sum(row["count"] for row in statuses if row["name"] not in {"Resolved","False positive"}),
            "throughput":round(analyzed/elapsed,2) if elapsed else None, "activity":activity,
            "distribution":distribution,"severity":severity,"incidents":statuses,"alerts":alerts}


def purge(db):
    cutoff = (datetime.now(timezone.utc)-timedelta(days=settings(db)["retention_days"])).isoformat()
    active = select(Analysis.upload_id).where(Analysis.status.in_(ACTIVE),Analysis.upload_id.is_not(None))
    count = db.execute(delete(Upload).where(Upload.created < cutoff, Upload.id.not_in(active))).rowcount
    if count:
        db.add(Audit(action=f"Removed {count} expired uploaded datasets"))
    return count
