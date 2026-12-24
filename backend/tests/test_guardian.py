import time

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from backend.app import main, operations
from backend.app.reporting import csv_download
from backend.app.validation import normalize, parse_csv
from ml.data import fit_preprocessing, label, load_dataset, split_dataset, transform
from ml.engine import GuardianModel
from ml.train import save


@pytest.fixture
def local(tmp_path, monkeypatch):
    database = create_engine(f"sqlite:///{tmp_path / 'test.sqlite'}",connect_args={"check_same_thread":False})
    @event.listens_for(database,"connect")
    def foreign_keys(connection,_):
        connection.execute("PRAGMA foreign_keys=ON")
    session = sessionmaker(database,expire_on_commit=False)
    monkeypatch.setattr(main,"engine",database)
    monkeypatch.setattr(main,"Session",session)
    monkeypatch.setattr(operations,"Session",session)
    monkeypatch.setattr(main,"ARTIFACTS",tmp_path/"bundle")
    yield tmp_path/"bundle"
    database.dispose()


@pytest.fixture
def trained(local):
    import tensorflow as tf
    tf.keras.utils.set_random_seed(42)
    local.mkdir()
    X=np.asarray([[1.],[2.],[3.],[20.],[21.],[22.]],dtype=np.float32)
    prep=fit_preprocessing(pd.DataFrame({"flow_duration":X[:,0]}),["flow_duration"])
    model=tf.keras.Sequential([tf.keras.Input(shape=(1,)),tf.keras.layers.Dense(8,activation="relu"),
                               tf.keras.layers.Dense(2)])
    model.compile(optimizer="adam",loss=tf.keras.losses.SparseCategoricalCrossentropy(from_logits=True))
    for _ in range(6):
        model.train_on_batch(transform(X,prep),np.asarray([0,0,0,1,1,1]))
    model.save(local/"best.keras")
    save(local,"manifest.json",{"version":"test-fixture","classes":["Benign","DoS"],"features":["flow_duration"],
                                "temperature":1.,"review_threshold":.99})
    save(local,"preprocessing.json",prep)
    return local


def test_missing_model(local):
    with TestClient(main.app,base_url="http://localhost") as client:
        health=client.get("/api/health")
        assert health.status_code==200 and not health.json()["model"]["ready"]
        assert client.get("/api/dashboard").json()["total"]==0
        assert client.get("/api/model/metrics").json()=={"metrics":None}
        assert client.post("/api/predict",json={"features":{"Flow Duration":20}}).status_code==503
        assert client.post("/api/reports",json={},headers={"Origin":"https://example.com"}).status_code==403
        assert client.post("/api/reports",json={},headers={"Origin":"http://localhost:5173","Sec-Fetch-Site":"cross-site"}).status_code==403
        assert client.post("/api/datasets/sample").status_code==503
        assert client.get("/openapi.json").status_code==200


def test_cross_site_allowlist(local, monkeypatch):
    monkeypatch.setattr(main,"ALLOW_CROSS_SITE",True)
    monkeypatch.setattr(main,"ORIGINS",["https://guardian-app.web.app"])
    with TestClient(main.app,base_url="http://localhost") as client:
        allowed={"Origin":"https://guardian-app.web.app","Sec-Fetch-Site":"cross-site"}
        blocked={"Origin":"https://evil.example","Sec-Fetch-Site":"cross-site"}
        assert client.post("/api/reports",json={},headers=allowed).status_code==201
        assert client.post("/api/reports",json={},headers=blocked).status_code==403


def test_load_and_validate(tmp_path):
    first=tmp_path/"first.csv"
    first.write_text("Flow Duration,Flow Packets/s,Destination Port,Label\n1,2,80,BENIGN\n1,2,81,BENIGN\n3,Infinity,90,DoS Hulk\n4,8,90,DoS Hulk\n4,8,90,Benign\n5,bad,80,Web Attack - XSS - Attempted\n")
    clean,features,quality=load_dataset([first],"wtmc2021-final",chunk_size=2)
    assert features==["flow_duration","flow_packets_s"]
    assert len(clean)==2 and quality["duplicates_removed"]==1 and quality["conflicting_rows"]==2
    assert quality["infinite"]["flow_packets_s"]==1 and quality["attempted_excluded"]==1
    assert label("PortScan")=="Port Scan" and label("DDoS")=="DDoS"
    with pytest.raises(ValueError,match="corrected"):
        load_dataset([first],"cic-original")
    rows=pd.DataFrame({"label":["Benign"]*7+["DoS"]*7,"capture":["day"]*14,"duration":range(14)})
    _,train,val,test,mode,_=split_dataset(rows,42)
    assert len(set(train)|set(val)|set(test))==14 and mode=="stratified distinct flows"


def test_preprocessing_and_csv():
    prep=fit_preprocessing(pd.DataFrame({"flow_duration":[1,2,3],"constant":[4,4,4]}),["flow_duration","constant"])
    assert prep["excluded_constant"]==["constant"]
    assert transform([[None],[2]],prep).tolist()==[[0.],[0.]]
    features=prep["features"]
    assert normalize({"Flow Duration":"2","Destination Port":"80"},features)["values"]==[2.]
    with pytest.raises(ValueError,match="Missing required"):
        normalize({"port":1},features)
    with pytest.raises(ValueError,match="Invalid numeric"):
        normalize({"Flow Duration":"text"},features)
    with pytest.raises(ValueError,match="duplicate"):
        parse_csv("flows.csv",b"Flow Duration,flow duration\n1,2",features,prep["reference"])
    safe,rows,rejected,warnings,_=parse_csv("../flows.csv",b"Flow Duration,Label\n1,BENIGN\ntext,DoS Hulk\n",features,prep["reference"])
    assert safe=="flows.csv" and len(rows)==rejected==len(warnings)==1
    assert csv_download(["field"],[["=SUM(A1)"],["\tSheet"]]).splitlines()[1]=="'=SUM(A1)"


def test_complete_workflow(trained):
    model=GuardianModel(trained)
    raw,calibrated=model.predict([[20],[2]])
    np.testing.assert_allclose(calibrated.sum(axis=1),1.,atol=1e-6)
    assert raw.shape==(2,2)
    with TestClient(main.app,base_url="http://localhost") as client:
        assert client.get("/api/model/info").json()["ready"]
        params={"features":{"Flow Duration":20,"Timestamp":"2017-07-05T09:00:00+00:00","Destination IP":"192.0.2.2"}}
        single=client.post("/api/predict",json=params)
        assert single.status_code==201,single.text
        flow=single.json()["flows"][0]["id"]
        assert client.get(f"/api/explain/{flow}").json()["attributions"][0]["feature"]=="flow_duration"
        assert client.post("/api/predict/batch",json={"rows":[params,params]}).json()["analysis"]["processed"]==2
        chronology=client.get("/api/timeline").json()
        assert len(chronology["timeline"])==3 and any(len(group["flows"])==2 for group in chronology["groups"])
        assert client.post("/api/predict",json={"features":{"bad":1}}).status_code==422
        invalid=client.post("/api/datasets/upload",files={"file":("dataset.csv",b"bad\n3","text/csv")})
        assert invalid.status_code==422
        csv="Flow Duration,Label\n"+"".join(f"{i},BENIGN\n" for i in range(1,20))
        upload=client.post("/api/datasets/upload",files={"file":("dataset.csv",csv,"text/csv")})
        assert upload.status_code==201,upload.text
        source=upload.json()["id"]
        job=client.post("/api/analyses",json={"upload_id":source}).json()
        for _ in range(40):
            analysis=client.get("/api/analyses/"+job["id"]).json()
            if analysis["status"]=="Complete":
                break
            time.sleep(.1)
        assert analysis["processed"]==19 and analysis["result"]["labeled_rows"]==19
        replay=client.post("/api/replay/start",json={"upload_id":source,"speed":.25}).json()
        controls={"analysis_id":replay["id"]}
        for action,status in [("pause","Paused"),("resume","Running"),("stop","Stopped")]:
            result=client.post("/api/replay/"+action,json=controls)
            assert result.status_code==200,result.text
            assert result.json()["status"]==status
        reset=client.post("/api/replay/reset",json=controls|{"speed":.25})
        assert reset.status_code==200 and reset.json()["id"]!=replay["id"]
        assert client.post("/api/replay/stop",json={"analysis_id":reset.json()["id"]}).status_code==200
        case=client.post("/api/incidents",json={"flow_id":flow}).json()["id"]
        assert client.patch(f"/api/incidents/{case}",json={"action":"assign","assigned_to":"Analyst"}).json()["status"]=="In review"
        assert client.post(f"/api/incidents/{case}/notes",json={"text":"Checked authorized logs."}).status_code==201
        assert client.post(f"/api/flows/{flow}/feedback",json={"opinion":"Uncertain"}).status_code==201
        report=client.post("/api/reports",json={}).json()["id"]
        assert client.get(f"/api/reports/{report}?format=pdf").content.startswith(b"%PDF")
        report_csv=client.get(f"/api/reports/{report}?format=csv")
        assert report_csv.status_code==200 and report_csv.text.splitlines()[0]=="Measure,Value"
        assert "model_version" in client.get("/api/flows/export").text
        assert client.delete(f"/api/datasets/{source}").status_code==204
        config=client.get("/api/settings").json()
        assert client.patch("/api/settings",json=config|{"retention_days":45}).status_code==200
    with TestClient(main.app,base_url="http://localhost") as client:
        assert client.get(f"/api/incidents/{case}").json()["notes"][0]["text"]=="Checked authorized logs."
        assert client.get(f"/api/reports/{report}").status_code==200
        assert client.get("/api/settings").json()["retention_days"]==45
