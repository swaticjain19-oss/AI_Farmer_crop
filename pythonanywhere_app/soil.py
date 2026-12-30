from db import db_conn


def evaluate_soil_health(
    ph: float,
    nitrogen: float,
    phosphorus: float,
    potassium: float,
    organic_carbon: float | None = None,
    electrical_conductivity: float | None = None,
) -> dict:
    parameters = []
    deficiencies = []
    improvements = []
    fertilizers = []

    if ph < 5.5:
        parameters.append({"name": "Soil pH", "value": f"{ph:.1f}", "referenceRange": "6.5 - 7.5 (Neutral)", "rating": "Acidic", "note": "Strongly acidic; phosphorus fixation increases."})
        deficiencies.append("Strong soil acidity (pH < 5.5)")
        improvements.append("Incorporate agricultural lime or dolomite after a soil buffer test.")
    elif ph < 6.5:
        parameters.append({"name": "Soil pH", "value": f"{ph:.1f}", "referenceRange": "6.5 - 7.5 (Neutral)", "rating": "Acidic", "note": "Slightly acidic; suitable for paddy, ragi, groundnut."})
    elif ph <= 7.5:
        parameters.append({"name": "Soil pH", "value": f"{ph:.1f}", "referenceRange": "6.5 - 7.5 (Neutral)", "rating": "Optimal", "note": "Balanced range supporting nutrient uptake."})
    elif ph <= 8.4:
        parameters.append({"name": "Soil pH", "value": f"{ph:.1f}", "referenceRange": "6.5 - 7.5 (Neutral)", "rating": "Alkaline", "note": "Mildly alkaline; monitor for iron/zinc chlorosis."})
        improvements.append("Apply well-rotted FYM, green manuring (dhaincha), or organic compost.")
    else:
        parameters.append({"name": "Soil pH", "value": f"{ph:.1f}", "referenceRange": "6.5 - 7.5 (Neutral)", "rating": "Alkaline", "note": "Strongly alkaline/sodic risk."})
        deficiencies.append("High alkalinity / sodicity risk (pH > 8.4)")
        improvements.append("Apply agricultural gypsum after lab verification and improve drainage.")

    if nitrogen < 280:
        parameters.append({"name": "Available Nitrogen (N)", "value": f"{nitrogen:g} kg/ha", "referenceRange": "280 - 560 kg/ha", "rating": "Low", "note": "Below medium threshold."})
        deficiencies.append("Low Nitrogen (N)")
        fertilizers.append("Split-apply neem-coated urea or incorporate pulse/green manure.")
    elif nitrogen <= 560:
        parameters.append({"name": "Available Nitrogen (N)", "value": f"{nitrogen:g} kg/ha", "referenceRange": "280 - 560 kg/ha", "rating": "Optimal", "note": "Adequate medium fertility."})
        fertilizers.append("Maintain standard split nitrogen dosing.")
    else:
        parameters.append({"name": "Available Nitrogen (N)", "value": f"{nitrogen:g} kg/ha", "referenceRange": "280 - 560 kg/ha", "rating": "High", "note": "Excess nitrogen may increase lodging and pests."})
        fertilizers.append("Reduce synthetic nitrogen by ~20-25%.")

    if phosphorus < 10:
        parameters.append({"name": "Available Phosphorus (P)", "value": f"{phosphorus:g} kg/ha", "referenceRange": "10 - 25 kg/ha", "rating": "Low", "note": "Deficient phosphorus restricts roots."})
        deficiencies.append("Low Phosphorus (P)")
        fertilizers.append("Apply basal SSP or DAP near the root zone with PSB biofertilizer.")
    elif phosphorus <= 25:
        parameters.append({"name": "Available Phosphorus (P)", "value": f"{phosphorus:g} kg/ha", "referenceRange": "10 - 25 kg/ha", "rating": "Optimal", "note": "Adequate phosphorus."})
    else:
        parameters.append({"name": "Available Phosphorus (P)", "value": f"{phosphorus:g} kg/ha", "referenceRange": "10 - 25 kg/ha", "rating": "High", "note": "Avoid over-applying DAP."})

    if potassium < 108:
        parameters.append({"name": "Available Potassium (K)", "value": f"{potassium:g} kg/ha", "referenceRange": "108 - 280 kg/ha", "rating": "Low", "note": "Reduces drought resilience."})
        deficiencies.append("Low Potassium (K)")
        fertilizers.append("Supplement with Muriate of Potash (MOP) per crop requirement.")
    elif potassium <= 280:
        parameters.append({"name": "Available Potassium (K)", "value": f"{potassium:g} kg/ha", "referenceRange": "108 - 280 kg/ha", "rating": "Optimal", "note": "Adequate potassium."})
    else:
        parameters.append({"name": "Available Potassium (K)", "value": f"{potassium:g} kg/ha", "referenceRange": "108 - 280 kg/ha", "rating": "High", "note": "High potassium reserve."})

    if organic_carbon is not None:
        if organic_carbon < 0.5:
            parameters.append({"name": "Organic Carbon (OC)", "value": f"{organic_carbon:.2f}%", "referenceRange": "0.50% - 0.75%", "rating": "Low", "note": "Weakens moisture retention."})
            deficiencies.append("Low Organic Carbon (< 0.50%)")
            improvements.append("Add 5-10 tonnes/ha of FYM or vermicompost.")
        elif organic_carbon <= 0.75:
            parameters.append({"name": "Organic Carbon (OC)", "value": f"{organic_carbon:.2f}%", "referenceRange": "0.50% - 0.75%", "rating": "Optimal", "note": "Good organic matter."})
        else:
            parameters.append({"name": "Organic Carbon (OC)", "value": f"{organic_carbon:.2f}%", "referenceRange": "0.50% - 0.75%", "rating": "High", "note": "Rich biological fertility."})

    if electrical_conductivity is not None:
        if electrical_conductivity <= 1.0:
            parameters.append({"name": "Electrical Conductivity (EC)", "value": f"{electrical_conductivity:.2f} dS/m", "referenceRange": "< 1.0 dS/m", "rating": "Optimal", "note": "Non-saline; safe for all crops."})
        elif electrical_conductivity <= 2.0:
            parameters.append({"name": "Electrical Conductivity (EC)", "value": f"{electrical_conductivity:.2f} dS/m", "referenceRange": "< 1.0 dS/m", "rating": "Saline", "note": "Marginally saline."})
            improvements.append("Ensure good drainage and apply surface mulching.")
        else:
            parameters.append({"name": "Electrical Conductivity (EC)", "value": f"{electrical_conductivity:.2f} dS/m", "referenceRange": "< 1.0 dS/m", "rating": "Saline", "note": "High salinity stress."})
            deficiencies.append("High Salinity (EC > 2.0 dS/m)")
            improvements.append("Leach salts where drainage permits and prefer salt-tolerant crops.")

    with db_conn() as conn:
        rows = conn.execute(
            "SELECT name FROM crops WHERE ph_min <= ? AND ph_max >= ? ORDER BY name ASC LIMIT 6",
            (ph + 0.2, ph - 0.2),
        ).fetchall()
    suitable_crops = [r["name"] for r in rows] or ["Ragi (Finger Millet)", "Tur / Red Gram (Arhar)"]

    if len(deficiencies) >= 2:
        status = "Deficient / Corrective Action Needed"
    elif len(deficiencies) == 1:
        status = "Moderate - Needs Care"
    else:
        status = "Healthy"

    return {
        "soilStatus": status,
        "parameters": parameters,
        "deficiencies": deficiencies,
        "suitableCrops": suitable_crops,
        "improvementGuidance": " ".join(improvements) or "Continue seasonal FYM/compost addition and legume crop rotation.",
        "fertilizerGuidance": " ".join(fertilizers) or "Follow crop-specific balanced NPK dosing from your State Agriculture University.",
        "disclaimer": "Based on ICAR Soil Health Card reference ranges. Confirm exact fertilizer dosages with your local KVK.",
    }
