from datetime import datetime, date
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from app.database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    phone = Column(String(32), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    language = Column(String(8), default="en", nullable=False)  # en | gu | hi
    area_unit = Column(String(16), default="bigha", nullable=False)  # bigha | acre | ha
    is_demo = Column(Boolean, default=False, nullable=False)
    phone_verified_at = Column(DateTime, nullable=True)  # proved with a WhatsApp code
    sessions_from = Column(Integer, nullable=True)  # sign-ins older than this (seconds) no longer count
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farms = relationship("Farm", back_populates="owner", cascade="all, delete-orphan")


class Farm(Base):
    __tablename__ = "farms"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    village = Column(String(150), default="", nullable=False)
    district = Column(String(150), default="", nullable=False)
    state = Column(String(100), default="Gujarat", nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    boundary_geojson = Column(JSON, default=list, nullable=False)  # list of [lat, lng]
    mapping_method = Column(String(32), default="manual", nullable=False)  # auto | manual | gps_walk | upload
    area_ha = Column(Float, default=0.0, nullable=False)
    perimeter_m = Column(Float, default=0.0, nullable=False)
    soil_type = Column(String(64), default="loamy", nullable=False)
    water_source = Column(String(64), default="borewell", nullable=False)
    water_availability = Column(String(32), default="medium", nullable=False)  # low | medium | high
    ownership = Column(String(16), nullable=True)  # own | rented | empty until the farmer answers
    rent_inr = Column(Float, nullable=True)  # rent for the whole farm for one season
    own_costs = Column(JSON, nullable=True)  # what the farmer really pays and harvests, see services/own_costs.py
    setup_step = Column(Integer, nullable=True)  # last finished step of the guided start
    elevation_m = Column(Float, nullable=True)
    land_plan_photo_url = Column(String(255), nullable=True)
    env_snapshot = Column(JSON, default=dict, nullable=False)  # cached weather/soil/source/timestamp
    env_updated_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    owner = relationship("User", back_populates="farms")
    plots = relationship("Plot", back_populates="farm", cascade="all, delete-orphan")
    landmarks = relationship("Landmark", back_populates="farm", cascade="all, delete-orphan")
    soil_tests = relationship("SoilTest", back_populates="farm", cascade="all, delete-orphan")
    plans = relationship("SeasonPlan", back_populates="farm", cascade="all, delete-orphan")
    alerts = relationship("Alert", back_populates="farm", cascade="all, delete-orphan")
    helpers = relationship("FarmHelper", back_populates="farm", cascade="all, delete-orphan")


class FarmHelper(Base):
    """A person with their own account who does jobs on this farm. Sees nothing until they say yes."""

    __tablename__ = "farm_helpers"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)  # as the farmer calls them
    status = Column(String(16), default="asked", nullable=False)  # asked | yes
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="helpers")
    user = relationship("User")


class Plot(Base):
    __tablename__ = "plots"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    boundary_geojson = Column(JSON, default=list, nullable=False)
    area_ha = Column(Float, default=0.0, nullable=False)
    farming_method = Column(String(48), default="drip", nullable=False)  # organic | natural | drip | flood | sprinkler | polyhouse | mixed
    current_crop_id = Column(String(48), nullable=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="plots")


class Landmark(Base):
    __tablename__ = "landmarks"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(32), nullable=False)  # well | borewell | tank | shed | pump | gate
    label = Column(String(120), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    photo_url = Column(String(255), nullable=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="landmarks")


class SoilTest(Base):
    __tablename__ = "soil_tests"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    plot_id = Column(Integer, ForeignKey("plots.id", ondelete="SET NULL"), nullable=True)
    tested_on = Column(Date, default=date.today, nullable=False)
    source = Column(String(64), default="manual", nullable=False)  # soil_health_card | lab_report | manual | regional_default
    ph = Column(Float, nullable=False)
    ec = Column(Float, nullable=True)  # dS/m
    organic_carbon = Column(Float, nullable=True)  # %
    nitrogen_kg_ha = Column(Float, nullable=False)
    phosphorus_kg_ha = Column(Float, nullable=False)
    potassium_kg_ha = Column(Float, nullable=False)
    zinc_ppm = Column(Float, nullable=True)
    iron_ppm = Column(Float, nullable=True)
    sulphur_ppm = Column(Float, nullable=True)
    soil_texture = Column(String(64), default="loamy", nullable=False)
    card_photo_url = Column(String(255), nullable=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="soil_tests")


class SeasonPlan(Base):
    __tablename__ = "season_plans"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    plot_id = Column(Integer, ForeignKey("plots.id", ondelete="SET NULL"), nullable=True)
    crop_id = Column(String(48), nullable=False)
    crop_name = Column(String(80), nullable=False)
    sowing_date = Column(Date, nullable=False)
    area_ha = Column(Float, nullable=False)
    soil_test_id = Column(Integer, ForeignKey("soil_tests.id", ondelete="SET NULL"), nullable=True)
    farming_method = Column(String(48), default="drip", nullable=False)
    rule_source = Column(String(255), default="", nullable=False)
    quantities_summary = Column(JSON, default=dict, nullable=False)  # deterministic ICAR/SAU computed quantities
    share_token = Column(String(64), unique=True, index=True, nullable=False)
    status = Column(String(24), default="active", nullable=False)  # active | completed | archived
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="plans")
    tasks = relationship("PlanTask", back_populates="plan", cascade="all, delete-orphan")


class PlanTask(Base):
    __tablename__ = "plan_tasks"

    id = Column(Integer, primary_key=True, index=True)
    plan_id = Column(Integer, ForeignKey("season_plans.id", ondelete="CASCADE"), nullable=False, index=True)
    due_date = Column(Date, nullable=False, index=True)
    original_date = Column(Date, nullable=False)
    category = Column(String(48), nullable=False)  # land_preparation | seed_quantity | nursery | fertilizer | sowing | watering | spraying | harvest | selling | treatment
    title = Column(String(200), nullable=False)
    title_i18n = Column(JSON, default=dict, nullable=False)
    description = Column(Text, default="", nullable=False)
    description_i18n = Column(JSON, default=dict, nullable=False)
    quantity_text = Column(String(255), default="", nullable=False)
    quantity_breakdown = Column(JSON, default=dict, nullable=False)
    rule_source = Column(String(255), default="", nullable=False)
    status = Column(String(24), default="pending", nullable=False)  # pending | done | skipped
    moved_reason = Column(String(255), nullable=True)
    priority = Column(String(16), default="normal", nullable=False)  # normal | urgent
    is_organic = Column(Boolean, default=True, nullable=False)
    weather_sensitive = Column(JSON, default=list, nullable=False)
    proof_photo_url = Column(String(255), nullable=True)
    completed_at = Column(DateTime, nullable=True)
    completed_by = Column(String(100), nullable=True)
    helper_id = Column(Integer, ForeignKey("farm_helpers.id", ondelete="SET NULL"), nullable=True, index=True)  # who should do it

    plan = relationship("SeasonPlan", back_populates="tasks")


class LeafCheck(Base):
    __tablename__ = "leaf_checks"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    plot_id = Column(Integer, ForeignKey("plots.id", ondelete="SET NULL"), nullable=True)
    crop_id = Column(String(48), default="tomato", nullable=False)
    photo_url = Column(String(255), nullable=True)
    farmer_note = Column(Text, default="", nullable=False)
    disease_id = Column(String(64), nullable=False)
    disease_name = Column(String(160), nullable=False)
    severity = Column(String(24), default="Medium", nullable=False)
    confidence = Column(Float, default=0.72, nullable=False)
    symptoms = Column(Text, default="", nullable=False)
    organic_options = Column(JSON, default=list, nullable=False)
    inorganic_options = Column(JSON, default=list, nullable=False)
    data_label = Column(String(32), default="SIMULATED", nullable=False)  # LIVE_AI | SIMULATED
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class WhatsAppGateway(Base):
    """One row: where the WhatsApp gateway is, and its files, encrypted by the gateway itself."""

    __tablename__ = "whatsapp_gateway"

    id = Column(Integer, primary_key=True)
    instance = Column(String(64), nullable=False)  # only the newest copy of the gateway may save
    url = Column(String(255), default="", nullable=False)
    api_key = Column(String(120), default="", nullable=False)
    linked = Column(Boolean, default=False, nullable=False)  # a WhatsApp number is connected
    files = Column(LargeBinary, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class StoredPhoto(Base):
    """Photo bytes, for hosts whose disk is wiped on restart and where no photo bucket is configured."""

    __tablename__ = "stored_photos"

    path = Column(String(160), primary_key=True)  # e.g. leaves/<random>.jpg
    content_type = Column(String(32), nullable=False)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    farm_id = Column(Integer, ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(32), default="weather", nullable=False)  # weather | pivot | task | disease | market
    severity = Column(String(16), default="info", nullable=False)  # info | warning | urgent
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    whatsapp_preview = Column(Text, default="", nullable=False)
    read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    farm = relationship("Farm", back_populates="alerts")


class MandiPrice(Base):
    __tablename__ = "mandi_prices"

    id = Column(Integer, primary_key=True, index=True)
    crop_id = Column(String(48), index=True, nullable=False)
    mandi_name = Column(String(120), nullable=False)
    district = Column(String(100), nullable=False)
    distance_km = Column(Float, default=20.0, nullable=False)
    modal_price_inr_per_qtl = Column(Float, nullable=False)
    min_price_inr_per_qtl = Column(Float, nullable=False)
    max_price_inr_per_qtl = Column(Float, nullable=False)
    transport_cost_per_qtl = Column(Float, default=60.0, nullable=False)
    price_date = Column(Date, default=date.today, nullable=False)
    source = Column(String(120), default="Sample reference mandi data", nullable=False)
    is_sample = Column(Boolean, default=True, nullable=False)
    state = Column(String(80), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
