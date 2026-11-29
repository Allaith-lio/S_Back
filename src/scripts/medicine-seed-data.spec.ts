import { parseMedicineSeedData } from './medicine-seed-data';

describe('parseMedicineSeedData', () => {
  it('accepts a complete medicine catalog entry', () => {
    expect(
      parseMedicineSeedData(
        JSON.stringify([
          {
            name: 'Sample medicine',
            scientificName: 'Sample compound',
            form: 'tablet',
            strength: '100 mg',
            manufacturer: 'Example manufacturer',
          },
        ]),
      ),
    ).toEqual([
      {
        name: 'Sample medicine',
        scientificName: 'Sample compound',
        form: 'tablet',
        strength: '100 mg',
        manufacturer: 'Example manufacturer',
      },
    ]);
  });

  it('rejects incomplete or duplicate catalog entries', () => {
    expect(() => parseMedicineSeedData('[]')).toThrow(
      'MEDICINES_JSON must be a non-empty array',
    );
    expect(() =>
      parseMedicineSeedData(
        JSON.stringify([
          {
            name: 'Sample medicine',
            scientificName: 'Sample compound',
            form: 'tablet',
            strength: '100 mg',
            manufacturer: 'Example manufacturer',
          },
          {
            name: 'Sample medicine',
            scientificName: 'Sample compound',
            form: 'tablet',
            strength: '100 mg',
            manufacturer: 'Example manufacturer',
          },
        ]),
      ),
    ).toThrow('MEDICINES_JSON contains duplicate medicine entries');
  });
});
