export interface MedicineSeedData {
  name: string;
  scientificName: string;
  form: string;
  strength: string;
  manufacturer: string;
}

export function parseMedicineSeedData(value: string): MedicineSeedData[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('MEDICINES_JSON must contain valid JSON');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('MEDICINES_JSON must be a non-empty array');
  }

  const medicines = parsed.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`Medicine at index ${index} must be an object`);
    }
    return {
      name: readField(entry, index, 'name'),
      scientificName: readField(entry, index, 'scientificName'),
      form: readField(entry, index, 'form'),
      strength: readField(entry, index, 'strength'),
      manufacturer: readField(entry, index, 'manufacturer'),
    };
  });

  const identities = new Set(
    medicines.map((medicine) =>
      [
        medicine.name,
        medicine.scientificName,
        medicine.form,
        medicine.strength,
        medicine.manufacturer,
      ]
        .join('\u0000')
        .toLowerCase(),
    ),
  );
  if (identities.size !== medicines.length) {
    throw new Error('MEDICINES_JSON contains duplicate medicine entries');
  }

  return medicines;
}

function readField(
  entry: object,
  index: number,
  field: keyof MedicineSeedData,
): string {
  const value = Reflect.get(entry, field);
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(
      `Medicine at index ${index} must include a non-empty ${field}`,
    );
  }
  return value.trim();
}
