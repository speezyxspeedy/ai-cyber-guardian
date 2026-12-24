"""Local database schema and storage."""
from datetime import datetime, timezone
import os
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from sqlalchemy import JSON, Boolean, CheckConstraint, Float, ForeignKey, Integer, String, Text, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

load_dotenv()
URL = os.getenv("GUARDIAN_DATABASE_URL", "sqlite:///./runtime/guardian.sqlite")
ARTIFACTS = Path(os.getenv("GUARDIAN_ARTIFACTS", "ml/artifacts"))
MAX_BYTES = int(os.getenv("GUARDIAN_MAX_UPLOAD_MB", "12")) * 1024 * 1024
MAX_ROWS = int(os.getenv("GUARDIAN_MAX_ROWS", "20000"))
_default_origins = (
    "https://ai-cyber-guardian-speezy.web.app,https://ai-cyber-guardian-speezy.firebaseapp.com,"
    "https://ai-cyber-guardian-u6u4.onrender.com,"
    "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174,"
    "http://127.0.0.1:5175,http://localhost:5175,http://127.0.0.1:8000,http://localhost:8000"
)
ORIGINS = [o.strip() for o in os.getenv("GUARDIAN_ORIGINS", _default_origins).split(",") if o.strip()]
_render_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
if _render_url and _render_url not in ORIGINS:
    ORIGINS.append(_render_url)
HOSTS = [h.strip() for h in os.getenv("GUARDIAN_HOSTS", "127.0.0.1,localhost,[::1],*.onrender.com").split(",") if h.strip()]
ALLOW_CROSS_SITE = os.getenv("GUARDIAN_ALLOW_CROSS_SITE", os.getenv("RENDER", "")).strip().lower() in {"1", "true", "yes"}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def identity():
    return uuid4().hex


if URL.startswith("sqlite:///") and URL != "sqlite:///:memory:":
    Path(URL.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
engine = create_engine(URL, connect_args={"check_same_thread": False} if URL.startswith("sqlite:") else {})
Session = sessionmaker(engine, expire_on_commit=False)
if URL.startswith("sqlite:"):
    @event.listens_for(engine, "connect")
    def sqlite_settings(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()


class Base(DeclarativeBase):
    def data(self, omit=()):
        return {c.name: getattr(self, c.name) for c in self.__table__.columns if c.name not in omit}


class Upload(Base):
    __tablename__ = "uploads"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    filename: Mapped[str] = mapped_column(String(120))
    created: Mapped[str] = mapped_column(String(30), default=now, index=True)
    rows: Mapped[list] = mapped_column(JSON)
    rejected: Mapped[int] = mapped_column(Integer)
    warnings: Mapped[list] = mapped_column(JSON)
    drift: Mapped[list] = mapped_column(JSON)
    feature_schema: Mapped[list] = mapped_column(JSON)


class Analysis(Base):
    __tablename__ = "analyses"
    __table_args__ = (CheckConstraint("processed >= 0 AND processed <= total", name="analysis_processed_bounds"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    upload_id: Mapped[str | None] = mapped_column(ForeignKey("uploads.id", ondelete="SET NULL"), index=True)
    mode: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20))
    created: Mapped[str] = mapped_column(String(30), default=now, index=True)
    version: Mapped[str] = mapped_column(ForeignKey("model_versions.id"),index=True)
    total: Mapped[int] = mapped_column(Integer)
    processed: Mapped[int] = mapped_column(Integer, default=0)
    elapsed: Mapped[float] = mapped_column(Float, default=0.)
    result: Mapped[dict | None] = mapped_column(JSON, default=None)


class Flow(Base):
    __tablename__ = "flows"
    __table_args__ = (
        CheckConstraint("risk >= 0 AND risk <= 100",name="flow_risk_bounds"),
        CheckConstraint("confidence >= 0 AND confidence <= 1",name="flow_confidence_bounds"),
        CheckConstraint("malicious_probability >= 0 AND malicious_probability <= 1",name="flow_probability_bounds"),
    )
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    analysis_id: Mapped[str] = mapped_column(ForeignKey("analyses.id", ondelete="CASCADE"), index=True)
    created: Mapped[str] = mapped_column(String(30), default=now, index=True)
    metadata_fields: Mapped[dict] = mapped_column(JSON)
    features: Mapped[list] = mapped_column(JSON)
    classification: Mapped[str] = mapped_column(String(80), index=True)
    severity: Mapped[str] = mapped_column(String(20), index=True)
    risk: Mapped[float] = mapped_column(Float)
    confidence: Mapped[float] = mapped_column(Float)
    raw_confidence: Mapped[float] = mapped_column(Float)
    malicious_probability: Mapped[float] = mapped_column(Float)
    probabilities: Mapped[dict] = mapped_column(JSON)
    review: Mapped[bool] = mapped_column(Boolean, index=True)
    actual: Mapped[str | None] = mapped_column(String(80))
    model_version: Mapped[str] = mapped_column(ForeignKey("model_versions.id"),index=True)
    recommendation: Mapped[str] = mapped_column(Text)


class Alert(Base):
    __tablename__ = "alerts"
    flow_id: Mapped[str] = mapped_column(ForeignKey("flows.id", ondelete="CASCADE"), primary_key=True)
    priority: Mapped[float] = mapped_column(Float, index=True)
    created: Mapped[str] = mapped_column(String(30), default=now, index=True)


class Incident(Base):
    __tablename__ = "incidents"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    flow_id: Mapped[str] = mapped_column(ForeignKey("flows.id", ondelete="CASCADE"), unique=True)
    status: Mapped[str] = mapped_column(String(24), default="Open", index=True)
    assigned_to: Mapped[str | None] = mapped_column(String(100))
    created: Mapped[str] = mapped_column(String(30), default=now)


class Note(Base):
    __tablename__ = "notes"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    incident_id: Mapped[str] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    created: Mapped[str] = mapped_column(String(30), default=now)


class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    flow_id: Mapped[str] = mapped_column(ForeignKey("flows.id", ondelete="CASCADE"), index=True)
    opinion: Mapped[str] = mapped_column(String(30))
    created: Mapped[str] = mapped_column(String(30), default=now)


class Audit(Base):
    __tablename__ = "audit"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    incident_id: Mapped[str | None] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    action: Mapped[str] = mapped_column(String(100))
    created: Mapped[str] = mapped_column(String(30), default=now)


class Setting(Base):
    __tablename__ = "settings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    values: Mapped[dict] = mapped_column(JSON)


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=identity)
    created: Mapped[str] = mapped_column(String(30), default=now)
    snapshot: Mapped[dict] = mapped_column(JSON)


class ModelVersion(Base):
    __tablename__ = "model_versions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    manifest: Mapped[dict] = mapped_column(JSON)
    evaluation: Mapped[dict] = mapped_column(JSON)


class SchemaMigration(Base):
    __tablename__ = "schema_migrations"
    version: Mapped[int] = mapped_column(Integer,primary_key=True)
    applied_at: Mapped[str] = mapped_column(String(30),default=now)


def initialize(database):
    """Apply the initial schema revision and reject newer database revisions."""
    migration = SchemaMigration.__table__
    with database.begin() as connection:
        migration.create(connection,checkfirst=True)
        versions = set(connection.execute(migration.select().with_only_columns(migration.c.version)).scalars())
        if versions - {1}:
            raise RuntimeError("The local database requires a newer Guardian schema.")
        if 1 not in versions:
            Base.metadata.create_all(connection)
            connection.execute(migration.insert().values(version=1))


DEFAULTS = {"review_threshold": None, "replay_speed": 1., "retention_days": 30,
            "appearance": "midnight", "correlation_minutes": 5}


def settings(db):
    record = db.get(Setting, 1)
    return DEFAULTS | (record.values if record else {})
