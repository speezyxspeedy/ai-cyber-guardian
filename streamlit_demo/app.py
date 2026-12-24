"""Local companion using the same trained Keras model and preprocessing schema."""
import csv
import os
from pathlib import Path
import sys

import pandas as pd
import streamlit as st
from dotenv import load_dotenv

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.app.validation import parse_csv
from backend.app.storage import MAX_BYTES
from ml.engine import GuardianModel

load_dotenv()
st.set_page_config(page_title="AI Cyber Guardian",page_icon="🛡️",layout="wide")
st.title("AI Cyber Guardian")
st.caption("Detect. Understand. Defend. · Recorded CSV companion")


@st.cache_resource
def load_bundle(path):
    return GuardianModel(path)


model=load_bundle(os.getenv("GUARDIAN_ARTIFACTS","ml/artifacts"))
if model.model is None:
    st.warning("Model Not Trained. Load a trusted bundle and restart Streamlit.")
    st.stop()
st.success(f"Model ready · {model.info['version']} · {model.info['dataset_version']}")
if model.info.get("subset_limit"):
    st.info("Development subset model. Its evaluation applies to the selected subset.")
uploaded=st.file_uploader("Authorized recorded flow CSV",type=["csv"])
if uploaded:
    try:
        if uploaded.size>MAX_BYTES:
            raise ValueError("CSV exceeds the local upload limit.")
        _,rows,rejected,warnings,drift=parse_csv(uploaded.name,uploaded.getvalue(),model.features,model.pipeline["reference"])
        frame=pd.DataFrame([row["values"] for row in rows],columns=model.features)
        st.caption(f"{len(rows):,} valid rows · {rejected:,} rejected")
        st.dataframe(frame.head(10))
        for warning in warnings[:5]:
            st.warning(warning)
        if drift:
            st.info("Distribution shift signals detected. Review feature differences.")
            st.dataframe(pd.DataFrame(drift))
        batch_size=256
        if st.button("Analyze recorded flows",type="primary"):
            result=[]
            for start in range(0,len(rows),batch_size):
                _,probabilities=model.predict(frame.iloc[start:start+batch_size])
                for p in probabilities:
                    result.append({"classification":model.classes[p.argmax()],"confidence":p.max(),
                                   "malicious_probability":1-p[model.classes.index("Benign")],
                                   "requires_review":p.max()<model.info["review_threshold"]})
            st.session_state["analysis"] = (uploaded.file_id,result)
        cached=st.session_state.get("analysis")
        if cached and cached[0]==uploaded.file_id:
            predictions=pd.DataFrame(cached[1])
            st.bar_chart(predictions.classification.value_counts())
            st.dataframe(predictions)
            st.download_button("Export predictions",predictions.to_csv(index=False),"guardian-companion.csv","text/csv")
            index=st.number_input("Explain row",1,len(predictions),1)-1
            explanation=model.explain(rows[index]["values"],predictions.iloc[index].classification)
            st.dataframe(pd.DataFrame(explanation))
    except (ValueError,csv.Error) as exc:
        st.error(str(exc))
