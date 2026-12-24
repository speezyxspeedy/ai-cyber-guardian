import csv
import io

from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def csv_download(headers, rows):
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    if headers is not None:
        writer.writerow(headers)
    for row in rows:
        writer.writerow(["'" + value if isinstance(value,str) and
                         (value.startswith(("\t","\r","\n")) or value.lstrip().startswith(("=","+","-","@"))) else value
                         for value in row])
    return output.getvalue()


def report_rows(report, include_guidance=True):
    snap = report.snapshot
    yield ("Report ID",report.id)
    yield ("Generated UTC",report.created)
    for key in ("period","version","total","benign","flagged","high_risk","unresolved"):
        yield (key.replace("_"," ").title(),snap[key])
    for item in snap["distribution"]:
        yield ("Classification · "+item["name"],item["count"])
    for item in snap["incidents"]:
        yield ("Incident · "+item["name"],item["count"])
    for item in snap.get("high_risk_examples",[]):
        yield ("Detection · "+item["id"],item["severity"]+" "+item["classification"])
    for key,value in snap["metrics"].items():
        yield ("Held-out test · "+key, f"{value:.4f}")
    if include_guidance:
        yield ("Defensive actions", "Review high-risk detections against independent logs and document analyst decisions.")
        yield ("Limitations", "Recorded flow classifications and confidence are statistical signals scoped to the selected model.")


def pdf_report(report):
    from html import escape
    output = io.BytesIO()
    styles = getSampleStyleSheet()
    parts = [Paragraph("AI Cyber Guardian",styles["Title"]),
             Paragraph("Security Operations • Incident Report",styles["Heading2"]),Spacer(1,12)]
    rows = [[Paragraph(escape(str(v)),styles["BodyText"]) for v in row]
            for row in report_rows(report,include_guidance=False)]
    table = Table(rows,colWidths=[258,236])
    table.setStyle(TableStyle([("ROWBACKGROUNDS",(0,0),(-1,-1),[colors.HexColor("#edf3f8"),colors.white]),
                               ("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
    parts.append(table)
    distribution = report.snapshot["distribution"][:12]
    if distribution:
        height = max(100, 22*len(distribution))
        drawing = Drawing(470,height+40)
        chart = HorizontalBarChart()
        chart.x,chart.y,chart.width,chart.height = 104,24,350,height
        chart.data = [[row["count"] for row in distribution]]
        chart.categoryAxis.categoryNames = [row["name"][:20] for row in distribution]
        chart.valueAxis.valueMin = 0
        chart.bars[0].fillColor = colors.HexColor("#128c9d")
        drawing.add(chart)
        parts.extend([Spacer(1,15),Paragraph("Traffic classification",styles["Heading2"]),drawing])
    for title, body in [
        ("Defensive actions","Review high-risk detections against independent logs and confirm incident status with an analyst."),
        ("Limitations","Model classifications and confidence are statistical signals. The recorded environment and selected model scope determine interpretation.")
    ]:
        parts.extend([Paragraph(title,styles["Heading2"]),Paragraph(body,styles["BodyText"])])
    SimpleDocTemplate(output,pagesize=A4,title="AI Cyber Guardian Incident Report",
                      leftMargin=45,rightMargin=45,topMargin=48,bottomMargin=48).build(parts)
    return output.getvalue()
