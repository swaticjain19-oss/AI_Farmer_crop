import { db } from './db.ts';

export interface SoilInput {
  ph: number;
  nitrogen: number; // kg/ha
  phosphorus: number; // kg/ha
  potassium: number; // kg/ha
  organicCarbon?: number | null; // %
  electricalConductivity?: number | null; // dS/m
}

export interface SoilAnalysisOutput {
  soilStatus: 'Healthy' | 'Moderate — Needs Care' | 'Deficient / Corrective Action Needed';
  parameters: Array<{
    name: string;
    value: string;
    referenceRange: string;
    rating: 'Low' | 'Optimal' | 'High' | 'Saline' | 'Acidic' | 'Alkaline';
    note: string;
  }>;
  deficiencies: string[];
  suitableCrops: string[];
  improvementGuidance: string;
  fertilizerGuidance: string;
  disclaimer: string;
}

export function evaluateSoilHealth(input: SoilInput): SoilAnalysisOutput {
  const parameters: SoilAnalysisOutput['parameters'] = [];
  const deficiencies: string[] = [];
  const improvements: string[] = [];
  const fertilizers: string[] = [];

  // 1. pH (ICAR reference)
  if (input.ph < 5.5) {
    parameters.push({
      name: 'Soil pH',
      value: input.ph.toFixed(1),
      referenceRange: '6.5 – 7.5 (Neutral)',
      rating: 'Acidic',
      note: 'Strongly acidic; phosphorus fixation increases and root growth slows.',
    });
    deficiencies.push('Strong soil acidity (pH < 5.5)');
    improvements.push('Incorporate agricultural lime or dolomite based on a soil buffer test before sowing.');
  } else if (input.ph < 6.5) {
    parameters.push({
      name: 'Soil pH',
      value: input.ph.toFixed(1),
      referenceRange: '6.5 – 7.5 (Neutral)',
      rating: 'Acidic',
      note: 'Slightly to moderately acidic; good for paddy, ragi, groundnut, and potato.',
    });
  } else if (input.ph <= 7.5) {
    parameters.push({
      name: 'Soil pH',
      value: input.ph.toFixed(1),
      referenceRange: '6.5 – 7.5 (Neutral)',
      rating: 'Optimal',
      note: 'Balanced range supporting strong nutrient uptake for most crops.',
    });
  } else if (input.ph <= 8.4) {
    parameters.push({
      name: 'Soil pH',
      value: input.ph.toFixed(1),
      referenceRange: '6.5 – 7.5 (Neutral)',
      rating: 'Alkaline',
      note: 'Mildly alkaline; watch for iron/zinc chlorosis on young leaves.',
    });
    improvements.push('Apply well-rotted FYM, green manuring (dhaincha), or sulphur-rich organic compost.');
  } else {
    parameters.push({
      name: 'Soil pH',
      value: input.ph.toFixed(1),
      referenceRange: '6.5 – 7.5 (Neutral)',
      rating: 'Alkaline',
      note: 'Strongly alkaline/sodic; limits micronutrient uptake.',
    });
    deficiencies.push('High alkalinity / sodicity risk (pH > 8.4)');
    improvements.push('Apply agricultural gypsum after lab sodicity test and improve sub-surface drainage.');
  }

  // 2. Nitrogen (kg/ha)
  if (input.nitrogen < 280) {
    parameters.push({
      name: 'Available Nitrogen (N)',
      value: `${input.nitrogen} kg/ha`,
      referenceRange: '280 – 560 kg/ha',
      rating: 'Low',
      note: 'Below medium threshold; may cause pale yellowing of older leaves.',
    });
    deficiencies.push('Low Nitrogen (N)');
    fertilizers.push('Split-apply neem-coated urea (basal + vegetative top-dressing) or add pulse intercropping/green manure.');
  } else if (input.nitrogen <= 560) {
    parameters.push({
      name: 'Available Nitrogen (N)',
      value: `${input.nitrogen} kg/ha`,
      referenceRange: '280 – 560 kg/ha',
      rating: 'Optimal',
      note: 'Adequate medium fertility level.',
    });
    fertilizers.push('Maintain standard recommended nitrogen dosage in split applications.');
  } else {
    parameters.push({
      name: 'Available Nitrogen (N)',
      value: `${input.nitrogen} kg/ha`,
      referenceRange: '280 – 560 kg/ha',
      rating: 'High',
      note: 'High available nitrogen; excess may increase lodging and pest pressure.',
    });
    fertilizers.push('Reduce synthetic nitrogen by ~20–25% relative to standard dose.');
  }

  // 3. Phosphorus (kg/ha)
  if (input.phosphorus < 10) {
    parameters.push({
      name: 'Available Phosphorus (P)',
      value: `${input.phosphorus} kg/ha`,
      referenceRange: '10 – 25 kg/ha',
      rating: 'Low',
      note: 'Deficient; can restrict root development and flowering.',
    });
    deficiencies.push('Low Phosphorus (P)');
    fertilizers.push('Apply Single Super Phosphate (SSP) or DAP as basal placement near the root zone with PSB biofertilizer.');
  } else if (input.phosphorus <= 25) {
    parameters.push({
      name: 'Available Phosphorus (P)',
      value: `${input.phosphorus} kg/ha`,
      referenceRange: '10 – 25 kg/ha',
      rating: 'Optimal',
      note: 'Adequate available phosphorus.',
    });
  } else {
    parameters.push({
      name: 'Available Phosphorus (P)',
      value: `${input.phosphorus} kg/ha`,
      referenceRange: '10 – 25 kg/ha',
      rating: 'High',
      note: 'High phosphorus; avoid over-applying DAP.',
    });
  }

  // 4. Potassium (kg/ha)
  if (input.potassium < 108) {
    parameters.push({
      name: 'Available Potassium (K)',
      value: `${input.potassium} kg/ha`,
      referenceRange: '108 – 280 kg/ha',
      rating: 'Low',
      note: 'Deficient; reduces drought resilience and fruit/grain quality.',
    });
    deficiencies.push('Low Potassium (K)');
    fertilizers.push('Supplement with Muriate of Potash (MOP) based on crop-specific target dose.');
  } else if (input.potassium <= 280) {
    parameters.push({
      name: 'Available Potassium (K)',
      value: `${input.potassium} kg/ha`,
      referenceRange: '108 – 280 kg/ha',
      rating: 'Optimal',
      note: 'Adequate available potassium.',
    });
  } else {
    parameters.push({
      name: 'Available Potassium (K)',
      value: `${input.potassium} kg/ha`,
      referenceRange: '108 – 280 kg/ha',
      rating: 'High',
      note: 'High potassium reserve.',
    });
  }

  // 5. Organic Carbon (%)
  if (typeof input.organicCarbon === 'number' && !Number.isNaN(input.organicCarbon)) {
    if (input.organicCarbon < 0.5) {
      parameters.push({
        name: 'Organic Carbon (OC)',
        value: `${input.organicCarbon.toFixed(2)}%`,
        referenceRange: '0.50% – 0.75%',
        rating: 'Low',
        note: 'Low humus weakens moisture retention and soil microbes.',
      });
      deficiencies.push('Low Organic Carbon (< 0.50%)');
      improvements.push('Apply 5–10 tonnes/ha of well-decomposed FYM or vermicompost and avoid residue burning.');
    } else if (input.organicCarbon <= 0.75) {
      parameters.push({
        name: 'Organic Carbon (OC)',
        value: `${input.organicCarbon.toFixed(2)}%`,
        referenceRange: '0.50% – 0.75%',
        rating: 'Optimal',
        note: 'Good baseline organic matter.',
      });
    } else {
      parameters.push({
        name: 'Organic Carbon (OC)',
        value: `${input.organicCarbon.toFixed(2)}%`,
        referenceRange: '0.50% – 0.75%',
        rating: 'High',
        note: 'Rich biological fertility.',
      });
    }
  }

  // 6. Electrical Conductivity (dS/m)
  if (typeof input.electricalConductivity === 'number' && !Number.isNaN(input.electricalConductivity)) {
    if (input.electricalConductivity <= 1.0) {
      parameters.push({
        name: 'Electrical Conductivity (EC)',
        value: `${input.electricalConductivity.toFixed(2)} dS/m`,
        referenceRange: '< 1.0 dS/m (Normal)',
        rating: 'Optimal',
        note: 'Non-saline; safe for germinating seedlings and all crops.',
      });
    } else if (input.electricalConductivity <= 2.0) {
      parameters.push({
        name: 'Electrical Conductivity (EC)',
        value: `${input.electricalConductivity.toFixed(2)} dS/m`,
        referenceRange: '< 1.0 dS/m (Normal)',
        rating: 'Saline',
        note: 'Marginally saline; sensitive horticultural seedlings may show mild stress.',
      });
      improvements.push('Ensure field drainage and mulch soil surface to limit salt buildup from evaporation.');
    } else {
      parameters.push({
        name: 'Electrical Conductivity (EC)',
        value: `${input.electricalConductivity.toFixed(2)} dS/m`,
        referenceRange: '< 1.0 dS/m (Normal)',
        rating: 'Saline',
        note: 'Elevated salinity affecting root water uptake.',
      });
      deficiencies.push('High Salinity (EC > 2.0 dS/m)');
      improvements.push('Leach salts using good-quality water where drainage permits and prefer salt-tolerant crops.');
    }
  }

  // Match suitable crops from SQLite catalog based on pH
  const cropRows = db
    .prepare('SELECT name, ph_min, ph_max FROM crops WHERE ph_min <= ? AND ph_max >= ? ORDER BY name ASC LIMIT 6')
    .all(input.ph + 0.2, input.ph - 0.2) as Array<{ name: string }>;

  const suitableCrops = cropRows.map((c) => String(c.name));
  const soilStatus: SoilAnalysisOutput['soilStatus'] =
    deficiencies.length >= 2
      ? 'Deficient / Corrective Action Needed'
      : deficiencies.length === 1
      ? 'Moderate — Needs Care'
      : 'Healthy';

  return {
    soilStatus,
    parameters,
    deficiencies,
    suitableCrops: suitableCrops.length > 0 ? suitableCrops : ['Ragi (Finger Millet)', 'Tur / Red Gram (Arhar)'],
    improvementGuidance:
      improvements.join(' ') ||
      'Continue seasonal FYM/compost application, crop rotation with nitrogen-fixing legumes, and periodic soil re-testing every 2–3 cropping seasons.',
    fertilizerGuidance:
      fertilizers.join(' ') ||
      'Follow crop-specific balanced NPK dosing aligned with your State Agriculture University package of practices.',
    disclaimer:
      'Evaluation uses standard ICAR Soil Health Card reference ranges. Exact fertilizer doses depend on local soil texture, crop variety, irrigation quality, and Krishi Vigyan Kendra (KVK) guidance.',
  };
}
