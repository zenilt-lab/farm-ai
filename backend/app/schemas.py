from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Optional
from pydantic import AfterValidator, BaseModel, Field, conlist

LANG_PATTERN = "^(en|gu|hi)$"


def _check_corners(points: list[list[float]]) -> list[list[float]]:
    if 0 < len(points) < 3:
        raise ValueError("A border needs at least 3 corners.")
    if any(len(p) != 2 or not (-90 <= p[0] <= 90 and -180 <= p[1] <= 180) for p in points):
        raise ValueError("Each corner must be a valid [latitude, longitude].")
    return points


Border = Annotated[list[list[float]], Field(max_length=2000), AfterValidator(_check_corners)]


# --- Auth ---
class UserRegister(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=6, max_length=32)
    password: str = Field(..., min_length=4, max_length=100)
    language: str = Field(default="en", pattern="^(en|gu|hi)$")
    area_unit: str = Field(default="bigha", pattern="^(bigha|acre|ha)$")


class UserLogin(BaseModel):
    phone: str
    password: str


class UserPrefsUpdate(BaseModel):
    language: Optional[str] = Field(default=None, pattern="^(en|gu|hi)$")
    area_unit: Optional[str] = Field(default=None, pattern="^(bigha|acre|ha)$")
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)


class UserOut(BaseModel):
    id: int
    name: str
    phone: str
    language: str
    area_unit: str
    is_demo: bool

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class WhatsAppStart(BaseModel):
    phone: str = Field(..., max_length=32)


class WhatsAppVerify(WhatsAppStart):
    code: str = Field(..., max_length=16)


class WhatsAppVerified(BaseModel):
    ticket: str
    session: Optional[TokenResponse] = None  # empty = new person, ask the name
    ask_password: bool = False
    old_password_off: bool = False


class WhatsAppNewPerson(BaseModel):
    ticket: str
    name: str = Field(..., min_length=2, max_length=120)
    language: str = Field("en", max_length=8)


class WhatsAppPassword(BaseModel):
    ticket: str
    password: str = Field(..., min_length=6, max_length=128)


class GatewayClaim(BaseModel):
    instance: str = Field(..., min_length=8, max_length=64)


class GatewaySave(GatewayClaim):
    url: str = Field(..., max_length=255, pattern=r"^https?://")
    api_key: str = Field(..., max_length=120)
    linked: bool
    files: str = Field(..., max_length=8_000_000)  # base64 of the encrypted files


# --- Farm, Plot, Landmark ---
class FarmCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    village: str = ""
    district: str = ""
    state: str = "Gujarat"
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    boundary_geojson: Border = Field(default_factory=list)
    mapping_method: str = Field(default="manual")
    soil_type: str = "loamy"
    water_source: str = "borewell"
    water_availability: str = "medium"


class FarmUpdate(BaseModel):
    name: Optional[str] = None
    village: Optional[str] = None
    district: Optional[str] = None
    state: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    boundary_geojson: Optional[Border] = None
    mapping_method: Optional[str] = None
    soil_type: Optional[str] = None
    water_source: Optional[str] = None
    water_availability: Optional[str] = None
    ownership: Optional[str] = Field(default=None, pattern="^(own|rented)$")
    rent_inr: Optional[float] = Field(default=None, ge=0, le=100_000_000)
    setup_step: Optional[int] = Field(default=None, ge=1, le=10)


class PlotCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    boundary_geojson: Border = Field(..., min_length=3)
    farming_method: str = "drip"
    current_crop_id: Optional[str] = None
    notes: str = ""


class PlotUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    boundary_geojson: Optional[Annotated[Border, Field(min_length=3)]] = None
    farming_method: Optional[str] = None


class PlotOut(BaseModel):
    id: int
    farm_id: int
    name: str
    boundary_geojson: list[list[float]]
    area_ha: float
    farming_method: str
    current_crop_id: Optional[str]
    notes: str
    created_at: datetime

    model_config = {"from_attributes": True}


class LandmarkCreate(BaseModel):
    kind: str = Field(..., pattern="^(well|borewell|tank|shed|pump|gate|pond|river|canal|water)$")
    label: str = Field(..., min_length=1, max_length=120)
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    notes: str = ""


class LandmarkOut(BaseModel):
    id: int
    farm_id: int
    kind: str
    label: str
    latitude: float
    longitude: float
    photo_url: Optional[str]
    notes: str
    created_at: datetime

    model_config = {"from_attributes": True}


class FarmOut(BaseModel):
    id: int
    user_id: int
    name: str
    village: str
    district: str
    state: str
    latitude: float
    longitude: float
    boundary_geojson: list[list[float]]
    mapping_method: str
    area_ha: float
    perimeter_m: float
    soil_type: str
    water_source: str
    water_availability: str
    ownership: Optional[str]
    rent_inr: Optional[float]
    setup_step: Optional[int]
    elevation_m: Optional[float]
    land_plan_photo_url: Optional[str]
    env_snapshot: dict[str, Any]
    env_updated_at: Optional[datetime]
    plots: list[PlotOut] = Field(default_factory=list)
    landmarks: list[LandmarkOut] = Field(default_factory=list)

    model_config = {"from_attributes": True}


# --- Weather (the parts of an Open-Meteo response we use) ---
class ForecastCurrentIn(BaseModel):
    temperature_2m: Optional[float] = Field(default=None, ge=-60, le=65)
    relative_humidity_2m: Optional[float] = Field(default=None, ge=0, le=100)
    precipitation: Optional[float] = Field(default=0.0, ge=0, le=500)
    wind_speed_10m: Optional[float] = Field(default=None, ge=0, le=500)


class ForecastDailyIn(BaseModel):
    time: list[date] = Field(..., min_length=1, max_length=16)
    temperature_2m_max: list[Optional[float]] = Field(..., max_length=16)
    temperature_2m_min: list[Optional[float]] = Field(..., max_length=16)
    precipitation_sum: list[Optional[float]] = Field(..., max_length=16)
    et0_fao_evapotranspiration: list[Optional[float]] = Field(default_factory=list, max_length=16)
    wind_gusts_10m_max: list[Optional[float]] = Field(default_factory=list, max_length=16)
    weather_code: list[Optional[int]] = Field(default_factory=list, max_length=16)
    # Worked out by the phone: rain from three separate forecasts, and the wind when farmers spray
    rain_by_model: list[Optional[conlist(float, min_length=3, max_length=3)]] = Field(default_factory=list, max_length=16)
    morning_wind: list[Optional[float]] = Field(default_factory=list, max_length=16)


class ForecastHourlyIn(BaseModel):
    time: list[datetime] = Field(default_factory=list, max_length=400)
    temperature_2m: list[Optional[float]] = Field(default_factory=list, max_length=400)
    precipitation: list[Optional[float]] = Field(default_factory=list, max_length=400)
    precipitation_probability: list[Optional[float]] = Field(default_factory=list, max_length=400)


class WeatherAlertIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    message: str = Field(..., min_length=1, max_length=500)


class GoodDayIn(BaseModel):
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    spray: bool
    water: bool
    cut: bool


class ForecastIn(BaseModel):
    elevation: Optional[float] = None
    current: ForecastCurrentIn
    daily: ForecastDailyIn
    hourly: Optional[ForecastHourlyIn] = None
    alerts: Optional[list[WeatherAlertIn]] = Field(default=None, max_length=12)  # new dangers; older apps send none
    dangers: list[WeatherAlertIn] = Field(default_factory=list, max_length=12)  # every danger that is expected now
    good_days: list[GoodDayIn] = Field(default_factory=list, max_length=16)


# --- Soil Test ---
class SoilTestCreate(BaseModel):
    plot_id: Optional[int] = None
    tested_on: date = Field(default_factory=date.today)
    source: str = "manual"
    ph: float = Field(..., ge=3.5, le=10.5)
    ec: Optional[float] = Field(default=None, ge=0, le=20)
    organic_carbon: Optional[float] = Field(default=None, ge=0, le=5)
    nitrogen_kg_ha: float = Field(..., ge=0, le=1200)
    phosphorus_kg_ha: float = Field(..., ge=0, le=500)
    potassium_kg_ha: float = Field(..., ge=0, le=1500)
    zinc_ppm: Optional[float] = Field(default=None, ge=0, le=50)
    iron_ppm: Optional[float] = Field(default=None, ge=0, le=100)
    sulphur_ppm: Optional[float] = Field(default=None, ge=0, le=100)
    soil_texture: str = "loamy"
    card_photo_url: Optional[str] = None
    notes: str = ""


class SoilTestOut(BaseModel):
    id: int
    farm_id: int
    plot_id: Optional[int]
    tested_on: date
    source: str
    ph: float
    ec: Optional[float]
    organic_carbon: Optional[float]
    nitrogen_kg_ha: float
    phosphorus_kg_ha: float
    potassium_kg_ha: float
    zinc_ppm: Optional[float]
    iron_ppm: Optional[float]
    sulphur_ppm: Optional[float]
    soil_texture: str
    card_photo_url: Optional[str]
    notes: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Plans & Tasks ---
class SeasonPlanCreate(BaseModel):
    crop_id: str
    plot_id: Optional[int] = None
    sowing_date: date = Field(default_factory=date.today)
    area_ha: Optional[float] = Field(default=None, gt=0)
    farming_method: str = "drip"
    soil_test_id: Optional[int] = None


class PlanTaskOut(BaseModel):
    id: int
    plan_id: int
    due_date: date
    original_date: date
    category: str
    title: str
    title_i18n: dict[str, Any]
    description: str
    description_i18n: dict[str, Any]
    quantity_text: str
    quantity_breakdown: dict[str, Any]
    rule_source: str
    status: str
    moved_reason: Optional[str]
    priority: str
    is_organic: bool
    weather_sensitive: list[str]
    proof_photo_url: Optional[str]
    completed_at: Optional[datetime]
    completed_by: Optional[str]
    helper_id: Optional[int] = None

    model_config = {"from_attributes": True}


class SeasonPlanOut(BaseModel):
    id: int
    farm_id: int
    plot_id: Optional[int]
    crop_id: str
    crop_name: str
    sowing_date: date
    area_ha: float
    soil_test_id: Optional[int]
    farming_method: str
    rule_source: str
    quantities_summary: dict[str, Any]
    share_token: str
    status: str
    created_at: datetime
    tasks: list[PlanTaskOut] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class HelperCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    phone: str = Field(..., min_length=6, max_length=32)


class HelperOut(BaseModel):
    id: int
    name: str
    status: str

    model_config = {"from_attributes": True}


class HelperAnswer(BaseModel):
    yes: bool


class AssignRequest(BaseModel):
    helper_id: Optional[int] = None


class TransportCost(BaseModel):
    """What one trip to one market costs, and how much goes in it"""

    mandi_name: str = Field(..., min_length=1, max_length=120)
    district: str = Field(default="", max_length=100)
    distance_km: float = Field(..., ge=0, le=3000)
    trip_inr: float = Field(..., ge=0, le=1_000_000)
    load_qtl: float = Field(..., gt=0, le=1000)


class CropCosts(BaseModel):
    crop_id: str
    area_ha: float = Field(..., gt=0, le=10_000)
    parts: dict[str, Optional[Annotated[float, Field(ge=0, le=100_000_000)]]] = Field(default_factory=dict)  # empty: guess it again
    harvest_qtl: Optional[float] = Field(default=None, gt=0, le=1_000_000)  # what this land gave last time


class CostsUpdate(BaseModel):
    transport: Optional[TransportCost] = None
    crop: Optional[CropCosts] = None


class PivotRequest(BaseModel):
    event_type: str = Field(..., pattern="^(disease|auto_weather)$")
    disease_name: str = ""
    language: str = Field(default="en", pattern=LANG_PATTERN)


# --- Health ---
class LeafCheckOut(BaseModel):
    id: int
    farm_id: int
    plot_id: Optional[int]
    crop_id: str
    photo_url: Optional[str]
    farmer_note: str
    disease_id: str
    disease_name: str
    severity: str
    confidence: float
    symptoms: str
    organic_options: list[dict[str, Any]]
    inorganic_options: list[dict[str, Any]]
    data_label: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Assistant ---
class AskedBefore(BaseModel):
    """What the helper asked back last time, sent again with the farmer's answer"""
    wants: str = Field(default="price", pattern="^(price|sell)$")
    place: Optional[str] = Field(default=None, max_length=60)


class AssistantRequest(BaseModel):
    farm_id: int
    message: str = Field(..., min_length=1, max_length=1000)
    language: str = Field(default="en", pattern="^(en|gu|hi)$")
    asked: Optional[AskedBefore] = None


# --- Alerts ---
class AlertOut(BaseModel):
    id: int
    farm_id: int
    kind: str
    severity: str
    title: str
    message: str
    whatsapp_preview: str
    read: bool
    created_at: datetime

    model_config = {"from_attributes": True}
