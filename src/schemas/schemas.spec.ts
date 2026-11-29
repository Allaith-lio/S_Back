import mongoose from 'mongoose';
import { Medication, MedicationSchema } from './medication.schema';
import { User, UserSchema } from './user.schema';

describe('Inventory schemas', () => {
  it('defines all required user fields', async () => {
    const UserModel = mongoose.model(User.name, UserSchema);
    const model = new UserModel({
      name: 'Amina Hassan',
      pharmacyName: 'Amina Pharmacy',
      pharmacyLocation: 'Amman',
      email: 'owner@example.com',
      password: 'secure-password',
      phoneNumber: '+962790000000',
    });

    await expect(model.validate()).resolves.toBeUndefined();
    expect(model.toObject()).toEqual(
      expect.objectContaining({
        name: 'Amina Hassan',
        pharmacyName: 'Amina Pharmacy',
        pharmacyLocation: 'Amman',
        email: 'owner@example.com',
        password: 'secure-password',
        phoneNumber: '+962790000000',
      }),
    );
  });

  it('defines all required medication fields', async () => {
    const MedicationModel = mongoose.model(
      Medication.name,
      MedicationSchema,
    );
    const model = new MedicationModel({
      medicationName: 'Paracetamol',
      scientificName: 'Acetaminophen',
      expirationDate: new Date('2027-01-31'),
      quantity: 25,
      manufacturer: 'Example Manufacturer',
    });

    await expect(model.validate()).resolves.toBeUndefined();
    expect(model.toObject()).toEqual(
      expect.objectContaining({
        medicationName: 'Paracetamol',
        scientificName: 'Acetaminophen',
        expirationDate: new Date('2027-01-31'),
        quantity: 25,
        manufacturer: 'Example Manufacturer',
      }),
    );
  });

  it('rejects a negative medication quantity', async () => {
    const MedicationModel =
      mongoose.models.Medication ??
      mongoose.model(Medication.name, MedicationSchema);
    const model = new MedicationModel({
      medicationName: 'Paracetamol',
      scientificName: 'Acetaminophen',
      expirationDate: new Date('2027-01-31'),
      quantity: -1,
      manufacturer: 'Example Manufacturer',
    });

    await expect(model.validate()).rejects.toMatchObject({
      errors: {
        quantity: expect.any(Object),
      },
    });
  });

  afterAll(() => {
    mongoose.deleteModel(/.*/);
  });
});
