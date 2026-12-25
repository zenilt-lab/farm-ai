"""Creates a realistic demo farmer (Rameshbhai Patel, Gondal, Gujarat) for instant testing."""

from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Alert, Farm, Landmark, PlanTask, Plot, SeasonPlan, SoilTest, User
from app.security import hash_password
from app.services.geometry import calculate_polygon_metrics
from app.services.market_service import seed_mandi_prices
from app.services.rules_engine import generate_plan_tasks, load_crop


DEMO_PHONE_PREFIX = "demo-"


def _delete_expired_demos(db: Session) -> None:
    """Demo logins expire with their token, so older demo accounts can no longer be opened."""
    cutoff = datetime.utcnow() - timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    db.query(User).filter(
        User.is_demo.is_(True),
        User.phone.like(f"{DEMO_PHONE_PREFIX}%"),
        User.created_at < cutoff,
    ).delete(synchronize_session=False)


def create_demo_farmer(db: Session) -> User:
    """Gives each visitor a private copy of the demo farm, so visitors never see each other's changes."""
    seed_mandi_prices(db)
    _delete_expired_demos(db)

    user = User(
        name="Rameshbhai Patel",
        phone=f"{DEMO_PHONE_PREFIX}{secrets.token_hex(12)}",
        password_hash=hash_password(secrets.token_urlsafe(24)),
        language="en",
        area_unit="bigha",
        is_demo=True,
    )
    db.add(user)
    db.flush()

    # Realistic field polygon near Gondal, Rajkot, Gujarat
    boundary = [
        [21.9645, 70.7995],
        [21.9646, 70.8012],
        [21.9631, 70.8013],
        [21.9630, 70.7994],
    ]
    metrics = calculate_polygon_metrics(boundary)
    today = date.today()
    env_sample = {
        "data_label": "SIMULATED",
        "source": "Demo snapshot (tap Refresh for live Open-Meteo weather)",
        "fetched_at": datetime.utcnow().isoformat(),
        "elevation_m": 134.0,
        "current": {"temp_c": 27.6, "humidity_pct": 48, "rain_mm": 0.0, "wind_kmh": 10.5},
        "forecast_5d": [
            {"date": str(today + timedelta(days=i)), "temp_max_c": 28 + (i % 3), "temp_min_c": 14 + (i % 2), "rain_mm": 12.0 if i == 2 else 0.0, "et0_mm": 4.1}
            for i in range(5)
        ],
        "soil_surface_hint": "Black cotton / clay loam (Saurashtra belt) — verified with Soil Health Card.",
        "water_table_hint": "Borewell ~180 ft (farmer confirmed). Open well ~45 ft seasonal.",
    }

    farm = Farm(
        user_id=user.id,
        name="Patel Krishi Wadi",
        village="Gondal",
        district="Rajkot",
        state="Gujarat",
        latitude=21.9638,
        longitude=70.8004,
        boundary_geojson=boundary,
        mapping_method="gps_walk",
        area_ha=metrics["area_ha"],
        perimeter_m=metrics["perimeter_m"],
        soil_type="black_cotton",
        water_source="borewell",
        water_availability="medium",
        elevation_m=134.0,
        env_snapshot=env_sample,
        env_updated_at=datetime.utcnow(),
    )
    db.add(farm)
    db.flush()

    plot_a = Plot(
        farm_id=farm.id,
        name="Plot A — East Drip",
        boundary_geojson=[[21.9645, 70.8003], [21.9646, 70.8012], [21.9631, 70.8013], [21.9630, 70.8003]],
        area_ha=round(metrics["area_ha"] * 0.52, 4),
        farming_method="drip",
        current_crop_id="wheat",
        notes="Drip laterals installed; ideal for wheat or groundnut.",
    )
    plot_b = Plot(
        farm_id=farm.id,
        name="Plot B — West Organic",
        boundary_geojson=[[21.9645, 70.7995], [21.9645, 70.8003], [21.9630, 70.8003], [21.9630, 70.7994]],
        area_ha=round(metrics["area_ha"] * 0.48, 4),
        farming_method="organic",
        current_crop_id="tomato",
        notes="Raised beds prepared for organic vegetables.",
    )
    db.add_all([plot_a, plot_b])
    db.flush()

    db.add_all(
        [
            Landmark(farm_id=farm.id, kind="borewell", label="Main Borewell (7.5 HP)", latitude=21.9643, longitude=70.8002, notes="Good flow till March"),
            Landmark(farm_id=farm.id, kind="tank", label="Rainwater Tank", latitude=21.9641, longitude=70.7997, notes="15,000 L storage"),
            Landmark(farm_id=farm.id, kind="shed", label="Equipment & Fertilizer Shed", latitude=21.9632, longitude=70.7996, notes="Dry storage for seeds & neem oil"),
        ]
    )

    soil = SoilTest(
        farm_id=farm.id,
        plot_id=plot_a.id,
        tested_on=today - timedelta(days=30),
        source="soil_health_card",
        ph=7.2,
        ec=0.38,
        organic_carbon=0.61,
        nitrogen_kg_ha=242.0,
        phosphorus_kg_ha=19.0,
        potassium_kg_ha=225.0,
        zinc_ppm=0.7,
        iron_ppm=5.1,
        sulphur_ppm=14.2,
        soil_texture="black_cotton",
        notes="Govt Soil Health Card #GJ-RJT-4412 (Low N -> +25% N applied by rules engine).",
    )
    db.add(soil)
    db.flush()

    # Create active Wheat plan sown ~21 days ago so Today's tasks include CRI irrigation!
    wheat_rule = load_crop("wheat")
    sowing_dt = today - timedelta(days=21)
    summary, task_dicts = generate_plan_tasks(
        crop_rule=wheat_rule,
        sowing_date=sowing_dt,
        area_ha=plot_a.area_ha,
        soil_test={"ph": soil.ph, "nitrogen_kg_ha": soil.nitrogen_kg_ha, "phosphorus_kg_ha": soil.phosphorus_kg_ha, "potassium_kg_ha": soil.potassium_kg_ha},
        farming_method="drip",
    )
    plan = SeasonPlan(
        farm_id=farm.id,
        plot_id=plot_a.id,
        crop_id="wheat",
        crop_name="Wheat",
        sowing_date=sowing_dt,
        area_ha=plot_a.area_ha,
        soil_test_id=soil.id,
        farming_method="drip",
        rule_source=wheat_rule["source"],
        quantities_summary=summary,
        share_token="demo-" + secrets.token_urlsafe(18),
        status="active",
    )
    db.add(plan)
    db.flush()

    for td in task_dicts:
        status = "done" if td["due_date"] < today - timedelta(days=1) else "pending"
        db.add(PlanTask(plan_id=plan.id, status=status, **td))

    db.add_all(
        [
            Alert(
                farm_id=farm.id,
                kind="weather",
                severity="info",
                title="Light Rain Forecast in 2 Days",
                message="Approx 12 mm rain is expected in Gondal in 2 days. Tap 'Auto Weather Pivot' in Season Plan before spraying.",
                whatsapp_preview="🌦️ FARM AI Weather Update\n~12 mm rain forecast in 2 days near Patel Krishi Wadi. Check your Season Plan before spraying.",
            ),
            Alert(
                farm_id=farm.id,
                kind="task",
                severity="warning",
                title="Today: Critical CRI Irrigation (Day 21)",
                message="Your Wheat plot enters the Crown Root Initiation stage today. Timely light watering boosts grain yield.",
                whatsapp_preview="🌾 FARM AI Today's Task\n1st Critical Irrigation (CRI) for Wheat — Plot A. Mark done with a photo in the app!",
            ),
        ]
    )
    db.commit()
    db.refresh(user)
    return user
